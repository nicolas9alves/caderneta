import { h } from './dom.js';
import { buscar } from './api.js';
import { estado, mesAtual, limitesMeses } from './estado.js';
import { cabecalho, secao, segmentos, campoSelect, botao, vazio, tabela, erroTela } from './ui.js';
import { graficoMeses, colunasAgrupadas, barras, comDica, legenda, verTabela } from './graficos.js';
import {
  dinheiro,
  curto,
  mesExtenso,
  mesCurto,
  nomeMes,
  somaMes,
  listaMeses,
  plural,
  DIAS_SEMANA,
} from './util.js';

const PERIODOS = [
  ['3', '3 meses'],
  ['6', '6 meses'],
  ['12', '12 meses'],
  ['ano', 'Este ano'],
  ['tudo', 'Tudo até agora'],
];

function intervalo(periodo) {
  const ate = mesAtual();
  const primeiro = estado.meses[0] || ate;
  let de =
    periodo === 'ano'
      ? `${ate.slice(0, 4)}-01`
      : periodo === 'tudo'
        ? primeiro
        : somaMes(ate, 1 - Number(periodo));
  if (de > ate) de = ate;
  return { de, ate };
}

const por = (parte, todo) => (todo ? `${Math.round((parte / todo) * 100)}%` : '0%');
const mesDe = (v) => (typeof v === 'string' ? v : v?.mes);
const nomeDe = (v) => (typeof v === 'string' ? v : v?.categoria);

function destaques(d, link) {
  const x = d.destaques || {};
  const mesDados = (m) => d.meses.find((i) => i.mes === mesDe(m));
  const categoria = (c) => d.categorias.find((i) => i.categoria === nomeDe(c));
  const itens = [];
  const frase = (rotulo, destaque, detalhe, href) =>
    itens.push(
      h(
        'div',
        null,
        h('dt', null, rotulo),
        h('dd', { class: 'destaque-nome' }, href ? h('a', { href }, destaque) : destaque),
        h('dd', null, detalhe),
      ),
    );

  const mais = mesDados(x.mes_mais_gastou);
  if (mais)
    frase(
      'Mês em que mais gastou',
      mesExtenso(mais.mes),
      `Saíram ${dinheiro(mais.saidas)}.`,
      `#/lancamentos?mes=${mais.mes}&tipo=despesa`,
    );
  const menos = mesDados(x.mes_menos_gastou);
  if (menos)
    frase(
      'Mês em que menos gastou',
      mesExtenso(menos.mes),
      `Saíram ${dinheiro(menos.saidas)}.`,
      `#/lancamentos?mes=${menos.mes}&tipo=despesa`,
    );
  const entrou = mesDados(x.mes_mais_entrou);
  if (entrou)
    frase(
      'Mês em que mais entrou',
      mesExtenso(entrou.mes),
      `Renda de ${dinheiro(entrou.renda)}, sem empréstimos e sem a sobra do mês anterior.`,
      `#/lancamentos?mes=${entrou.mes}&tipo=entrada`,
    );
  const maior = categoria(x.categoria_maior);
  if (maior)
    frase(
      'Onde mais gasta',
      maior.categoria,
      `${dinheiro(maior.total)} no período, ${dinheiro(maior.media)} por mês.`,
      link(maior.categoria),
    );
  const menor = categoria(x.categoria_menor);
  if (menor)
    frase('Onde menos gasta', menor.categoria, `${dinheiro(menor.total)} no período.`, link(menor.categoria));
  const dia = typeof x.dia_mais_caro === 'number' ? x.dia_mais_caro : x.dia_mais_caro?.dia;
  if (dia) frase('Dia do mês mais pesado', `Dia ${dia}`, 'É o dia em que mais se concentram vencimentos.');
  return h('dl', { class: 'destaques' }, itens);
}

/** Categoria x mês. Um só tom: quanto mais escuro (no tema escuro, mais claro), maior o gasto. */
function mapaDeCalor(d, meses) {
  const maximo = Math.max(1, ...d.categorias.flatMap((c) => c.valores));
  return h(
    'div',
    { class: 'rolagem', role: 'region', 'aria-label': 'Mapa de gastos por categoria e mês', tabindex: 0 },
    h(
      'table',
      { class: 'calor' },
      h('caption', { class: 'so-leitor' }, 'Gasto de cada categoria em cada mês'),
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, 'Categoria'),
          meses.map((m) => h('th', { scope: 'col' }, mesCurto(m))),
        ),
      ),
      h(
        'tbody',
        null,
        d.categorias.map((c) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, c.categoria),
            meses.map((m, i) => {
              const v = c.valores[i] || 0;
              // raiz quadrada: um gasto muito alto não apaga os demais
              const nivel = v > 0 ? Math.min(6, Math.max(1, Math.ceil(Math.sqrt(v / maximo) * 6))) : 0;
              const conteudo =
                v > 0
                  ? h(
                      'a',
                      {
                        href: `#/lancamentos?mes=${m}&tipo=despesa&categoria=${encodeURIComponent(c.categoria)}`,
                      },
                      curto(v),
                    )
                  : h('span', null, '–');
              comDica(conteudo, [c.categoria, `${mesExtenso(m)}: ${dinheiro(v)}`]);
              // o nome lido precisa começar pelo texto visível (comando de voz)
              if (v > 0)
                conteudo.setAttribute('aria-label', `${curto(v)}. ${conteudo.getAttribute('aria-label')}`);
              return h('td', { class: `nivel-${nivel}` }, conteudo);
            }),
          ),
        ),
      ),
    ),
  );
}

function comparacao(c) {
  const nomeA =
    nomeMes(c.a).toLowerCase() + (c.a.slice(0, 4) !== c.b.slice(0, 4) ? ` de ${c.a.slice(0, 4)}` : '');
  const nomeB =
    nomeMes(c.b).toLowerCase() + (c.a.slice(0, 4) !== c.b.slice(0, 4) ? ` de ${c.b.slice(0, 4)}` : '');
  const [sa, sb] = c.saidas;
  const dif = sb - sa;
  const mudancas = c.categorias.filter((x) => x.a || x.b);
  const maximo = Math.max(1, ...mudancas.flatMap((x) => [x.a, x.b]));
  const frase = (x) => {
    if (!x.dif) return `Gastou o mesmo em ${x.categoria}.`;
    const pct = x.pct == null ? '' : ` (${Math.abs(Math.round(x.pct))}% ${x.dif > 0 ? 'a mais' : 'a menos'})`;
    return `Em ${nomeB} você gastou ${dinheiro(Math.abs(x.dif))} ${x.dif > 0 ? 'a mais' : 'a menos'} em ${x.categoria}${pct}.`;
  };
  const par = (rotulo, valor, classe) =>
    h(
      'div',
      { class: 'par' },
      h('span', { class: 'par-mes' }, rotulo),
      h(
        'span',
        { class: 'barra-trilho', 'aria-hidden': 'true' },
        h('span', { class: `barra-cheia ${classe}`, estilo: { width: `${(valor / maximo) * 100}%` } }),
      ),
      h('span', { class: 'num' }, dinheiro(valor)),
    );
  const item = (x) =>
    h(
      'li',
      null,
      h('p', null, frase(x)),
      par(mesCurto(c.a), x.a, 's-antes'),
      par(mesCurto(c.b), x.b, 's-saiu'),
    );

  return [
    h(
      'p',
      { class: 'frase-grande' },
      dif === 0
        ? `Você gastou o mesmo em ${nomeA} e em ${nomeB}: ${dinheiro(sb)}.`
        : `Em ${nomeB} você gastou ${dinheiro(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'} que em ${nomeA}.`,
    ),
    h(
      'div',
      { class: 'rolagem' },
      h(
        'table',
        { class: 'tabela comparar-totais' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, h('span', { class: 'so-leitor' }, 'Medida')),
            h('th', { class: 'num' }, mesCurto(c.a)),
            h('th', { class: 'num' }, mesCurto(c.b)),
          ),
        ),
        h(
          'tbody',
          null,
          [
            ['Entrou (só renda)', c.renda],
            ['Saiu', c.saidas],
            ['Resultado', c.resultado],
          ].map(([r, [a, b]]) =>
            h(
              'tr',
              null,
              h('th', { scope: 'row' }, r),
              h('td', { class: 'num' }, dinheiro(a)),
              h('td', { class: 'num' }, dinheiro(b)),
            ),
          ),
        ),
      ),
    ),
    mudancas.length
      ? [
          legenda([
            { nome: mesExtenso(c.a), classe: 's-antes' },
            { nome: mesExtenso(c.b), classe: 's-saiu' },
          ]),
          h('ul', { class: 'comparar' }, mudancas.slice(0, 6).map(item)),
          mudancas.length > 6 &&
            h(
              'details',
              null,
              h('summary', null, `Ver mais ${plural(mudancas.length - 6, 'categoria', 'categorias')}`),
              h('ul', { class: 'comparar' }, mudancas.slice(6).map(item)),
            ),
        ]
      : vazio('Sem gastos nesses meses'),
  ];
}

export async function render({ params, ir, guardar }) {
  const periodo = PERIODOS.some(([v]) => v === params.periodo) ? params.periodo : 'ano';
  const { de, ate } = intervalo(periodo);
  const comparar = { a: params.a || somaMes(mesAtual(), -1), b: params.b || mesAtual() };
  const d = await buscar('/api/analises', { de, ate, ...comparar });
  const meses = d.meses.map((m) => m.mes);
  const link = (categoria) =>
    `#/lancamentos?de=${de}&ate=${ate}&tipo=despesa&categoria=${encodeURIComponent(categoria)}`;
  const temDados = d.meses.some((m) => m.renda || m.saidas || m.emprestimos);
  const totalSaidas = d.meses.reduce((t, m) => t + m.saidas, 0);

  /* comparação: troca só o próprio bloco */
  const blocoComparar = h('div', { 'aria-live': 'polite' });
  blocoComparar.append(...[comparacao(d.comparacao)].flat(Infinity).filter(Boolean));
  let [primeiro, ultimo] = limitesMeses();
  const opcoes = listaMeses(primeiro, ultimo).map((m) => [m, mesExtenso(m)]);
  const selA = campoSelect('Comparar o mês', opcoes, { valor: comparar.a });
  const selB = campoSelect('com o mês', opcoes, { valor: comparar.b });
  let pedido = 0;
  async function recomparar() {
    comparar.a = selA.input.value;
    comparar.b = selB.input.value;
    guardar({ periodo, ...comparar });
    const meu = ++pedido;
    try {
      const novo = await buscar('/api/analises', { de, ate, ...comparar });
      if (meu === pedido)
        blocoComparar.replaceChildren(...[comparacao(novo.comparacao)].flat(Infinity).filter(Boolean));
    } catch (e) {
      if (meu === pedido) blocoComparar.replaceChildren(erroTela(e, recomparar));
    }
  }
  selA.input.addEventListener('change', recomparar);
  selB.input.addEventListener('change', recomparar);

  const top = d.maiores.slice(0, 15);
  const maiorTop = Math.max(1, ...top.map((m) => m.total));
  const dias = d.dias_semana || [];

  const topo = [
    cabecalho(
      'Análises',
      botao('Imprimir ou salvar PDF', () => window.print(), { icon: 'imprimir' }),
    ),
    h(
      'div',
      { class: 'barra-filtros nao-imprimir' },
      segmentos('Período', PERIODOS, periodo, (v) => ir('analises', { periodo: v, ...comparar })),
    ),
    h(
      'p',
      { class: 'nota' },
      de === ate ? mesExtenso(de) : `De ${mesExtenso(de).toLowerCase()} a ${mesExtenso(ate).toLowerCase()}.`,
      d.meses.some((m) => m.parcial) && ` ${nomeMes(ate)} ainda está em andamento.`,
    ),
  ];
  const secaoComparar = secao(
    'Comparar dois meses',
    { classe: 'secao-comparar' },
    h('div', { class: 'linha-campos nao-imprimir' }, selA.el, selB.el),
    blocoComparar,
  );

  if (!temDados)
    return [...topo, vazio('Sem lançamentos neste período', 'Escolha um período maior.'), secaoComparar];

  return [
    ...topo,
    secao('Em resumo', { classe: 'secao-destaques' }, destaques(d, link)),
    secao(
      'Entrou, saiu e o que sobrou',
      {
        nota: 'Resultado abaixo da linha do zero quer dizer que saiu mais do que entrou. "Só renda" quer dizer sem empréstimos e sem a sobra do mês anterior.',
      },
      graficoMeses(d.meses, { altura: 320 }),
    ),
    secao(
      'Para onde vai o dinheiro',
      {
        nota: `${dinheiro(totalSaidas)} em saídas no período. Toque numa categoria para ver os lançamentos.`,
      },
      barras(
        d.categorias
          .filter((c) => c.total > 0)
          .map((c) => ({
            nome: c.categoria,
            valor: c.total,
            href: link(c.categoria),
            extra: `${por(c.total, totalSaidas)} · média ${dinheiro(c.media)}`,
          })),
      ),
      verTabela(
        tabela(
          [
            ['Categoria', 'col-descricao'],
            ['Total', 'num'],
            ['Média por mês', 'num'],
            ['Parte do total', 'num'],
          ],
          d.categorias.map((c) => [
            c.categoria,
            dinheiro(c.total),
            dinheiro(c.media),
            por(c.total, totalSaidas),
          ]),
          { legenda: 'Gastos por categoria' },
        ),
      ),
    ),
    secao(
      'Mês a mês, por categoria',
      {
        nota: 'Quanto mais forte a cor, maior o gasto. Valores em reais ("1,2 mil" é cerca de R$ 1.200). Passe o mouse para o valor exato.',
      },
      mapaDeCalor(d, meses),
      h(
        'p',
        { class: 'escala-calor', 'aria-hidden': 'true' },
        'menor',
        [1, 2, 3, 4, 5, 6].map((n) => h('i', { class: `nivel-${n}` })),
        'maior',
      ),
    ),
    secaoComparar,
    secao(
      'Os 15 maiores gastos',
      { nota: 'Lançamentos com o mesmo nome somados.' },
      h(
        'ol',
        { class: 'maiores' },
        top.map((m) =>
          h(
            'li',
            null,
            h(
              'div',
              { class: 'maiores-linha' },
              h(
                'span',
                { class: 'maiores-nome' },
                h('strong', null, m.descricao),
                h('small', null, `${m.categoria}, ${m.vezes} ${m.vezes === 1 ? 'vez' : 'vezes'}`),
              ),
              h('span', { class: 'num' }, dinheiro(m.total)),
            ),
            h(
              'span',
              { class: 'barra-trilho', 'aria-hidden': 'true' },
              h('span', { class: 'barra-cheia s-saiu', estilo: { width: `${(m.total / maiorTop) * 100}%` } }),
            ),
          ),
        ),
      ),
    ),
    dias.some((v) => v > 0) &&
      secao(
        'Gasto por dia da semana',
        { nota: 'Pela data de vencimento de cada conta.' },
        colunasAgrupadas({
          rotulos: DIAS_SEMANA.map((x) => x.slice(0, 3)),
          titulos: DIAS_SEMANA,
          series: [{ nome: 'Gasto', classe: 's-saiu', valores: dias }],
          altura: 230,
        }),
        h(
          'ul',
          { class: 'valores-semana' },
          DIAS_SEMANA.map((nome, i) =>
            h('li', null, h('span', null, nome), h('span', { class: 'num' }, dinheiro(dias[i]))),
          ),
        ),
      ),
  ];
}
