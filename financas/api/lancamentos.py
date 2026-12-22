"""Lançamentos: busca, criação, edição, baixa e estorno."""

import uuid

from .. import regras
from .base import rota
from .campos import (
    MAIOR_VALOR,
    Erro,
    campo,
    invalido,
    presentes,
    v_bool,
    v_centavos,
    v_data,
    v_id,
    v_ids,
    v_inteiro,
    v_mes,
    v_texto,
    v_tipo,
    v_um_de,
)


@rota("GET", "/api/inicio")
def inicio(c):
    meses = [r["mes"] for r in c.todos("SELECT DISTINCT mes FROM lancamento ORDER BY mes")]
    return {"hoje": c.hoje, "config": c.config(), "meses": meses}


def filtrar(c):
    q = c.query
    onde, params = ["1=1"], []
    for nome, sql, validar in (
        ("mes", "mes=?", v_mes),
        ("de", "vencimento>=?", v_data),
        ("ate", "vencimento<=?", v_data),
        ("tipo", "tipo=?", v_tipo),
        ("categoria", "categoria=?", v_texto(60)),
    ):
        valor = campo(q, nome, validar, None)
        if valor is not None:
            onde.append(sql)
            params.append(valor)
    itens = c.lancamentos(" AND ".join(onde), params)
    estado = campo(q, "situacao", v_um_de("pago", "aberto", "atrasado"), None)
    if estado:
        aceitas = {"aberto", "hoje", "atrasado"} if estado == "aberto" else {estado}
        itens = [lanc for lanc in itens if regras.situacao(lanc, c.hoje) in aceitas]
    busca = regras.normalizar(campo(q, "q", v_texto(100, vazio=True), ""))
    if busca:
        itens = [
            lanc
            for lanc in itens
            if any(busca in regras.normalizar(lanc[k]) for k in ("descricao", "detalhe", "categoria"))
        ]
    return itens


@rota("GET", "/api/lancamentos")
def listar(c):
    itens = filtrar(c)
    entradas = [lanc for lanc in itens if lanc["tipo"] == "entrada"]
    despesas = [lanc for lanc in itens if lanc["tipo"] == "despesa"]
    totais = {
        "entradas": regras.soma(entradas),
        "despesas": regras.soma(despesas),
        "recebido": regras.soma([lanc for lanc in entradas if lanc["pago_em"]]),
        "pago": regras.soma([lanc for lanc in despesas if lanc["pago_em"]]),
        "a_receber": regras.soma([lanc for lanc in entradas if not lanc["pago_em"]]),
        "a_pagar": regras.soma([lanc for lanc in despesas if not lanc["pago_em"]]),
        "atrasado": regras.soma([lanc for lanc in despesas if regras.situacao(lanc, c.hoje) == "atrasado"]),
    }
    return {"itens": c.lista_para_tela(itens), "totais": totais}


def recusar_duplicado(c, novos):
    parecidos = []
    for novo in novos:
        parecidos += regras.duplicados(
            novo, c.lancamentos("tipo=? AND mes=? AND valor=?", (novo["tipo"], novo["mes"], novo["valor"]))
        )
    if parecidos:
        raise Erro(
            409,
            "duplicado",
            "Já existe um lançamento igual neste mês. Quer lançar mesmo assim?",
            parecidos=c.lista_para_tela(parecidos),
        )


@rota("POST", "/api/lancamentos")
def criar(c):
    d = c.corpo
    tipo = campo(d, "tipo", v_tipo)
    descricao = campo(d, "descricao", v_texto())
    categoria = c.categoria(d, tipo)
    vencimento = campo(d, "vencimento", v_data, None)
    mes = vencimento[:7] if vencimento else campo(d, "mes", v_mes)
    valor = campo(d, "valor", v_centavos())
    pago_em = campo(d, "pago_em", v_data, None)
    valor_pago = campo(d, "valor_pago", v_centavos(), None)
    if valor_pago is not None and not pago_em:
        raise invalido("Informe o dia do pagamento.")
    parcelas = campo(d, "parcelas", v_inteiro(2, 60), None)
    repetir = campo(d, "repetir", v_inteiro(1, 60), None)
    if parcelas and repetir:
        raise invalido("Escolha parcelar ou repetir, não os dois.")
    quantos = parcelas or 1 + (repetir or 0)
    base = {
        "tipo": tipo,
        "descricao": descricao,
        "categoria": categoria,
        "detalhe": campo(d, "detalhe", v_texto(500, vazio=True), ""),
        "valor": valor,
        "serie": uuid.uuid4().hex if quantos > 1 else None,
        "dividida": int(regras.eh_dividida(tipo, categoria)),
    }
    novos = []
    for i, (m, venc) in enumerate(regras.serie_de_datas(mes, vencimento, quantos)):
        novos.append(
            {
                **base,
                "mes": m,
                "vencimento": venc,
                "parcela_n": i + 1 if parcelas else None,
                "parcela_total": parcelas,
                "pago_em": pago_em if i == 0 else None,
                "valor_pago": (valor if valor_pago is None else valor_pago) if pago_em and i == 0 else None,
            }
        )
    if not campo(d, "forcar", v_bool, False):
        recusar_duplicado(c, novos)
    return 201, {"ids": [c.inserir("lancamento", n) for n in novos]}


def ler_mudancas(c, atual):
    d = c.corpo
    muda = presentes(
        d,
        {
            "tipo": (v_tipo, False),
            "descricao": (v_texto(), False),
            "detalhe": (v_texto(500, vazio=True), True),
            "mes": (v_mes, False),
            "vencimento": (v_data, True),
            "pago_em": (v_data, True),
        },
    )
    if "detalhe" in muda:
        muda["detalhe"] = muda["detalhe"] or ""
    tipo = muda.get("tipo", atual["tipo"])
    if "categoria" in d or tipo != atual["tipo"]:
        dados = d if "categoria" in d else atual
        muda["categoria"] = c.categoria(dados, tipo, atual["categoria"] if tipo == atual["tipo"] else None)
    # O valor atual é aceito mesmo se for negativo: uma cópia restaurada pode trazer um assim.
    for nome in ("valor", "valor_pago"):
        if d.get(nome) is not None:
            igual = type(d[nome]) is int and d[nome] == atual[nome]
            muda[nome] = d[nome] if igual else campo(d, nome, v_centavos())
    return muda


def acertar_datas(muda, atual):
    """Mantém mês e vencimento coerentes quando só um deles muda."""
    if muda.get("vencimento"):
        muda["mes"] = muda["vencimento"][:7]
    elif "vencimento" not in muda and atual["vencimento"] and muda.get("mes", atual["mes"]) != atual["mes"]:
        muda["vencimento"] = regras.data_no_mes(muda["mes"], int(atual["vencimento"][8:10]))


def acertar_pagamento(muda, atual):
    if not muda.get("pago_em", atual["pago_em"]):
        if muda.get("valor_pago") is not None and "pago_em" not in muda:
            raise invalido("Informe o dia do pagamento.")
        muda["valor_pago"] = None
    elif "valor_pago" not in muda:
        if not atual["pago_em"]:
            muda["valor_pago"] = muda.get("valor", atual["valor"])
        elif atual["valor_pago"] is None:
            muda["valor_pago"] = atual["valor"]  # corrigir o previsto nunca muda o que foi pago


def recusar_se_tem_resto(c, muda, atual):
    mudou_valor = any(muda.get(k, atual[k]) != atual[k] for k in ("valor", "valor_pago"))
    if atual["pago_em"] and mudou_valor and c.lancamentos("resto_de=? AND pago_em IS NULL", (atual["id"],)):
        raise Erro(
            409,
            "tem_resto",
            "Essa conta tem um restante em aberto. Para mudar o valor ou o valor pago, "
            "estorne a baixa e dê baixa de novo.",
        )


def repassar_para_serie(c, atual, novo):
    repassar = {k: novo[k] for k in ("descricao", "categoria", "detalhe", "valor") if novo[k] != atual[k]}
    if "categoria" in repassar or "descricao" in repassar:
        repassar["dividida"] = novo["dividida"]
    dia = novo["vencimento"] and int(novo["vencimento"][8:10])
    mudou_dia = dia and (not atual["vencimento"] or dia != int(atual["vencimento"][8:10]))
    for seguinte in proximos_da_serie(c, atual):
        extra = {"vencimento": regras.data_no_mes(seguinte["mes"], dia)} if mudou_dia else {}
        c.atualizar("lancamento", seguinte["id"], {**repassar, **extra})


@rota("PUT", "/api/lancamentos/{id}")
def editar(c):
    atual = c.um("lancamento", c.ids[0])
    escopo = campo(c.corpo, "escopo", v_um_de("este", "proximos"), "este")
    muda = ler_mudancas(c, atual)
    acertar_datas(muda, atual)
    acertar_pagamento(muda, atual)
    recusar_se_tem_resto(c, muda, atual)

    novo = {**atual, **muda}
    if any(novo[k] != atual[k] for k in ("tipo", "descricao", "categoria")):
        novo["dividida"] = muda["dividida"] = int(regras.eh_dividida(novo["tipo"], novo["categoria"]))
    c.atualizar("lancamento", atual["id"], muda)
    if escopo == "proximos" and atual["serie"]:
        repassar_para_serie(c, atual, novo)
    return c.para_tela(c.um("lancamento", atual["id"]))


def proximos_da_serie(c, lanc):
    return c.lancamentos(
        "serie=? AND id<>? AND mes>? AND pago_em IS NULL", (lanc["serie"], lanc["id"], lanc["mes"])
    )


@rota("DELETE", "/api/lancamentos/{id}")
def excluir(c):
    atual = c.um("lancamento", c.ids[0])
    escopo = campo(c.query, "escopo", v_um_de("este", "proximos"), "este")
    linhas = [atual]
    if escopo == "proximos" and atual["serie"]:
        linhas += proximos_da_serie(c, atual)
    for lanc in linhas:
        c.apagar("lancamento", lanc["id"])
    return {"removidos": linhas}


def linha_completa(item):
    if not isinstance(item, dict):
        raise invalido("Não consegui desfazer: dados incompletos.")
    qualquer = v_inteiro(-MAIOR_VALOR, MAIOR_VALOR)
    parcela = v_inteiro(0, 1000)
    return {
        "id": campo(item, "id", v_id),
        "tipo": campo(item, "tipo", v_tipo),
        "descricao": campo(item, "descricao", v_texto()),
        "categoria": campo(item, "categoria", v_texto(60)),
        "detalhe": campo(item, "detalhe", v_texto(500, vazio=True), ""),
        "mes": campo(item, "mes", v_mes),
        "vencimento": campo(item, "vencimento", v_data, None),
        "valor": campo(item, "valor", qualquer),
        "pago_em": campo(item, "pago_em", v_data, None),
        "valor_pago": campo(item, "valor_pago", qualquer, None),
        "serie": campo(item, "serie", v_texto(64), None),
        "parcela_n": campo(item, "parcela_n", parcela, None),
        "parcela_total": campo(item, "parcela_total", parcela, None),
        "resto_de": campo(item, "resto_de", v_id, None),
        "dividida": int(campo(item, "dividida", v_bool, False)),
        "criado_em": campo(item, "criado_em", v_texto(30)),
    }


@rota("POST", "/api/lancamentos/restaurar")
def desfazer_exclusao(c):
    itens = c.corpo.get("itens")
    if not isinstance(itens, list) or not 1 <= len(itens) <= 500:
        raise invalido("Não há nada para desfazer.")
    ids = []
    for linha in map(linha_completa, itens):
        existente = c.conn.execute("SELECT * FROM lancamento WHERE id=?", (linha["id"],)).fetchone()
        if existente and all(
            existente[k] == linha[k] for k in ("criado_em", "tipo", "descricao", "mes", "valor")
        ):
            ids.append(linha["id"])  # já foi restaurado: não duplica
            continue
        if existente:
            del linha["id"]
        ids.append(c.inserir("lancamento", linha))
    return {"ids": ids}


@rota("POST", "/api/baixa")
def dar_baixa(c):
    d = c.corpo
    ids = campo(d, "ids", v_ids)
    pago_em = campo(d, "pago_em", v_data)
    manter = campo(d, "manter_resto", v_bool, False)
    informado = d.get("valor_pago")
    if informado is not None and len(ids) != 1:
        raise invalido("Para informar o valor pago, dê baixa em uma conta de cada vez.")
    afetados = []
    for id_ in ids:
        lanc = c.um("lancamento", id_)
        if lanc["pago_em"]:
            raise Erro(409, "ja_pago", f"“{lanc['descricao']}” já está com baixa.")
        valor_pago = None
        if informado is not None:
            valor_pago = (
                informado
                if type(informado) is int and informado == lanc["valor"]
                else campo(d, "valor_pago", v_centavos())
            )
        if manter and valor_pago is not None and valor_pago < lanc["valor"] and valor_pago <= 0:
            raise invalido("Para deixar o restante em aberto, o valor pago precisa ser maior que zero.")
        muda, resto = regras.baixa(lanc, pago_em, valor_pago, manter)
        c.atualizar("lancamento", id_, muda)
        afetados.append(id_)
        if resto:
            afetados.append(c.inserir("lancamento", resto))
    return {"itens": [c.para_tela(c.um("lancamento", i)) for i in afetados]}


@rota("POST", "/api/estorno")
def estornar(c):
    lanc = c.um("lancamento", campo(c.corpo, "id", v_id))
    if not lanc["pago_em"]:
        raise Erro(409, "nao_pago", "Esse lançamento ainda não tem baixa.")
    muda, apagar = regras.estorno(lanc, c.lancamentos("resto_de=?", (lanc["id"],)))
    c.atualizar("lancamento", lanc["id"], muda)
    for id_ in apagar:
        c.apagar("lancamento", id_)
    return c.para_tela(c.um("lancamento", lanc["id"]))
