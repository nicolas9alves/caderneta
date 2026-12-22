from financas import regras as r

HOJE = "2026-11-28"


def lanc(**kw):
    base = dict(
        id=1,
        tipo="despesa",
        descricao="ALUGUEL",
        categoria="Moradia",
        detalhe="",
        mes="2026-11",
        vencimento="2026-11-19",
        valor=150100,
        pago_em=None,
        valor_pago=None,
        serie=None,
        parcela_n=None,
        parcela_total=None,
        resto_de=None,
        dividida=0,
    )
    base.update(kw)
    return base


def pago(**kw):
    valor = kw.get("valor", 150100)
    return lanc(**{"pago_em": "2026-11-19", "valor_pago": valor, **kw})


def entrada(**kw):
    return lanc(**{"tipo": "entrada", "descricao": "ACADEMIA", "categoria": "Salário e comissão", **kw})


def test_normalizar_ignora_acento_caixa_e_espaco():
    assert r.normalizar("  Água  Mineral ") == r.normalizar("AGUA MINERAL") == "aguamineral"


def test_somar_meses_vira_o_ano():
    assert r.somar_meses("2026-11", 3) == "2027-02"
    assert r.somar_meses("2027-01", -1) == "2026-12"
    assert r.meses_entre("2026-11", "2027-02") == 3
    assert r.intervalo("2026-11", "2027-01") == ["2026-11", "2026-12", "2027-01"]


def test_dia_limitado_ao_ultimo_do_mes():
    assert r.data_no_mes("2027-02", 31) == "2027-02-28"
    assert r.data_no_mes("2028-02", 30) == "2028-02-29"
    assert r.data_no_mes("2026-11", 5) == "2026-11-05"


def test_situacao():
    assert r.situacao(pago(), HOJE) == "pago"
    assert r.situacao(lanc(vencimento="2026-11-27"), HOJE) == "atrasado"
    assert r.situacao(lanc(vencimento=HOJE), HOJE) == "hoje"
    assert r.situacao(lanc(vencimento="2026-11-29"), HOJE) == "aberto"
    assert r.situacao(lanc(vencimento=None), HOJE) == "aberto"


def test_conta_zerada_em_aberto_nunca_atrasa():
    assert r.situacao(lanc(valor=0, vencimento="2026-11-01"), HOJE) == "aberto"
    assert r.situacao(lanc(valor=0, vencimento=HOJE), HOJE) == "aberto"
    assert r.situacao(pago(valor=0), HOJE) == "pago"


def test_efetivo():
    assert r.efetivo(lanc()) == 150100
    assert r.efetivo(pago(valor_pago=170000)) == 170000
    assert r.efetivo(pago(valor_pago=0)) == 0


def test_baixa_integral_e_com_juros():
    muda, resto = r.baixa(lanc(), HOJE)
    assert muda == {"pago_em": HOJE, "valor_pago": 150100, "valor": 150100} and resto is None
    muda, resto = r.baixa(lanc(), HOJE, 170000, manter_resto=True)
    assert muda["valor_pago"] == 170000 and muda["valor"] == 150100 and resto is None


def test_baixa_menor_sem_resto_e_desconto():
    muda, resto = r.baixa(lanc(), HOJE, 140000)
    assert muda["valor"] == 150100 and resto is None


def test_baixa_parcial_cria_resto():
    original = lanc(id=7, serie="abc", parcela_n=2, parcela_total=3)
    muda, resto = r.baixa(original, HOJE, 100000, manter_resto=True)
    assert muda == {"pago_em": HOJE, "valor_pago": 100000, "valor": 100000}
    assert resto["valor"] == 50100 and resto["resto_de"] == 7
    assert resto["pago_em"] is None and resto["valor_pago"] is None
    assert resto["serie"] is None and resto["parcela_n"] == 2
    assert "id" not in resto and resto["vencimento"] == original["vencimento"]


def test_estorno_soma_o_resto_aberto_e_ignora_o_pago():
    original = pago(id=7, valor=100000)
    aberto = lanc(id=8, resto_de=7, valor=50100)
    muda, apagar = r.estorno(original, [aberto])
    assert muda == {"pago_em": None, "valor_pago": None, "valor": 150100} and apagar == [8]
    muda, apagar = r.estorno(original, [pago(id=8, resto_de=7, valor=50100)])
    assert muda["valor"] == 100000 and apagar == []


def test_serie_de_datas_com_dia_31():
    datas = r.serie_de_datas("2027-01", "2027-01-31", 4)
    assert [d for _, d in datas] == ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]
    assert r.serie_de_datas("2026-12", None, 2) == [("2026-12", None), ("2027-01", None)]


def test_duplicados():
    existentes = [lanc(id=1, descricao="Água"), lanc(id=2, descricao="agua", valor=1)]
    achados = r.duplicados(lanc(descricao=" ÁGUA "), existentes)
    assert [x["id"] for x in achados] == [1]
    assert r.duplicados(lanc(descricao="agua", tipo="entrada"), existentes) == []
    assert r.duplicados(lanc(descricao="agua", mes="2026-12"), existentes) == []


def test_entrada_dividida_vem_da_categoria():
    assert r.eh_dividida("entrada", "Despesas divididas")
    assert not r.eh_dividida("entrada", "Outros")
    assert not r.eh_dividida("despesa", "Despesas divididas")


def base_ano():
    return [
        entrada(mes="2026-01", valor=500000, pago_em="2026-01-05", valor_pago=500000),
        entrada(mes="2026-01", categoria="Empréstimos e crédito", valor=100000),
        pago(mes="2026-01", valor=200000, valor_pago=210000),
        lanc(mes="2026-02", categoria="Saúde", valor=30000),
        entrada(mes="2027-01", valor=999),
    ]


def test_dre():
    d = r.dre(base_ano(), 2026, ["Salário e comissão", "Empréstimos e crédito"], ["Moradia", "Saúde"])
    assert d["meses"][0] == "2026-01" and len(d["meses"]) == 12
    assert d["com_dados"][:3] == [True, True, False]
    por_id = {x["id"]: x for x in d["linhas"]}
    assert por_id["renda:Salário e comissão"]["valores"][0] == 500000
    assert "renda:Empréstimos e crédito" not in por_id
    assert por_id["total_renda"]["total"] == 500000
    assert por_id["total_saidas"]["valores"][:2] == [210000, 30000]
    assert por_id["total_saidas"]["media"] == 120000
    assert por_id["resultado"]["valores"][:2] == [290000, -30000]
    assert por_id["emprestimos"]["total"] == 100000
    assert por_id["saldo_emprestimos"]["total"] == 360000
    assert [x["id"] for x in d["linhas"]] == [
        "renda:Salário e comissão",
        "total_renda",
        "saida:Moradia",
        "saida:Saúde",
        "total_saidas",
        "resultado",
        "emprestimos",
        "saldo_emprestimos",
    ]


def test_saldo_anterior_nao_e_renda():
    # Sobra do mês passado não é dinheiro novo.
    lancs = base_ano() + [entrada(mes="2026-02", categoria="Saldo anterior", valor=7000)]
    assert r.resumo_mes([x for x in lancs if x["mes"] == "2026-02"])["renda"] == 0
    d = r.dre(lancs, 2026, ["Salário e comissão", "Empréstimos e crédito", "Saldo anterior"], [])
    por_id = {x["id"]: x for x in d["linhas"]}
    assert "renda:Saldo anterior" not in por_id
    assert por_id["total_renda"]["total"] == 500000
    assert por_id["saldo_anterior"]["grupo"] == "emprestimo" and por_id["saldo_anterior"]["total"] == 7000
    assert por_id["saldo_emprestimos"]["total"] == 367000
    assert [x["id"] for x in d["linhas"]][-3:] == ["emprestimos", "saldo_anterior", "saldo_emprestimos"]


def test_previsao():
    lancs = [
        lanc(mes="2026-09", categoria="Saúde", valor=10000, pago_em="2026-09-01", valor_pago=10000),
        lanc(mes="2026-10", categoria="Beleza", valor=30000, pago_em="2026-10-01", valor_pago=30000),
        lanc(mes="2026-10", categoria="Moradia", valor=99999),
        entrada(mes="2026-11", valor=50000),
        lanc(mes="2026-11", categoria="Saúde", valor=5000),
        lanc(mes="2026-11", categoria="Moradia", valor=100000, pago_em="2026-11-02", valor_pago=100000),
    ]
    p = r.previsao(lancs, "2026-11", 2)
    assert p["media_variavel"] == 20000
    nov, dez = p["meses"]
    assert nov == {
        "mes": "2026-11",
        "entradas": 50000,
        "saidas": 105000,
        "saldo": -55000,
        "sem_pagar": 5000,
        "variavel_estimado": 15000,
        "falta_realista": 70000,
        "com_dados": True,
    }
    assert dez["variavel_estimado"] == 20000 and dez["falta_realista"] == 20000 and not dez["com_dados"]


def test_media_usa_no_maximo_11_meses_fechados():
    lancs = [
        lanc(mes=r.somar_meses("2025-11", i), categoria="Saúde", valor=1200 if i else 999999)
        for i in range(12)
    ]
    assert r.previsao(lancs, "2026-11", 1)["media_variavel"] == 1200


def test_curva():
    lancs = [
        entrada(vencimento="2026-11-05", valor=1000),
        lanc(vencimento="2026-11-10", valor=300),
        lanc(vencimento=None, valor=100),
    ]
    c = r.curva(lancs, "2026-11", HOJE)
    assert len(c) == 30
    assert c[3]["saldo"] == 0 and c[4]["saldo"] == 1000 and c[9]["saldo"] == 700 and c[29]["saldo"] == 600
    assert c[27]["previsto"] is False and c[28]["previsto"] is True


def modelo(**kw):
    base = dict(
        id=1,
        descricao="Roupas",
        valor=11000,
        inicio="2027-01",
        fim=None,
        parcela_inicial=3,
        parcela_total=10,
        detalhe="",
    )
    base.update(kw)
    return base


def test_parcela_no_mes():
    m = modelo()
    assert r.parcela_no_mes(m, "2026-12") == (False, None)
    assert r.parcela_no_mes(m, "2027-01") == (True, 3)
    assert r.parcela_no_mes(m, "2027-08") == (True, 10)
    assert r.parcela_no_mes(m, "2027-09") == (False, None)
    fixo = modelo(parcela_inicial=None, parcela_total=None, fim="2027-03")
    assert r.parcela_no_mes(fixo, "2027-03") == (True, None)
    assert r.parcela_no_mes(fixo, "2027-04") == (False, None)


def test_divisao_do_mes():
    itens = [
        dict(id=5, mes="2027-01", descricao="Dentista", valor=20000, detalhe="", tipo="extra"),
        dict(id=6, mes="2027-02", descricao="Outro", valor=1, detalhe="", tipo="mes"),
    ]
    modelos = [
        modelo(),
        modelo(id=2, descricao="Academia", valor=18000, parcela_inicial=None, parcela_total=None),
        modelo(id=3, descricao="Pulado"),
    ]
    p = r.divisao_do_mes("2027-01", itens, modelos, {("2027-01", 3)})
    assert [(i["descricao"], i["tipo"], i["parcela"]) for i in p["itens"]] == [
        ("Roupas", "parcela", "3/10"),
        ("Academia", "fixo", None),
        ("Dentista", "extra", None),
    ]
    assert p["itens"][0]["id"] is None and p["itens"][0]["modelo_id"] == 1
    assert p["itens"][2]["id"] == 5 and p["itens"][2]["modelo_id"] is None
    assert (p["total_fixo"], p["total_extra"], p["total"]) == (29000, 20000, 49000)


def test_divisao_com_abatimento_nao_entra_no_total_bruto():
    itens = [
        dict(id=1, mes="2026-11", descricao="Academia", valor=18000, detalhe="", tipo="mes"),
        dict(id=2, mes="2026-11", descricao="Remédio", valor=2000, detalhe="", tipo="extra"),
        dict(id=3, mes="2026-11", descricao="Gás", valor=5000, detalhe="", tipo="abatimento"),
    ]
    p = r.divisao_do_mes("2026-11", itens, [], set())
    assert (p["total_fixo"], p["total_extra"], p["total"], p["total_abatido"]) == (18000, 2000, 20000, 5000)
    assert [i["tipo"] for i in p["itens"]] == ["mes", "extra", "abatimento"]
    assert r.divisao_do_mes("2026-12", itens, [], set())["total_abatido"] == 0  # não se repete


def test_receber_desconta_o_abatimento_do_restante():
    p = r.plano_recebimento([divisao(id=3, valor=300000)], 100000, 420000, 0, 80000)
    assert p["resto"] == 420000 - 80000 - 100000 and p["valor_alvo"] == 100000
    # o pago direto cobre tudo o que faltava: nada fica em aberto
    p = r.plano_recebimento([divisao(valor=300000)], 320000, 400000, 0, 80000)
    assert p["resto"] == 0
    assert r.plano_recebimento([divisao(valor=1000)], 400, 500, 0, 900)["resto"] == 0


def divisao(**kw):
    return entrada(
        **{"descricao": "DESPESAS DIVIDIDAS", "categoria": "Despesas divididas", "dividida": 1, **kw}
    )


def test_receber_sem_entrada_aberta_cria_uma():
    assert r.plano_recebimento([], 1000, 5000, 0) == {"alvo": None, "valor_alvo": 1000, "resto": 0}


def test_receber_parcial_mantem_um_resto():
    p = r.plano_recebimento([divisao(id=3, valor=300000)], 100000, 420000, 0)
    assert p["alvo"]["id"] == 3 and p["valor_alvo"] == 100000 and p["resto"] == 320000


def test_receber_total_nao_deixa_resto():
    p = r.plano_recebimento([divisao(id=3, valor=300000)], 420000, 420000, 0)
    assert p["valor_alvo"] == 300000 and p["resto"] == 0


def test_receber_sem_cobranca_usa_o_previsto():
    p = r.plano_recebimento([divisao(valor=1000)], 400, 0, 0)
    assert p["resto"] == 600 and p["valor_alvo"] == 400


def test_receber_com_outra_aberta_nao_cria_mais_uma():
    p = r.plano_recebimento([divisao(id=1, valor=1000), divisao(id=2, valor=500)], 400, 5000, 0)
    assert p["resto"] == 0 and p["valor_alvo"] == 1000


def prog(**kw):
    base = dict(
        id=1,
        tipo="despesa",
        descricao="CURSO DE INGLÊS",
        categoria="Educação",
        detalhe="MENSAL",
        valor=25000,
        dia=7,
        inicio="2026-12",
        fim=None,
        parcela_inicial=None,
        parcela_total=None,
        ativa=1,
    )
    base.update(kw)
    return base


def test_programadas_casam_por_contagem():
    progs = [prog(id=1), prog(id=2, valor=30000), prog(id=3, descricao="AGUA", ativa=0)]
    um = [lanc(descricao="curso  de inglês", mes="2027-01")]
    casadas = r.casar_programadas(progs, um, "2027-01")
    assert [(c["id"], c["aplicavel"], c["lancada"]) for c in casadas] == [
        (1, True, True),
        (2, True, False),
        (3, False, False),
    ]


def test_programadas_ignoram_resto_e_mes_fora():
    lancs = [
        lanc(descricao="CURSO DE INGLÊS", mes="2027-01"),
        lanc(descricao="CURSO DE INGLÊS", mes="2027-01", resto_de=1),
    ]
    casadas = r.casar_programadas([prog(id=1), prog(id=2)], lancs, "2027-01")
    assert [c["lancada"] for c in casadas] == [True, False]
    assert r.casar_programadas([prog()], [], "2026-11")[0]["aplicavel"] is False


def test_programada_parcelada():
    p = prog(parcela_inicial=11, parcela_total=12, inicio="2027-01")
    assert r.casar_programadas([p], [], "2027-02")[0]["parcela"] == "12/12"
    assert r.casar_programadas([p], [], "2027-03")[0]["aplicavel"] is False


def test_analises():
    lancs = [
        entrada(mes="2026-09", valor=1000, vencimento="2026-09-05"),
        lanc(
            mes="2026-09",
            descricao="Mercado",
            categoria="Supermercado e feira",
            valor=300,
            vencimento="2026-09-07",
        ),
        lanc(
            mes="2026-10",
            descricao="MERCADO",
            categoria="Supermercado e feira",
            valor=100,
            vencimento="2026-10-07",
        ),
        lanc(mes="2026-10", descricao="Luz", categoria="Contas da casa", valor=800, vencimento="2026-10-08"),
        entrada(mes="2026-10", valor=500, categoria="Empréstimos e crédito"),
        lanc(mes="2026-11", descricao="Luz", categoria="Contas da casa", valor=50, vencimento="2026-11-01"),
    ]
    a = r.analises(lancs, "2026-08", "2026-11", "2026-09", "2026-10", "2026-11")
    assert [m["mes"] for m in a["meses"]] == ["2026-08", "2026-09", "2026-10", "2026-11"]
    assert a["meses"][2] == {
        "mes": "2026-10",
        "renda": 0,
        "saidas": 900,
        "emprestimos": 500,
        "resultado": -900,
        "parcial": False,
        "com_dados": True,
    }
    assert a["meses"][3]["parcial"] is True and a["meses"][0]["com_dados"] is False
    casa = a["categorias"][0]
    assert (
        casa["categoria"] == "Contas da casa" and casa["total"] == 850 and casa["valores"] == [0, 0, 800, 50]
    )
    assert casa["media"] == round(850 / 3) and casa["pct"] == 68.0
    assert a["maiores"][0] == {"descricao": "Luz", "categoria": "Contas da casa", "total": 850, "vezes": 2}
    d = a["destaques"]
    assert d["mes_mais_gastou"] == {"mes": "2026-10", "valor": 900}
    assert d["mes_menos_gastou"] == {"mes": "2026-09", "valor": 300}
    assert d["mes_mais_entrou"] == {"mes": "2026-09", "valor": 1000}
    assert d["categoria_maior"] == {"categoria": "Contas da casa", "total": 850}
    assert d["categoria_menor"] == {"categoria": "Supermercado e feira", "total": 400}
    assert d["dia_mais_caro"] == {"dia": 8, "valor": 800}
    c = a["comparacao"]
    assert c["saidas"] == [300, 900] and c["renda"] == [1000, 0] and c["resultado"] == [700, -900]
    assert c["categorias"][0] == {"categoria": "Contas da casa", "a": 0, "b": 800, "dif": 800, "pct": None}
    assert c["categorias"][1]["dif"] == -200 and c["categorias"][1]["pct"] == -66.7
    # 2026-09-07 é segunda-feira
    assert a["dias_semana"][0] == 300 and sum(a["dias_semana"]) == 1250


def test_analises_sem_dados():
    a = r.analises([], "2026-01", "2026-02", "2026-01", "2026-02", "2026-02")
    assert a["categorias"] == [] and a["destaques"]["mes_mais_gastou"] is None
    assert a["destaques"]["dia_mais_caro"] is None


def test_csv_neutraliza_formula():
    assert r.texto_csv("=1+1") == "'=1+1"
    assert r.texto_csv("-1.234,56") == "'-1.234,56"
    assert r.texto_csv("@x") == "'@x" and r.texto_csv("+x") == "'+x" and r.texto_csv("\tx") == "'\tx"
    assert r.texto_csv("  =x") == "'  =x"
    assert r.texto_csv("ALUGUEL") == "ALUGUEL"
