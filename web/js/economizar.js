import { h } from './dom.js';
import { api, buscar } from './api.js';
import { mesAtual } from './estado.js';
import { cabecalho, seletorMes, secao, campoDinheiro, botao, vazio, aviso, tentar, selo } from './ui.js';
import { dinheiro, nomeMes } from './util.js';

// Os cortes simulados ficam na memória enquanto o programa está aberto.
const cortes = new Map();

export async function render({ params, ir }) {
  const mes = params.mes || mesAtual();
  const r = await buscar('/api/economizar', { mes });
  const itens = r.itens
    .filter((i) => i.media || i.mes_atual || i.limite != null)
    .sort((a, b) => b.media - a.media);
  const nome = nomeMes(mes).toLowerCase();

  const porMes = h('p', { class: 'enorme num' });
  const porAno = h('p', null);
  const somar = () => {
    const total = itens.reduce((t, i) => t + Math.round((i.media * (cortes.get(i.categoria) || 0)) / 100), 0);
    porMes.textContent = dinheiro(total);
    porAno.textContent = total
      ? `por mês, ou ${dinheiro(total * 12)} em um ano.`
      : 'Arraste os controles abaixo para simular um corte.';
  };

  function linha(i, indice) {
    const idCorte = `corte-${indice}`;
    const economia = h('output', { for: idCorte });
    const controle = h('input', {
      type: 'range',
      id: idCorte,
      min: 0,
      max: 100,
      step: 5,
      value: cortes.get(i.categoria) || 0,
    });
    const mostrar = () => {
      const pct = Number(controle.value);
      const v = Math.round((i.media * pct) / 100);
      controle.setAttribute('aria-valuetext', `Cortar ${pct}%`);
      economia.textContent = pct
        ? `Cortando ${pct}%: ${dinheiro(v)} por mês, ${dinheiro(v * 12)} por ano.`
        : 'Sem corte.';
    };
    controle.addEventListener('input', () => {
      cortes.set(i.categoria, Number(controle.value));
      mostrar();
      somar();
    });
    mostrar();

    const alerta = h('div', { 'aria-live': 'polite' });
    const mostrarAlerta = (limite) => {
      alerta.replaceChildren(
        ...(limite == null
          ? []
          : [
              i.mes_atual > limite
                ? selo(`Passou ${dinheiro(i.mes_atual - limite)} do limite`, 'ruim', 'alerta')
                : selo(`Dentro do limite, sobram ${dinheiro(limite - i.mes_atual)}`, 'ok', 'certo'),
            ]),
      );
    };
    mostrarAlerta(i.limite);

    const limite = campoDinheiro('Limite por mês (R$)', { valor: i.limite, classe: 'campo-limite' });
    const gravar = async () => {
      const v = limite.valor ? limite.centavos() : null;
      if (v === undefined) return;
      if (await tentar(() => api('PUT', '/api/limites', { categoria: i.categoria, valor: v }))) {
        i.limite = v;
        mostrarAlerta(v);
        aviso(
          v === null
            ? `Limite de ${i.categoria} retirado.`
            : `Limite de ${i.categoria}: ${dinheiro(v)} por mês.`,
        );
      }
    };

    return h(
      'li',
      null,
      h(
        'div',
        { class: 'eco-nome' },
        h('h3', null, i.categoria),
        h(
          'p',
          null,
          'Média: ',
          h('strong', { class: 'num' }, dinheiro(i.media)),
          `. Em ${nome}: `,
          h('strong', { class: 'num' }, dinheiro(i.mes_atual)),
          '.',
        ),
        alerta,
      ),
      h('div', { class: 'eco-corte' }, h('label', { for: idCorte }, 'Simular corte'), controle, economia),
      h(
        'form',
        {
          class: 'eco-limite',
          novalidate: true,
          onsubmit: (ev) => {
            ev.preventDefault();
            gravar();
          },
        },
        limite.el,
        botao('Salvar limite', null, { submit: true, pequeno: true }),
      ),
    );
  }

  const lista = h('ul', { class: 'lista-economizar' }, itens.map(linha));
  somar();

  return [
    cabecalho(
      'Onde economizar',
      seletorMes(mes, (m) => ir('economizar', { mes: m })),
    ),
    itens.length
      ? [
          secao(
            'Sua economia simulada',
            {
              classe: 'destaque',
              acoes: botao(
                'Zerar simulação',
                () => {
                  for (const c of lista.querySelectorAll('input[type=range]')) {
                    c.value = 0;
                    c.dispatchEvent(new Event('input'));
                  }
                },
                { pequeno: true },
              ),
            },
            porMes,
            porAno,
          ),
          secao(
            'Por categoria',
            {
              nota: 'A maior média aparece primeiro. Se você puser um limite, o Painel avisa quando o mês passar dele.',
            },
            lista,
          ),
        ]
      : vazio(
          'Ainda não há gastos para comparar',
          'Quando houver despesas lançadas, as médias aparecem aqui.',
        ),
  ];
}
