"""O app na Vercel: login, sessão e a mesma API do programa local, sobre o Postgres."""

import json
import os
import time
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, parse_qsl, quote, unquote, urlencode, urlsplit

from . import acesso, api, nuvem, servidor

TOKEN = "nuvem"
LIMITE_CORPO = 4 * 1024 * 1024  # a Vercel recusa corpos maiores
PUBLICOS = ("/entrar.html", "/js/entrar.js", "/js/tema.js", "/app.css")
WEB = (Path(__file__).resolve().parent.parent / "web").resolve()


def caminho_original(caminho):
    """A reescrita da Vercel entrega /api/index?_p=<caminho pedido>&<consulta original>."""
    url = urlsplit(caminho)
    if url.path != "/api/index":
        return caminho
    consulta = parse_qsl(url.query, keep_blank_values=True)
    pedido = next((v for k, v in consulta if k == "_p"), "/")
    resto = urlencode([(k, v) for k, v in consulta if k != "_p"])
    return quote(pedido) + (f"?{resto}" if resto else "")


def variavel(nome):
    # gravada pelo PowerShell, a variável pode vir com BOM na frente
    return os.environ[nome].strip(" \t\r\n\ufeff")


def ler_credenciais(corpo):
    dados = json.loads(corpo)
    usuario, senha = dados["usuario"].strip().lower(), dados["senha"]
    if not isinstance(senha, str) or len(senha) > 200:
        raise ValueError("senha inválida")
    return usuario, senha


def ler_falhas(conn, chave):
    linha = conn.execute("SELECT falhas, ate FROM tentativa WHERE ip=?", (chave,)).fetchone()
    return (linha["falhas"], linha["ate"]) if linha else (0, 0)


def gravar_falhas(conn, chave, falhas, ate):
    conn.execute(
        "INSERT INTO tentativa(ip, falhas, ate) VALUES(?, ?, ?) "
        "ON CONFLICT(ip) DO UPDATE SET falhas=excluded.falhas, ate=excluded.ate",
        (chave, falhas, ate),
    )


class PedidoNuvem(servidor.Pedido):
    esquema_conferido = False

    def setup(self):
        super().setup()
        self.server = SimpleNamespace(web=WEB, token=TOKEN, vigia=servidor.Vigia())

    def end_headers(self):
        self.send_header("Strict-Transport-Security", "max-age=31536000")
        for nome, valor, idade in getattr(self, "cookies_novos", ()):
            self.send_header(
                "Set-Cookie", f"{nome}={valor}; Path=/; Max-Age={idade}; HttpOnly; Secure; SameSite=Strict"
            )
        super().end_headers()

    def banco(self):
        return closing(nuvem.conectar(variavel("BANCO_URL")))

    def cookie(self, nome):
        try:
            achado = SimpleCookie(self.headers.get("Cookie", "")).get(nome)
        except CookieError:
            return ""
        return achado.value if achado else ""

    def logado(self, conn):
        valor = self.cookie("sessao")
        linha = conn.execute("SELECT hash FROM acesso").fetchone()
        if not (linha and acesso.cookie_valido(valor, variavel("SEGREDO"), linha["hash"], time.time())):
            return False
        return not conn.execute("SELECT 1 FROM revogado WHERE cookie=?", (valor,)).fetchone()

    def sair(self):
        with self.banco() as conn, conn:
            if self.logado(conn):
                conn.execute("DELETE FROM revogado WHERE ate<=?", (time.time(),))
                conn.execute(
                    "INSERT INTO revogado(cookie, ate) VALUES(?, ?) ON CONFLICT DO NOTHING",
                    (self.cookie("sessao"), time.time() + acesso.DURACAO),
                )
        self.cookies_novos = [("sessao", "", 0)]
        return self.json(200, {"ok": True})

    def tratar(self):
        self.cookies_novos = []
        try:
            self.path = caminho_original(self.path)
            tamanho = self.headers.get("Content-Length", "0")
            if tamanho.isdigit() and int(tamanho) > LIMITE_CORPO:
                return self.erro(413, "grande", "O arquivo é grande demais.")
            corpo = self.ler_corpo()
            if corpo is None:
                return
            url = urlsplit(self.path)
            if url.path.startswith("/api/"):
                return self.tratar_api(url, corpo)
            if self.command == "POST" and url.path == "/entrar":
                return self.entrar(corpo)
            if self.command == "POST" and url.path == "/sair":
                return self.sair()
            if self.command != "GET":
                return self.erro(404, "nao_encontrado", "Endereço não encontrado.")
            if url.path == "/ping":
                return self.json(200, {"app": servidor.APP})
            caminho = unquote(url.path)
            if caminho in PUBLICOS or caminho.startswith("/fontes/"):
                return self.arquivo(caminho)
            with self.banco() as conn, conn:
                dentro = self.logado(conn)
            if caminho == "/":
                return self.arquivo("/" if dentro else "/entrar.html")
            return self.arquivo(caminho) if dentro else self.erro(401, "sessao", "Entre de novo.")
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except Exception as erro:  # nunca mostrar detalhes técnicos (nem o endereço do banco)
            print(f"{self.command} {urlsplit(self.path).path[:80]!r}: {servidor.descrever_erro(erro)}")
            self.erro(500, "interno", "Alguma coisa deu errado. Tente de novo.")

    def entrar(self, corpo):
        try:
            usuario, senha = ler_credenciais(corpo)
        except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
            return self.erro(400, "invalido", "Preencha usuário e senha.")
        with self.banco() as conn, conn:
            conn.travar()
            falha = self.tentar_login(conn, usuario, senha)
        return self.erro(*falha) if falha else self.json(200, {"ok": True})

    def tentar_login(self, conn, usuario, senha):
        """Prepara os cookies e devolve None ou, se não entrou, os dados do erro."""
        ip = acesso.rede(self.headers.get("x-forwarded-for", self.client_address[0]).split(",")[0].strip())
        agora = time.time()
        conn.execute("DELETE FROM tentativa WHERE ate<=?", (agora,))
        falhas, _ = ler_falhas(conn, ip)
        falhas_gerais, fim_da_janela = ler_falhas(conn, "*")
        linha = conn.execute("SELECT usuario, hash FROM acesso").fetchone()
        segredo = variavel("SEGREDO")
        segredo_aparelho = segredo + "|aparelho"

        # Um ataque espalhado não pode trancar para fora o aparelho em que a pessoa já entrou.
        conhecido = bool(linha) and acesso.cookie_valido(
            self.cookie("aparelho"), segredo_aparelho, linha["hash"], agora
        )
        if falhas >= acesso.MAXIMO_ERROS or (falhas_gerais >= acesso.MAXIMO_GERAL and not conhecido):
            return 429, "bloqueado", "Muitas tentativas. Espere 15 minutos."
        if not (linha and acesso.confere(senha, linha["hash"]) and usuario == linha["usuario"]):
            gravar_falhas(conn, ip, falhas + 1, agora + acesso.BLOQUEIO)
            gravar_falhas(conn, "*", falhas_gerais + 1, fim_da_janela or agora + acesso.JANELA_GERAL)
            return 401, "login", "Usuário ou senha não conferem."

        conn.execute("DELETE FROM tentativa WHERE ip=?", (ip,))
        self.cookies_novos = [
            ("sessao", acesso.criar_cookie(segredo, linha["hash"], agora), acesso.DURACAO),
            ("aparelho", acesso.criar_cookie(segredo_aparelho, linha["hash"], agora), acesso.DURACAO),
        ]
        return None

    def tratar_api(self, url, corpo):
        import psycopg

        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            with self.banco() as conn, conn:
                if self.headers.get("X-Token") != TOKEN or not self.logado(conn):
                    return self.erro(401, "sessao", "Entre de novo.")
                conn.travar()
                # publicar de novo não roda o migrar.py: cada instância cria as tabelas que ainda faltarem
                if not PedidoNuvem.esquema_conferido:
                    nuvem.criar_esquema(conn)
                status, resultado = api.despachar(self.command, url.path, conn, None, query, corpo)
            PedidoNuvem.esquema_conferido = True  # só depois de gravado
        except api.Erro as erro:
            return self.json(erro.status, erro.corpo)
        except (psycopg.IntegrityError, psycopg.DataError, OverflowError, UnicodeError):
            return self.erro(400, "invalido", "Algum dado enviado não é válido.")
        if isinstance(resultado, api.Arquivo):
            return self.responder(status, resultado.conteudo, resultado.tipo, resultado.nome)
        return self.json(status, resultado)
