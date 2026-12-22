"""SQLite: esquema, configuração, cópias de segurança e restauração."""

import json
import logging
import os
import shutil
import sqlite3
import tempfile
from contextlib import closing
from datetime import datetime
from pathlib import Path

from . import regras

VERSAO = 1
COPIAS_MANTIDAS = 30
registro = logging.getLogger("caderneta")

MES_VALIDO = "GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'"


def _inteiro(coluna, nulo=False):
    teste = f"typeof({coluna})='integer'"
    return f"CHECK({coluna} IS NULL OR {teste})" if nulo else f"CHECK({teste})"


def _data(coluna):
    return f"CHECK({coluna} IS NULL OR date({coluna}) IS {coluna})"


ESQUEMA = f"""
CREATE TABLE lancamento(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK(tipo IN ('entrada','despesa')),
  descricao TEXT NOT NULL,
  categoria TEXT NOT NULL,
  detalhe TEXT NOT NULL DEFAULT '',
  mes TEXT NOT NULL CHECK(mes {MES_VALIDO}),
  vencimento TEXT {_data("vencimento")},
  valor INTEGER NOT NULL {_inteiro("valor")},
  pago_em TEXT {_data("pago_em")},
  valor_pago INTEGER {_inteiro("valor_pago", True)},
  serie TEXT,
  parcela_n INTEGER {_inteiro("parcela_n", True)},
  parcela_total INTEGER {_inteiro("parcela_total", True)},
  resto_de INTEGER {_inteiro("resto_de", True)},
  dividida INTEGER NOT NULL DEFAULT 0 CHECK(dividida IN (0,1)),
  criado_em TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE divisao_item(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mes TEXT NOT NULL CHECK(mes {MES_VALIDO}),
  descricao TEXT NOT NULL,
  valor INTEGER NOT NULL {_inteiro("valor")},
  detalhe TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL CHECK(tipo IN ('mes','extra','abatimento'))
);
CREATE TABLE divisao_modelo(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  descricao TEXT NOT NULL,
  valor INTEGER NOT NULL {_inteiro("valor")},
  inicio TEXT NOT NULL CHECK(inicio {MES_VALIDO}),
  fim TEXT CHECK(fim IS NULL OR fim {MES_VALIDO}),
  parcela_inicial INTEGER {_inteiro("parcela_inicial", True)},
  parcela_total INTEGER {_inteiro("parcela_total", True)},
  detalhe TEXT NOT NULL DEFAULT ''
);
CREATE TABLE divisao_pulo(
  mes TEXT NOT NULL CHECK(mes {MES_VALIDO}),
  modelo_id INTEGER NOT NULL {_inteiro("modelo_id")},
  PRIMARY KEY(mes, modelo_id)
);
CREATE TABLE divida(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  falta INTEGER NOT NULL {_inteiro("falta")},
  original INTEGER {_inteiro("original", True)},
  mensal INTEGER {_inteiro("mensal", True)},
  vencimento TEXT {_data("vencimento")},
  observacao TEXT NOT NULL DEFAULT '',
  ativa INTEGER NOT NULL DEFAULT 1 CHECK(ativa IN (0,1))
);
CREATE TABLE programada(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK(tipo IN ('entrada','despesa')),
  descricao TEXT NOT NULL,
  categoria TEXT NOT NULL,
  detalhe TEXT NOT NULL DEFAULT '',
  valor INTEGER NOT NULL {_inteiro("valor")},
  dia INTEGER CHECK(dia IS NULL OR (typeof(dia)='integer' AND dia BETWEEN 1 AND 31)),
  inicio TEXT NOT NULL CHECK(inicio {MES_VALIDO}),
  fim TEXT CHECK(fim IS NULL OR fim {MES_VALIDO}),
  parcela_inicial INTEGER {_inteiro("parcela_inicial", True)},
  parcela_total INTEGER {_inteiro("parcela_total", True)},
  ativa INTEGER NOT NULL DEFAULT 1 CHECK(ativa IN (0,1))
);
CREATE TABLE limite(
  categoria TEXT PRIMARY KEY,
  valor INTEGER NOT NULL {_inteiro("valor")}
);
CREATE TABLE config(
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
"""

TABELAS = (
    "lancamento",
    "divisao_item",
    "divisao_modelo",
    "divisao_pulo",
    "divida",
    "programada",
    "limite",
    "config",
)

CONFIG_PADRAO = {
    "nome": "Você",
    "pix": "",
    "dia_divisao": 5,
    "frases": [],
    "tema": "claro",
    "letra": "normal",
    "categorias_entrada": regras.CATEGORIAS_ENTRADA,
    "categorias_despesa": regras.CATEGORIAS_DESPESA,
}


def _lista_textos(valor, maximo, tamanho, vazia=True):
    if not isinstance(valor, list) or len(valor) > maximo or (not vazia and not valor):
        return False
    return all(isinstance(x, str) and 0 < len(x.strip()) <= tamanho for x in valor) and len(
        set(valor)
    ) == len(valor)


VALIDA_CONFIG = {
    "nome": lambda v: isinstance(v, str) and 0 < len(v.strip()) <= 60,
    "pix": lambda v: isinstance(v, str) and len(v) <= 140,
    "dia_divisao": lambda v: type(v) is int and 1 <= v <= 31,
    "frases": lambda v: _lista_textos(v, 20, 200),
    "tema": lambda v: v in ("claro", "escuro"),
    "letra": lambda v: v in ("normal", "grande"),
    "categorias_entrada": lambda v: _lista_textos(v, 40, 60, vazia=False),
    "categorias_despesa": lambda v: _lista_textos(v, 40, 60, vazia=False),
}


def pasta_dados():
    escolhida = os.environ.get("CADERNETA_DADOS")
    if escolhida:
        return Path(escolhida)
    base = os.environ.get("LOCALAPPDATA") or str(Path.home())
    return Path(base) / "Caderneta"


def conectar(caminho):
    conn = sqlite3.connect(caminho, timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def criar_esquema(conn):
    """Cria as tabelas em um banco vazio e completa a configuração padrão."""
    if conn.execute("PRAGMA user_version").fetchone()[0] == 0:
        conn.executescript(f"BEGIN;{ESQUEMA}PRAGMA user_version={VERSAO};COMMIT;")
    with conn:
        for chave, valor in CONFIG_PADRAO.items():
            conn.execute(
                "INSERT OR IGNORE INTO config(chave, valor) VALUES(?, ?)",
                (chave, json.dumps(valor, ensure_ascii=False)),
            )


def ler_config(conn):
    config = dict(CONFIG_PADRAO)
    for linha in conn.execute("SELECT chave, valor FROM config"):
        if linha["chave"] in config:
            config[linha["chave"]] = json.loads(linha["valor"])
    return config


def gravar_config(conn, chave, valor):
    conn.execute(
        "INSERT INTO config(chave, valor) VALUES(?, ?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor",
        (chave, json.dumps(valor, ensure_ascii=False)),
    )


def preparar(pasta, inicial=None):
    """Garante o banco na pasta de dados sem nunca sobrescrever um existente. Devolve o caminho."""
    pasta.mkdir(parents=True, exist_ok=True)
    destino = pasta / "dados.db"
    if not destino.exists() and inicial and Path(inicial).is_file():
        parcial = pasta / "dados.db.parcial"
        shutil.copyfile(inicial, parcial)
        os.rename(parcial, destino)  # no Windows falha se o destino já existir
    with closing(conectar(destino)) as conn:
        criar_esquema(conn)
    return destino


def _copiar(conn, destino):
    destino.parent.mkdir(parents=True, exist_ok=True)
    parcial = destino.with_suffix(".parcial")
    with closing(sqlite3.connect(parcial)) as copia:
        conn.backup(copia)
    os.replace(parcial, destino)


def _podar(pasta, padrao):
    for velho in sorted(pasta.glob(padrao))[:-COPIAS_MANTIDAS]:
        try:
            velho.unlink(missing_ok=True)
        except OSError as erro:
            registro.warning("Não consegui apagar uma cópia antiga (%s)", type(erro).__name__)


def backup_diario(pasta, hoje):
    """Cópia do dia. Uma falha aqui só vai para o registro: não pode impedir o programa de funcionar."""
    destino = pasta / "backups" / f"dados-{hoje}.db"
    try:
        if not destino.exists():
            with closing(conectar(pasta / "dados.db")) as conn:
                _copiar(conn, destino)
    except (OSError, sqlite3.Error) as erro:
        registro.warning("Não consegui fazer a cópia diária (%s)", type(erro).__name__)
        return None
    _podar(destino.parent, "dados-*.db")
    return destino


class ArquivoInvalido(Exception):
    pass


def validar_e_converter(origem, destino):
    """Copia só os dados do arquivo enviado para um banco novo, com o nosso esquema e as nossas travas."""
    with closing(conectar(destino)) as novo:
        criar_esquema(novo)
        novo.execute("PRAGMA trusted_schema=OFF")
        novo.execute("ATTACH DATABASE ? AS enviado", (str(origem),))
        if novo.execute("PRAGMA enviado.integrity_check").fetchone()[0] != "ok":
            raise ArquivoInvalido("O arquivo está danificado.")
        if novo.execute("PRAGMA enviado.user_version").fetchone()[0] != VERSAO:
            raise ArquivoInvalido("Esta cópia é de uma versão diferente do programa.")
        existentes = {r[0] for r in novo.execute("SELECT name FROM enviado.sqlite_master WHERE type='table'")}
        if not set(TABELAS) <= existentes:
            raise ArquivoInvalido("O arquivo não é uma cópia do Caderneta.")
        with novo:
            for tabela in TABELAS:
                colunas = ", ".join(r["name"] for r in novo.execute(f"PRAGMA main.table_info({tabela})"))
                novo.execute(f"DELETE FROM main.{tabela}")
                novo.execute(f"INSERT INTO main.{tabela}({colunas}) SELECT {colunas} FROM enviado.{tabela}")
            for linha in novo.execute("SELECT chave, valor FROM main.config").fetchall():
                valida = VALIDA_CONFIG.get(linha["chave"])
                if not valida or not valida(json.loads(linha["valor"])):
                    novo.execute("DELETE FROM main.config WHERE chave=?", (linha["chave"],))
        novo.execute("DETACH DATABASE enviado")
        criar_esquema(novo)


def restaurar(conn, pasta, conteudo):
    """Troca os dados pelos do arquivo enviado, guardando antes uma cópia do estado atual."""
    if not conteudo.startswith(b"SQLite format 3\x00"):
        raise ArquivoInvalido("O arquivo escolhido não é uma cópia do Caderneta.")
    with tempfile.TemporaryDirectory(dir=pasta, prefix="restaurar-", ignore_cleanup_errors=True) as tmp:
        origem, novo = Path(tmp) / "enviado.db", Path(tmp) / "novo.db"
        origem.write_bytes(conteudo)
        try:
            validar_e_converter(origem, novo)
        except (sqlite3.Error, ValueError, TypeError) as erro:
            raise ArquivoInvalido("O arquivo está danificado ou tem dados inválidos.") from erro
        copia = pasta / "backups" / f"antes-de-restaurar-{datetime.now():%Y%m%d-%H%M%S-%f}.db"
        _copiar(conn, copia)
        _podar(copia.parent, "antes-de-restaurar-*.db")
        with closing(sqlite3.connect(novo)) as fonte:
            fonte.backup(conn)
    return copia
