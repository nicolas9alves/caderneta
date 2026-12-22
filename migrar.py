"""Leva os dados do programa local para a nuvem, uma vez só. Uso: BANCO_URL=... python migrar.py dados.db"""

import getpass
import os
import shutil
import sys
import tempfile
from contextlib import closing
from pathlib import Path

from financas import acesso, db, nuvem

USUARIO = "Demo"


class Divergiu(Exception):
    pass


def resumo(conn):
    contagem = {
        t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in db.TABELAS if t != "config"
    }
    meses = conn.execute(
        "SELECT mes, tipo, SUM(valor), COALESCE(SUM(valor_pago), 0) FROM lancamento "
        "GROUP BY mes, tipo ORDER BY mes, tipo"
    ).fetchall()
    return {"contagem": contagem, "meses": [tuple(m[i] for i in range(4)) for m in meses]}


def migrar(origem, conn):
    """Devolve "migrado", "ja_tinha" ou "vazio". Carga e conferência na mesma transação."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        copia = Path(tmp) / "origem.db"
        shutil.copyfile(origem, copia)  # o arquivo original nunca é aberto
        with conn:
            nuvem.criar_esquema(conn)
            if conn.execute("SELECT COUNT(*) FROM lancamento").fetchone()[0]:
                return "ja_tinha"
            novo = nuvem.validado(copia.read_bytes(), tmp)
            with closing(db.conectar(novo)) as fonte:
                antes = resumo(fonte)
            if not antes["contagem"]["lancamento"]:
                return "vazio"
            nuvem.carregar(conn, novo)
            if resumo(conn) != antes:
                raise Divergiu("Os totais na nuvem não bateram com os do computador. Nada foi gravado.")
    return "migrado"


def pedir_senha(conn, trocar=False):
    with conn:
        if not trocar and conn.execute("SELECT COUNT(*) FROM acesso").fetchone()[0]:
            return
    while True:
        senha = getpass.getpass(f"Crie a senha do site (usuário {USUARIO}; não aparece ao digitar): ")
        if len(senha) >= 8 and senha == getpass.getpass("Digite a senha de novo: "):
            break
        print("As senhas precisam ser iguais e ter pelo menos 8 caracteres.")
    with conn:
        acesso.definir(conn, USUARIO, senha)


def main():
    conn = nuvem.conectar(os.environ["BANCO_URL"].strip())
    try:
        if sys.argv[1] == "--nova-senha":
            with conn:
                nuvem.criar_esquema(conn)
            pedir_senha(conn, trocar=True)
            with conn:
                conn.execute("DELETE FROM tentativa")
            print("Senha trocada. Entre de novo no PC e no celular.")
            return 0
        resultado = migrar(Path(sys.argv[1]), conn)
        if resultado == "vazio":
            print("Esse arquivo não tem lançamentos.")
            return 2
        print(
            "Dados enviados e conferidos."
            if resultado == "migrado"
            else "A nuvem já tinha dados: nada foi alterado."
        )
        pedir_senha(conn)
        return 0
    except (db.ArquivoInvalido, Divergiu) as erro:
        print(erro)
    except Exception as erro:  # sem a mensagem: pode conter o endereço do banco
        print(f"Falhou: {type(erro).__name__}")
    finally:
        conn.close()
    return 1


if __name__ == "__main__":
    sys.exit(main())
