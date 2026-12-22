"""Servidor HTTP local: segurança, arquivos de web/ e ciclo de vida."""

import json
import logging
import secrets
import socket
import socketserver
import sqlite3
import sys
import threading
import traceback
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import api, db

APP = "caderneta"
LIMITE_CORPO = 20 * 1024 * 1024
CSP = "default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'"
TIPOS = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
}

registro = logging.getLogger("caderneta")


def descrever_erro(erro):
    """Tipo e posição no código, sem a mensagem (que pode conter dados pessoais)."""
    quadros = traceback.extract_tb(erro.__traceback__)
    onde = " > ".join(f"{Path(q.filename).name}:{q.lineno}" for q in quadros[-6:])
    return f"{type(erro).__name__} em {onde}"


class Vigia:
    """Decide quando encerrar, contando tiques de 1 s (não usa relógio, para sobreviver à suspensão)."""

    def __init__(self, sem_ping=3600, apos_sair=8):
        self.limite, self.espera = sem_ping, apos_sair
        self.ping()

    def ping(self):
        self.parado, self.contagem = 0, None

    def sair(self):
        self.contagem = self.espera

    def tique(self):
        """Devolve True quando é hora de encerrar."""
        self.parado += 1
        if self.contagem is not None:
            self.contagem -= 1
            if self.contagem <= 0:
                return True
        return self.parado >= self.limite


class Servidor(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False  # no Windows, reaproveitar deixaria dois programas na mesma porta
    allow_reuse_port = False

    def __init__(self, porta, pasta, web):
        self.pasta, self.web = Path(pasta), Path(web).resolve()
        self.token = secrets.token_urlsafe(32)
        self.vigia = Vigia()
        self.trava = threading.Lock()  # um pedido por vez no banco: um só usuário, sem corrida
        super().__init__(("127.0.0.1", porta), Pedido)

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def handle_error(self, request, client_address):
        erro = sys.exc_info()[1]
        if not isinstance(erro, (ConnectionError, TimeoutError)):
            registro.error("Falha na conexão: %s", descrever_erro(erro))


class Pedido(BaseHTTPRequestHandler):
    server_version = "Caderneta"
    sys_version = ""
    timeout = 30

    # O padrão registraria também a busca digitada.
    def log_request(self, code="-", size="-"):
        if str(getattr(code, "value", code)) >= "400":
            caminho = urlsplit(getattr(self, "path", "")).path[:80]
            registro.warning("%s %r %s", self.command, caminho, getattr(code, "value", code))

    def log_message(self, format, *args):
        pass

    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def responder(self, status, conteudo, tipo, nome=None):
        self.send_response(status)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(conteudo)))
        if nome:
            self.send_header("Content-Disposition", f'attachment; filename="{nome}"')
        self.end_headers()
        self.wfile.write(conteudo)

    def json(self, status, dados):
        self.responder(
            status, json.dumps(dados, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8"
        )

    def erro(self, status, codigo, mensagem):
        self.json(status, {"erro": codigo, "mensagem": mensagem})

    def do_GET(self):
        self.tratar()

    do_POST = do_PUT = do_DELETE = do_GET

    def ler_corpo(self):
        """Devolve o corpo ou None (já respondeu com erro)."""
        tamanho = self.headers.get("Content-Length", "0").strip()
        if self.headers.get("Transfer-Encoding") or not (tamanho.isascii() and tamanho.isdigit()):
            self.erro(400, "invalido", "Pedido inválido.")
        elif int(tamanho) > LIMITE_CORPO:
            self.erro(413, "grande", "O arquivo é grande demais.")
        else:
            corpo = self.rfile.read(int(tamanho))
            if len(corpo) == int(tamanho):
                return corpo
            self.erro(400, "invalido", "O envio foi interrompido.")
        return None

    def tratar(self):
        try:
            if self.headers.get_all("Host") != [f"127.0.0.1:{self.server.server_port}"]:
                return self.erro(403, "host", "Endereço não permitido.")
            corpo = self.ler_corpo()
            if corpo is None:
                return
            url = urlsplit(self.path)
            if url.path.startswith("/api/"):
                return self.tratar_api(url, corpo)
            if self.command != "GET":
                return self.erro(404, "nao_encontrado", "Endereço não encontrado.")
            if url.path == "/ping":
                # Uma segunda abertura passa por aqui: dá tempo de a janela nova carregar.
                self.server.vigia.ping()
                return self.json(200, {"app": APP})
            return self.arquivo(unquote(url.path))
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except Exception as erro:  # nunca mostrar detalhes técnicos na tela
            registro.error("%s %r: %s", self.command, urlsplit(self.path).path[:80], descrever_erro(erro))
            self.erro(500, "interno", "Alguma coisa deu errado. Tente de novo.")

    def token_confere(self, token):
        return isinstance(token, str) and secrets.compare_digest(token.encode(), self.server.token.encode())

    def tratar_api(self, url, corpo):
        token = self.headers.get("X-Token")
        saindo = self.command == "POST" and url.path == "/api/sair"
        if saindo and token is None:
            token = token_do_corpo(corpo)
        if not self.token_confere(token):
            return self.erro(403, "token", "Sessão inválida. Feche a janela e abra o programa de novo.")
        if saindo:
            self.server.vigia.sair()
            return self.json(200, {"ok": True})
        if self.command == "POST" and url.path == "/api/ping":
            self.server.vigia.ping()
            return self.json(200, {"ok": True})
        query = {k: v[0] for k, v in parse_qs(url.query).items()}  # parâmetros vazios são ignorados
        try:
            with self.server.trava, closing(db.conectar(self.server.pasta / "dados.db")) as conn, conn:
                status, resultado = api.despachar(
                    self.command, url.path, conn, self.server.pasta, query, corpo
                )
        except api.Erro as erro:
            return self.json(erro.status, erro.corpo)
        except (sqlite3.IntegrityError, OverflowError, UnicodeError):
            return self.erro(400, "invalido", "Algum dado enviado não é válido.")
        if isinstance(resultado, api.Arquivo):
            return self.responder(status, resultado.conteudo, resultado.tipo, resultado.nome)
        return self.json(status, resultado)

    def arquivo(self, caminho):
        relativo = "index.html" if caminho == "/" else caminho[1:]
        partes = relativo.split("/")
        proibido = any(p in ("", ".", "..") for p in partes) or any(c in relativo for c in "\\:\x00")
        alvo = None if proibido else (self.server.web / relativo).resolve()
        if not alvo or not alvo.is_relative_to(self.server.web) or not alvo.is_file():
            return self.erro(404, "nao_encontrado", "Arquivo não encontrado.")
        conteudo = alvo.read_bytes()
        if alvo == self.server.web / "index.html":
            conteudo = conteudo.replace(b"{{TOKEN}}", self.server.token.encode())
            self.server.vigia.ping()  # recarregar a página cancela o encerramento
        self.responder(200, conteudo, TIPOS.get(alvo.suffix.lower(), "application/octet-stream"))


def token_do_corpo(corpo):
    """sendBeacon não envia cabeçalho: aceita o token puro, `token=...` ou JSON {"token": ...}."""
    try:
        texto = corpo.decode("utf-8").strip()
        if texto.startswith("{"):
            return json.loads(texto).get("token")
        if texto.startswith("token="):
            return parse_qs(texto)["token"][0]
        return texto.strip('"')
    except (ValueError, KeyError, AttributeError, RecursionError):
        return None
