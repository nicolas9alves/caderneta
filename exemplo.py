"""Cria dados-iniciais.db com uma vida financeira inventada. Pessoas, valores e datas são fictícios.

O programa copia esse arquivo na primeira vez em que abre com a pasta de dados vazia.
"""

import random
import sys
from contextlib import closing
from datetime import date
from pathlib import Path

from financas import db, regras

SAIDA = Path(__file__).resolve().parent / "dados-iniciais.db"
MESES_ANTES, MESES_DEPOIS = 11, 3

# (descrição, categoria, dia, valor em centavos)
FIXAS = [
    ("Aluguel", "Moradia", 5, 140000),
    ("Condomínio", "Moradia", 10, 32000),
    ("Internet", "Contas da casa", 12, 9990),
    ("Celular", "Contas da casa", 15, 4500),
    ("Curso de inglês", "Educação", 8, 18000),
    ("Academia", "Saúde", 6, 8990),
]
# (descrição, categoria, dia, mínimo, máximo)
VARIAVEIS = [
    ("Energia", "Contas da casa", 18, 11000, 21000),
    ("Água", "Contas da casa", 20, 5500, 8500),
    ("Mercado do mês", "Supermercado e feira", 4, 42000, 61000),
    ("Feira", "Supermercado e feira", 14, 6000, 12000),
    ("Mercado, segunda compra", "Supermercado e feira", 21, 12000, 24000),
    ("Combustível", "Carro e transporte", 11, 16000, 26000),
    ("Lanche com os amigos", "Lanches e refeições fora", 16, 5000, 14000),
    ("Farmácia", "Saúde", 22, 2500, 11000),
    ("Cinema", "Assinaturas e lazer", 24, 3000, 9000),
]
# Notebook em 10 parcelas, a primeira há 4 meses.
PARCELAS, VALOR_PARCELA, INICIO_PARCELAS = 10, 28990, -4


def inserir(conn, tabela, **campos):
    conn.execute(
        f"INSERT INTO {tabela}({', '.join(campos)}) VALUES({', '.join('?' * len(campos))})",
        list(campos.values()),
    )


def criar(saida=SAIDA, hoje=None):
    hoje = hoje or date.today()
    atual = hoje.isoformat()[:7]
    sorteio = random.Random(42)  # sempre os mesmos números

    def lancar(tipo, mes, dia, descricao, categoria, valor, **extra):
        vencimento = regras.data_no_mes(mes, dia)
        pago = vencimento < hoje.isoformat()
        inserir(
            conn,
            "lancamento",
            tipo=tipo,
            descricao=descricao,
            categoria=categoria,
            mes=mes,
            vencimento=vencimento,
            valor=valor,
            pago_em=vencimento if pago else None,
            valor_pago=valor if pago else None,
            **extra,
        )

    Path(saida).unlink(missing_ok=True)
    with closing(db.conectar(saida)) as conn:
        db.criar_esquema(conn)
        with conn:
            for i in range(-MESES_ANTES, MESES_DEPOIS + 1):
                mes = regras.somar_meses(atual, i)
                lancar("entrada", mes, 1, "Salário", "Salário e comissão", 420000)
                if i <= 0 and sorteio.random() < 0.6:
                    lancar(
                        "entrada",
                        mes,
                        17,
                        "Aulas particulares",
                        "Vendas e renda extra",
                        sorteio.randrange(20000, 60000, 1000),
                    )
                lancar("entrada", mes, 5, "Rafa: parte da casa", regras.CAT_DIVIDIDAS, 98000, dividida=1)
                for descricao, categoria, dia, valor in FIXAS:
                    lancar("despesa", mes, dia, descricao, categoria, valor)
                if i <= 0:
                    for descricao, categoria, dia, minimo, maximo in VARIAVEIS:
                        lancar(
                            "despesa", mes, dia, descricao, categoria, sorteio.randrange(minimo, maximo, 10)
                        )
                n = i - INICIO_PARCELAS + 1
                if 1 <= n <= PARCELAS:
                    lancar(
                        "despesa",
                        mes,
                        13,
                        "Notebook",
                        "Compras parceladas e lojas",
                        VALOR_PARCELA,
                        serie="notebook",
                        parcela_n=n,
                        parcela_total=PARCELAS,
                    )

            for descricao, categoria, dia, valor in FIXAS:
                inserir(
                    conn,
                    "programada",
                    tipo="despesa",
                    descricao=descricao,
                    categoria=categoria,
                    valor=valor,
                    dia=dia,
                    inicio=atual,
                )
            for descricao, valor in (
                ("Aluguel (metade)", 70000),
                ("Condomínio (metade)", 16000),
                ("Internet (metade)", 4995),
            ):
                inserir(
                    conn,
                    "divisao_modelo",
                    descricao=descricao,
                    valor=valor,
                    inicio=regras.somar_meses(atual, -MESES_ANTES),
                )
            inserir(
                conn,
                "divisao_item",
                mes=atual,
                descricao="Conserto do chuveiro (metade)",
                valor=9000,
                tipo="extra",
            )
            inserir(
                conn,
                "divisao_item",
                mes=atual,
                descricao="Gás, pago pelo Rafa",
                valor=6000,
                tipo="abatimento",
            )

            inserir(
                conn,
                "divida",
                nome="Financiamento da moto",
                falta=486000,
                original=960000,
                mensal=40500,
                vencimento=regras.data_no_mes(regras.somar_meses(atual, 1), 10),
            )
            inserir(
                conn, "divida", nome="Empréstimo da Lúcia", falta=60000, observacao="Sem juros, sem pressa"
            )
            inserir(conn, "limite", categoria="Lanches e refeições fora", valor=10000)
            db.gravar_config(conn, "nome", "Marina")
            db.gravar_config(conn, "pix", "marina@example.com")
    return saida


if __name__ == "__main__":
    print(f"Criado: {criar(*sys.argv[1:2])}")
