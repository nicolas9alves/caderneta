import { h } from './dom.js';
import { buscar } from './api.js';
import { cabecalho, secao, tabela, vazio, selo } from './ui.js';
import { colunasAgrupadas } from './graficos.js';
import { dinheiro, mesExtenso, mesCurto, plural } from './util.js';

export async function render() {
  const d = await buscar('/api/previsao', { n: 14 });
  const meses = d.meses.filter((m) => m.com_dados);
  if (!meses.length) {
    return [
      cabecalho('Previsão'),
      vazio(
        'Sem lançamentos futuros',
        'Lance as contas dos próximos meses (ou use as Programadas) para ver a previsão.',
      ),
    ];
  }
  const apertados = meses.filter((m) => m.falta_realista > 0);
  const pior = apertados.reduce((a, b) => (!a || b.falta_realista > a.falta_realista ? b : a), null);

  return [
    cabecalho('Previsão'),
    secao(
      null,
      { classe: 'destaque' },
      h(
        'p',
        { class: 'frase-grande' },
        apertados.length
          ? `${apertados.length === meses.length && meses.length > 1 ? `Em todos os ${meses.length} meses que já têm lançamentos` : `Em ${apertados.length} de ${plural(meses.length, 'mês', 'meses')} com lançamentos`}, o dinheiro previsto não cobre tudo. O mais apertado é ${mesExtenso(pior.mes).toLowerCase()}: faltam cerca de ${dinheiro(pior.falta_realista)}.`
          : 'Nos meses que já têm lançamentos, o dinheiro previsto cobre as contas, mesmo contando o gasto do dia a dia.',
      ),
      h(
        'p',
        null,
        `Gasto do dia a dia é o que você costuma gastar e ainda não está lançado (mercado, lanches, saúde, beleza, jogos, carro e outros). A sua média nessas categorias é de ${dinheiro(d.media_variavel)} por mês.`,
      ),
    ),
    secao(
      'Quanto vai faltar',
      {
        nota: '"Falta lançada" olha só o que já está no programa. "Falta realista" soma também o gasto do dia a dia que costuma aparecer.',
      },
      colunasAgrupadas({
        rotulos: meses.map((m) => mesCurto(m.mes)),
        titulos: meses.map((m) => mesExtenso(m.mes)),
        series: [
          { nome: 'Falta lançada', classe: 's-resultado', valores: meses.map((m) => Math.max(0, -m.saldo)) },
          { nome: 'Falta realista', classe: 's-saiu', valores: meses.map((m) => m.falta_realista) },
        ],
      }),
    ),
    secao(
      'Mês a mês',
      {},
      tabela(
        [
          ['Mês', 'col-descricao'],
          ['Entradas', 'num'],
          ['Contas lançadas', 'num'],
          ['Saldo lançado', 'num'],
          ['Ainda sem pagar', 'num'],
          ['Dia a dia (estimado)', 'num'],
          ['Falta realista', 'num'],
        ],
        d.meses.map((m) =>
          m.com_dados
            ? [
                h('a', { href: `#/lancamentos?mes=${m.mes}&tipo=tudo` }, mesExtenso(m.mes)),
                dinheiro(m.entradas),
                dinheiro(m.saidas),
                h('span', { class: m.saldo < 0 ? 'negativo' : 'positivo' }, dinheiro(m.saldo)),
                dinheiro(m.sem_pagar),
                dinheiro(m.variavel_estimado),
                m.falta_realista > 0
                  ? selo(dinheiro(m.falta_realista), 'ruim', 'alerta')
                  : selo('Não falta', 'ok', 'certo'),
              ]
            : [mesExtenso(m.mes), 'sem lançamentos', '–', '–', '–', '–', '–'],
        ),
        { classe: 'larga', legenda: 'Previsão mês a mês' },
      ),
    ),
  ];
}
