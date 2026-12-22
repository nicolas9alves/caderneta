// Depois de uma baixa, estorno, exclusão ou edição a tela é redesenhada: devolve o foco do teclado
// ao botão equivalente da mesma linha ou, se ela saiu da lista, da seguinte (senão, da anterior).
// Cada linha com botões leva data-linha com um identificador estável.

/** Chamar antes de redesenhar. Devolve a função que restaura o foco, ou null se não há o que fazer. */
export function guardarFoco(raiz) {
  const ativo = document.activeElement;
  if (!ativo || !raiz.contains(ativo)) return null;
  const caixa = ativo.closest('[data-linha]');
  const linhas = [...raiz.querySelectorAll('[data-linha]')].map((el) => el.dataset.linha);
  const posicao = caixa ? [...caixa.querySelectorAll('button')].indexOf(ativo) : -1;
  const i = caixa ? linhas.indexOf(caixa.dataset.linha) : -1;
  return () => {
    if (ativo.isConnected) return;
    const candidatas = i < 0 ? [] : [...linhas.slice(i), ...linhas.slice(0, i).reverse()];
    for (const chave of candidatas) {
      const botoes = raiz.querySelector(`[data-linha="${chave}"]`)?.querySelectorAll('button');
      if (botoes?.length) {
        botoes[Math.max(0, Math.min(posicao, botoes.length - 1))].focus();
        return;
      }
    }
    raiz.focus({ preventScroll: true });
  };
}
