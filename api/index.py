import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from financas.web_nuvem import PedidoNuvem  # noqa: E402


class handler(PedidoNuvem):
    pass
