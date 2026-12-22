"""Postgres (Neon): faz o mesmo SQL do app rodar na nuvem, e converte de/para o arquivo SQLite."""

import json
import re
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from . import db

TRAVA = 1  # um pedido por vez no banco, como a trava do programa local


def esquema():
    """O esquema do SQLite traduzido, para as travas dos dados serem as mesmas."""
    s = re.sub(r"CHECK\((\w+ IS NULL OR )?typeof\(\w+\)='integer'\)", "", db.ESQUEMA)
    s = s.replace("typeof(dia)='integer' AND ", "")
    s = s.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGSERIAL PRIMARY KEY").replace("INTEGER", "BIGINT")
    s = s.replace(db.MES_VALIDO, "~ '^[0-9]{4}-[0-1][0-9]$'")
    s = re.sub(r"date\((\w+)\) IS \1", r"(\1 ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND \1::date IS NOT NULL)", s)
    s = s.replace(
        "(datetime('now','localtime'))",
        "(to_char((now() AT TIME ZONE 'UTC') - interval '3 hours', 'YYYY-MM-DD HH24:MI:SS'))",
    )
    s = s.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ")
    return (
        s
        + """
CREATE TABLE IF NOT EXISTS acesso(usuario TEXT PRIMARY KEY, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tentativa(ip TEXT PRIMARY KEY, falhas BIGINT NOT NULL, ate DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS revogado(cookie TEXT PRIMARY KEY, ate DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS copia(id BIGSERIAL PRIMARY KEY, criada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  conteudo BYTEA NOT NULL);
"""
    )


class Linha(dict):
    """Acesso por nome e por posição, como sqlite3.Row."""

    def __getitem__(self, chave):
        return list(self.values())[chave] if type(chave) is int else super().__getitem__(chave)


def _linhas(cursor):
    nomes = [c.name for c in cursor.description or ()]
    return lambda valores: Linha(zip(nomes, valores))


class Conexao:
    def __init__(self, pg):
        self.pg = pg

    def execute(self, sql, params=()):
        if not params:
            return self.pg.execute(sql)
        params = [int(p) if type(p) is bool else p for p in params]
        return self.pg.execute(sql.replace("%", "%%").replace("?", "%s"), params)

    def __enter__(self):
        return self

    def __exit__(self, tipo, *resto):
        self.pg.rollback() if tipo else self.pg.commit()

    def travar(self):
        self.execute(f"SELECT pg_advisory_xact_lock({TRAVA})")

    def close(self):
        self.pg.close()


def conectar(url):
    import psycopg  # só existe na nuvem: o programa local não depende dele
    from psycopg.types.numeric import IntLoader

    pg = psycopg.connect(url, row_factory=_linhas, prepare_threshold=None, connect_timeout=15)
    pg.adapters.register_loader("numeric", IntLoader)  # SUM() devolve inteiro, como no SQLite
    return Conexao(pg)


def criar_esquema(conn):
    conn.travar()
    conn.pg.execute(esquema())
    for chave, valor in db.CONFIG_PADRAO.items():
        conn.execute(
            "INSERT INTO config(chave, valor) VALUES(?, ?) ON CONFLICT DO NOTHING",
            (chave, json.dumps(valor, ensure_ascii=False)),
        )


def exportar(conn):
    """Os dados da nuvem como um arquivo SQLite igual ao do programa local."""
    with closing(db.conectar(":memory:")) as copia:
        db.criar_esquema(copia)
        with copia:
            for tabela in db.TABELAS:
                copia.execute(f"DELETE FROM {tabela}")
                for linha in conn.execute(f"SELECT * FROM {tabela}").fetchall():
                    copia.execute(
                        f"INSERT INTO {tabela}({', '.join(linha)}) VALUES({', '.join('?' * len(linha))})",
                        list(linha.values()),
                    )
        return copia.serialize()


def carregar(conn, arquivo):
    """Substitui os dados pelos de um SQLite já validado, mantendo os ids."""
    with closing(db.conectar(arquivo)) as fonte:
        for tabela in db.TABELAS:
            conn.execute(f"DELETE FROM {tabela}")
            linhas = fonte.execute(f"SELECT * FROM {tabela}").fetchall()
            if linhas:
                colunas = linhas[0].keys()
                with conn.pg.cursor() as cursor:
                    cursor.executemany(
                        f"INSERT INTO {tabela}({', '.join(colunas)}) "
                        f"VALUES({', '.join(['%s'] * len(colunas))})",
                        [tuple(x) for x in linhas],
                    )
            if tabela in ("lancamento", "divisao_item", "divisao_modelo", "divida", "programada"):
                conn.execute(
                    f"SELECT setval(pg_get_serial_sequence('{tabela}', 'id'), "
                    f"COALESCE(MAX(id), 0) + 1, false) FROM {tabela}"
                )


def validado(conteudo, pasta):
    """Passa o arquivo recebido pelas mesmas conferências do programa local."""
    if not conteudo.startswith(b"SQLite format 3\x00"):
        raise db.ArquivoInvalido("O arquivo escolhido não é uma cópia do Caderneta.")
    origem, novo = Path(pasta) / "enviado.db", Path(pasta) / "novo.db"
    origem.write_bytes(conteudo)
    try:
        db.validar_e_converter(origem, novo)
    except (sqlite3.Error, ValueError, TypeError) as erro:
        raise db.ArquivoInvalido("O arquivo está danificado ou tem dados inválidos.") from erro
    return novo


def restaurar(conn, conteudo):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        novo = validado(conteudo, tmp)
        conn.execute("INSERT INTO copia(conteudo) VALUES(?)", (exportar(conn),))
        conn.execute(
            f"DELETE FROM copia WHERE id NOT IN (SELECT id FROM copia ORDER BY id DESC LIMIT {db.COPIAS_MANTIDAS})"
        )
        carregar(conn, novo)
