"""Testes da API com servidor de verdade em porta livre e dados em pasta temporária."""

import http.client
import json
import os
import socket
import sqlite3
import subprocess
import sys
import threading
import time
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import quote

import pytest

import exemplo
from financas import api, db, nuvem, regras, servidor

RAIZ = Path(__file__).resolve().parent.parent
HOJE = regras.hoje()
MES = HOJE.isoformat()[:7]
ONTEM = (HOJE - timedelta(days=1)).isoformat()


class Cliente:
    def __init__(self, srv):
        self.srv, self.porta, self.pasta = srv, srv.server_port, srv.pasta

    def pedir(self, metodo, caminho, corpo=None, token=True, host=None, cabecalhos=None):
        conexao = http.client.HTTPConnection("127.0.0.1", self.porta, timeout=10)
        try:
            conexao.putrequest(metodo, caminho, skip_host=True)
            conexao.putheader("Host", host or f"127.0.0.1:{self.porta}")
            if token:
                conexao.putheader("X-Token", self.srv.token if token is True else token)
            for nome, valor in (cabecalhos or {}).items():
                conexao.putheader(nome, valor)
            if corpo is not None and not isinstance(corpo, bytes):
                corpo = json.dumps(corpo).encode()
            if corpo is not None:
                conexao.putheader("Content-Length", str(len(corpo)))
            conexao.endheaders(corpo)
            resposta = conexao.getresponse()
            dados = resposta.read()
            if resposta.headers.get_content_type() == "application/json":
                dados = json.loads(dados)
            return resposta.status, dados, resposta.headers
        finally:
            conexao.close()

    def ok(self, metodo, caminho, corpo=None, status=None):
        codigo, dados, _ = self.pedir(metodo, caminho, corpo)
        assert codigo in ((status,) if status else (200, 201)), (codigo, dados)
        return dados

    def lancar(self, **campos):
        base = {
            "tipo": "despesa",
            "descricao": "Conta de luz",
            "categoria": "Contas da casa",
            "valor": 10000,
            "vencimento": HOJE.isoformat(),
        }
        return self.ok("POST", "/api/lancamentos", {**base, **campos}, 201)["ids"]

    def itens(self, **filtros):
        consulta = "&".join(f"{k}={quote(str(v))}" for k, v in filtros.items())
        return self.ok("GET", f"/api/lancamentos?{consulta}")["itens"]


def subir(pasta, web):
    srv = servidor.Servidor(0, pasta, web)
    threading.Thread(target=srv.serve_forever, args=(0.05,), daemon=True).start()
    return srv


@pytest.fixture
def web(tmp_path):
    pasta = tmp_path / "web"
    (pasta / "js").mkdir(parents=True)
    (pasta / "index.html").write_text('<meta name="token" content="{{TOKEN}}">', encoding="utf-8")
    (pasta / "js" / "app.js").write_text("export const x = 1;", encoding="utf-8")
    (tmp_path / "segredo.txt").write_text("SEGREDO", encoding="utf-8")
    return pasta


@pytest.fixture(params=["sqlite", "postgres"])
def app(request, tmp_path, web, monkeypatch):
    pasta = tmp_path / "dados"
    db.preparar(pasta)
    if request.param == "postgres":
        url = request.getfixturevalue("banco_pg")
        monkeypatch.setattr(db, "conectar", _desviar(db.conectar, pasta / "dados.db", url))
    srv = subir(pasta, web)
    yield Cliente(srv)
    srv.shutdown()
    srv.server_close()


def _desviar(original, banco, url):
    return lambda caminho: nuvem.conectar(url) if caminho == banco else original(caminho)


@pytest.fixture(scope="session")
def banco_exemplo(tmp_path_factory):
    return exemplo.criar(tmp_path_factory.mktemp("exemplo") / "dados-iniciais.db", date(2026, 11, 28))


def test_token_ausente_ou_errado(app):
    for token in (False, "errado", "é"):
        status, dados, _ = app.pedir("GET", "/api/inicio", token=token)
        assert status == 403 and dados["erro"] == "token"
    status, _, _ = app.pedir("POST", "/api/lancamentos", {"tipo": "despesa"}, token=False)
    assert status == 403
    assert app.itens() == []
    assert app.pedir("POST", "/api/sair", b"errado", token=False)[0] == 403
    assert app.srv.vigia.contagem is None


def test_host_errado(app):
    for host in ("localhost:%d" % app.porta, "exemplo.com", "127.0.0.1:1", "127.0.0.1"):
        for caminho in ("/", "/ping", "/api/inicio"):
            status, dados, _ = app.pedir("GET", caminho, host=host)
            assert status == 403 and dados["erro"] == "host"


def test_pagina_token_e_cabecalhos(app):
    status, corpo, cab = app.pedir("GET", "/", token=False)
    assert status == 200 and app.srv.token in corpo.decode() and "{{TOKEN}}" not in corpo.decode()
    assert cab["Content-Security-Policy"].startswith("default-src 'self'; img-src 'self' data: blob:")
    assert cab["X-Content-Type-Options"] == "nosniff" and cab["Referrer-Policy"] == "no-referrer"
    assert "Python" not in cab["Server"]
    assert app.pedir("GET", "/index.html", token=False)[1] == corpo
    status, _, cab = app.pedir("GET", "/js/app.js?v=1", token=False)
    assert status == 200 and cab["Content-Type"].startswith("text/javascript")
    assert app.pedir("GET", "/ping", token=False)[1] == {"app": "caderneta"}


def test_path_traversal(app):
    fora = app.srv.web.parent / "segredo.txt"
    caminhos = [
        "/../segredo.txt",
        "/%2e%2e/segredo.txt",
        "/..%2fsegredo.txt",
        "/..%5csegredo.txt",
        "/js/../../segredo.txt",
        "/js/%2e%2e/%2e%2e/segredo.txt",
        "//segredo.txt",
        "/js",
        "/js/",
        "/C:/Windows/win.ini",
        "/%00",
        "/nao-existe",
        "/" + quote(str(fora), safe=""),
        "/%5c%5cservidor%5cpasta",
        "/index.html::$DATA",
        "/%252e%252e/segredo.txt",
    ]
    for caminho in caminhos:
        status, corpo, _ = app.pedir("GET", caminho, token=False)
        assert status == 404, caminho
        assert b"SEGREDO" not in json.dumps(corpo).encode()


def test_corpo_grande_demais_e_metodos(app):
    status, dados, _ = app.pedir(
        "POST", "/api/restaurar", cabecalhos={"Content-Length": str(servidor.LIMITE_CORPO + 1)}
    )
    assert status == 413 and dados["erro"] == "grande"
    assert app.pedir("POST", "/api/lancamentos", cabecalhos={"Content-Length": "-1"})[0] == 400
    assert app.pedir("POST", "/")[0] == 404
    assert app.pedir("PATCH", "/api/config")[0] == 501
    assert app.pedir("GET", "/api/nada")[0] == 404
    assert app.pedir("DELETE", "/api/inicio")[0] == 404


def test_registro_nao_guarda_a_busca(app, caplog):
    app.pedir("GET", "/api/lancamentos?q=nomeparticular&mes=errado")
    assert "/api/lancamentos" in caplog.text and "nomeparticular" not in caplog.text


@pytest.mark.parametrize(
    "campos",
    [
        {"tipo": "outro"},
        {"descricao": ""},
        {"descricao": "x" * 201},
        {"descricao": 5},
        {"categoria": "Inventada"},
        {"categoria": "Despesas divididas"},
        {"valor": -1},
        {"valor": 10.5},
        {"valor": "100"},
        {"valor": True},
        {"valor": 10**15},
        {"valor": None},
        {"vencimento": "2026-02-30"},
        {"vencimento": "30/11/2026"},
        {"vencimento": None},
        {"vencimento": None, "mes": "2026-13"},
        {"parcelas": 1},
        {"parcelas": 61},
        {"repetir": 0},
        {"parcelas": 2, "repetir": 2},
        {"valor_pago": 5},
        {"pago_em": "ontem"},
        {"forcar": "talvez"},
    ],
)
def test_entrada_invalida(app, campos):
    base = {
        "tipo": "despesa",
        "descricao": "Luz",
        "categoria": "Contas da casa",
        "valor": 100,
        "vencimento": "2026-11-10",
    }
    status, dados, _ = app.pedir("POST", "/api/lancamentos", {**base, **campos})
    assert status == 400 and dados["erro"] == "invalido" and dados["mensagem"]
    assert app.itens() == []


@pytest.mark.parametrize("texto", ["a" + chr(0xD800), "a" + chr(0) + "b"], ids=["substituto", "nulo"])
def test_texto_com_caracteres_invalidos(app, texto):
    status, dados, _ = app.pedir(
        "POST",
        "/api/lancamentos",
        {"tipo": "despesa", "descricao": texto, "categoria": "Moradia", "valor": 1, "mes": "2026-11"},
    )
    assert status == 400 and dados["mensagem"] == "Descrição: tem caracteres inválidos."


def test_outros_pedidos_invalidos(app):
    for corpo in (b"{", b"[1]", b'"x"', b"\xff\xfe", b"[" * 100000):
        assert app.pedir("POST", "/api/lancamentos", corpo)[0] == 400
    ruins = [
        ("GET", "/api/lancamentos?mes=11", None),
        ("GET", "/api/lancamentos?situacao=x", None),
        ("GET", "/api/dre?ano=abc", None),
        ("GET", "/api/previsao?n=0", None),
        ("GET", "/api/analises?de=2026-10&ate=2026-01", None),
        ("GET", "/api/exportar.csv", None),
        ("POST", "/api/baixa", {"ids": [], "pago_em": "2026-11-01"}),
        ("POST", "/api/baixa", {"ids": ["1"], "pago_em": "2026-11-01"}),
        ("POST", "/api/baixa", {"ids": [1, 2], "pago_em": "2026-11-01", "valor_pago": 1}),
        ("POST", "/api/lancamentos/restaurar", {"itens": [{"id": 1}]}),
        ("POST", "/api/lancamentos/restaurar", {"itens": "x"}),
        ("POST", "/api/divisao/receber", {"mes": "2026-11", "valor": 0, "data": "2026-11-01"}),
        ("POST", "/api/divisao/itens", {"mes": "2026-11", "descricao": "x", "valor": 1, "tipo": "fixo"}),
        ("POST", "/api/dividas", {"nome": "x"}),
        (
            "POST",
            "/api/programadas",
            {"tipo": "despesa", "descricao": "x", "categoria": "Moradia", "valor": 1},
        ),
        ("PUT", "/api/config", {"dia_divisao": 40}),
        ("PUT", "/api/config", {"senha": 1}),
        ("PUT", "/api/config", {"tema": "rosa"}),
        ("PUT", "/api/config", {}),
        ("PUT", "/api/config", {"categorias_despesa": []}),
        ("PUT", "/api/limites", {"categoria": "Beleza"}),
        ("PUT", "/api/limites", {"categoria": "Nada", "valor": 5}),
    ]
    for metodo, caminho, corpo in ruins:
        status, dados, _ = app.pedir(metodo, caminho, corpo)
        assert status == 400 and dados["mensagem"], (metodo, caminho, corpo, status, dados)
    assert app.pedir("PUT", "/api/lancamentos/999", {"valor": 1})[0] == 404
    assert app.pedir("POST", "/api/estorno", {"id": 999})[0] == 404
    assert app.itens(q="'; DROP TABLE lancamento; --") == []
    assert app.itens() == []
    assert app.ok("GET", "/api/inicio")["config"]["tema"] == "claro"


def test_duplicado(app):
    app.lancar(descricao="Água")
    corpo = {
        "tipo": "despesa",
        "descricao": " AGUA ",
        "categoria": "Contas da casa",
        "valor": 10000,
        "vencimento": HOJE.isoformat(),
    }
    status, dados, _ = app.pedir("POST", "/api/lancamentos", corpo)
    assert status == 409 and dados["erro"] == "duplicado" and dados["parecidos"][0]["descricao"] == "Água"
    assert len(app.itens()) == 1
    app.ok("POST", "/api/lancamentos", {**corpo, "forcar": True}, 201)
    assert len(app.itens()) == 2


def test_formato_do_lancamento_e_filtros(app):
    app.lancar(descricao="Atrasada", vencimento=ONTEM)
    app.lancar(descricao="De hoje")
    app.lancar(
        tipo="entrada",
        descricao="DESPESAS DIVIDIDAS",
        categoria="Despesas divididas",
        valor=500,
        pago_em=HOJE.isoformat(),
    )
    dados = app.ok("GET", "/api/lancamentos")
    assert set(dados["itens"][0]) == {
        "id",
        "tipo",
        "descricao",
        "categoria",
        "detalhe",
        "mes",
        "vencimento",
        "valor",
        "pago_em",
        "valor_pago",
        "situacao",
        "parcela_n",
        "parcela_total",
        "serie",
        "dividida",
    }
    assert dados["totais"] == {
        "entradas": 500,
        "despesas": 20000,
        "recebido": 500,
        "pago": 0,
        "a_receber": 0,
        "a_pagar": 20000,
        "atrasado": 10000,
    }
    assert [lanc["situacao"] for lanc in app.itens(tipo="despesa")] == ["atrasado", "hoje"]
    assert len(app.itens(situacao="aberto")) == 2 and len(app.itens(situacao="atrasado")) == 1
    assert app.itens(q="divididas")[0]["dividida"] == 1
    assert len(app.itens(de=HOJE.isoformat(), ate=HOJE.isoformat())) == 2
    painel = app.ok("GET", "/api/painel")
    assert painel["atrasado"] == {"qtd": 1, "valor": 10000} and len(painel["proximos"]) == 2


def test_painel_separa_o_que_nao_e_renda_e_a_conta_fecha(app):
    for categoria, valor in (
        ("Salário e comissão", 5000),
        ("Empréstimos e crédito", 2000),
        ("Saldo anterior", 700),
    ):
        app.lancar(tipo="entrada", descricao=categoria, categoria=categoria, valor=valor)
    app.lancar(valor=10000)
    p = app.ok("GET", "/api/painel")
    assert (p["renda"], p["emprestimos"], p["saldo_anterior"]) == (5000, 2000, 700)
    assert p["entradas"] == p["renda"] + p["emprestimos"] + p["saldo_anterior"]
    assert p["resultado_real"] == p["renda"] - p["despesas"] == -5000


def test_conta_zerada_fica_fora_dos_atrasados_e_dos_proximos(app):
    app.lancar(descricao="Cartão zerado", valor=0, vencimento=ONTEM)
    app.lancar(descricao="Zerada de hoje", valor=0)
    assert [lanc["situacao"] for lanc in app.itens()] == ["aberto", "aberto"]
    assert app.itens(situacao="atrasado") == [] and len(app.itens(situacao="aberto")) == 2
    painel = app.ok("GET", "/api/painel")
    assert painel["atrasado"] == {"qtd": 0, "valor": 0} and painel["proximos"] == []


def test_parcelas_editar_proximos_excluir_e_desfazer(app):
    ids = app.lancar(
        descricao="Geladeira", categoria="Compras parceladas e lojas", vencimento="2027-01-31", parcelas=4
    )
    itens = app.itens()
    assert [lanc["vencimento"] for lanc in itens] == ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]
    assert [(lanc["parcela_n"], lanc["parcela_total"]) for lanc in itens] == [(1, 4), (2, 4), (3, 4), (4, 4)]
    assert len({lanc["serie"] for lanc in itens}) == 1

    app.ok("POST", "/api/baixa", {"ids": [ids[3]], "pago_em": "2027-04-30"})
    editado = app.ok(
        "PUT",
        f"/api/lancamentos/{ids[1]}",
        {"valor": 12345, "vencimento": "2027-02-10", "escopo": "proximos"},
    )
    assert editado["valor"] == 12345
    itens = app.itens()
    assert [lanc["valor"] for lanc in itens] == [10000, 12345, 12345, 10000]
    assert [lanc["vencimento"][8:] for lanc in itens] == ["31", "10", "10", "30"]

    removidos = app.ok("DELETE", f"/api/lancamentos/{ids[1]}?escopo=proximos")["removidos"]
    assert [lanc["id"] for lanc in removidos] == ids[1:3] and len(app.itens()) == 2
    for _ in range(2):  # clicar "Desfazer" duas vezes não duplica
        assert app.ok("POST", "/api/lancamentos/restaurar", {"itens": removidos})["ids"] == ids[1:3]
    assert [lanc["id"] for lanc in app.itens()] == ids


def test_repetir_e_editar_pagamento(app):
    ids = app.lancar(repetir=2, pago_em=HOJE.isoformat(), valor_pago=10100)
    itens = app.itens()
    assert len(ids) == 3 and [bool(lanc["pago_em"]) for lanc in itens] == [True, False, False]
    assert all(lanc["parcela_n"] is None for lanc in itens)
    mudado = app.ok("PUT", f"/api/lancamentos/{ids[0]}", {"valor": 11000})
    assert mudado["valor_pago"] == 10100  # pago diferente do previsto é preservado
    mudado = app.ok("PUT", f"/api/lancamentos/{ids[1]}", {"pago_em": HOJE.isoformat()})
    assert mudado["valor_pago"] == 10000 and mudado["situacao"] == "pago"
    # mudar o valor de uma conta já paga nunca muda o que foi pago, mesmo quando eram iguais
    corrigido = app.ok("PUT", f"/api/lancamentos/{ids[1]}", {"valor": 9000})
    assert (corrigido["valor"], corrigido["valor_pago"]) == (9000, 10000)
    aberto = app.ok("PUT", f"/api/lancamentos/{ids[1]}", {"pago_em": None, "valor_pago": None})
    assert aberto["pago_em"] is None and aberto["valor_pago"] is None
    sem_data = app.ok("PUT", f"/api/lancamentos/{ids[2]}", {"vencimento": None, "mes": "2028-01"})
    assert (sem_data["mes"], sem_data["vencimento"]) == ("2028-01", None)


def test_baixa_parcial_e_estorno(app):
    [id_] = app.lancar(valor=10000)
    itens = app.ok(
        "POST",
        "/api/baixa",
        {"ids": [id_], "pago_em": HOJE.isoformat(), "valor_pago": 4000, "manter_resto": True},
    )["itens"]
    original, resto = itens
    assert (original["valor"], original["valor_pago"], original["situacao"]) == (4000, 4000, "pago")
    assert resto["valor"] == 6000 and resto["pago_em"] is None
    status, dados, _ = app.pedir("POST", "/api/baixa", {"ids": [id_], "pago_em": HOJE.isoformat()})
    assert status == 409 and dados["erro"] == "ja_pago"
    reaberto = app.ok("POST", "/api/estorno", {"id": id_})
    assert (reaberto["valor"], reaberto["pago_em"], reaberto["valor_pago"]) == (10000, None, None)
    assert len(app.itens()) == 1
    assert app.pedir("POST", "/api/estorno", {"id": id_})[0] == 409
    assert (
        app.pedir(
            "POST",
            "/api/baixa",
            {"ids": [id_], "pago_em": HOJE.isoformat(), "valor_pago": 0, "manter_resto": True},
        )[0]
        == 400
    )


def test_valor_pago_de_original_com_resto_aberto_nao_muda(app):
    [id_] = app.lancar(valor=10000)
    resto = app.ok(
        "POST",
        "/api/baixa",
        {"ids": [id_], "pago_em": HOJE.isoformat(), "valor_pago": 4000, "manter_resto": True},
    )["itens"][1]
    for campos in ({"valor_pago": 5000}, {"valor": 9000}, {"pago_em": None}):
        status, dados, _ = app.pedir("PUT", f"/api/lancamentos/{id_}", campos)
        assert status == 409 and dados["erro"] == "tem_resto", campos
        assert "estorne" in dados["mensagem"].lower()
    assert sorted(lanc["valor"] for lanc in app.itens()) == [4000, 6000]
    mudado = app.ok("PUT", f"/api/lancamentos/{id_}", {"descricao": "Luz", "valor": 4000, "valor_pago": 4000})
    assert mudado["descricao"] == "Luz"
    # com o resto já pago, a correção volta a ser permitida
    app.ok("POST", "/api/baixa", {"ids": [resto["id"]], "pago_em": HOJE.isoformat()})
    assert app.ok("PUT", f"/api/lancamentos/{id_}", {"valor_pago": 4100})["valor_pago"] == 4100


def test_baixa_em_lote_e_tudo_ou_nada(app):
    [a] = app.lancar(descricao="A")
    [b] = app.lancar(descricao="B", pago_em=HOJE.isoformat())
    assert app.pedir("POST", "/api/baixa", {"ids": [a, b], "pago_em": HOJE.isoformat()})[0] == 409
    assert app.itens(situacao="aberto")[0]["id"] == a
    [c] = app.lancar(descricao="C")
    itens = app.ok("POST", "/api/baixa", {"ids": [a, c, a], "pago_em": HOJE.isoformat()})["itens"]
    assert [lanc["valor_pago"] for lanc in itens] == [10000, 10000]


def test_receber_divisao_sem_duplicar(app):
    app.ok(
        "POST",
        "/api/divisao/itens",
        {"mes": MES, "descricao": "Academia", "valor": 40000, "tipo": "mes"},
        201,
    )
    app.lancar(tipo="entrada", descricao="DESPESAS DIVIDIDAS", categoria="Despesas divididas", valor=30000)

    parcial = {"mes": MES, "valor": 10000, "data": ONTEM}
    p = app.ok("POST", "/api/divisao/receber", parcial)
    assert (p["total"], p["recebido"], p["falta"]) == (40000, 10000, 30000)
    assert sorted((lanc["valor"], bool(lanc["pago_em"])) for lanc in p["recebimentos"]) == [
        (10000, True),
        (30000, False),
    ]

    status, dados, _ = app.pedir("POST", "/api/divisao/receber", parcial)  # clique repetido
    assert status == 409 and dados["erro"] == "duplicado"

    p = app.ok("POST", "/api/divisao/receber", {"mes": MES, "valor": 30000, "data": HOJE.isoformat()})
    assert (p["recebido"], p["falta"]) == (40000, 0)
    assert len(p["recebimentos"]) == 2 and all(lanc["pago_em"] for lanc in p["recebimentos"])

    p = app.ok("POST", "/api/divisao/receber", {"mes": MES, "valor": 500, "data": HOJE.isoformat()})
    assert len(p["recebimentos"]) == 3 and all(lanc["pago_em"] for lanc in p["recebimentos"])


def test_abatimento_da_divisao(app):
    def item(**campos):
        base = {"mes": MES, "descricao": "Gás", "valor": 15000, "tipo": "abatimento"}
        return app.pedir("POST", "/api/divisao/itens", {**base, **campos})

    app.ok(
        "POST",
        "/api/divisao/itens",
        {"mes": MES, "descricao": "Academia", "valor": 40000, "tipo": "mes"},
        201,
    )
    for ruim in (0, -1):
        assert item(valor=ruim)[0] == 400
    status, dados, _ = item()
    assert status == 201
    ident = dados["id"]
    p = app.ok("GET", f"/api/divisao?mes={MES}")
    assert (p["total"], p["total_abatido"], p["recebido"], p["falta"]) == (40000, 15000, 0, 25000)
    painel = app.ok("GET", "/api/painel")["divisao"]
    assert (painel["total"], painel["total_abatido"], painel["falta"]) == (40000, 15000, 25000)

    app.lancar(tipo="entrada", descricao="DESPESAS DIVIDIDAS", categoria="Despesas divididas", valor=40000)
    p = app.ok("POST", "/api/divisao/receber", {"mes": MES, "valor": 10000, "data": ONTEM})
    assert (p["recebido"], p["falta"]) == (10000, 15000)
    assert sorted((lanc["valor"], bool(lanc["pago_em"])) for lanc in p["recebimentos"]) == [
        (10000, True),
        (15000, False),
    ]

    assert app.pedir("PUT", f"/api/divisao/itens/{ident}", {"valor": 0})[0] == 400
    app.ok("PUT", f"/api/divisao/itens/{ident}", {"valor": 50000})
    assert app.ok("GET", f"/api/divisao?mes={MES}")["falta"] == 0  # nunca fica negativo
    app.ok("DELETE", f"/api/divisao/itens/{ident}")
    p = app.ok("GET", f"/api/divisao?mes={MES}")
    assert (p["total_abatido"], p["falta"]) == (0, 30000)


def test_receber_divisao_sem_entrada_prevista(app):
    mes = "2028-03"
    p = app.ok("POST", "/api/divisao/receber", {"mes": mes, "valor": 700, "data": "2028-03-04"})
    [lanc] = p["recebimentos"]
    assert (lanc["valor"], lanc["valor_pago"], lanc["vencimento"], lanc["dividida"]) == (
        700,
        700,
        "2028-03-05",
        1,
    )


def test_itens_modelos_e_pulo(app):
    ident = app.ok(
        "POST",
        "/api/divisao/modelos",
        {"descricao": "Roupas", "valor": 100, "inicio": "2027-01", "parcela_inicial": 3, "parcela_total": 10},
        201,
    )["id"]
    novo = app.ok("PUT", f"/api/divisao/modelos/{ident}", {"a_partir": "2027-04", "valor": 200})
    assert novo["id"] != ident and novo["parcela_inicial"] == 6

    def itens(mes):
        return [(i["valor"], i["parcela"]) for i in app.ok("GET", f"/api/divisao?mes={mes}")["itens"]]

    assert itens("2027-03") == [(100, "5/10")] and itens("2027-04") == [(200, "6/10")]
    assert itens("2027-09") == []
    app.ok("POST", "/api/divisao/pular", {"mes": "2027-05", "modelo_id": novo["id"]})
    app.ok("POST", "/api/divisao/pular", {"mes": "2027-05", "modelo_id": novo["id"]})
    assert itens("2027-05") == []
    app.ok("DELETE", f"/api/divisao/modelos/{novo['id']}?a_partir=2027-06")
    assert itens("2027-06") == [] and itens("2027-04") == [(200, "6/10")]
    app.ok("DELETE", f"/api/divisao/modelos/{ident}?a_partir=2027-01")
    assert len(app.ok("GET", "/api/divisao/modelos")["itens"]) == 1

    extra = app.ok(
        "POST",
        "/api/divisao/itens",
        {"mes": "2027-04", "descricao": "Dentista", "valor": 50, "tipo": "extra"},
        201,
    )["id"]
    assert app.ok("PUT", f"/api/divisao/itens/{extra}", {"valor": 70})["valor"] == 70
    p = app.ok("GET", "/api/divisao?mes=2027-04")
    assert (p["total_fixo"], p["total_extra"], p["total"]) == (200, 70, 270)
    app.ok("DELETE", f"/api/divisao/itens/{extra}")
    assert app.pedir("DELETE", f"/api/divisao/itens/{extra}")[0] == 404


def test_programadas_lancar_duas_vezes(app):
    base = {"tipo": "despesa", "descricao": "Curso", "categoria": "Educação", "dia": 31, "inicio": "2027-01"}
    a = app.ok("POST", "/api/programadas", {**base, "valor": 100}, 201)["id"]
    b = app.ok("POST", "/api/programadas", {**base, "valor": 200}, 201)["id"]
    app.ok(
        "POST",
        "/api/programadas",
        {**base, "descricao": "Parcela", "valor": 5, "parcela_inicial": 2, "parcela_total": 2},
        201,
    )
    lista = app.ok("GET", "/api/programadas?mes=2027-02")
    assert (lista["total"], lista["falta_lancar"]) == (300, 300)
    assert [i["aplicavel"] for i in lista["itens"]].count(True) == 2

    assert len(app.ok("POST", "/api/programadas/lancar", {"mes": "2027-02", "ids": [b]})["criados"]) == 1
    assert len(app.ok("POST", "/api/programadas/lancar", {"mes": "2027-02"})["criados"]) == 1
    assert app.ok("POST", "/api/programadas/lancar", {"mes": "2027-02"})["criados"] == []
    itens = app.itens(mes="2027-02")
    assert len(itens) == 2 and all(
        lanc["vencimento"] == "2027-02-28" and not lanc["pago_em"] for lanc in itens
    )

    # baixa parcial não faz a conta contar duas vezes nem lançar de novo
    app.ok(
        "POST",
        "/api/baixa",
        {"ids": [itens[0]["id"]], "pago_em": "2027-02-28", "valor_pago": 1, "manter_resto": True},
    )
    assert app.ok("POST", "/api/programadas/lancar", {"mes": "2027-02"})["criados"] == []
    assert app.ok("GET", "/api/programadas?mes=2027-02")["falta_lancar"] == 0

    assert len(app.ok("POST", "/api/programadas/lancar", {"mes": "2027-01"})["criados"]) == 3
    parcela = app.itens(mes="2027-01", q="Parcela")[0]
    assert (parcela["parcela_n"], parcela["parcela_total"]) == (2, 2)
    assert app.ok("PUT", f"/api/programadas/{a}", {"ativa": False})["ativa"] == 0
    assert app.ok("POST", "/api/programadas/lancar", {"mes": "2027-03", "ids": [a]})["criados"] == []
    assert app.ok("POST", "/api/programadas/lancar", {"mes": "2027-03", "ids": []})["criados"] == []
    app.ok("DELETE", f"/api/programadas/{a}")


def test_dividas_pagar(app):
    ident = app.ok("POST", "/api/dividas", {"nome": "BANCO", "falta": 100000, "mensal": 3000}, 201)["id"]
    [aberta] = app.lancar(descricao="Banco", categoria="Empréstimos e dívidas", valor=3000)
    pagar = {"valor": 3000, "data": HOJE.isoformat(), "abater": False, "lancar": True}
    r = app.ok("POST", f"/api/dividas/{ident}/pagar", pagar)
    assert r["lancamento"]["id"] == aberta and r["divida"]["falta"] == 100000
    assert len(app.itens()) == 1
    assert app.pedir("POST", f"/api/dividas/{ident}/pagar", pagar)[0] == 409
    r = app.ok("POST", f"/api/dividas/{ident}/pagar", {**pagar, "valor": 40000, "abater": True})
    assert r["divida"]["falta"] == 60000 and len(app.itens()) == 2
    r = app.ok(
        "POST", f"/api/dividas/{ident}/pagar", {**pagar, "valor": 90000, "abater": True, "lancar": False}
    )
    assert r["divida"]["falta"] == 0 and r["lancamento"] is None and len(app.itens()) == 2
    assert app.ok("PUT", f"/api/dividas/{ident}", {"falta": 5, "ativa": False})["ativa"] == 0
    assert app.ok("GET", "/api/dividas")["total"] == 0
    app.ok("DELETE", f"/api/dividas/{ident}")


def test_pagar_divida_baixa_a_conta_aberta_mais_antiga_ate_o_mes_seguinte(app):
    ident = app.ok(
        "POST",
        "/api/dividas",
        {"nome": "BANCO", "falta": 100000, "mensal": 3000, "vencimento": "2026-12-16"},
        201,
    )["id"]
    janeiro, outubro, fevereiro = [
        app.lancar(descricao="Banco", categoria="Empréstimos e dívidas", valor=3000, vencimento=d)[0]
        for d in ("2027-01-16", "2026-10-16", "2027-02-16")
    ]
    [outro_valor] = app.lancar(
        descricao="Banco", valor=2999, categoria="Empréstimos e dívidas", vencimento="2026-09-16"
    )

    def pagar(data, **extra):
        return app.pedir(
            "POST",
            f"/api/dividas/{ident}/pagar",
            {"valor": 3000, "data": data, "abater": False, "lancar": True, **extra},
        )

    status, r, _ = pagar("2026-12-10")
    assert status == 200 and r["lancamento"]["id"] == outubro and r["divida"]["vencimento"] == "2027-01-16"
    # clique repetido pede confirmação e não mexe em nada
    status, dados, _ = pagar("2026-12-10")
    assert status == 409 and dados["erro"] == "duplicado"
    assert app.ok("GET", "/api/dividas")["itens"][0]["vencimento"] == "2027-01-16"
    # confirmado, usa a próxima aberta em vez de criar outra
    assert pagar("2026-12-10", forcar=True)[1]["lancamento"]["id"] == janeiro
    assert len(app.itens()) == 4
    # fevereiro está além do mês seguinte ao pagamento: cria a despesa paga
    r = pagar("2026-12-12")[1]
    assert r["lancamento"]["id"] not in (fevereiro, outro_valor) and len(app.itens()) == 5
    assert r["divida"]["vencimento"] == "2027-03-16"
    # valor diferente do mensal não anda com o vencimento
    r = pagar("2026-12-13", valor=100)[1]
    assert r["divida"]["vencimento"] == "2027-03-16"


def test_mensal_pago_avanca_o_vencimento_respeitando_o_fim_do_mes(app):
    ident = app.ok(
        "POST", "/api/dividas", {"nome": "X", "falta": 10, "mensal": 5, "vencimento": "2027-01-31"}, 201
    )["id"]
    r = app.ok(
        "POST",
        f"/api/dividas/{ident}/pagar",
        {"valor": 5, "data": "2027-01-30", "abater": False, "lancar": False},
    )
    assert r["divida"]["vencimento"] == "2027-02-28"


def test_ajustes_e_limites(app):
    config = app.ok("PUT", "/api/config", {"letra": "grande", "nome": " Bia "})
    assert config["letra"] == "grande" and config["nome"] == "Bia" and config["dia_divisao"] == 5
    app.ok("PUT", "/api/limites", {"categoria": "Beleza", "valor": 500})
    app.lancar(categoria="Beleza")
    assert app.ok("GET", "/api/painel")["categorias"] == [
        {"categoria": "Beleza", "valor": 10000, "limite": 500}
    ]
    assert app.ok("GET", "/api/economizar")["itens"][0] == {
        "categoria": "Beleza",
        "media": 0,
        "mes_atual": 10000,
        "limite": 500,
    }
    app.ok("PUT", "/api/limites", {"categoria": "Beleza", "valor": None})
    assert app.ok("GET", "/api/painel")["categorias"][0]["limite"] is None


def test_csv(app):
    app.lancar(descricao="=HYPERLINK(1)", detalhe='@soma; "aspas"', valor=123456, vencimento="2026-11-09")
    status, corpo, cab = app.pedir("GET", "/api/exportar.csv?mes=2026-11")
    assert status == 200 and corpo.startswith(b"\xef\xbb\xbf") and cab["Content-Type"].startswith("text/csv")
    assert "financas-2026-11.csv" in cab["Content-Disposition"]
    linha = corpo.decode("utf-8-sig").splitlines()[1]
    assert linha.startswith(
        'Despesa;\'=HYPERLINK(1);Contas da casa;"\'@soma; ""aspas""";11/2026;09/11/2026;1234,56;'
    )
    assert app.pedir("GET", "/api/exportar.csv?ano=2026")[1] == corpo


def banco_falso(caminho, comandos):
    caminho.unlink(missing_ok=True)
    with closing(sqlite3.connect(caminho)) as conn:
        conn.executescript(comandos)
    return caminho.read_bytes()


def test_restaurar_arquivo_invalido(app, tmp_path):
    app.lancar()
    status, copia, cab = app.pedir("GET", "/api/backup")
    assert status == 200 and copia.startswith(b"SQLite format 3") and ".db" in cab["Content-Disposition"]
    falso = tmp_path / "falso.db"
    estragado = tmp_path / "estragado.db"
    estragado.write_bytes(copia)
    with closing(sqlite3.connect(estragado)) as conn:
        conn.executescript("PRAGMA ignore_check_constraints=ON; UPDATE lancamento SET valor='muito';")
    futuro = tmp_path / "futuro.db"
    futuro.write_bytes(copia)
    with closing(sqlite3.connect(futuro)) as conn:
        conn.execute("PRAGMA user_version=99")
    ruins = [
        b"",
        b"isto nao e um banco",
        b"SQLite format 3\x00" + b"lixo" * 300,
        copia[:1500],
        banco_falso(falso, "CREATE TABLE x(a); PRAGMA user_version=1;"),
        estragado.read_bytes(),
        futuro.read_bytes(),
    ]
    for conteudo in ruins:
        status, dados, _ = app.pedir("POST", "/api/restaurar", conteudo)
        assert status == 400 and dados["erro"] == "arquivo_invalido" and dados["mensagem"], conteudo[:20]
        assert len(app.itens()) == 1
    assert not list(app.pasta.glob("restaurar-*"))


def test_restaurar_copia_valida(app, tmp_path):
    app.lancar(descricao="Antes")
    copia = app.pedir("GET", "/api/backup")[1]
    app.lancar(descricao="Depois")
    maliciosa = tmp_path / "gatilho.db"
    maliciosa.write_bytes(copia)
    with closing(sqlite3.connect(maliciosa)) as conn:
        conn.executescript("CREATE TRIGGER t AFTER INSERT ON lancamento BEGIN DELETE FROM lancamento; END;")
    assert app.ok("POST", "/api/restaurar", maliciosa.read_bytes())["ok"]
    assert [lanc["descricao"] for lanc in app.itens()] == ["Antes"]
    app.lancar(descricao="O gatilho não veio junto")
    assert len(app.itens()) == 2
    with closing(db.conectar(app.pasta / "dados.db")) as conn:
        if isinstance(conn, nuvem.Conexao):  # na nuvem a cópia de segurança fica no próprio banco
            guardada = tmp_path / "guardada.db"
            guardada.write_bytes(bytes(conn.execute("SELECT conteudo FROM copia").fetchone()[0]))
        else:
            [guardada] = (app.pasta / "backups").glob("antes-de-restaurar-*.db")
    with closing(sqlite3.connect(guardada)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM lancamento").fetchone()[0] == 2


def test_banco_inicial_nunca_sobrescreve_e_guarda_30_copias(tmp_path):
    inicial = tmp_path / "inicial.db"
    db.preparar(tmp_path / "origem")
    inicial.write_bytes((tmp_path / "origem" / "dados.db").read_bytes())
    with closing(sqlite3.connect(inicial)) as conn, conn:
        conn.execute("INSERT INTO limite VALUES('Beleza', 1)")
    pasta = tmp_path / "dados"
    caminho = db.preparar(pasta, inicial)
    with closing(sqlite3.connect(caminho)) as conn, conn:
        assert conn.execute("SELECT valor FROM limite").fetchone()[0] == 1
        conn.execute("UPDATE limite SET valor=2")
    db.preparar(pasta, inicial)
    with closing(sqlite3.connect(caminho)) as conn:
        assert conn.execute("SELECT valor FROM limite").fetchone()[0] == 2
    for dia in range(35):
        db.backup_diario(pasta, (date(2027, 1, 1) + timedelta(days=dia)).isoformat())
    copias = sorted(p.name for p in (pasta / "backups").glob("*"))
    assert len(copias) == 30 and copias[-1] == "dados-2027-02-04.db"


def test_falha_na_copia_diaria_so_vai_para_o_registro(tmp_path, caplog):
    pasta = tmp_path / "dados"
    db.preparar(pasta)
    (pasta / "backups").write_text("um arquivo onde deveria haver uma pasta")
    assert db.backup_diario(pasta, "2027-01-01") is None
    assert "cópia diária" in caplog.text


def test_falha_na_poda_nao_atrapalha(tmp_path, caplog, monkeypatch):
    pasta = tmp_path / "dados"
    db.preparar(pasta)
    for dia in range(1, 31):
        db.backup_diario(pasta, f"2027-01-{dia:02d}")

    def preso(*args, **kwargs):
        raise PermissionError("arquivo em uso")

    monkeypatch.setattr(Path, "unlink", preso)
    assert db.backup_diario(pasta, "2027-02-01").is_file()
    assert "cópia antiga" in caplog.text


def test_vigia_aguenta_uma_hora_sem_ping():
    """Impressão ou PDF demorado trava os pings da página: o programa não pode fechar no meio."""
    v = servidor.Vigia()
    assert not any(v.tique() for _ in range(3599)) and v.tique()


def test_vigia():
    v = servidor.Vigia(sem_ping=5, apos_sair=3)
    assert [v.tique() for _ in range(5)] == [False, False, False, False, True]
    v.ping()
    v.sair()
    assert [v.tique() for _ in range(2)] == [False, False]
    v.ping()
    assert not v.tique()
    v.sair()
    assert [v.tique() for _ in range(3)] == [False, False, True]


@pytest.mark.parametrize(
    "montar",
    [lambda t: t.encode(), lambda t: f"token={t}".encode(), lambda t: json.dumps({"token": t}).encode()],
)
def test_sair_aceita_token_no_corpo(app, montar):
    assert app.pedir("POST", "/api/sair", montar(app.srv.token), token=False)[0] == 200
    assert app.srv.vigia.contagem == 8
    app.ok("POST", "/api/ping")
    assert app.srv.vigia.contagem is None


def porta_livre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_programa_abre_mesmo_sem_conseguir_copiar(tmp_path):
    porta, pasta = porta_livre(), tmp_path / "dados"
    pasta.mkdir()
    (pasta / "backups").write_text("x")
    processo = subprocess.Popen(
        [sys.executable, str(RAIZ / "main.py"), "--sem-janela", "--porta", str(porta)],
        env={**os.environ, "CADERNETA_DADOS": str(pasta)},
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    try:
        assert processo.stdout.readline().strip() == f"http://127.0.0.1:{porta}/"
        assert processo.poll() is None
    finally:
        processo.kill()
        processo.wait(timeout=10)
        processo.stdout.close()


def test_programa_completo_instancia_unica_e_encerramento(tmp_path):
    porta, pasta = porta_livre(), tmp_path / "dados"
    ambiente = {**os.environ, "CADERNETA_DADOS": str(pasta)}
    comando = [sys.executable, str(RAIZ / "main.py"), "--sem-janela", "--porta", str(porta)]
    primeiro = subprocess.Popen(comando, env=ambiente, stdout=subprocess.PIPE, text=True)
    try:
        assert primeiro.stdout.readline().strip() == f"http://127.0.0.1:{porta}/"
        assert (pasta / "dados.db").is_file() and list((pasta / "backups").glob("dados-*.db"))
        segundo = subprocess.run(comando, env=ambiente, timeout=20, capture_output=True)
        assert segundo.returncode == 0 and segundo.stdout == b""
        assert primeiro.poll() is None
        conexao = http.client.HTTPConnection("127.0.0.1", porta, timeout=5)
        conexao.request("GET", "/ping")
        assert json.loads(conexao.getresponse().read()) == {"app": "caderneta"}
        conexao.close()
        # sem token não encerra; com o token no corpo, encerra uns 8 s depois
        if (RAIZ / "web" / "index.html").is_file():
            conexao = http.client.HTTPConnection("127.0.0.1", porta, timeout=5)
            conexao.request("GET", "/")
            pagina = conexao.getresponse().read().decode()
            conexao.close()
            token = pagina.split('name="token" content="')[1].split('"')[0]
            inicio = time.monotonic()
            conexao = http.client.HTTPConnection("127.0.0.1", porta, timeout=5)
            conexao.request("POST", "/api/sair", body=token.encode())
            assert conexao.getresponse().status == 200
            conexao.close()
            assert primeiro.wait(timeout=20) == 0
            assert time.monotonic() - inicio >= 6
        assert (pasta / "app.log").is_file()
    finally:
        if primeiro.poll() is None:
            primeiro.kill()
        primeiro.wait(timeout=10)
        primeiro.stdout.close()


def test_todas_as_rotas_get_com_os_dados_de_exemplo(banco_exemplo, tmp_path, web):
    pasta = tmp_path / "dados"
    db.preparar(pasta, banco_exemplo)
    srv = subir(pasta, web)
    app = Cliente(srv)
    visitadas = set()
    try:

        def buscar(caminho):
            status, dados, _ = app.pedir("GET", caminho)
            assert status == 200, (caminho, dados)
            rota = caminho.split("?")[0]
            visitadas.update(p.pattern for m, p, _ in api.ROTAS if m == "GET" and p.match(rota))
            return dados

        inicio = buscar("/api/inicio")
        assert inicio["meses"][0] == "2025-12" and inicio["meses"][-1] == "2027-02"
        for mes in inicio["meses"] + ["2027-09", "2030-01"]:
            for rota in ("lancamentos", "painel", "divisao", "programadas", "economizar"):
                buscar(f"/api/{rota}?mes={mes}")
        for rota in ("analises", "previsao", "dre", "dividas", "divisao/modelos"):
            buscar(f"/api/{rota}")

        # DRE e análises chegam ao mesmo total de saídas
        linhas = {x["id"]: x for x in buscar("/api/dre?ano=2026")["linhas"]}
        saidas = sum(linhas["total_saidas"]["valores"][:11])
        analises = buscar("/api/analises?de=2026-01&ate=2026-11&a=2026-10&b=2026-11")
        assert (
            saidas
            == sum(m["saidas"] for m in analises["meses"])
            == sum(c["total"] for c in analises["categorias"])
            > 0
        )

        # 909,95 fixos + 90 extra - 60 pagos direto - 980 já recebidos
        novembro = buscar("/api/divisao?mes=2026-11")
        assert (novembro["total"], novembro["total_abatido"], novembro["falta"]) == (99995, 6000, 0)
        assert buscar("/api/divisao?mes=2026-12")["total"] == 90995
        assert buscar("/api/dividas")["total"] == 546000
        assert len(buscar("/api/previsao?n=14")["meses"]) == 14

        assert buscar("/api/exportar.csv?ano=2026").startswith(b"\xef\xbb\xbf")
        assert buscar("/api/backup").startswith(b"SQLite format 3")
        assert visitadas == {p.pattern for m, p, _ in api.ROTAS if m == "GET"}

        # nada é duplicado ao lançar as programadas de um mês já preenchido
        assert app.ok("POST", "/api/programadas/lancar", {"mes": "2026-12"})["criados"] == []
        antes = len(app.itens())
        assert app.ok("POST", "/api/restaurar", buscar("/api/backup"))["ok"]
        assert len(app.itens()) == antes
    finally:
        srv.shutdown()
        srv.server_close()
