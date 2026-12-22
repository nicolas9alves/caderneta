import hashlib
import http.client
import json
import threading
from contextlib import closing
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer

import pytest

import migrar
from financas import acesso, db, nuvem, regras, web_nuvem

SENHA = "senha-de-teste-123"


def semear(caminho, quantos=3):
    with closing(db.conectar(caminho)) as c:
        db.criar_esquema(c)
        with c:
            for i in range(quantos):
                c.execute(
                    "INSERT INTO lancamento(id, tipo, descricao, categoria, mes, vencimento, valor) "
                    "VALUES(?, 'despesa', 'Luz 10%', 'Outros', '2026-12', '2026-12-10', ?)",
                    (7 + i, 100 + i),
                )
            c.execute("INSERT INTO divida(nome, falta) VALUES('x', 5)")
    return caminho


def test_hoje_e_do_brasil():
    assert str(regras.hoje(datetime(2026, 12, 5, 1, tzinfo=timezone.utc))) == "2026-12-04"


def test_migrar_uma_vez_sem_tocar_na_origem(tmp_path, banco_pg):
    origem = semear(tmp_path / "dados.db")
    antes = hashlib.sha256(origem.read_bytes()).hexdigest()
    with closing(nuvem.conectar(banco_pg)) as conn:
        assert migrar.migrar(origem, conn) == "migrado"
        assert migrar.migrar(semear(tmp_path / "outro.db", 9), conn) == "ja_tinha"
        with conn:
            nuvem.criar_esquema(conn)
            assert migrar.resumo(conn)["contagem"]["lancamento"] == 3
            novo = conn.execute(
                "INSERT INTO lancamento(tipo, descricao, categoria, mes, valor) "
                "VALUES('despesa','a','Outros','2026-12',1) RETURNING id"
            ).fetchone()[0]
            assert novo == 10
            saida = tmp_path / "copia.db"
            saida.write_bytes(nuvem.exportar(conn))
        with conn:
            nuvem.restaurar(conn, saida.read_bytes())
            assert migrar.resumo(conn)["contagem"]["lancamento"] == 4
    assert hashlib.sha256(origem.read_bytes()).hexdigest() == antes


def test_migrar_vazio_e_divergencia(tmp_path, banco_pg, monkeypatch):
    with closing(nuvem.conectar(banco_pg)) as conn:
        assert migrar.migrar(semear(tmp_path / "v.db", 0), conn) == "vazio"
        monkeypatch.setattr(nuvem, "carregar", lambda *a: None)
        with pytest.raises(migrar.Divergiu):
            migrar.migrar(semear(tmp_path / "d.db"), conn)


@pytest.fixture
def site(banco_pg, monkeypatch):
    monkeypatch.setenv("BANCO_URL", banco_pg)
    monkeypatch.setenv("SEGREDO", "s" * 40)
    with closing(nuvem.conectar(banco_pg)) as conn, conn:
        acesso.definir(conn, "Demo", SENHA)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), web_nuvem.PedidoNuvem)
    threading.Thread(target=srv.serve_forever, args=(0.05,), daemon=True).start()

    def pedir(metodo, caminho, corpo=None, **cabecalhos):
        c = http.client.HTTPConnection("127.0.0.1", srv.server_port, timeout=20)
        c.request(
            metodo,
            caminho,
            None if corpo is None else json.dumps(corpo),
            {k.replace("_", "-"): v for k, v in cabecalhos.items()},
        )
        r = c.getresponse()
        dados = r.read()
        c.close()
        return r.status, dados, r.headers

    yield pedir
    srv.shutdown()
    srv.server_close()


def entrar(site, senha=SENHA, usuario="demo", ip="1.1.1.1"):
    return site("POST", "/entrar", {"usuario": usuario, "senha": senha}, x_forwarded_for=ip)


def test_login_e_protecao(site):
    assert site("GET", "/api/inicio", X_Token="nuvem")[0] == 401
    assert b'id="entrar"' in site("GET", "/")[1]
    assert site("GET", "/js/ajuda.js")[0] == 401
    assert site("GET", "/../financas/db.py")[0] in (401, 404)
    ruim = entrar(site, "errada"), entrar(site, usuario="outro")
    assert ruim[0][0] == ruim[1][0] == 401 and ruim[0][1] == ruim[1][1]
    status, _, cab = entrar(site, usuario="Demo")
    assert status == 200
    cookie = cab["Set-Cookie"]
    for parte in ("HttpOnly", "Secure", "SameSite=Strict", "Max-Age=7776000"):
        assert parte in cookie
    c = cookie.split(";")[0]
    assert site("GET", "/api/inicio", Cookie=c, X_Token="nuvem")[0] == 200
    assert site("GET", "/api/inicio", Cookie=c)[0] == 401
    assert site("GET", "/api/inicio", Cookie=c + "0", X_Token="nuvem")[0] == 401
    assert b'content="nuvem"' in site("GET", "/", Cookie=c)[1]
    assert not acesso.cookie_valido(acesso.criar_cookie("s", "h", 0), "s", "h", 10**10)


def test_bloqueio_por_ip(site):
    assert [entrar(site, "x")[0] for _ in range(5)] == [401] * 5
    assert entrar(site)[0] == 429
    assert entrar(site, ip="2.2.2.2")[0] == 200


def test_erro_nao_vaza_endereco(site, monkeypatch):
    monkeypatch.setenv("BANCO_URL", "postgresql://u:segredo@127.0.0.1:1/x")
    status, dados, _ = entrar(site)
    assert status == 500 and b"segredo" not in dados


def test_baixas_simultaneas_nao_duplicam(site):
    c = entrar(site)[2]["Set-Cookie"].split(";")[0]
    h = {"Cookie": c, "X_Token": "nuvem"}
    status, dados, _ = site(
        "POST",
        "/api/lancamentos",
        {
            "tipo": "despesa",
            "descricao": "a",
            "categoria": "Outros",
            "valor": 1000,
            "vencimento": "2026-12-10",
        },
        **h,
    )
    assert status == 201, dados
    id_ = json.loads(dados)["ids"][0]
    respostas = []
    corpo = {"ids": [id_], "pago_em": "2026-12-04", "valor_pago": 400, "manter_resto": True}
    ts = [
        threading.Thread(target=lambda: respostas.append(site("POST", "/api/baixa", corpo, **h)[0]))
        for _ in range(6)
    ]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sum(s < 300 for s in respostas) == 1, respostas


def test_caminho_reescrito_pela_vercel():
    f = web_nuvem.caminho_original
    assert f("/api/index?_p=/") == "/"
    assert f("/api/index?_p=/api/divisao&mes=2026-12") == "/api/divisao?mes=2026-12"
    assert f("/api/index?_p=%2Fentrar") == "/entrar"
    assert f("/ping") == "/ping"


def test_bloqueio_vale_para_a_rede_ipv6_e_para_ataque_espalhado(site):
    assert [entrar(site, "x", ip=f"2001:db8:1:2::{i}")[0] for i in range(5)] == [401] * 5
    assert entrar(site, ip="2001:db8:1:2:ffff::9")[0] == 429
    assert entrar(site, ip="2001:db8:1:3::1")[0] == 200
    for i in range(45):
        entrar(site, "x", ip=f"10.0.{i}.1")
    assert entrar(site, ip="9.9.9.9")[0] == 429


def cookies(cab):
    return {c.split("=")[0]: c.split(";")[0] for c in cab.get_all("Set-Cookie") or []}


def test_sair_invalida_so_aquele_cookie(site):
    a, b = cookies(entrar(site)[2])["sessao"], cookies(entrar(site)[2])["sessao"]
    assert a != b
    assert site("POST", "/sair", Cookie=a)[0] == 200
    assert site("GET", "/api/inicio", Cookie=a, X_Token="nuvem")[0] == 401
    assert site("GET", "/api/inicio", Cookie=b, X_Token="nuvem")[0] == 200


def test_ataque_espalhado_nao_tranca_aparelho_conhecido(site):
    aparelho = cookies(entrar(site)[2])["aparelho"]
    assert (
        site("GET", "/api/inicio", Cookie=aparelho.replace("aparelho=", "sessao="), X_Token="nuvem")[0] == 401
    )
    for i in range(50):
        entrar(site, "x", ip=f"10.1.{i}.1")
    assert entrar(site, ip="9.9.9.9")[0] == 429
    corpo = {"usuario": "demo", "senha": SENHA}
    assert site("POST", "/entrar", corpo, x_forwarded_for="9.9.9.9", Cookie=aparelho)[0] == 200


def test_nova_senha_derruba_sessoes_e_desbloqueia(site, banco_pg, monkeypatch):
    c = cookies(entrar(site)[2])["sessao"]
    for _ in range(5):
        entrar(site, "x")
    monkeypatch.setattr("getpass.getpass", lambda _: "outra-senha-456")
    monkeypatch.setattr("sys.argv", ["migrar.py", "--nova-senha"])
    assert migrar.main() == 0
    assert site("GET", "/api/inicio", Cookie=c, X_Token="nuvem")[0] == 401
    assert entrar(site, "outra-senha-456")[0] == 200


def test_variavel_ignora_bom(monkeypatch):
    from financas import web_nuvem

    monkeypatch.setenv("BANCO_URL", "\ufeffpostgres://x\r\n")
    assert web_nuvem.variavel("BANCO_URL") == "postgres://x"
