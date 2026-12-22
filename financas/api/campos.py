"""Erros da API e validação do que chega nos pedidos."""

import re
from datetime import date

MAIOR_VALOR = 10**11  # R$ 1 bilhão em centavos


class Erro(Exception):
    def __init__(self, status, erro, mensagem, **extra):
        super().__init__(mensagem)
        self.status = status
        self.corpo = {"erro": erro, "mensagem": mensagem, **extra}


def invalido(mensagem):
    return Erro(400, "invalido", mensagem)


def v_texto(maximo=200, vazio=False):
    def validar(v):
        if v is None and vazio:
            return ""
        if not isinstance(v, str):
            raise ValueError("precisa ser um texto")
        # nulo ou metade de um par UTF-16 ("surrogate") não podem ser gravados
        if "\x00" in v or any("\ud800" <= letra <= "\udfff" for letra in v):
            raise ValueError("tem caracteres inválidos")
        v = v.strip()
        if not v and not vazio:
            raise ValueError("não pode ficar em branco")
        if len(v) > maximo:
            raise ValueError(f"tem mais de {maximo} letras")
        return v

    return validar


def v_inteiro(minimo, maximo):
    def validar(v):
        if isinstance(v, str) and re.fullmatch(r"-?\d{1,15}", v):
            v = int(v)
        if type(v) is not int or not minimo <= v <= maximo:
            raise ValueError(f"precisa ser um número inteiro entre {minimo} e {maximo}")
        return v

    return validar


def v_centavos(minimo=0):
    def validar(v):
        if type(v) is not int or not minimo <= v <= MAIOR_VALOR:
            raise ValueError("precisa ser um valor válido, em centavos")
        return v

    return validar


def v_data(v):
    if not isinstance(v, str) or not re.fullmatch(r"20\d\d-\d\d-\d\d", v):
        raise ValueError("precisa ser uma data válida (AAAA-MM-DD)")
    try:
        date.fromisoformat(v)
    except ValueError:
        raise ValueError("não existe no calendário") from None
    return v


def v_mes(v):
    if not isinstance(v, str) or not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", v):
        raise ValueError("precisa ser um mês válido (AAAA-MM)")
    return v


def v_bool(v):
    if v in (True, False, 0, 1) and type(v) in (bool, int):
        return bool(v)
    raise ValueError("precisa ser sim ou não")


def v_um_de(*opcoes):
    def validar(v):
        if v not in opcoes:
            raise ValueError("precisa ser um destes: " + ", ".join(opcoes))
        return v

    return validar


def v_ids(v):
    if not isinstance(v, list) or not 1 <= len(v) <= 500 or any(type(x) is not int or x < 1 for x in v):
        raise ValueError("precisa ser uma lista de itens")
    return list(dict.fromkeys(v))


v_tipo = v_um_de("entrada", "despesa")
v_id = v_inteiro(1, 2**62)

NOMES = {
    "descricao": "Descrição",
    "categoria": "Categoria",
    "detalhe": "Detalhe",
    "mes": "Mês",
    "vencimento": "Vencimento",
    "valor": "Valor",
    "pago_em": "Dia do pagamento",
    "valor_pago": "Valor pago",
    "data": "Data",
    "nome": "Nome",
    "tipo": "Tipo",
    "dia": "Dia",
    "inicio": "Início",
    "fim": "Fim",
    "falta": "Quanto falta",
    "ids": "Itens",
    "a_partir": "A partir de",
    "parcelas": "Parcelas",
    "repetir": "Repetir",
}


def campo(dados, nome, validar, padrao=..., nulo=False):
    """Lê um campo. Sem `padrao`, é obrigatório. Com `nulo`, aceita null."""
    if nome not in dados or (dados[nome] is None and (nulo or padrao is not ...)):
        if nome in dados and nulo:
            return None
        if padrao is not ...:
            return padrao
        raise invalido(f"Preencha o campo {NOMES.get(nome, nome)}.")
    try:
        return validar(dados[nome])
    except ValueError as erro:
        raise invalido(f"{NOMES.get(nome, nome)}: {erro}.") from None


def presentes(dados, regras_campos):
    """Para alterações parciais: valida apenas o que veio. regras_campos = {nome: (validador, aceita null)}."""
    return {
        nome: campo(dados, nome, validar, nulo=nulo)
        for nome, (validar, nulo) in regras_campos.items()
        if nome in dados
    }


PERIODO = {
    "inicio": (v_mes, False),
    "fim": (v_mes, True),
    "parcela_inicial": (v_inteiro(1, 600), True),
    "parcela_total": (v_inteiro(1, 600), True),
}


def conferir_periodo(dados):
    """Regras comuns a modelos de despesas divididas e programadas."""
    if dados["fim"] and dados["fim"] < dados["inicio"]:
        raise invalido("O fim não pode vir antes do início.")
    if dados["parcela_total"]:
        dados["parcela_inicial"] = dados["parcela_inicial"] or 1
        if dados["parcela_inicial"] > dados["parcela_total"]:
            raise invalido("A parcela inicial é maior que o total de parcelas.")
    elif dados["parcela_inicial"]:
        raise invalido("Informe o total de parcelas.")
    return dados
