import os
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))

# Trava de segurança: nenhum teste pode criar dados em %LOCALAPPDATA%.
os.environ["CADERNETA_DADOS"] = tempfile.mkdtemp(prefix="caderneta-testes-")


import pytest


@pytest.fixture(scope="session")
def servidor_pg(tmp_path_factory):
    pgserver = pytest.importorskip("pgserver")
    pg = pgserver.get_server(tmp_path_factory.mktemp("pg"), cleanup_mode="stop")
    yield pg.get_uri()
    pg.cleanup()


@pytest.fixture
def banco_pg(servidor_pg):
    """Banco Postgres vazio, com o esquema do app."""
    from financas import nuvem

    conn = nuvem.conectar(servidor_pg)
    with conn:
        conn.execute("DROP SCHEMA public CASCADE")
        conn.execute("CREATE SCHEMA public")
        nuvem.criar_esquema(conn)
    conn.close()
    return servidor_pg
