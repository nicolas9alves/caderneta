// Dar baixa, estornar e excluir: usado por Painel, Lançamentos e A pagar e receber.
import { h } from './dom.js';
import { api } from './api.js';
import { estado, avisarMudanca } from './estado.js';
import { janela, campoTexto, campoDinheiro, caixa, aviso, confirmar, tentar, botao } from './ui.js';
import { dinheiro, lerDinheiro, plural, dataBR } from './util.js';
import { abrirLancamento } from './lancar.js';

export function abrirBaixa(lancamentos) {
  const varios = lancamentos.length > 1;
  const [l] = lancamentos;
  const entradas = lancamentos.every((x) => x.tipo === 'entrada');
  const verbo = entradas ? 'recebeu' : 'pagou';
  const data = campoTexto(varios ? 'Em que dia?' : `Em que dia você ${verbo}?`, {
    tipo: 'date',
    valor: estado.hoje,
    required: true,
  });
  const corpo = [];
  let valor, resto, nota;

  if (varios) {
    const soma = lancamentos.reduce((t, x) => t + x.valor, 0);
    corpo.push(
      h(
        'p',
        null,
        `${plural(lancamentos.length, 'conta', 'contas')} no total de `,
        h('strong', { class: 'num' }, dinheiro(soma)),
        '. Cada uma será baixada pelo próprio valor.',
      ),
      h(
        'ul',
        { class: 'lista-simples' },
        lancamentos.map((x) =>
          h('li', null, h('span', null, x.descricao), h('span', { class: 'num' }, dinheiro(x.valor))),
        ),
      ),
      data.el,
    );
  } else {
    valor = campoDinheiro(entradas ? 'Quanto você recebeu?' : 'Quanto você pagou?', { valor: l.valor });
    resto = caixa('O restante continua em aberto', true);
    nota = h('p', { class: 'nota-valor', 'aria-live': 'polite' });
    const atualizar = () => {
      const v = lerDinheiro(valor.input.value);
      const falta = v === null ? 0 : l.valor - v;
      resto.el.hidden = !(falta > 0);
      if (falta > 0) {
        resto.rotulo.textContent = `O restante (${dinheiro(falta)}) continua em aberto`;
        nota.textContent = resto.input.checked
          ? ''
          : `Sem marcar, os ${dinheiro(falta)} entram como desconto e a conta fica quitada.`;
      } else {
        nota.textContent =
          falta < 0 ? `${dinheiro(-falta)} a mais que o previsto (juros, multa ou acréscimo).` : '';
      }
    };
    valor.input.addEventListener('input', atualizar);
    resto.input.addEventListener('change', atualizar);
    corpo.push(
      h(
        'p',
        { class: 'resumo-conta' },
        h('strong', null, l.descricao),
        h(
          'span',
          null,
          `${l.vencimento ? `vence em ${dataBR(l.vencimento)}` : 'sem data de vencimento'}, valor ${dinheiro(l.valor)}`,
        ),
      ),
      data.el,
      valor.el,
      resto.el,
      nota,
    );
    atualizar();
  }

  janela({
    titulo: entradas ? 'Dar baixa no recebimento' : 'Dar baixa',
    rotulo: 'Confirmar baixa',
    corpo,
    aoEnviar: async () => {
      if (!data.valor) {
        data.erro('Escolha o dia.');
        return false;
      }
      const pedido = { ids: lancamentos.map((x) => x.id), pago_em: data.valor };
      if (!varios) {
        const v = valor.centavos({ zero: l.valor === 0 });
        if (v === undefined) return false;
        pedido.valor_pago = v;
        if (v < l.valor) pedido.manter_resto = resto.input.checked;
      }
      await api('POST', '/api/baixa', pedido);
      aviso(
        varios
          ? `Baixa feita em ${plural(lancamentos.length, 'conta', 'contas')}.`
          : `Baixa feita: ${l.descricao}.`,
      );
      avisarMudanca();
      return true;
    },
  });
}

export async function estornar(l) {
  const ok = await confirmar({
    titulo: 'Estornar a baixa?',
    texto: `"${l.descricao}" volta a ficar em aberto. Se você deixou um restante em aberto nesta baixa e ele ainda não foi pago, ele é somado de volta.`,
    rotulo: 'Estornar',
  });
  if (ok && (await tentar(() => api('POST', '/api/estorno', { id: l.id })))) {
    aviso(`Baixa estornada: ${l.descricao}.`);
    avisarMudanca();
  }
}

async function apagar(l, escopo) {
  const r = await api('DELETE', `/api/lancamentos/${l.id}${escopo ? `?escopo=${escopo}` : ''}`);
  const removidos = r.removidos || [];
  aviso(removidos.length > 1 ? `${removidos.length} lançamentos excluídos.` : `Excluído: ${l.descricao}.`, {
    acao: {
      rotulo: 'Desfazer',
      fazer: async () => {
        if (await tentar(() => api('POST', '/api/lancamentos/restaurar', { itens: removidos }))) {
          aviso('Pronto, voltou como estava.');
          avisarMudanca();
        }
      },
    },
  });
  avisarMudanca();
}

export function excluir(l) {
  if (!l.serie) {
    tentar(() => apagar(l));
    return;
  }
  const radio = (valor, texto, marcado) => {
    const i = h('input', { type: 'radio', name: 'escopo', value: valor });
    i.checked = marcado;
    return h('label', { class: 'caixa' }, i, h('span', null, texto));
  };
  const grupo = h(
    'fieldset',
    null,
    h('legend', null, `"${l.descricao}" se repete em outros meses. O que excluir?`),
    radio('este', 'Só este mês', true),
    radio('proximos', 'Este e os próximos'),
  );
  janela({
    titulo: 'Excluir lançamento',
    rotulo: 'Excluir',
    perigo: true,
    corpo: grupo,
    aoEnviar: async () => {
      await apagar(l, grupo.querySelector('input:checked').value);
    },
  });
}

/** Botões de uma linha de lançamento. */
export function acoesDe(l, { completas = true } = {}) {
  return h(
    'div',
    { class: 'acoes', 'data-linha': `l${l.id}` },
    l.pago_em
      ? botao('Estornar', () => estornar(l), { icon: 'estornar', pequeno: true })
      : botao('Dar baixa', () => abrirBaixa([l]), { icon: 'certo', pequeno: true, tipo: 'principal' }),
    completas &&
      botao('', () => abrirLancamento({ existente: l }), {
        icon: 'editar',
        titulo: `Editar ${l.descricao}`,
        pequeno: true,
        tipo: 'discreto',
      }),
    completas &&
      botao('', () => excluir(l), {
        icon: 'excluir',
        titulo: `Excluir ${l.descricao}`,
        pequeno: true,
        tipo: 'discreto',
      }),
  );
}
