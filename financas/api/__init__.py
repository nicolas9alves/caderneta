"""API de /api/*. Importar cada módulo registra as rotas dele."""

from . import arquivos, dividas, divisao, lancamentos, programadas, relatorios
from .base import ROTAS, Arquivo, despachar
from .campos import Erro

__all__ = [
    "ROTAS",
    "Arquivo",
    "Erro",
    "arquivos",
    "despachar",
    "dividas",
    "divisao",
    "lancamentos",
    "programadas",
    "relatorios",
]
