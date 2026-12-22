"""Dívidas e seus pagamentos."""

from .. import regras
from .base import rota
from .campos import Erro, campo, presentes, v_bool, v_centavos, v_data, v_texto


def total_dividas(c):
    return c.conn.execute("SELECT COALESCE(SUM(falta), 0) FROM divida WHERE ativa=1").fetchone()[0]


@rota("GET", "/api/dividas")
def listar_dividas(c):
    itens = c.todos("SELECT * FROM divida ORDER BY ativa DESC, falta DESC, lower(nome)")
    return {"itens": itens, "total": total_dividas(c)}


DIVIDA = {
    "nome": (v_texto(), False),
    "falta": (v_centavos(), False),
    "original": (v_centavos(), True),
    "mensal": (v_centavos(), True),
    "vencimento": (v_data, True),
    "observacao": (v_texto(500, vazio=True), True),
    "ativa": (v_bool, False),
}


def campos_divida(c):
    dados = presentes(c.corpo, DIVIDA)
    if "observacao" in dados:
        dados["observacao"] = dados["observacao"] or ""
    if "ativa" in dados:
        dados["ativa"] = int(dados["ativa"])
    return dados


@rota("POST", "/api/dividas")
def criar_divida(c):
    for nome in ("nome", "falta"):
        campo(c.corpo, nome, DIVIDA[nome][0])
    return 201, {"id": c.inserir("divida", campos_divida(c))}


@rota("PUT", "/api/dividas/{id}")
def editar_divida(c):
    c.um("divida", c.ids[0])
    c.atualizar("divida", c.ids[0], campos_divida(c))
    return c.um("divida", c.ids[0])


@rota("DELETE", "/api/dividas/{id}")
def excluir_divida(c):
    c.um("divida", c.ids[0])
    c.apagar("divida", c.ids[0])
    return {"ok": True}


@rota("POST", "/api/dividas/{id}/pagar")
def pagar_divida(c):
    divida = c.um("divida", c.ids[0])
    valor = campo(c.corpo, "valor", v_centavos(1))
    data = campo(c.corpo, "data", v_data)
    abater = campo(c.corpo, "abater", v_bool)
    lancar = campo(c.corpo, "lancar", v_bool)
    lancamento = None
    if lancar:
        nome = regras.normalizar(divida["nome"])
        iguais = [
            lanc for lanc in c.lancamentos("tipo='despesa'") if regras.normalizar(lanc["descricao"]) == nome
        ]
        pagas = [lanc for lanc in iguais if lanc["pago_em"] == data and lanc["valor_pago"] == valor]
        if pagas and not campo(c.corpo, "forcar", v_bool, False):
            raise Erro(
                409,
                "duplicado",
                "Esse pagamento já foi lançado com o mesmo valor e dia. Quer lançar mesmo assim?",
                parecidos=c.lista_para_tela(pagas),
            )
        ate = regras.somar_meses(data[:7], 1)
        abertas = [
            lanc for lanc in iguais if not lanc["pago_em"] and lanc["valor"] == valor and lanc["mes"] <= ate
        ]
        if abertas:
            id_ = min(abertas, key=lambda lanc: (lanc["vencimento"] or lanc["mes"] + "-99", lanc["id"]))["id"]
            c.atualizar("lancamento", id_, {"pago_em": data, "valor_pago": valor})
        else:
            id_ = c.inserir(
                "lancamento",
                {
                    "tipo": "despesa",
                    "descricao": divida["nome"],
                    "categoria": regras.CAT_DIVIDAS,
                    "mes": data[:7],
                    "vencimento": data,
                    "valor": valor,
                    "pago_em": data,
                    "valor_pago": valor,
                },
            )
        lancamento = c.para_tela(c.um("lancamento", id_))
    muda = {}
    if abater:
        muda["falta"] = max(0, divida["falta"] - valor)
    venc = divida["vencimento"]
    if venc and valor == divida["mensal"]:  # pagou o mês: o próximo vencimento anda um mês
        muda["vencimento"] = regras.data_no_mes(regras.somar_meses(venc[:7], 1), int(venc[8:]))
    c.atualizar("divida", divida["id"], muda)
    return {"divida": c.um("divida", divida["id"]), "lancamento": lancamento}
