import { h } from './dom.js';
import { buscar } from './api.js';
import { estado, limitesMeses } from './estado.js';
import { cabecalho, secao, botao, vazio, opcao } from './ui.js';
import { dinheiro, MESES, listaMeses } from './util.js';

const exato = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numero = (v) => (v ? exato.format(v / 100) : '–');

function frases(d) {
  const linha = (id) => d.linhas.find((l) => l.id === id);
  const resultado = linha('resultado');
  const renda = linha('total_renda');
  const saidas = linha('total_saidas');
  const meses = d.com_dados.filter(Boolean).length;
  const r = [];
  if (renda && saidas) {
    r.push(
      `Em ${d.ano}, considerando ${meses} ${meses === 1 ? 'mês com lançamentos' : 'meses com lançamentos'} (inclusive os já previstos), a renda soma ${dinheiro(renda.total)} e as saídas somam ${dinheiro(saidas.total)}.`,
    );
  }
  if (resultado) {
    r.push(
      resultado.total >= 0
        ? `O resultado real é positivo: sobram ${dinheiro(resultado.total)}, sem empréstimos e sem a sobra do mês anterior.`
        : `O resultado real é negativo: faltam ${dinheiro(-resultado.total)}, sem empréstimos e sem a sobra do mês anterior.`,
    );
  }
  const emprestimo = linha('emprestimos');
  if (emprestimo?.total > 0)
    r.push(
      `Entraram ${dinheiro(emprestimo.total)} de empréstimos e crédito. Esse dinheiro precisa ser devolvido, por isso não é renda.`,
    );
  const maior = d.linhas.filter((l) => l.grupo === 'saida').sort((a, b) => b.total - a.total)[0];
  if (maior?.total > 0 && saidas?.total)
    r.push(
      `O maior gasto é ${maior.nome}: ${dinheiro(maior.total)}, ${Math.round((maior.total / saidas.total) * 100)}% das saídas.`,
    );
  return r;
}

function celula(d, l, i) {
  const v = l.valores[i];
  if (!d.com_dados[i]) return h('td', { class: 'num sem' }, '–');
  const texto = numero(v);
  const classe = `num ${v < 0 ? 'negativo' : ''}`;
  if (l.categoria && v) {
    const mes = `${d.ano}-${String(i + 1).padStart(2, '0')}`;
    const tipo = l.grupo === 'saida' ? 'despesa' : 'entrada';
    return h(
      'td',
      { class: classe },
      h(
        'a',
        {
          href: `#/lancamentos?mes=${mes}&tipo=${tipo}&categoria=${encodeURIComponent(l.categoria)}`,
          title: `Ver lançamentos de ${l.nome} em ${MESES[i].toLowerCase()}`,
        },
        texto,
      ),
    );
  }
  return h('td', { class: classe }, texto);
}

export async function render({ params, ir }) {
  const ano = Number(params.ano || estado.hoje.slice(0, 4));
  const d = await buscar('/api/dre', { ano });
  const [de, ate] = limitesMeses();
  const anos = [...new Set([...listaMeses(de, ate).map((m) => Number(m.slice(0, 4))), ano])].sort();
  const seletor = h(
    'select',
    { 'aria-label': 'Ano', value: ano, onchange: () => ir('dre', { ano: seletor.value }) },
    anos.map((a) => opcao([a, `Ano ${a}`])),
  );
  const temDados = d.com_dados.some(Boolean);

  const corpo = [];
  let anterior = null;
  for (const l of d.linhas) {
    if (l.grupo !== anterior && (l.grupo === 'renda' || l.grupo === 'saida')) {
      corpo.push(
        h(
          'tr',
          { class: 'grupo-dre' },
          h('th', { scope: 'rowgroup' }, l.grupo === 'renda' ? 'Renda' : 'Saídas'),
          h('td', { colspan: 14 }),
        ),
      );
    }
    anterior = l.grupo;
    corpo.push(
      h(
        'tr',
        { class: `linha-${l.grupo}` },
        h('th', { scope: 'row' }, l.nome),
        l.valores.map((_, i) => celula(d, l, i)),
        h('td', { class: `num total ${l.total < 0 ? 'negativo' : ''}` }, numero(l.total)),
        h('td', { class: `num ${l.media < 0 ? 'negativo' : ''}` }, numero(Math.round(l.media))),
      ),
    );
  }

  return [
    cabecalho(
      'DRE',
      seletor,
      botao('Imprimir ou salvar PDF', () => window.print(), { icon: 'imprimir' }),
    ),
    h(
      'p',
      { class: 'nota' },
      'DRE é o resumo do ano: quanto entrou, quanto saiu e o que sobrou, mês a mês. Os valores são em reais e contam no mês a que cada conta pertence. Toque num valor para ver os lançamentos.',
    ),
    temDados
      ? [
          secao(
            `Resumo de ${d.ano}`,
            { classe: 'resumo-dre' },
            h(
              'ul',
              { class: 'frases' },
              frases(d).map((f) => h('li', null, f)),
            ),
          ),
          h(
            'div',
            {
              class: 'rolagem dre-caixa',
              role: 'region',
              'aria-label': `Tabela DRE de ${d.ano}`,
              tabindex: 0,
            },
            h(
              'table',
              { class: 'tabela dre' },
              h('caption', { class: 'so-leitor' }, `DRE de ${d.ano}, em reais`),
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', { scope: 'col' }, 'Conta'),
                  MESES.map((m, i) =>
                    h(
                      'th',
                      { scope: 'col', class: `num ${d.com_dados[i] ? '' : 'sem'}` },
                      h('abbr', { title: m }, m.slice(0, 3)),
                    ),
                  ),
                  h('th', { scope: 'col', class: 'num total' }, 'Total'),
                  h('th', { scope: 'col', class: 'num' }, 'Média'),
                ),
              ),
              h('tbody', null, corpo),
            ),
          ),
          h('p', { class: 'nota' }, 'A média considera só os meses com lançamentos.'),
        ]
      : vazio(`Não há lançamentos em ${ano}`, 'Escolha outro ano.'),
  ];
}
