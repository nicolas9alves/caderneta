"""Regras puras: nada de banco ou arquivo (o relógio só em hoje()). Dinheiro em centavos inteiros."""

import calendar
import unicodedata
from collections import Counter
from datetime import date, datetime, timedelta, timezone

EMPRESTIMOS = "Empréstimos e crédito"
SALDO_ANTERIOR = "Saldo anterior"
# Entra dinheiro, mas não é renda.
NAO_E_RENDA = (EMPRESTIMOS, SALDO_ANTERIOR)
CAT_DIVIDAS = "Empréstimos e dívidas"
CAT_DIVIDIDAS = "Despesas divididas"
CATEGORIAS_ENTRADA = [
    "Salário e comissão",
    CAT_DIVIDIDAS,
    "Vendas e renda extra",
    EMPRESTIMOS,
    "Família e reembolsos",
    SALDO_ANTERIOR,
    "Outros",
]
CATEGORIAS_DESPESA = [
    "Moradia",
    "Contas da casa",
    "Supermercado e feira",
    "Educação",
    "Saúde",
    "Carro e transporte",
    "Impostos e MEI",
    "Filhos",
    "Lanches e refeições fora",
    "Compras parceladas e lojas",
    "Beleza",
    "Jogos e loterias",
    "Assinaturas e lazer",
    "Viagem",
    "Outros",
    "Cartões de crédito",
    CAT_DIVIDAS,
    "Consórcio",
]
VARIAVEIS = {
    "Supermercado e feira",
    "Lanches e refeições fora",
    "Saúde",
    "Beleza",
    "Jogos e loterias",
    "Carro e transporte",
    "Outros",
}
MESES_NA_MEDIA = 11


def hoje(agora=None):
    """A data no Brasil (UTC−3, sem horário de verão): o servidor da nuvem roda em UTC."""
    return (agora or datetime.now(timezone.utc)).astimezone(timezone(timedelta(hours=-3))).date()


def normalizar(texto):
    """Sem acento, caixa ou espaço."""
    decomposto = unicodedata.normalize("NFKD", str(texto or ""))
    return "".join(c for c in decomposto if not unicodedata.combining(c) and not c.isspace()).casefold()


def somar_meses(mes, n):
    ano, m = divmod(int(mes[:4]) * 12 + int(mes[5:7]) - 1 + n, 12)
    return f"{ano:04d}-{m + 1:02d}"


def meses_entre(inicio, fim):
    return (int(fim[:4]) - int(inicio[:4])) * 12 + int(fim[5:7]) - int(inicio[5:7])


def intervalo(de, ate):
    return [somar_meses(de, i) for i in range(meses_entre(de, ate) + 1)]


def ultimo_dia(mes):
    return calendar.monthrange(int(mes[:4]), int(mes[5:7]))[1]


def data_no_mes(mes, dia):
    return f"{mes}-{min(dia, ultimo_dia(mes)):02d}"


def situacao(lanc, hoje):
    if lanc["pago_em"]:
        return "pago"
    venc = lanc["vencimento"]
    if not venc or venc > hoje or lanc["valor"] == 0:  # conta zerada não atrasa nem vence
        return "aberto"
    return "hoje" if venc == hoje else "atrasado"


def efetivo(lanc):
    if lanc["pago_em"] and lanc["valor_pago"] is not None:
        return lanc["valor_pago"]
    return lanc["valor"]


def soma(lancs, tipo=None):
    return sum(efetivo(lanc) for lanc in lancs if tipo is None or lanc["tipo"] == tipo)


def baixa(lanc, pago_em, valor_pago=None, manter_resto=False):
    """Devolve (mudanças no original, novo lançamento com o restante ou None)."""
    if valor_pago is None:
        valor_pago = lanc["valor"]
    muda = {"pago_em": pago_em, "valor_pago": valor_pago, "valor": lanc["valor"]}
    if not (manter_resto and valor_pago < lanc["valor"]):
        return muda, None
    muda["valor"] = valor_pago
    return muda, resto_de(lanc, lanc["valor"] - valor_pago)


def resto_de(lanc, valor):
    """Lançamento em aberto com o que faltou. Fica fora da série para edições em lote não o alcançarem."""
    resto = {k: v for k, v in lanc.items() if k not in ("id", "criado_em", "situacao")}
    resto.update(valor=valor, pago_em=None, valor_pago=None, serie=None, resto_de=lanc["id"])
    return resto


def estorno(lanc, restos):
    """Reabre; restos ainda em aberto voltam a somar no original. Devolve (mudanças, ids a apagar)."""
    abertos = [x for x in restos if x["resto_de"] == lanc["id"] and not x["pago_em"]]
    muda = {"pago_em": None, "valor_pago": None, "valor": lanc["valor"] + sum(x["valor"] for x in abertos)}
    return muda, [x["id"] for x in abertos]


def serie_de_datas(mes, vencimento, n):
    """n meses a partir de `mes`; o dia original é limitado ao último dia de cada mês."""
    dia = int(vencimento[8:10]) if vencimento else None
    meses = [somar_meses(mes, i) for i in range(n)]
    return [(m, data_no_mes(m, dia) if dia else None) for m in meses]


def duplicados(novo, existentes):
    chave = (novo["tipo"], novo["mes"], novo["valor"], normalizar(novo["descricao"]))
    return [x for x in existentes if (x["tipo"], x["mes"], x["valor"], normalizar(x["descricao"])) == chave]


def eh_dividida(tipo, categoria):
    """Entrada que paga a parte da outra pessoa nas despesas divididas."""
    return tipo == "entrada" and categoria == CAT_DIVIDIDAS


def _por_mes(lancs):
    meses = {}
    for lanc in lancs:
        meses.setdefault(lanc["mes"], []).append(lanc)
    return meses


def resumo_mes(lancs):
    renda = sum(
        efetivo(lanc) for lanc in lancs if lanc["tipo"] == "entrada" and lanc["categoria"] not in NAO_E_RENDA
    )
    emprestimos = sum(
        efetivo(lanc) for lanc in lancs if lanc["tipo"] == "entrada" and lanc["categoria"] == EMPRESTIMOS
    )
    return {"renda": renda, "saidas": soma(lancs, "despesa"), "emprestimos": emprestimos}


def _ordenar_categorias(presentes, configuradas):
    return [c for c in configuradas if c in presentes] + sorted(presentes - set(configuradas))


def dre(lancs, ano, categorias_entrada, categorias_despesa):
    meses = [f"{ano:04d}-{m:02d}" for m in range(1, 13)]
    do_ano = [lanc for lanc in lancs if lanc["mes"] in meses]
    com_dados = [any(lanc["mes"] == m for lanc in do_ano) for m in meses]
    qtd = sum(com_dados)
    somas = Counter()
    for lanc in do_ano:
        somas[(lanc["tipo"], lanc["categoria"], lanc["mes"])] += efetivo(lanc)

    def linha(id_, grupo, nome, categoria, valores):
        total = sum(valores)
        media = round(sum(v for v, tem in zip(valores, com_dados) if tem) / qtd) if qtd else 0
        return {
            "id": id_,
            "grupo": grupo,
            "nome": nome,
            "categoria": categoria,
            "valores": valores,
            "total": total,
            "media": media,
        }

    def por_categoria(tipo, grupo, configuradas):
        presentes = {lanc["categoria"] for lanc in do_ano if lanc["tipo"] == tipo}
        if tipo == "entrada":
            presentes -= set(NAO_E_RENDA)
        return [
            linha(f"{grupo}:{c}", grupo, c, c, [somas[(tipo, c, m)] for m in meses])
            for c in _ordenar_categorias(presentes, configuradas)
        ]

    def total(id_, nome, linhas):
        return linha(id_, "total", nome, None, [sum(x["valores"][i] for x in linhas) for i in range(12)])

    renda = por_categoria("entrada", "renda", categorias_entrada)
    saidas = por_categoria("despesa", "saida", categorias_despesa)
    t_renda = total("total_renda", "Total de renda", renda)
    t_saidas = total("total_saidas", "Total de saídas", saidas)
    resultado = linha(
        "resultado",
        "total",
        "Resultado real",
        None,
        [a - b for a, b in zip(t_renda["valores"], t_saidas["valores"])],
    )
    emprestado = linha(
        "emprestimos",
        "emprestimo",
        "Dinheiro emprestado recebido",
        EMPRESTIMOS,
        [somas[("entrada", EMPRESTIMOS, m)] for m in meses],
    )
    extras = [emprestado]
    sobra = [somas[("entrada", SALDO_ANTERIOR, m)] for m in meses]
    if any(lanc["tipo"] == "entrada" and lanc["categoria"] == SALDO_ANTERIOR for lanc in do_ano):
        extras.append(linha("saldo_anterior", "emprestimo", SALDO_ANTERIOR, SALDO_ANTERIOR, sobra))
    saldo = linha(
        "saldo_emprestimos",
        "total",
        "Saldo com empréstimos",
        None,
        [sum(x["valores"][i] for x in [resultado, *extras]) for i in range(12)],
    )
    return {
        "ano": ano,
        "meses": meses,
        "com_dados": com_dados,
        "linhas": renda + [t_renda] + saidas + [t_saidas, resultado, *extras, saldo],
    }


def meses_fechados(lancs, antes_de):
    """Últimos meses com dados anteriores a `antes_de`."""
    return sorted({lanc["mes"] for lanc in lancs if lanc["mes"] < antes_de})[-MESES_NA_MEDIA:]


def previsao(lancs, mes_atual, n):
    por_mes = _por_mes(lancs)
    fechados = meses_fechados(lancs, mes_atual)

    def variavel(mes):
        return sum(
            efetivo(lanc)
            for lanc in por_mes.get(mes, [])
            if lanc["tipo"] == "despesa" and lanc["categoria"] in VARIAVEIS
        )

    media = round(sum(map(variavel, fechados)) / len(fechados)) if fechados else 0
    saida = []
    for i in range(n):
        mes = somar_meses(mes_atual, i)
        do_mes = por_mes.get(mes, [])
        entradas, saidas = soma(do_mes, "entrada"), soma(do_mes, "despesa")
        estimado = max(0, media - variavel(mes))
        saida.append(
            {
                "mes": mes,
                "entradas": entradas,
                "saidas": saidas,
                "saldo": entradas - saidas,
                "sem_pagar": sum(
                    lanc["valor"] for lanc in do_mes if lanc["tipo"] == "despesa" and not lanc["pago_em"]
                ),
                "variavel_estimado": estimado,
                "falta_realista": max(0, saidas + estimado - entradas),
                "com_dados": bool(do_mes),
            }
        )
    return {"media_variavel": media, "meses": saida}


def curva(lancs, mes, hoje):
    """Saldo acumulado por dia de vencimento; sem data conta no último dia."""
    fim = ultimo_dia(mes)
    dias = Counter()
    for lanc in lancs:
        if lanc["mes"] == mes:
            venc = lanc["vencimento"]
            dia = int(venc[8:10]) if venc and venc[:7] == mes else fim
            dias[dia] += efetivo(lanc) if lanc["tipo"] == "entrada" else -efetivo(lanc)
    saldo, pontos = 0, []
    for dia in range(1, fim + 1):
        saldo += dias[dia]
        pontos.append({"dia": dia, "saldo": saldo, "previsto": f"{mes}-{dia:02d}" > hoje})
    return pontos


def _gastos_por_categoria(lancs):
    gastos = Counter()
    for lanc in lancs:
        if lanc["tipo"] == "despesa":
            gastos[lanc["categoria"]] += efetivo(lanc)
    return gastos


def _categorias_no_periodo(saidas, meses, qtd_meses):
    total_saidas = soma(saidas)
    por_categoria = {}
    for lanc in saidas:
        por_categoria.setdefault(lanc["categoria"], Counter())[lanc["mes"]] += efetivo(lanc)
    categorias = []
    for nome, valores in por_categoria.items():
        total = sum(valores.values())
        categorias.append(
            {
                "categoria": nome,
                "total": total,
                "media": round(total / qtd_meses),
                "pct": round(total * 100 / total_saidas, 1) if total_saidas else 0,
                "valores": [valores[m] for m in meses],
            }
        )
    return sorted(categorias, key=lambda c: (-c["total"], c["categoria"]))


def _maiores_gastos(saidas, limite=15):
    """Junta despesas de mesmo nome, ignorando acento e caixa."""
    grupos = {}
    for lanc in saidas:
        grupos.setdefault(normalizar(lanc["descricao"]), []).append(lanc)

    def mais_comum(grupo, chave):
        return Counter(lanc[chave] for lanc in grupo).most_common(1)[0][0]

    maiores = [
        {
            "descricao": mais_comum(g, "descricao"),
            "categoria": mais_comum(g, "categoria"),
            "total": soma(g),
            "vezes": len(g),
        }
        for g in grupos.values()
    ]
    return sorted((x for x in maiores if x["total"] > 0), key=lambda x: -x["total"])[:limite]


def _gastos_por_dia(saidas):
    """Somas por dia do mês e por dia da semana (segunda = 0)."""
    dias_mes, dias_semana = Counter(), [0] * 7
    for lanc in saidas:
        if lanc["vencimento"]:
            dia = date.fromisoformat(lanc["vencimento"])
            dias_mes[dia.day] += efetivo(lanc)
            dias_semana[dia.weekday()] += efetivo(lanc)
    return dias_mes, dias_semana


def _destaques(resumos, categorias, dias_mes):
    def extremo(itens, chave, funcao):
        if not itens:
            return None
        x = funcao(itens, key=lambda i: i[chave])
        return {"mes": x["mes"], "valor": x[chave]}

    positivas = [{"categoria": c["categoria"], "total": c["total"]} for c in categorias if c["total"] > 0]
    dia = max(dias_mes.items(), key=lambda i: i[1], default=None)
    return {
        "mes_mais_gastou": extremo(resumos, "saidas", max),
        "mes_menos_gastou": extremo([x for x in resumos if not x["parcial"]], "saidas", min),
        "mes_mais_entrou": extremo(resumos, "renda", max),
        "categoria_maior": positivas[0] if positivas else None,
        "categoria_menor": positivas[-1] if positivas else None,
        "dia_mais_caro": {"dia": dia[0], "valor": dia[1]} if dia else None,
    }


def _comparar(a, b, lancs_a, lancs_b):
    resumo_a, resumo_b = resumo_mes(lancs_a), resumo_mes(lancs_b)
    gastos_a, gastos_b = _gastos_por_categoria(lancs_a), _gastos_por_categoria(lancs_b)
    diferencas = []
    for categoria in set(gastos_a) | set(gastos_b):
        antes, depois = gastos_a[categoria], gastos_b[categoria]
        diferencas.append(
            {
                "categoria": categoria,
                "a": antes,
                "b": depois,
                "dif": depois - antes,
                "pct": round((depois - antes) * 100 / antes, 1) if antes else None,
            }
        )
    diferencas.sort(key=lambda x: (-abs(x["dif"]), x["categoria"]))
    return {
        "a": a,
        "b": b,
        "renda": [resumo_a["renda"], resumo_b["renda"]],
        "saidas": [resumo_a["saidas"], resumo_b["saidas"]],
        "resultado": [r["renda"] - r["saidas"] for r in (resumo_a, resumo_b)],
        "categorias": diferencas,
    }


def analises(lancs, de, ate, a, b, mes_atual):
    meses = intervalo(de, ate)
    por_mes = _por_mes(lancs)
    resumos = []
    for mes in meses:
        resumo = resumo_mes(por_mes.get(mes, []))
        resumos.append(
            {
                "mes": mes,
                **resumo,
                "resultado": resumo["renda"] - resumo["saidas"],
                "parcial": mes == mes_atual,
                "com_dados": mes in por_mes,
            }
        )
    com_dados = [x for x in resumos if x["com_dados"]]
    saidas = [lanc for mes in meses for lanc in por_mes.get(mes, []) if lanc["tipo"] == "despesa"]
    categorias = _categorias_no_periodo(saidas, meses, len(com_dados))
    dias_mes, dias_semana = _gastos_por_dia(saidas)
    return {
        "meses": resumos,
        "categorias": categorias,
        "maiores": _maiores_gastos(saidas),
        "destaques": _destaques(com_dados, categorias, dias_mes),
        "comparacao": _comparar(a, b, por_mes.get(a, []), por_mes.get(b, [])),
        "dias_semana": dias_semana,
    }


def parcela_no_mes(modelo, mes):
    """(vale neste mês?, número da parcela ou None). Serve para modelos da divisão e programadas."""
    if mes < modelo["inicio"] or (modelo["fim"] and mes > modelo["fim"]):
        return False, None
    total = modelo["parcela_total"]
    if not total:
        return True, None
    n = (modelo["parcela_inicial"] or 1) + meses_entre(modelo["inicio"], mes)
    return (True, n) if n <= total else (False, None)


def divisao_do_mes(mes, itens, modelos, pulos):
    saida = []
    for m in modelos:
        vale, n = parcela_no_mes(m, mes)
        if vale and (mes, m["id"]) not in pulos:
            saida.append(
                {
                    "id": None,
                    "modelo_id": m["id"],
                    "descricao": m["descricao"],
                    "valor": m["valor"],
                    "detalhe": m["detalhe"],
                    "tipo": "parcela" if n else "fixo",
                    "parcela": f"{n}/{m['parcela_total']}" if n else None,
                }
            )
    avulsos = sorted(
        (i for i in itens if i["mes"] == mes),
        key=lambda i: (("mes", "extra", "abatimento").index(i["tipo"]), i["id"]),
    )
    saida += [
        {
            "id": i["id"],
            "modelo_id": None,
            "descricao": i["descricao"],
            "valor": i["valor"],
            "detalhe": i["detalhe"],
            "tipo": i["tipo"],
            "parcela": None,
        }
        for i in avulsos
    ]
    extra = sum(x["valor"] for x in saida if x["tipo"] == "extra")
    abatido = sum(x["valor"] for x in saida if x["tipo"] == "abatimento")
    total = sum(x["valor"] for x in saida) - abatido  # bruto: fixas + extras
    return {
        "itens": saida,
        "total_fixo": total - extra,
        "total_extra": extra,
        "total": total,
        "total_abatido": abatido,
    }


def plano_recebimento(abertos, valor, total_cobranca, recebido_antes, abatido=0):
    """O que fazer ao receber a parte da outra pessoa sem nunca deixar duas entradas previstas.

    alvo: entrada aberta a baixar (None = criar já recebida); valor_alvo: valor que ela passa a ter;
    resto: valor da nova entrada em aberto (0 = nenhuma).
    """
    if not abertos:
        return {"alvo": None, "valor_alvo": valor, "resto": 0}
    alvo = abertos[0]
    if total_cobranca > 0:
        resto = max(0, total_cobranca - abatido - recebido_antes - valor)
    else:
        resto = max(0, alvo["valor"] - valor)
    if len(abertos) > 1:
        resto = 0
    return {"alvo": alvo, "valor_alvo": valor if resto else alvo["valor"], "resto": resto}


def casar_programadas(programadas, lancs, mes):
    """Marca cada programada como lançada ou não, casando por contagem (tipo + descrição)."""
    disponiveis = Counter(
        (lanc["tipo"], normalizar(lanc["descricao"]))
        for lanc in lancs
        if lanc["mes"] == mes and not lanc["resto_de"]
    )
    saida = []
    for p in sorted(programadas, key=lambda p: p["id"]):
        vale, n = parcela_no_mes(p, mes)
        vale = vale and bool(p["ativa"])
        chave = (p["tipo"], normalizar(p["descricao"]))
        lancada = vale and disponiveis[chave] > 0
        if lancada:
            disponiveis[chave] -= 1
        saida.append(
            {
                **p,
                "aplicavel": vale,
                "lancada": lancada,
                "parcela": f"{n}/{p['parcela_total']}" if vale and n else None,
                "parcela_n": n if vale else None,
            }
        )
    return saida


def texto_csv(texto):
    """Impede que a planilha interprete o texto como fórmula."""
    texto = str(texto or "")
    perigoso = texto[:1] in ("\t", "\r", "\n") or texto.lstrip()[:1] in ("=", "+", "-", "@")
    return "'" + texto if perigoso else texto


def dias_depois(data, n):
    return (date.fromisoformat(data) + timedelta(days=n)).isoformat()
