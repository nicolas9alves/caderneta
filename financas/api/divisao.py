"""Despesas divididas com outra pessoa: itens do mês, itens fixos e recebimentos."""

from .. import regras
from .base import rota
from .campos import (
    PERIODO,
    Erro,
    campo,
    conferir_periodo,
    invalido,
    presentes,
    v_bool,
    v_centavos,
    v_data,
    v_id,
    v_mes,
    v_texto,
    v_um_de,
)


def dados_divisao(c, mes):
    config = c.config()
    pulos = {(r["mes"], r["modelo_id"]) for r in c.todos("SELECT * FROM divisao_pulo WHERE mes=?", (mes,))}
    base = regras.divisao_do_mes(
        mes,
        c.todos("SELECT * FROM divisao_item WHERE mes=?", (mes,)),
        c.todos("SELECT * FROM divisao_modelo ORDER BY id"),
        pulos,
    )
    recebimentos = c.lancamentos("dividida=1 AND tipo='entrada' AND mes=?", (mes,))
    recebido = regras.soma([lanc for lanc in recebimentos if lanc["pago_em"]])
    return {
        "mes": mes,
        **base,
        "recebimentos": c.lista_para_tela(recebimentos),
        "recebido": recebido,
        "falta": max(0, base["total"] - base["total_abatido"] - recebido),
        "vencimento": regras.data_no_mes(mes, config["dia_divisao"]),
        "pix": config["pix"],
        "nome": config["nome"],
    }


@rota("GET", "/api/divisao")
def divisao(c):
    return dados_divisao(c, campo(c.query, "mes", v_mes, c.mes_atual))


TIPOS_ITEM = ("mes", "extra", "abatimento")


def conferir_item_divisao(item):
    if item["tipo"] == "abatimento" and item["valor"] <= 0:
        raise invalido("O valor pago direto precisa ser maior que zero.")
    return item


@rota("POST", "/api/divisao/itens")
def criar_item_divisao(c):
    d = c.corpo
    novo = {
        "mes": campo(d, "mes", v_mes),
        "descricao": campo(d, "descricao", v_texto()),
        "valor": campo(d, "valor", v_centavos()),
        "detalhe": campo(d, "detalhe", v_texto(500, vazio=True), ""),
        "tipo": campo(d, "tipo", v_um_de(*TIPOS_ITEM)),
    }
    return 201, {"id": c.inserir("divisao_item", conferir_item_divisao(novo))}


@rota("PUT", "/api/divisao/itens/{id}")
def editar_item_divisao(c):
    atual = c.um("divisao_item", c.ids[0])
    muda = presentes(
        c.corpo,
        {
            "mes": (v_mes, False),
            "descricao": (v_texto(), False),
            "valor": (v_centavos(), False),
            "detalhe": (v_texto(500, vazio=True), False),
            "tipo": (v_um_de(*TIPOS_ITEM), False),
        },
    )
    conferir_item_divisao({**atual, **muda})
    c.atualizar("divisao_item", c.ids[0], muda)
    return c.um("divisao_item", c.ids[0])


@rota("DELETE", "/api/divisao/itens/{id}")
def excluir_item_divisao(c):
    c.um("divisao_item", c.ids[0])
    c.apagar("divisao_item", c.ids[0])
    return {"ok": True}


@rota("GET", "/api/divisao/modelos")
def listar_modelos(c):
    return {"itens": c.todos("SELECT * FROM divisao_modelo ORDER BY lower(descricao), inicio, id")}


@rota("POST", "/api/divisao/modelos")
def criar_modelo(c):
    d = c.corpo
    novo = {
        "descricao": campo(d, "descricao", v_texto()),
        "valor": campo(d, "valor", v_centavos()),
        "detalhe": campo(d, "detalhe", v_texto(500, vazio=True), ""),
        "inicio": campo(d, "inicio", v_mes),
    }
    for nome in ("fim", "parcela_inicial", "parcela_total"):
        novo[nome] = campo(d, nome, PERIODO[nome][0], None)
    return 201, {"id": c.inserir("divisao_modelo", conferir_periodo(novo))}


@rota("PUT", "/api/divisao/modelos/{id}")
def editar_modelo(c):
    atual = c.um("divisao_modelo", c.ids[0])
    a_partir = campo(c.corpo, "a_partir", v_mes)
    muda = presentes(
        c.corpo,
        {
            "descricao": (v_texto(), False),
            "valor": (v_centavos(), False),
            "detalhe": (v_texto(500, vazio=True), False),
        },
    )
    if atual["fim"] and a_partir > atual["fim"]:
        raise invalido("Esse item fixo já terminou antes desse mês.")
    if a_partir <= atual["inicio"]:
        c.atualizar("divisao_modelo", atual["id"], muda)
        return c.um("divisao_modelo", atual["id"])
    novo = {**atual, **muda, "inicio": a_partir}
    del novo["id"]
    if atual["parcela_total"]:
        vale, n = regras.parcela_no_mes(atual, a_partir)
        if not vale:
            raise invalido("As parcelas desse item já terminaram antes desse mês.")
        novo["parcela_inicial"] = n
    novo_id = c.inserir("divisao_modelo", novo)
    c.atualizar("divisao_modelo", atual["id"], {"fim": regras.somar_meses(a_partir, -1)})
    c.conn.execute(
        "UPDATE divisao_pulo SET modelo_id=? WHERE modelo_id=? AND mes>=?", (novo_id, atual["id"], a_partir)
    )
    return c.um("divisao_modelo", novo_id)


@rota("DELETE", "/api/divisao/modelos/{id}")
def encerrar_modelo(c):
    atual = c.um("divisao_modelo", c.ids[0])
    a_partir = campo(c.query, "a_partir", v_mes)
    if a_partir <= atual["inicio"]:
        c.conn.execute("DELETE FROM divisao_pulo WHERE modelo_id=?", (atual["id"],))
        c.apagar("divisao_modelo", atual["id"])
    else:
        fim = regras.somar_meses(a_partir, -1)
        c.atualizar("divisao_modelo", atual["id"], {"fim": min(fim, atual["fim"] or fim)})
    return {"ok": True}


@rota("POST", "/api/divisao/pular")
def pular_modelo(c):
    mes = campo(c.corpo, "mes", v_mes)
    modelo = c.um("divisao_modelo", campo(c.corpo, "modelo_id", v_id))
    c.conn.execute(
        "INSERT INTO divisao_pulo(mes, modelo_id) VALUES(?, ?) ON CONFLICT DO NOTHING", (mes, modelo["id"])
    )
    return {"ok": True}


@rota("POST", "/api/divisao/receber")
def receber_divisao(c):
    mes = campo(c.corpo, "mes", v_mes)
    valor = campo(c.corpo, "valor", v_centavos(1))
    data = campo(c.corpo, "data", v_data)
    antes = dados_divisao(c, mes)
    entradas = c.lancamentos("dividida=1 AND tipo='entrada' AND mes=?", (mes,))
    iguais = [lanc for lanc in entradas if lanc["pago_em"] == data and lanc["valor_pago"] == valor]
    if iguais and not campo(c.corpo, "forcar", v_bool, False):
        raise Erro(
            409,
            "duplicado",
            "Esse recebimento já foi registrado com o mesmo valor e dia. Quer registrar mesmo assim?",
            parecidos=c.lista_para_tela(iguais),
        )
    abertas = sorted(
        (lanc for lanc in entradas if not lanc["pago_em"]),
        key=lambda lanc: (lanc["vencimento"] or mes + "-99", lanc["id"]),
    )
    plano = regras.plano_recebimento(
        abertas, valor, antes["total"], antes["recebido"], antes["total_abatido"]
    )
    alvo = plano["alvo"]
    if alvo is None:
        c.inserir(
            "lancamento",
            {
                "tipo": "entrada",
                "descricao": "DESPESAS DIVIDIDAS",
                "categoria": regras.CAT_DIVIDIDAS,
                "mes": mes,
                "vencimento": antes["vencimento"],
                "valor": valor,
                "pago_em": data,
                "valor_pago": valor,
                "dividida": 1,
            },
        )
    else:
        c.atualizar(
            "lancamento", alvo["id"], {"pago_em": data, "valor_pago": valor, "valor": plano["valor_alvo"]}
        )
        if plano["resto"]:
            c.inserir("lancamento", regras.resto_de(alvo, plano["resto"]))
    return dados_divisao(c, mes)
