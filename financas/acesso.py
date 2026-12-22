"""Senha (só o hash) e cookie de sessão assinado."""

import hashlib
import hmac
import ipaddress
import secrets

DURACAO = 90 * 24 * 3600
MAXIMO_ERROS, BLOQUEIO = 5, 15 * 60
MAXIMO_GERAL, JANELA_GERAL = 50, 3600  # soma de todos os endereços: segura ataque espalhado


def rede(ip):
    """Em IPv6 quem ataca tem um /64 inteiro para trocar de endereço."""
    try:
        endereco = ipaddress.ip_address(ip)
    except ValueError:
        return ip[:60]
    return (
        str(ipaddress.ip_network(f"{endereco}/64", strict=False)) if endereco.version == 6 else str(endereco)
    )


def _scrypt(senha, sal):
    return hashlib.scrypt(senha.encode("utf-8"), salt=sal, n=2**14, r=8, p=1)


def gerar_hash(senha):
    sal = secrets.token_bytes(16)
    return f"{sal.hex()}${_scrypt(senha, sal).hex()}"


def confere(senha, guardado):
    sal, esperado = guardado.split("$")
    return hmac.compare_digest(_scrypt(senha, bytes.fromhex(sal)).hex(), esperado)


def _assinar(segredo, hash_, base):
    # o hash entra na assinatura: trocar a senha derruba as sessões abertas
    return hmac.new(segredo.encode(), f"{base}|{hash_}".encode(), "sha256").hexdigest()


def criar_cookie(segredo, hash_, agora):
    base = f"{int(agora) + DURACAO}.{secrets.token_hex(8)}"  # o sorteio permite revogar um sem os outros
    return f"{base}.{_assinar(segredo, hash_, base)}"


def cookie_valido(cookie, segredo, hash_, agora):
    base, _, assinatura = (cookie or "").rpartition(".")
    expira = base.partition(".")[0]
    if not (expira.isascii() and expira.isdigit() and len(expira) < 15) or int(expira) < agora:
        return False
    return hmac.compare_digest(assinatura.encode(), _assinar(segredo, hash_, base).encode())


def definir(conn, usuario, senha):
    conn.execute("DELETE FROM acesso")
    conn.execute(
        "INSERT INTO acesso(usuario, hash) VALUES(?, ?)", (usuario.strip().lower(), gerar_hash(senha))
    )
