import { h } from './dom.js';
import { icone } from './icones.js';
import { estado, limitesMeses } from './estado.js';
import {
  lerDinheiro,
  paraCampo,
  listaMeses,
  mesExtenso,
  somaMes,
  diasEntre,
  plural,
  dinheiro,
  dataBR,
} from './util.js';

let serial = 0;
const novoId = () => `c${++serial}`;

export function botao(texto, aoClicar, { tipo = '', icon, titulo, submit, pequeno } = {}) {
  return h(
    'button',
    {
      type: submit ? 'submit' : 'button',
      class: ['botao', tipo, pequeno && 'pequeno', !texto && 'so-icone'].filter(Boolean).join(' '),
      title: titulo,
      'aria-label': texto ? null : titulo,
      onclick: aoClicar,
    },
    icon && icone(icon),
    texto && h('span', null, texto),
  );
}

function montarCampo(rotulo, controle, ajuda, classe) {
  const id = novoId();
  controle.id = id;
  const erro = h('p', { class: 'campo-erro', id: `${id}e`, hidden: true });
  const dica = ajuda && h('p', { class: 'campo-ajuda', id: `${id}a` }, ajuda);
  if (dica) controle.setAttribute('aria-describedby', `${id}a ${id}e`);
  else controle.setAttribute('aria-describedby', `${id}e`);
  const el = h(
    'div',
    { class: `campo ${classe || ''}` },
    h('label', { for: id }, rotulo),
    controle,
    dica,
    erro,
  );
  const marcarErro = (msg) => {
    erro.textContent = msg || '';
    erro.hidden = !msg;
    controle.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  controle.addEventListener('input', () => marcarErro(''));
  return {
    el,
    input: controle,
    erro: marcarErro,
    get valor() {
      return controle.value.trim();
    },
  };
}

export function campoTexto(rotulo, { valor = '', tipo = 'text', ajuda, classe, ...extra } = {}) {
  return montarCampo(
    rotulo,
    h('input', { type: tipo, value: valor ?? '', autocomplete: 'off', ...extra }),
    ajuda,
    classe,
  );
}

export function campoArea(rotulo, { valor = '', ajuda, classe, ...extra } = {}) {
  return montarCampo(rotulo, h('textarea', { rows: 3, value: valor ?? '', ...extra }), ajuda, classe);
}

export function campoSelect(rotulo, opcoes, { valor, ajuda, classe, ...extra } = {}) {
  const sel = h('select', { value: valor ?? '', ...extra }, opcoes.map(opcao));
  return montarCampo(rotulo, sel, ajuda, classe);
}

export const opcao = (o) => {
  const [v, t] = Array.isArray(o) ? o : [o, o];
  return h('option', { value: v }, t);
};

/** Campo em reais. `.centavos()` devolve inteiro, null (vazio) ou marca o erro e devolve undefined. */
export function campoDinheiro(rotulo, { valor, ajuda, classe, ...extra } = {}) {
  const c = montarCampo(
    rotulo,
    h('input', {
      type: 'text',
      inputmode: 'decimal',
      placeholder: '0,00',
      autocomplete: 'off',
      value: paraCampo(valor),
      class: 'num',
      ...extra,
    }),
    ajuda,
    `campo-dinheiro ${classe || ''}`,
  );
  c.input.addEventListener('blur', () => {
    const v = lerDinheiro(c.input.value);
    if (v !== null) c.input.value = paraCampo(v);
  });
  c.centavos = ({ obrigatorio = true, zero = false } = {}) => {
    // Valor que não foi mexido volta como veio (pode haver até lançamento negativo).
    if (valor != null && valor !== 0 && c.valor === paraCampo(valor)) return valor;
    if (!c.valor) {
      if (!obrigatorio) return null;
      c.erro('Digite o valor.');
      return undefined;
    }
    const v = lerDinheiro(c.valor);
    if (v === null) {
      c.erro('Não entendi esse valor. Escreva assim: 1.234,56');
      return undefined;
    }
    if (v === 0 && !zero) {
      c.erro('O valor precisa ser maior que zero.');
      return undefined;
    }
    return v;
  };
  return c;
}

export function caixa(texto, marcado = false, aoMudar) {
  const input = h('input', { type: 'checkbox', onchange: aoMudar });
  input.checked = marcado;
  const rotulo = h('span', null, texto);
  return { el: h('label', { class: 'caixa' }, input, rotulo), input, rotulo };
}

/** Botões de escolha única (abas e segmentos). */
export function segmentos(rotulo, opcoes, atual, aoMudar) {
  const el = h('div', { class: 'segmentos', role: 'group', 'aria-label': rotulo });
  let valor = atual;
  const botoes = opcoes.map(([v, t]) =>
    h(
      'button',
      {
        type: 'button',
        'aria-pressed': String(v === valor),
        'data-valor': v,
        onclick: () => {
          if (v === valor) return;
          el.definir(v);
          aoMudar(v);
        },
      },
      t,
    ),
  );
  el.append(...botoes);
  el.definir = (v) => {
    valor = v;
    botoes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === String(v))));
  };
  return el;
}

export function seletorMes(mes, aoMudar, rotulo = 'Mês') {
  let [de, ate] = limitesMeses();
  if (mes < de) de = mes;
  if (mes > ate) ate = mes;
  const sel = h(
    'select',
    { 'aria-label': rotulo, value: mes, onchange: () => aoMudar(sel.value) },
    listaMeses(de, ate).map((m) => opcao([m, mesExtenso(m)])),
  );
  const passo = (n, icon, titulo) => {
    const alvo = somaMes(mes, n);
    const b = botao('', () => aoMudar(alvo), { icon, titulo, tipo: 'discreto' });
    b.disabled = alvo < de || alvo > ate;
    return b;
  };
  return h(
    'div',
    { class: 'seletor-mes' },
    passo(-1, 'voltar', 'Mês anterior'),
    sel,
    passo(1, 'avancar', 'Próximo mês'),
  );
}

export const cabecalho = (titulo, ...acoes) =>
  h(
    'header',
    { class: 'cabecalho' },
    h('h1', null, titulo),
    h('div', { class: 'cabecalho-acoes' }, ...acoes),
  );

export function secao(titulo, atributos, ...filhos) {
  const { acoes, classe, nota } = atributos || {};
  return h(
    'section',
    { class: `bloco ${classe || ''}` },
    titulo &&
      h(
        'div',
        { class: 'bloco-topo' },
        h('div', null, h('h2', null, titulo), nota && h('p', { class: 'nota' }, nota)),
        acoes,
      ),
    ...filhos,
  );
}

/** Tabela que vira cartões em telas estreitas. colunas: [[rotulo, classe]] ; linhas: [[celula]] */
export function tabela(colunas, linhas, { classe = '', legenda } = {}) {
  return h(
    'table',
    { class: `tabela cartoes ${classe}` },
    legenda && h('caption', { class: 'so-leitor' }, legenda),
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        colunas.map(([r, c]) => h('th', { scope: 'col', class: c }, r)),
      ),
    ),
    h(
      'tbody',
      null,
      linhas.map((l) =>
        h(
          'tr',
          null,
          l.map((cel, i) =>
            h('td', { class: colunas[i][1], 'data-rotulo': colunas[i][0] }, h('div', null, cel)),
          ),
        ),
      ),
    ),
  );
}

function textoSituacao(l) {
  if (l.pago_em) return [l.tipo === 'entrada' ? 'Recebido' : 'Pago', 'ok', 'certo'];
  if (l.situacao === 'atrasado') {
    const dias = l.vencimento ? diasEntre(l.vencimento, estado.hoje) : 0;
    return [dias > 0 ? `Atrasado há ${plural(dias, 'dia', 'dias')}` : 'Atrasado', 'ruim', 'alerta'];
  }
  if (l.situacao === 'hoje') return ['Vence hoje', 'atencao', 'relogio'];
  return [l.tipo === 'entrada' ? 'A receber' : 'A pagar', 'neutro', 'circulo'];
}

export function selo(texto, tom, icon) {
  return h('span', { class: `selo ${tom}` }, icon && icone(icon), h('span', null, texto));
}

export function situacaoEl(l) {
  const [t, tom, icon] = textoSituacao(l);
  const el = selo(t, tom, icon);
  if (!l.pago_em) return el;
  const diferente = l.valor_pago != null && l.valor_pago !== l.valor;
  return h(
    'span',
    { class: 'situacao' },
    el,
    h('small', null, `em ${dataBR(l.pago_em)}${diferente ? ` (previsto ${dinheiro(l.valor)})` : ''}`),
  );
}

export const carregando = () =>
  h(
    'div',
    { class: 'estado', role: 'status' },
    h('span', { class: 'girando', 'aria-hidden': 'true' }),
    h('p', null, 'Carregando...'),
  );

export const vazio = (titulo, texto, acao) =>
  h('div', { class: 'estado vazio' }, h('h3', null, titulo), texto && h('p', null, texto), acao);

export const erroTela = (erro, tentar) =>
  h(
    'div',
    { class: 'estado erro', role: 'alert' },
    icone('alerta'),
    h('h2', null, 'Não consegui abrir esta parte'),
    h('p', null, erro?.message || 'Erro inesperado.'),
    tentar && botao('Tentar de novo', tentar, { tipo: 'principal' }),
  );

export function aviso(texto, { acao, tom = '', duracao } = {}) {
  const caixaAvisos = document.getElementById('avisos');
  const el = h('div', { class: `aviso ${tom}`, role: tom === 'ruim' ? 'alert' : null }, h('p', null, texto));
  let relogio;
  const sumir = () => {
    clearTimeout(relogio);
    el.classList.add('saindo');
    setTimeout(() => el.remove(), 200);
  };
  const contar = () => {
    clearTimeout(relogio);
    relogio = setTimeout(sumir, duracao || (acao ? 12000 : tom === 'ruim' ? 8000 : 4500));
  };
  if (acao) {
    el.append(
      botao(
        acao.rotulo,
        () => {
          sumir();
          acao.fazer();
        },
        { pequeno: true },
      ),
    );
  }
  el.append(botao('', sumir, { icon: 'fechar', titulo: 'Fechar aviso', tipo: 'discreto', pequeno: true }));
  el.addEventListener('pointerenter', () => clearTimeout(relogio));
  el.addEventListener('pointerleave', contar);
  el.addEventListener('focusin', () => clearTimeout(relogio));
  el.addEventListener('focusout', contar);
  caixaAvisos.append(el);
  while (caixaAvisos.children.length > 3) caixaAvisos.firstChild.remove();
  contar();
}

const avisarErro = (e) => aviso(e?.message || 'Alguma coisa não deu certo.', { tom: 'ruim' });

/**
 * Formulário em <dialog>. `aoEnviar(ev)` fecha a janela quando não devolve false.
 * Erros da API aparecem dentro da janela. Esc fecha; Ctrl+Enter salva.
 */
export function janela({
  titulo,
  corpo,
  rotulo = 'Salvar',
  perigo,
  gaveta,
  semAnimacao,
  extras = [],
  aoEnviar,
  aoFechar,
}) {
  const erro = h('p', { class: 'form-erro', role: 'alert', hidden: true });
  const enviar = botao(rotulo, null, { submit: true, tipo: perigo ? 'perigo' : 'principal' });
  const idTitulo = novoId();
  const form = h(
    'form',
    { novalidate: true },
    h(
      'div',
      { class: 'janela-topo' },
      h('h2', { id: idTitulo }, titulo),
      botao('', () => d.close(), { icon: 'fechar', titulo: 'Fechar (Esc)', tipo: 'discreto' }),
    ),
    h('div', { class: 'janela-corpo' }, corpo),
    erro,
    h(
      'div',
      { class: 'janela-acoes' },
      enviar,
      ...extras,
      botao('Cancelar', () => d.close(), { tipo: 'discreto' }),
    ),
  );
  const d = h(
    'dialog',
    {
      class: `janela ${gaveta ? 'gaveta' : ''} ${semAnimacao ? 'sem-animacao' : ''}`,
      'aria-labelledby': idTitulo,
    },
    form,
  );
  let ocupado = false;
  const mostrarErro = (msg) => {
    erro.textContent = msg || '';
    erro.hidden = !msg;
  };
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (ocupado) return;
    ocupado = true;
    enviar.disabled = true;
    mostrarErro('');
    try {
      if ((await aoEnviar(ev)) !== false) d.close();
      else form.querySelector('[aria-invalid="true"]')?.focus();
    } catch (e) {
      mostrarErro(e.message);
    } finally {
      ocupado = false;
      enviar.disabled = false;
    }
  });
  form.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      form.requestSubmit(enviar);
    }
  });
  d.addEventListener('close', () => {
    aoFechar?.();
    setTimeout(() => d.remove(), 250);
  });
  document.body.append(d);
  d.showModal();
  (
    d.querySelector('[autofocus]') ||
    d.querySelector('.janela-corpo input, .janela-corpo select, .janela-corpo textarea') ||
    enviar
  ).focus();
  return { el: d, form, enviar, mostrarErro, fechar: () => d.close() };
}

/** Pergunta de sim ou não. Resolve true se confirmou. */
export function confirmar({ titulo, texto, lista, rotulo = 'Confirmar', perigo }) {
  return new Promise((resolver) => {
    let sim = false;
    janela({
      titulo,
      rotulo,
      perigo,
      corpo: [texto && h('p', null, texto), lista],
      aoEnviar: () => {
        sim = true;
      },
      aoFechar: () => resolver(sim),
    });
  });
}

/**
 * Chama `fn({})`. Se o programa avisar que é repetido, pergunta e chama `fn({ forcar: true })`.
 * Devolve false se a pessoa desistir.
 */
export async function comConfirmacao(fn) {
  try {
    await fn({});
    return true;
  } catch (e) {
    if (e.status !== 409 || e.dados?.erro !== 'duplicado') throw e;
    if (!(await confirmar({ titulo: 'Parece repetido', texto: e.message, rotulo: 'Registrar mesmo assim' })))
      return false;
    await fn({ forcar: true });
    return true;
  }
}

/** Executa uma ação com aviso de erro; devolve true se deu certo. */
export async function tentar(fn) {
  try {
    await fn();
    return true;
  } catch (e) {
    avisarErro(e);
    return false;
  }
}
