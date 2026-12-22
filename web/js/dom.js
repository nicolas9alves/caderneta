// Criação de elementos sem innerHTML: todo texto entra como nó de texto (já escapado).

const SVG = 'http://www.w3.org/2000/svg';

function aplicar(el, atributos, filhos) {
  let valor;
  for (const [chave, v] of Object.entries(atributos || {})) {
    if (v == null || v === false) continue;
    if (chave.startsWith('on')) el.addEventListener(chave.slice(2), v);
    else if (chave === 'estilo') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (chave === 'value')
      valor = v; // só depois dos filhos (select)
    else el.setAttribute(chave, v === true ? '' : v);
  }
  for (const f of filhos.flat(Infinity)) {
    if (f == null || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  if (valor !== undefined) el.value = valor;
  return el;
}

export const h = (tag, atributos, ...filhos) => aplicar(document.createElement(tag), atributos, filhos);
export const s = (tag, atributos, ...filhos) =>
  aplicar(document.createElementNS(SVG, tag), atributos, filhos);
