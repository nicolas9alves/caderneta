// A pagar e receber: tudo que está em aberto, do mais urgente ao mais distante.
import { h } from './dom.js';
import { buscar } from './api.js';
import { estado } from './estado.js';
import { cabecalho, segmentos, secao, vazio, botao, situacaoEl } from './ui.js';
import { acoesDe, abrirBaixa } from './acoes.js';
import { dinheiro, dataBR, mesExtenso, diasEntre, totaisDe, plural } from './util.js';

const PAGINA = 20;

const linha = (l) =>
  h(
    'li',
    null,
    h(
      'div',
      { class: 'conta-info' },
      h('strong', null, l.descricao),
      h(
        'span',
        null,
        `${l.vencimento ? dataBR(l.vencimento) : `sem data, ${mesExtenso(l.mes).toLowerCase()}`}, ${l.categoria}${l.tipo === 'entrada' ? ', entrada' : ''}`,
      ),
      situacaoEl(l),
    ),
    h(
      'span',
      { class: `conta-valor num ${l.tipo === 'entrada' ? 'entrada' : ''}` },
      l.tipo === 'entrada' ? '+ ' : '',
      dinheiro(l.valor),
    ),
    acoesDe(l),
  );

function grupo(titulo, itens, { tom = '', loteAtivo, nota } = {}) {
  if (!itens.length) return null;
  const t = totaisDe(itens);
  const resumo = [
    t.a_pagar && `${dinheiro(t.a_pagar)} a pagar`,
    t.a_receber && `${dinheiro(t.a_receber)} a receber`,
  ]
    .filter(Boolean)
    .join(' e ');
  const lista = h('ul', { class: 'lista-contas' });
  let mostrados = 0;
  const mais = botao('Mostrar mais', () => acrescentar(), { tipo: 'discreto' });
  function acrescentar() {
    lista.append(...itens.slice(mostrados, mostrados + PAGINA).map(linha));
    mostrados = Math.min(itens.length, mostrados + PAGINA);
    mais.hidden = mostrados >= itens.length;
    mais.querySelector('span').textContent = `Mostrar mais (faltam ${itens.length - mostrados})`;
  }
  acrescentar();
  const despesas = itens.filter((l) => l.tipo === 'despesa');
  return secao(
    `${titulo} (${itens.length})`,
    {
      classe: tom,
      nota: nota || resumo,
      acoes:
        loteAtivo &&
        despesas.length > 1 &&
        botao(`Dar baixa nas ${despesas.length} contas`, () => abrirBaixa(despesas), { pequeno: true }),
    },
    lista,
    mais,
  );
}

export async function render({ params, guardar }) {
  const r = await buscar('/api/lancamentos', { situacao: 'aberto' });
  let tipo = params.tipo || 'tudo';
  const corpo = h('div', { class: 'grupos' });

  function desenhar() {
    const itens = r.itens
      .filter((l) => tipo === 'tudo' || l.tipo === tipo)
      .sort((a, b) => (a.vencimento || `${a.mes}-99`).localeCompare(b.vencimento || `${b.mes}-99`));
    if (!itens.length) {
      corpo.replaceChildren(
        vazio('Nada em aberto', 'Quando houver contas a pagar ou valores a receber, eles aparecem aqui.'),
      );
      return;
    }
    const atrasados = itens.filter((l) => l.situacao === 'atrasado');
    const hoje = itens.filter((l) => l.situacao === 'hoje');
    const dias = (l) => (l.vencimento ? diasEntre(estado.hoje, l.vencimento) : null);
    // Conta zerada não atrasa: se a data já passou, fica à parte para ser preenchida ou excluída.
    const semValor = itens.filter((l) => l.valor === 0 && dias(l) !== null && dias(l) < 0);
    const semana = itens.filter(
      (l) => l.situacao === 'aberto' && dias(l) !== null && dias(l) >= 0 && dias(l) <= 7,
    );
    const usados = new Set([...atrasados, ...hoje, ...semana, ...semValor]);
    const depois = itens.filter((l) => !usados.has(l));
    const t = totaisDe(itens);
    corpo.replaceChildren(
      ...[
        h(
          'p',
          { class: 'resumo-frase' },
          atrasados.length
            ? `Você tem ${plural(atrasados.length, 'item atrasado', 'itens atrasados')}. Comece por ${atrasados.length === 1 ? 'ele' : 'eles'}.`
            : 'Nada atrasado.',
          ` No total há ${dinheiro(t.a_pagar)} a pagar e ${dinheiro(t.a_receber)} a receber, contando os próximos meses.`,
        ),
        grupo('Atrasados', atrasados, { tom: 'urgente', loteAtivo: true }),
        grupo('Hoje', hoje, { loteAtivo: true }),
        grupo('Próximos 7 dias', semana),
        grupo('Depois', depois),
        grupo('Sem valor', semValor, {
          nota: 'A data já passou e o valor está zerado. Use o lápis para preencher ou a lixeira para excluir.',
        }),
      ].filter(Boolean),
    );
  }
  desenhar();

  return [
    cabecalho('A pagar e receber'),
    segmentos(
      'Mostrar',
      [
        ['tudo', 'Tudo'],
        ['despesa', 'A pagar'],
        ['entrada', 'A receber'],
      ],
      tipo,
      (v) => {
        tipo = v;
        guardar({ tipo: v });
        desenhar();
      },
    ),
    corpo,
  ];
}
