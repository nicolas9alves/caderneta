"""Contas que se repetem e viram lançamentos a cada mês."""

from .. import regras
from .base import rota
from .campos import (
    NOMES,
    PERIODO,
    campo,
    conferir_periodo,
    invalido,
    presentes,
    v_bool,
    v_centavos,
    v_ids,
    v_inteiro,
    v_mes,
    v_texto,
    v_tipo,
)


def programadas_do_mes(c, mes):
    return regras.casar_programadas(c.todos("SELECT * FROM programada"), c.lancamentos("mes=?", (mes,)), mes)


@rota("GET", "/api/programadas")
def listar_programadas(c):
    mes = campo(c.query, "mes", v_mes, c.mes_atual)
    casadas = programadas_do_mes(c, mes)
    despesas = [p for p in casadas if p["aplicavel"] and p["tipo"] == "despesa"]
    itens = [{k: v for k, v in p.items() if k != "parcela_n"} for p in casadas]
    itens.sort(key=lambda p: (p["dia"] or 99, regras.normalizar(p["descricao"]), p["id"]))
    return {
        "itens": itens,
        "total": sum(p["valor"] for p in despesas),
        "falta_lancar": sum(p["valor"] for p in despesas if not p["lancada"]),
    }


def campos_programada(c, atual=None):
    d = c.corpo
    base = (
        dict(atual)
        if atual
        else {
            "detalhe": "",
            "dia": None,
            "fim": None,
            "parcela_inicial": None,
            "parcela_total": None,
            "ativa": 1,
        }
    )
    base.update(
        presentes(
            d,
            {
                "tipo": (v_tipo, False),
                "descricao": (v_texto(), False),
                "detalhe": (v_texto(500, vazio=True), True),
                "valor": (v_centavos(), False),
                "dia": (v_inteiro(1, 31), True),
                "ativa": (v_bool, False),
                **PERIODO,
            },
        )
    )
    if not atual:
        for nome in ("tipo", "descricao", "valor", "inicio"):
            if nome not in base:
                raise invalido(f"Preencha o campo {NOMES[nome]}.")
    if "categoria" in d or not atual or base["tipo"] != atual["tipo"]:
        mesmo_tipo = atual and base["tipo"] == atual["tipo"]
        dados = d if "categoria" in d else base
        base["categoria"] = c.categoria(dados, base["tipo"], atual["categoria"] if mesmo_tipo else None)
    base["detalhe"] = base["detalhe"] or ""
    base["ativa"] = int(base["ativa"])
    base.pop("id", None)
    return conferir_periodo(base)


@rota("POST", "/api/programadas")
def criar_programada(c):
    return 201, {"id": c.inserir("programada", campos_programada(c))}


@rota("PUT", "/api/programadas/{id}")
def editar_programada(c):
    atual = c.um("programada", c.ids[0])
    c.atualizar("programada", atual["id"], campos_programada(c, atual))
    return c.um("programada", atual["id"])


@rota("DELETE", "/api/programadas/{id}")
def excluir_programada(c):
    c.um("programada", c.ids[0])
    c.apagar("programada", c.ids[0])
    return {"ok": True}


@rota("POST", "/api/programadas/lancar")
def lancar_programadas(c):
    mes = campo(c.corpo, "mes", v_mes)
    ids = campo(c.corpo, "ids", v_ids, None) if c.corpo.get("ids") != [] else []
    criados = []
    for p in programadas_do_mes(c, mes):
        if not p["aplicavel"] or p["lancada"] or (ids is not None and p["id"] not in ids):
            continue
        criados.append(
            c.inserir(
                "lancamento",
                {
                    "tipo": p["tipo"],
                    "descricao": p["descricao"],
                    "categoria": p["categoria"],
                    "detalhe": p["detalhe"],
                    "mes": mes,
                    "vencimento": regras.data_no_mes(mes, p["dia"]) if p["dia"] else None,
                    "valor": p["valor"],
                    "parcela_n": p["parcela_n"],
                    "parcela_total": p["parcela_total"] if p["parcela_n"] else None,
                    "dividida": int(regras.eh_dividida(p["tipo"], p["categoria"])),
                },
            )
        )
    return {"criados": criados}
