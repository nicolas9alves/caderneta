"""Painel, DRE, previsão, análises e limites por categoria."""

from .. import regras
from .base import rota
from .campos import campo, invalido, v_centavos, v_inteiro, v_mes, v_texto
from .dividas import total_dividas
from .divisao import dados_divisao


@rota("GET", "/api/painel")
def painel(c):
    mes = campo(c.query, "mes", v_mes, c.mes_atual)
    todos = c.lancamentos()
    por_mes = {}
    for lanc in todos:
        por_mes.setdefault(lanc["mes"], []).append(lanc)
    do_mes = por_mes.get(mes, [])
    entradas, despesas = regras.soma(do_mes, "entrada"), regras.soma(do_mes, "despesa")
    pagos = [lanc for lanc in do_mes if lanc["pago_em"]]
    recebido, pago = regras.soma(pagos, "entrada"), regras.soma(pagos, "despesa")
    abertas = [lanc for lanc in todos if lanc["tipo"] == "despesa" and not lanc["pago_em"]]
    atrasadas = [lanc for lanc in abertas if regras.situacao(lanc, c.hoje) == "atrasado"]
    limite_data = regras.dias_depois(c.hoje, 7)
    proximos = [
        lanc for lanc in abertas if lanc["valor"] and lanc["vencimento"] and lanc["vencimento"] <= limite_data
    ]

    limites = {r["categoria"]: r["valor"] for r in c.todos("SELECT * FROM limite")}
    categorias = {}
    for lanc in do_mes:
        if lanc["tipo"] == "despesa":
            categorias[lanc["categoria"]] = categorias.get(lanc["categoria"], 0) + regras.efetivo(lanc)

    anterior = regras.somar_meses(mes, -1)
    antes = por_mes.get(anterior, [])
    antes_e, antes_d = regras.soma(antes, "entrada"), regras.soma(antes, "despesa")
    historico = [
        {"mes": m, **regras.resumo_mes(por_mes.get(m, []))}
        for m in regras.intervalo(regras.somar_meses(mes, -11), mes)
    ]
    resumo = regras.resumo_mes(do_mes)
    divisao = dados_divisao(c, mes)
    return {
        "mes": mes,
        "entradas": entradas,
        "despesas": despesas,
        "saldo_previsto": entradas - despesas,
        "recebido": recebido,
        "pago": pago,
        "saldo_realizado": recebido - pago,
        "a_receber": entradas - recebido,
        "a_pagar": despesas - pago,
        "atrasado": {"qtd": len(atrasadas), "valor": regras.soma(atrasadas)},
        "proximos": c.lista_para_tela(proximos)[:20],
        "curva": regras.curva(do_mes, mes, c.hoje),
        "categorias": [
            {"categoria": k, "valor": v, "limite": limites.get(k)}
            for k, v in sorted(categorias.items(), key=lambda i: (-i[1], i[0]))
        ],
        "anterior": {"mes": anterior, "entradas": antes_e, "despesas": antes_d, "saldo": antes_e - antes_d},
        "historico": historico,
        "renda": resumo["renda"],
        "emprestimos": resumo["emprestimos"],
        "saldo_anterior": regras.soma(
            [lanc for lanc in do_mes if lanc["categoria"] == regras.SALDO_ANTERIOR], "entrada"
        ),
        "resultado_real": resumo["renda"] - resumo["saidas"],
        "dividas_total": total_dividas(c),
        "divisao": {k: divisao[k] for k in ("total", "total_abatido", "recebido", "falta", "vencimento")},
    }


@rota("GET", "/api/dre")
def dre(c):
    ano = campo(c.query, "ano", v_inteiro(2000, 2099), int(c.hoje[:4]))
    config = c.config()
    return regras.dre(c.lancamentos(), ano, config["categorias_entrada"], config["categorias_despesa"])


@rota("GET", "/api/previsao")
def previsao(c):
    n = campo(c.query, "n", v_inteiro(1, 60), 14)
    return regras.previsao(c.lancamentos(), c.mes_atual, n)


@rota("GET", "/api/analises")
def analises(c):
    q = c.query
    ate = campo(q, "ate", v_mes, c.mes_atual)
    de = campo(q, "de", v_mes, ate[:4] + "-01")
    if not 0 <= regras.meses_entre(de, ate) < 240:
        raise invalido("Escolha um período em que o começo venha antes do fim.")
    b = campo(q, "b", v_mes, c.mes_atual)
    a = campo(q, "a", v_mes, regras.somar_meses(c.mes_atual, -1))
    return regras.analises(c.lancamentos(), de, ate, a, b, c.mes_atual)


@rota("GET", "/api/economizar")
def economizar(c):
    mes = campo(c.query, "mes", v_mes, c.mes_atual)
    despesas = c.lancamentos("tipo='despesa'")
    fechados = regras.meses_fechados(c.lancamentos(), min(mes, c.mes_atual))
    limites = {r["categoria"]: r["valor"] for r in c.todos("SELECT * FROM limite")}
    medias, atual = {}, {}
    for lanc in despesas:
        if lanc["mes"] in fechados:
            medias[lanc["categoria"]] = medias.get(lanc["categoria"], 0) + regras.efetivo(lanc)
        if lanc["mes"] == mes:
            atual[lanc["categoria"]] = atual.get(lanc["categoria"], 0) + regras.efetivo(lanc)
    itens = [
        {
            "categoria": k,
            "media": round(medias.get(k, 0) / len(fechados)) if fechados else 0,
            "mes_atual": atual.get(k, 0),
            "limite": limites.get(k),
        }
        for k in set(medias) | set(atual) | set(limites)
    ]
    return {"itens": sorted(itens, key=lambda i: (-i["media"], -i["mes_atual"], i["categoria"]))}


@rota("PUT", "/api/limites")
def definir_limite(c):
    categoria = campo(c.corpo, "categoria", v_texto(60))
    if "valor" not in c.corpo:
        raise invalido("Preencha o campo Valor.")
    valor = campo(c.corpo, "valor", v_centavos(), nulo=True)
    if not valor:
        c.conn.execute("DELETE FROM limite WHERE categoria=?", (categoria,))
    else:
        if categoria not in c.config()["categorias_despesa"]:
            raise invalido("Escolha uma categoria da lista.")
        c.conn.execute(
            "INSERT INTO limite(categoria, valor) VALUES(?, ?) "
            "ON CONFLICT(categoria) DO UPDATE SET valor=excluded.valor",
            (categoria, valor),
        )
    return {"ok": True}
