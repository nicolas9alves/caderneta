import { h } from './dom.js';
import { buscar } from './api.js';
import { estado, mesAtual } from './estado.js';
import { seletorMes, secao, vazio, botao, situacaoEl, selo } from './ui.js';
import { acoesDe } from './acoes.js';
import { curvaSaldo, graficoMeses, barras } from './graficos.js';
import { abrirLancamento } from './lancar.js';
import { dinheiro, nomeMes, mesExtenso, dataBR, dataCurta, diasEntre, plural } from './util.js';

function saudacao() {
  const hora = new Date().getHours();
  const ola = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  return `${ola}, ${estado.config.nome || 'você'}`;
}

/** Uma das frases cadastradas por dia. */
function fraseDoDia() {
  const frases = estado.config.frases || [];
  if (!frases.length) return null;
  const f = frases[Math.floor(Date.parse(estado.hoje) / 86400000) % frases.length];
  return typeof f === 'string' ? f : f?.texto;
}

function veredito(p) {
  const nome = nomeMes(p.mes);
  const atual = mesAtual();
  if (!p.entradas && !p.despesas) return { texto: [`${nome} ainda não tem lançamentos.`] };
  const v = p.saldo_previsto;
  if (v === 0) return { texto: [`${nome} ${p.mes < atual ? 'fechou' : 'vai fechar'} no zero a zero.`] };
  const azul = v > 0;
  const passado = p.mes < atual;
  const verbo = passado ? 'fechou' : p.mes === atual ? 'vai fechar' : 'está previsto para fechar';
  const sobra = azul ? (passado ? 'sobraram' : 'sobram') : passado ? 'faltaram' : 'faltam';
  return {
    tom: azul ? 'azul' : 'vermelho',
    texto: [
      `${nome} ${verbo} `,
      h('span', { class: 'veredito-cor inteiro' }, azul ? 'no azul' : 'no vermelho'),
      `: ${sobra} `,
      h('span', { class: 'num inteiro' }, dinheiro(Math.abs(v))),
    ],
  };
}

/** Explica a conta quando parte das entradas não é renda: renda - contas = o que sobra ou falta. */
function foraDaRenda(p) {
  const partes = [
    p.emprestimos > 0 && `${dinheiro(p.emprestimos)} são empréstimos`,
    p.saldo_anterior > 0 && `${dinheiro(p.saldo_anterior)} são a sobra do mês anterior`,
  ].filter(Boolean);
  if (!partes.length) return null;
  const passado = p.mes < mesAtual();
  const verbo = p.resultado_real < 0 ? (passado ? 'faltaram' : 'faltam') : passado ? 'sobraram' : 'sobram';
  return ` Das entradas, ${partes.join(' e ')}. Sem empréstimos e sem a sobra do mês anterior, a sua renda é de ${dinheiro(p.renda)}: ${verbo} ${dinheiro(Math.abs(p.resultado_real))}.`;
}

const numero = (rotulo, valor, nota, href) =>
  h(
    'div',
    { class: 'numero' },
    h('dt', null, rotulo),
    h('dd', { class: 'num' }, href ? h('a', { href }, dinheiro(valor)) : dinheiro(valor)),
    nota && h('dd', { class: 'nota' }, nota),
  );

function textoDivisao(p, dias) {
  if (!p.total) return 'Nenhum item na cobrança deste mês.';
  const direto = p.total_abatido > 0 && `${dinheiro(p.total_abatido)} pagos direto`;
  if (p.falta === 0)
    return direto
      ? `Quitada: ${dinheiro(p.recebido)} recebidos e ${direto}.`
      : `Recebida por inteiro: ${dinheiro(p.recebido)}.`;
  return `Falta receber, de um total de ${dinheiro(p.total)}${direto ? ` (já descontados ${direto})` : ''}. Vencimento ${dataBR(p.vencimento)}${dias < 0 ? ' (já passou)' : ''}.`;
}

function comparacao(p) {
  const ant = p.anterior;
  const nome = nomeMes(ant.mes).toLowerCase();
  if (!ant.entradas && !ant.despesas) return h('p', null, `Não há lançamentos em ${nome} para comparar.`);
  const frase = (rotulo, agora, antes, subirEhBom) => {
    const dif = agora - antes;
    if (!dif)
      return h(
        'li',
        null,
        h('span', null, `${rotulo}: igual a ${nome}`),
        h('span', { class: 'num' }, dinheiro(agora)),
      );
    const bom = dif > 0 === subirEhBom;
    return h(
      'li',
      null,
      h(
        'span',
        null,
        `${rotulo}: ${dinheiro(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'} que em ${nome}`,
      ),
      selo(`${dinheiro(antes)} → ${dinheiro(agora)}`, bom ? 'ok' : 'ruim', bom ? 'certo' : 'alerta'),
    );
  };
  return h(
    'ul',
    { class: 'lista-comparar' },
    frase('Entradas', p.entradas, ant.entradas, true),
    frase('Saídas', p.despesas, ant.despesas, false),
    frase('Saldo', p.saldo_previsto, ant.saldo, true),
  );
}

function listaProximos(itens) {
  if (!itens.length) return vazio('Nada atrasado e nada para os próximos 7 dias', 'Pode respirar.');
  return h(
    'ul',
    { class: 'lista-contas' },
    itens.map((l) =>
      h(
        'li',
        null,
        h(
          'div',
          { class: 'conta-info' },
          h('strong', null, l.descricao),
          h('span', null, `${dataCurta(l.vencimento)}, ${l.categoria}`),
          situacaoEl(l),
        ),
        h('span', { class: 'conta-valor num' }, dinheiro(l.valor)),
        acoesDe(l, { completas: false }),
      ),
    ),
  );
}

export async function render({ params, ir }) {
  const mes = params.mes || mesAtual();
  const p = await buscar('/api/painel', { mes });
  const v = veredito(p);
  const frase = fraseDoDia();
  const filtro = (extra) => `#/lancamentos?mes=${p.mes}&${extra}`;

  const alertas = p.categorias.filter((c) => c.limite != null && c.valor > c.limite);
  const maior = Math.max(1, ...p.categorias.map((c) => c.valor));
  const categorias = p.categorias.filter((c) => c.valor > 0);
  const linhaCategoria = (c) => ({
    nome: c.categoria,
    valor: c.valor,
    href: filtro(`tipo=despesa&categoria=${encodeURIComponent(c.categoria)}`),
    tom: c.limite != null && c.valor > c.limite ? 's-alerta' : 's-saiu',
    nota:
      c.limite != null &&
      h(
        'span',
        { class: `barra-nota ${c.valor > c.limite ? 'ruim' : ''}` },
        c.valor > c.limite
          ? `Passou ${dinheiro(c.valor - c.limite)} do limite de ${dinheiro(c.limite)}`
          : `Limite de ${dinheiro(c.limite)}`,
      ),
  });

  const divisao = p.divisao || { total: 0, recebido: 0, falta: 0 };
  const diasDivisao = divisao.vencimento ? diasEntre(estado.hoje, divisao.vencimento) : 0;
  const temHistorico = p.historico.some((m) => m.renda || m.saidas);

  return [
    h(
      'header',
      { class: 'cabecalho' },
      h('div', null, h('h1', { class: 'saudacao' }, saudacao()), frase && h('p', { class: 'frase' }, frase)),
      h(
        'div',
        { class: 'cabecalho-acoes' },
        seletorMes(p.mes, (m) => ir('painel', { mes: m })),
      ),
    ),

    h(
      'section',
      { class: `bloco veredito ${v.tom || ''}` },
      h(
        'div',
        { class: 'veredito-texto' },
        h('h2', null, v.texto),
        p.entradas || p.despesas
          ? h(
              'p',
              null,
              `Entradas de ${dinheiro(p.entradas)} e contas de ${dinheiro(p.despesas)} em ${mesExtenso(p.mes).toLowerCase()}.`,
              foraDaRenda(p),
            )
          : botao('Lançar a primeira conta', () => abrirLancamento(), { tipo: 'principal', icon: 'mais' }),
      ),
      p.entradas || p.despesas
        ? h(
            'figure',
            null,
            h(
              'figcaption',
              null,
              'Saldo do mês, dia a dia',
              h('span', { class: 'nota' }, 'Linha cheia: o que já passou. Tracejada: previsão.'),
            ),
            curvaSaldo(p.curva, p.mes, estado.hoje),
          )
        : null,
      h(
        'dl',
        { class: 'numeros' },
        numero(
          'Entrou',
          p.recebido,
          p.a_receber ? `Falta receber ${dinheiro(p.a_receber)}` : 'Nada mais a receber',
          filtro('tipo=entrada'),
        ),
        numero(
          'Saiu',
          p.pago,
          `Saldo até agora: ${dinheiro(p.saldo_realizado)}`,
          filtro('tipo=despesa&situacao=pago'),
        ),
        numero(
          'Falta pagar',
          p.a_pagar,
          p.a_pagar ? 'Contas deste mês em aberto' : 'Tudo pago neste mês',
          filtro('tipo=despesa&situacao=aberto'),
        ),
      ),
    ),

    h(
      'div',
      { class: 'duas-colunas' },
      secao(
        'Atrasadas e da semana',
        {
          nota: p.atrasado.qtd
            ? `${plural(p.atrasado.qtd, 'conta atrasada', 'contas atrasadas')} somando ${dinheiro(p.atrasado.valor)}, contando todos os meses.`
            : 'Nenhuma conta atrasada.',
          acoes: h('a', { class: 'botao pequeno', href: '#/aberto' }, 'Ver todas'),
        },
        listaProximos(p.proximos),
      ),
      secao(
        'Para onde foi o dinheiro',
        {
          nota: alertas.length
            ? `${plural(alertas.length, 'categoria passou', 'categorias passaram')} do limite.`
            : 'Contas do mês por categoria. Toque para ver os lançamentos.',
        },
        categorias.length
          ? barras(categorias.slice(0, 8).map(linhaCategoria), { maximo: maior })
          : vazio('Sem contas neste mês'),
        categorias.length > 8 &&
          h(
            'details',
            { class: 'mais' },
            h('summary', null, `Ver mais ${categorias.length - 8}`),
            barras(categorias.slice(8).map(linhaCategoria), { maximo: maior }),
          ),
      ),
    ),

    h(
      'div',
      { class: 'tres-colunas' },
      secao(`${nomeMes(p.mes)} comparado com ${nomeMes(p.anterior.mes).toLowerCase()}`, {}, comparacao(p)),
      secao(
        'Despesas divididas',
        {},
        h('p', { class: 'grande num' }, dinheiro(divisao.falta)),
        h('p', null, textoDivisao(divisao, diasDivisao)),
        h('a', { class: 'botao pequeno', href: `#/divisao?mes=${p.mes}` }, 'Abrir a cobrança'),
      ),
      secao(
        'Dívidas',
        {},
        h('p', { class: 'grande num' }, dinheiro(p.dividas_total)),
        h('p', null, 'É o que ainda falta quitar, somando tudo.'),
        h('a', { class: 'botao pequeno', href: '#/dividas' }, 'Ver as dívidas'),
      ),
    ),

    secao(
      'Últimos 12 meses',
      {
        nota: 'Entradas sem empréstimos e sem a sobra do mês anterior.',
        acoes: h('a', { class: 'botao pequeno', href: '#/analises' }, 'Ver análises'),
      },
      temHistorico
        ? graficoMeses(p.historico, { comResultado: false, altura: 250 })
        : vazio('Ainda não há histórico'),
    ),
  ];
}
