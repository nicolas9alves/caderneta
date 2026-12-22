"""O que as rotas compartilham: registro, acesso ao banco e resposta em arquivo."""

import json
import re
from functools import cached_property

from .. import db, regras
from .campos import Erro, campo, invalido, v_texto

CAMPOS_DA_TELA = (
    "id",
    "tipo",
    "descricao",
    "categoria",
    "detalhe",
    "mes",
    "vencimento",
    "valor",
    "pago_em",
    "valor_pago",
    "parcela_n",
    "parcela_total",
    "serie",
    "dividida",
)


class Arquivo:
    def __init__(self, conteudo, tipo, nome):
        self.conteudo, self.tipo, self.nome = conteudo, tipo, nome


class Contexto:
    def __init__(self, conn, pasta, query, bruto, ids):
        self.conn, self.pasta, self.query, self.bruto, self.ids = conn, pasta, query, bruto, ids
        self.hoje = regras.hoje().isoformat()
        self.mes_atual = self.hoje[:7]

    @cached_property
    def corpo(self):
        if not self.bruto:
            return {}
        try:
            dados = json.loads(self.bruto.decode("utf-8"))
        except (ValueError, RecursionError):
            dados = None
        if not isinstance(dados, dict):
            raise invalido("Não consegui entender os dados enviados.")
        return dados

    def todos(self, sql, params=()):
        return [dict(r) for r in self.conn.execute(sql, params)]

    def um(self, tabela, id_):
        linha = self.conn.execute(f"SELECT * FROM {tabela} WHERE id=?", (id_,)).fetchone()
        if not linha:
            raise Erro(404, "nao_encontrado", "Esse item não existe mais. Atualize a tela.")
        return dict(linha)

    def inserir(self, tabela, dados):
        colunas = ", ".join(dados)
        marcas = ", ".join("?" * len(dados))
        return self.conn.execute(
            f"INSERT INTO {tabela}({colunas}) VALUES({marcas}) RETURNING id", list(dados.values())
        ).fetchone()[0]

    def atualizar(self, tabela, id_, dados):
        if dados:
            campos = ", ".join(f"{c}=?" for c in dados)
            self.conn.execute(f"UPDATE {tabela} SET {campos} WHERE id=?", [*dados.values(), id_])

    def apagar(self, tabela, id_):
        self.conn.execute(f"DELETE FROM {tabela} WHERE id=?", (id_,))

    def lancamentos(self, onde="1=1", params=()):
        return self.todos(f"SELECT * FROM lancamento WHERE {onde}", params)

    def para_tela(self, lanc):
        return {**{c: lanc[c] for c in CAMPOS_DA_TELA}, "situacao": regras.situacao(lanc, self.hoje)}

    def lista_para_tela(self, lancs):
        ordenados = sorted(lancs, key=lambda lanc: (lanc["vencimento"] or lanc["mes"] + "-99", lanc["id"]))
        return [self.para_tela(lanc) for lanc in ordenados]

    def config(self):
        return db.ler_config(self.conn)

    def categoria(self, dados, tipo, atual=None):
        nome = campo(dados, "categoria", v_texto(60))
        if nome != atual and nome not in self.config()[f"categorias_{tipo}"]:
            raise invalido("Escolha uma categoria da lista.")
        return nome


ROTAS = []


def rota(metodo, caminho):
    def registrar(funcao):
        ROTAS.append((metodo, re.compile(caminho.replace("{id}", r"(\d{1,18})") + r"\Z"), funcao))
        return funcao

    return registrar


def despachar(metodo, caminho, conn, pasta, query, bruto):
    """Devolve (status, dict ou Arquivo)."""
    for m, padrao, funcao in ROTAS:
        achado = padrao.match(caminho)
        if m != metodo or not achado:
            continue
        resultado = funcao(Contexto(conn, pasta, query, bruto, [int(x) for x in achado.groups()]))
        return resultado if isinstance(resultado, tuple) else (200, resultado)
    raise Erro(404, "nao_encontrado", "Endereço não encontrado.")
