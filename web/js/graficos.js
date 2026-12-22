// Gráficos em SVG próprio. Cores vêm de classes CSS (s-entrou, s-saiu, s-resultado).
import { h, s } from './dom.js';
import { curto, dinheiro, marcas, mesCurto, mesExtenso } from './util.js';
import { tabela } from './ui.js';

let dica;
function mostrarDica(linhas, x, y) {
  if (!dica) {
    dica = h('div', { class: 'dica', role: 'tooltip' });
    document.body.append(dica);
  }
  const [titulo, ...resto] = linhas;
  dica.replaceChildren(h('strong', null, titulo), ...resto.map((t) => h('span', null, t)));
  dica.classList.add('visivel');
  const { offsetWidth: w, offsetHeight: a } = dica;
  const esquerda = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
  const topo = y - a - 12 < 8 ? y + 18 : y - a - 12;
  dica.style.transform = `translate(${Math.round(esquerda)}px, ${Math.round(topo)}px)`;
}

export const esconderDica = () => dica?.classList.remove('visivel');

export function comDica(el, linhas) {
  el.addEventListener('pointermove', (ev) => mostrarDica(linhas, ev.clientX, ev.clientY));
  el.addEventListener('pointerleave', esconderDica);
  el.addEventListener('focus', () => {
    const r = el.getBoundingClientRect();
    mostrarDica(linhas, r.left + r.width / 2, r.top);
  });
  el.addEventListener('blur', esconderDica);
  el.setAttribute('aria-label', linhas.join('. '));
  return el;
}

/** Desenha no tamanho real do contêiner (texto sempre legível) e redesenha quando ele muda. */
function responsivo(desenhar, { altura, minimo = 0, classe = '', noFim = false }) {
  const caixa = h('div', { class: `grafico ${classe}` });
  const palco = h('div', { class: 'grafico-palco', estilo: { height: `${altura}px` } });
  caixa.append(palco);
  let largura = 0;
  const observador = new ResizeObserver(() => {
    const w = Math.max(Math.floor(caixa.clientWidth), minimo);
    if (!w || w === largura) return;
    largura = w;
    palco.style.width = `${w}px`;
    palco.replaceChildren(
      s(
        'svg',
        { viewBox: `0 0 ${w} ${altura}`, width: '100%', height: '100%', role: 'group' },
        desenhar(w, altura),
      ),
    );
    if (noFim) caixa.scrollLeft = w; // em telas estreitas, começa pelos meses mais recentes
  });
  observador.observe(caixa);
  return caixa;
}

function eixoY(valores, topo, base, esquerda, direita) {
  const m = marcas(Math.min(0, ...valores), Math.max(0, ...valores));
  const min = m[0];
  const max = m[m.length - 1];
  const y = (v) => base - ((v - min) / (max - min || 1)) * (base - topo);
  const linhas = m.map((v) => [
    s('line', { class: v === 0 ? 'eixo-zero' : 'grade', x1: esquerda, x2: direita, y1: y(v), y2: y(v) }),
    s('text', { class: 'eixo', x: esquerda - 8, y: y(v) + 4, 'text-anchor': 'end' }, curto(v)),
  ]);
  return { y, linhas };
}

/** Coluna com a ponta arredondada e a base reta. */
function coluna(x, y0, y1, largura, classe) {
  const alto = Math.abs(y1 - y0);
  if (alto < 0.5) return null;
  const r = Math.min(4, largura / 2, alto);
  const dir = y1 < y0 ? 1 : -1; // 1 = sobe
  const d = `M${x},${y0}V${y1 + r * dir}Q${x},${y1} ${x + r},${y1}H${x + largura - r}Q${x + largura},${y1} ${x + largura},${y1 + r * dir}V${y0}Z`;
  return s('path', { d, class: classe });
}

export function legenda(series) {
  return h(
    'ul',
    { class: 'legenda' },
    series.map((x) => h('li', null, h('i', { class: x.classe }), x.nome)),
  );
}

/** Colunas agrupadas por categoria do eixo X. series: [{nome, classe, valores}] */
export function colunasAgrupadas({ rotulos, titulos = rotulos, series, altura = 280, parciais = [], noFim }) {
  const esquerda = 52;
  const desenho = responsivo(
    (w, a) => {
      const topo = 12;
      const base = a - 28;
      const { y, linhas } = eixoY(
        series.flatMap((x) => x.valores),
        topo,
        base,
        esquerda,
        w,
      );
      const faixa = (w - esquerda) / rotulos.length;
      const larg = Math.max(3, Math.min(24, (faixa * 0.78 - 2 * (series.length - 1)) / series.length));
      const conjunto = larg * series.length + 2 * (series.length - 1);
      const passo = Math.ceil(46 / faixa);
      return [
        linhas,
        rotulos.map((r, i) => {
          const inicio = esquerda + faixa * i + (faixa - conjunto) / 2;
          const alvo = comDica(
            s('rect', {
              class: 'alvo',
              x: esquerda + faixa * i,
              y: topo,
              width: faixa,
              height: base - topo,
              tabindex: 0,
              role: 'img',
            }),
            [
              titulos[i] + (parciais[i] ? ' (em andamento)' : ''),
              ...series.map((x) => `${x.nome}: ${dinheiro(x.valores[i])}`),
            ],
          );
          return s(
            'g',
            { class: `grupo-colunas ${parciais[i] ? 'parcial' : ''}` },
            alvo,
            series.map((x, j) => coluna(inicio + j * (larg + 2), y(0), y(x.valores[i]), larg, x.classe)),
            (rotulos.length - 1 - i) % passo === 0 &&
              s(
                'text',
                {
                  class: 'eixo',
                  x: Math.min(esquerda + faixa * i + faixa / 2, w - 22),
                  y: a - 8,
                  'text-anchor': 'middle',
                },
                r,
              ),
          );
        }),
      ];
      // 12 meses cabem num celular sem rolar; períodos maiores rolam para o lado
    },
    { altura, minimo: esquerda + rotulos.length * (6 * series.length + 6), classe: 'rolavel', noFim },
  );
  return h('div', null, series.length > 1 && legenda(series), desenho);
}

/** Entrou x saiu x resultado, com tabela de apoio. */
export function graficoMeses(meses, { comResultado = true, altura } = {}) {
  const series = [
    { nome: 'Entrou (só renda)', classe: 's-entrou', valores: meses.map((m) => m.renda) },
    { nome: 'Saiu', classe: 's-saiu', valores: meses.map((m) => m.saidas) },
  ];
  if (comResultado) {
    series.push({
      nome: 'Resultado',
      classe: 's-resultado',
      valores: meses.map((m) => m.resultado ?? m.renda - m.saidas),
    });
  }
  return h(
    'div',
    null,
    colunasAgrupadas({
      rotulos: meses.map((m) => mesCurto(m.mes)),
      titulos: meses.map((m) => mesExtenso(m.mes)),
      series,
      altura,
      parciais: meses.map((m) => m.parcial),
      noFim: true,
    }),
    verTabela(
      tabela(
        [
          ['Mês', ''],
          ['Entrou (só renda)', 'num'],
          ['Saiu', 'num'],
          ['Resultado', 'num'],
          ['Empréstimos recebidos', 'num'],
        ],
        meses.map((m) => [
          mesExtenso(m.mes) + (m.parcial ? ' (em andamento)' : ''),
          dinheiro(m.renda),
          dinheiro(m.saidas),
          dinheiro(m.resultado ?? m.renda - m.saidas),
          dinheiro(m.emprestimos),
        ]),
        { legenda: 'Entrou, saiu e resultado por mês' },
      ),
    ),
  );
}

export const verTabela = (t) =>
  h('details', { class: 'ver-tabela' }, h('summary', null, 'Ver os números em tabela'), t);

/** Saldo acumulado dia a dia: linha cheia no que já aconteceu, tracejada na previsão. */
export function curvaSaldo(curva, mes, hoje) {
  return responsivo(
    (w, a) => {
      const esquerda = 64;
      const direita = w - 10;
      const topo = 14;
      const base = a - 28;
      const { y, linhas } = eixoY(
        curva.map((p) => p.saldo),
        topo,
        base,
        esquerda,
        direita,
      );
      const n = curva.length;
      const x = (i) => esquerda + (i / Math.max(1, n - 1)) * (direita - esquerda);
      const caminho = (pontos) =>
        pontos.map(([i, p], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.saldo).toFixed(1)}`).join('');
      const todos = curva.map((p, i) => [i, p]);
      const corte = curva.findIndex((p) => p.previsto);
      const real = corte < 0 ? todos : todos.slice(0, corte);
      const previsao = corte < 0 ? [] : todos.slice(Math.max(0, corte - 1));
      const area = `${caminho(todos)}L${x(n - 1).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z`;
      const fim = curva[n - 1];
      const iHoje =
        hoje.slice(0, 7) === mes ? curva.findIndex((p) => p.dia === Number(hoje.slice(8, 10))) : -1;

      const guia = s('line', { class: 'guia', y1: topo, y2: base, visibility: 'hidden' });
      const ponto = s('circle', { class: 'ponto', r: 5, visibility: 'hidden' });
      const alvo = s('rect', {
        class: 'alvo',
        x: esquerda,
        y: topo,
        width: direita - esquerda,
        height: base - topo,
        tabindex: 0,
        role: 'img',
        'aria-label': `Saldo acumulado do mês, de ${dinheiro(curva[0].saldo)} no primeiro dia a ${dinheiro(fim.saldo)} no último. Use as setas para ver cada dia.`,
      });
      let atual = Math.max(0, iHoje);
      const apontar = (i) => {
        atual = Math.max(0, Math.min(n - 1, i));
        const p = curva[atual];
        guia.setAttribute('x1', x(atual));
        guia.setAttribute('x2', x(atual));
        ponto.setAttribute('cx', x(atual));
        ponto.setAttribute('cy', y(p.saldo));
        guia.setAttribute('visibility', 'visible');
        ponto.setAttribute('visibility', 'visible');
        const r = ponto.getBoundingClientRect();
        mostrarDica(
          [`Dia ${p.dia}${p.previsto ? ' (previsão)' : ''}`, `Saldo: ${dinheiro(p.saldo)}`],
          r.left + r.width / 2,
          r.top,
        );
      };
      const limpar = () => {
        guia.setAttribute('visibility', 'hidden');
        ponto.setAttribute('visibility', 'hidden');
        esconderDica();
      };
      alvo.addEventListener('pointermove', (ev) => {
        const r = alvo.getBoundingClientRect();
        apontar(Math.round(((ev.clientX - r.left) / r.width) * (n - 1)));
      });
      alvo.addEventListener('pointerleave', limpar);
      alvo.addEventListener('blur', limpar);
      alvo.addEventListener('focus', () => apontar(atual));
      alvo.addEventListener('keydown', (ev) => {
        const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
        if (d) {
          ev.preventDefault();
          apontar(atual + d);
        }
      });

      const marcosX = [0, ...[9, 19].filter((i) => i < n - 1), n - 1];
      return [
        linhas,
        s('path', { class: `area ${fim.saldo < 0 ? 'negativa' : ''}`, d: area }),
        real.length > 1 && s('path', { class: 'linha', d: caminho(real) }),
        previsao.length > 1 && s('path', { class: 'linha prevista', d: caminho(previsao) }),
        iHoje >= 0 && [
          s('line', { class: 'hoje', x1: x(iHoje), x2: x(iHoje), y1: topo, y2: base }),
          s(
            'text',
            { class: 'eixo', x: x(iHoje), y: topo - 3, 'text-anchor': iHoje > n - 4 ? 'end' : 'middle' },
            'hoje',
          ),
        ],
        marcosX.map((i) =>
          s(
            'text',
            {
              class: 'eixo',
              x: x(i),
              y: a - 8,
              'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle',
            },
            `dia ${curva[i].dia}`,
          ),
        ),
        s('circle', {
          class: `ponto-fim ${fim.saldo < 0 ? 'negativo' : ''}`,
          r: 5,
          cx: x(n - 1),
          cy: y(fim.saldo),
        }),
        alvo,
        guia,
        ponto,
      ];
    },
    { altura: 230, classe: 'curva' },
  );
}

/**
 * Barras horizontais em HTML, com o valor sempre em texto.
 * itens: [{nome, valor, extra?, nota?, tom?, href?}]
 */
export function barras(itens, { maximo, classe = 's-saiu' } = {}) {
  const max = maximo || Math.max(1, ...itens.map((i) => i.valor));
  return h(
    'ul',
    { class: 'barras' },
    itens.map((i) => {
      const conteudo = [
        h('span', { class: 'barra-nome' }, i.nome),
        h('span', { class: 'barra-valor num' }, dinheiro(i.valor), i.extra && h('small', null, i.extra)),
        h(
          'span',
          { class: 'barra-trilho', 'aria-hidden': 'true' },
          h('span', {
            class: `barra-cheia ${i.tom || classe}`,
            estilo: { width: `${Math.max(0.5, Math.min(100, (i.valor / max) * 100))}%` },
          }),
        ),
        i.nota,
      ];
      return h(
        'li',
        null,
        i.href ? h('a', { class: 'barra', href: i.href }, conteudo) : h('div', { class: 'barra' }, conteudo),
      );
    }),
  );
}
