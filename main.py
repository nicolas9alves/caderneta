"""Caderneta: sobe o servidor local e abre a janela do app."""

import argparse
import http.client
import json
import logging
import os
import shutil
import subprocess
import threading
import time
import webbrowser
from datetime import date
from logging.handlers import RotatingFileHandler
from pathlib import Path

from financas import db, servidor

RECURSOS = Path(__file__).resolve().parent
PORTAS = range(8765, 8776)


def instancia_em(porta):
    """True se quem responde nessa porta é este mesmo app."""
    conexao = http.client.HTTPConnection("127.0.0.1", porta, timeout=1.5)  # sem passar por proxy
    try:
        conexao.request("GET", "/ping")
        return json.loads(conexao.getresponse().read(200)).get("app") == servidor.APP
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        return False
    finally:
        conexao.close()


def abrir_janela(url):
    pastas = [os.environ.get(v) for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    for nome, relativo in (
        ("msedge", r"Microsoft\Edge\Application\msedge.exe"),
        ("chrome", r"Google\Chrome\Application\chrome.exe"),
    ):
        candidatos = [Path(p) / relativo for p in pastas if p]
        no_caminho = shutil.which(nome)
        if no_caminho:
            candidatos.append(Path(no_caminho))
        for exe in candidatos:
            if exe.is_file():
                try:
                    subprocess.Popen([str(exe), f"--app={url}", "--window-size=1366,820"])
                    return
                except OSError:
                    logging.getLogger("caderneta").warning("Não consegui abrir o %s", nome)
    webbrowser.open(url)


def configurar_registro(pasta):
    arquivo = RotatingFileHandler(pasta / "app.log", maxBytes=500_000, backupCount=2, encoding="utf-8")
    arquivo.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    registro = logging.getLogger("caderneta")
    registro.addHandler(arquivo)
    registro.setLevel(logging.INFO)
    return registro


def iniciar_servidor(portas, pasta):
    """Devolve (servidor, None) ou (None, porta de uma instância já aberta)."""
    try:
        anterior = int((pasta / "porta.txt").read_text())
    except (OSError, ValueError):
        anterior = None
    if anterior in portas and instancia_em(anterior):
        return None, anterior
    for porta in portas:
        try:
            return servidor.Servidor(porta, pasta, RECURSOS / "web"), None
        except OSError:
            if instancia_em(porta):
                return None, porta
    raise RuntimeError("Nenhuma porta livre para abrir o programa.")


def executar(args):
    pasta = db.pasta_dados()
    pasta.mkdir(parents=True, exist_ok=True)
    registro = configurar_registro(pasta)
    srv, ja_aberta = iniciar_servidor(PORTAS if args.porta is None else [args.porta], pasta)
    if srv is None:
        if not args.sem_janela:
            abrir_janela(f"http://127.0.0.1:{ja_aberta}/")
        return
    try:
        with srv.trava:  # /ping já responde (instância única); a API espera os dados ficarem prontos
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            db.preparar(pasta, RECURSOS / "dados-iniciais.db")
            hoje = date.today()
            db.backup_diario(pasta, hoje.isoformat())
            (pasta / "porta.txt").write_text(str(srv.server_port))
        url = f"http://127.0.0.1:{srv.server_port}/"
        registro.info("Aberto na porta %s", srv.server_port)
        print(url, flush=True)
        if not args.sem_janela:
            abrir_janela(url)
        while True:
            time.sleep(1)
            if srv.vigia.tique():
                break
            if date.today() != hoje:  # ficou aberto de um dia para o outro
                hoje = date.today()
                with srv.trava:
                    db.backup_diario(pasta, hoje.isoformat())
        with srv.trava:  # espera a gravação em andamento
            srv.shutdown()
        registro.info("Encerrado")
    finally:
        srv.server_close()


def main(argv=None):
    leitor = argparse.ArgumentParser(description="Caderneta")
    leitor.add_argument("--sem-janela", action="store_true", help="não abre o navegador (testes)")
    leitor.add_argument("--porta", type=int, help="usa somente esta porta")
    args = leitor.parse_args(argv)
    try:
        executar(args)
    except KeyboardInterrupt:
        pass
    except Exception as erro:
        logging.getLogger("caderneta").error("Falha ao abrir: %s", servidor.descrever_erro(erro))
        raise


if __name__ == "__main__":
    main()
