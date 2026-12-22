"""Ajustes, cópia de segurança e exportação em CSV."""

import csv
import io
import sqlite3

from .. import db, nuvem, regras
from .base import Arquivo, rota
from .campos import Erro, campo, invalido, v_inteiro, v_mes


@rota("PUT", "/api/config")
def salvar_config(c):
    if not c.corpo:
        raise invalido("Não há nada para salvar.")
    for chave, valor in c.corpo.items():
        valida = db.VALIDA_CONFIG.get(chave)
        if not valida or not valida(valor):
            raise invalido(f"Confira o ajuste “{chave[:40]}”: o valor não é válido.")
        if isinstance(valor, str):
            valor = valor.strip()
        db.gravar_config(c.conn, chave, valor)
    return c.config()


@rota("GET", "/api/backup")
def baixar_copia(c):
    conteudo = c.conn.serialize() if isinstance(c.conn, sqlite3.Connection) else nuvem.exportar(c.conn)
    return 200, Arquivo(conteudo, "application/vnd.sqlite3", f"caderneta-{c.hoje}.db")


@rota("POST", "/api/restaurar")
def restaurar_copia(c):
    try:
        if isinstance(c.conn, sqlite3.Connection):
            db.restaurar(c.conn, c.pasta, c.bruto)
        else:
            nuvem.restaurar(c.conn, c.bruto)
    except db.ArquivoInvalido as erro:
        raise Erro(400, "arquivo_invalido", str(erro)) from None
    return {"ok": True, "mensagem": "Cópia restaurada. Os dados anteriores foram guardados."}


def reais(centavos):
    if centavos is None:
        return ""
    return f"{'-' if centavos < 0 else ''}{abs(centavos) // 100},{abs(centavos) % 100:02d}"


def data_br(data):
    return f"{data[8:10]}/{data[5:7]}/{data[:4]}" if data else ""


@rota("GET", "/api/exportar.csv")
def exportar(c):
    mes = campo(c.query, "mes", v_mes, None)
    ano = campo(c.query, "ano", v_inteiro(2000, 2099), None)
    if mes:
        lancs, rotulo = c.lancamentos("mes=?", (mes,)), mes
    elif ano:
        lancs, rotulo = c.lancamentos("substr(mes, 1, 4)=?", (str(ano),)), str(ano)
    else:
        raise invalido("Escolha o mês ou o ano para exportar.")
    saida = io.StringIO()
    escrever = csv.writer(saida, delimiter=";", lineterminator="\r\n").writerow
    escrever(
        [
            "Tipo",
            "Descrição",
            "Categoria",
            "Detalhe",
            "Competência",
            "Vencimento",
            "Valor",
            "Pago em",
            "Valor pago",
            "Situação",
            "Parcela",
        ]
    )
    nomes = {"pago": "Pago", "aberto": "Em aberto", "hoje": "Vence hoje", "atrasado": "Atrasado"}
    for lanc in c.lista_para_tela(lancs):
        parcela = f"{lanc['parcela_n']} de {lanc['parcela_total']}" if lanc["parcela_n"] else ""
        escrever(
            [
                "Entrada" if lanc["tipo"] == "entrada" else "Despesa",
                regras.texto_csv(lanc["descricao"]),
                regras.texto_csv(lanc["categoria"]),
                regras.texto_csv(lanc["detalhe"]),
                f"{lanc['mes'][5:]}/{lanc['mes'][:4]}",
                data_br(lanc["vencimento"]),
                reais(lanc["valor"]),
                data_br(lanc["pago_em"]),
                reais(lanc["valor_pago"]),
                nomes[lanc["situacao"]],
                parcela,
            ]
        )
    conteudo = saida.getvalue().encode("utf-8-sig")
    return 200, Arquivo(conteudo, "text/csv; charset=utf-8", f"financas-{rotulo}.csv")
