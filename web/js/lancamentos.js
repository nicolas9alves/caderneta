import { h } from './dom.js';
import { buscar, baixarArquivo, comQuery } from './api.js';
import { estado, mesAtual, limitesMeses } from './estado.js';
import {
  cabecalho,
  seletorMes,
  segmentos,
  campoTexto,
  campoSelect,
  botao,
  tabela,
  situacaoEl,
  vazio,
  carregando,
  erroTela,
  tentar,
} from './ui.js';
import { acoesDe, abrirBaixa } from './acoes.js';
import { abrirLancamento, categoriasDe } from './lancar.js';
import { dinheiro, mesExtenso, dataCurta, dataBR, totaisDe, plural, listaMeses, mesCurto } from './util.js';

export async function render({ params, ir, guardar }) {
  // Período: um mês (padrão), um intervalo (de/ate, vindo das Análises) ou tudo.
  const intervalo = params.de && params.ate;
  const mes = intervalo || params.mes === 'todos' ? null : params.mes || mesAtual();
  const filtros = {
    tipo: params.tipo || 'despesa',
    situacao: params.situacao || '',
    categoria: params.categoria || '',
    q: params.q || '',
  };
  const marcados = new Set();
  let itens = [];
  let pedido = 0;

  const resultado = h('div', { 'aria-live': 'polite' });
  const barraLote = h('div', { class: 'barra-lote', hidden: true });

  const endereco = () => ({
    ...(intervalo ? { de: params.de, ate: params.ate } : { mes: mes || 'todos' }),
    ...filtros,
  });

  async function carregar() {
    const meu = ++pedido;
    if (!resultado.firstChild) resultado.append(carregando());
    try {
      const r = await buscar('/api/lancamentos', {
        mes,
        ...filtros,
        tipo: filtros.tipo === 'tudo' ? '' : filtros.tipo,
      });
      if (meu !== pedido) return;
      itens = intervalo ? r.itens.filter((l) => l.mes >= params.de && l.mes <= params.ate) : r.itens;
      itens.sort((a, b) => !!a.pago_em - !!b.pago_em); // em aberto primeiro; a ordem por data se mantém
      desenhar();
    } catch (e) {
      if (meu === pedido) resultado.replaceChildren(erroTela(e, carregar));
    }
  }

  function filtrar(chave, valor) {
    filtros[chave] = valor;
    guardar(endereco());
    marcados.clear();
    atualizarLote();
    carregar();
  }

  function atualizarLote() {
    const lista = itens.filter((l) => marcados.has(l.id));
    barraLote.hidden = !lista.length;
    if (!lista.length) return;
    const tipos = new Set(lista.map((l) => l.tipo));
    barraLote.replaceChildren(
      h(
        'p',
        null,
        h('strong', null, plural(lista.length, 'selecionada', 'selecionadas')),
        ' somando ',
        h('span', { class: 'num' }, dinheiro(lista.reduce((t, l) => t + l.valor, 0))),
        tipos.size > 1 && ' (entradas e despesas juntas)',
      ),
      botao('Dar baixa nas selecionadas', () => abrirBaixa(lista), { tipo: 'principal', icon: 'certo' }),
      botao(
        'Limpar seleção',
        () => {
          marcados.clear();
          desenhar();
        },
        { tipo: 'discreto' },
      ),
    );
  }

  function totais() {
    const t = totaisDe(itens);
    const par = (r, v, tom) =>
      h('div', { class: tom }, h('dt', null, r), h('dd', { class: 'num' }, dinheiro(v)));
    return h(
      'dl',
      { class: 'totais' },
      filtros.tipo !== 'despesa' && [
        par('Entradas', t.entradas),
        par('Recebido', t.recebido, 'ok'),
        par('A receber', t.a_receber),
      ],
      filtros.tipo !== 'entrada' && [
        par('Despesas', t.despesas),
        par('Pago', t.pago, 'ok'),
        par('A pagar', t.a_pagar),
        t.atrasado > 0 && par('Atrasado', t.atrasado, 'ruim'),
      ],
      filtros.tipo === 'tudo' &&
        par('Saldo', t.entradas - t.despesas, t.entradas - t.despesas < 0 ? 'ruim' : 'ok'),
    );
  }

  function desenhar() {
    esconderMarcadosAusentes();
    if (!itens.length) {
      const filtrado = filtros.q || filtros.situacao || filtros.categoria;
      resultado.replaceChildren(
        vazio(
          filtrado ? 'Nada encontrado com esses filtros' : 'Nenhum lançamento aqui',
          filtrado
            ? 'Experimente limpar a busca ou trocar os filtros.'
            : 'Use o botão abaixo para lançar a primeira conta deste mês.',
          filtrado
            ? botao('Limpar filtros', () =>
                ir('lancamentos', { ...endereco(), q: '', situacao: '', categoria: '' }),
              )
            : botao(
                'Novo lançamento',
                () => abrirLancamento({ tipo: filtros.tipo === 'entrada' ? 'entrada' : 'despesa' }),
                { tipo: 'principal', icon: 'mais' },
              ),
        ),
      );
      atualizarLote();
      return;
    }
    const abertos = itens.filter((l) => !l.pago_em);
    const todos = h('input', {
      type: 'checkbox',
      'aria-label': 'Selecionar todas as contas em aberto',
      onchange: (ev) => {
        marcados.clear();
        if (ev.target.checked) abertos.forEach((l) => marcados.add(l.id));
        desenhar();
      },
    });
    todos.checked = abertos.length > 0 && marcados.size === abertos.length;
    todos.disabled = !abertos.length;

    const linhas = itens.map((l) => {
      let marca = null;
      if (!l.pago_em) {
        marca = h('input', {
          type: 'checkbox',
          'aria-label': `Selecionar ${l.descricao}`,
          onchange: (ev) => {
            marcados[ev.target.checked ? 'add' : 'delete'](l.id);
            todos.checked = marcados.size === abertos.length;
            atualizarLote();
          },
        });
        marca.checked = marcados.has(l.id);
      }
      const extras = [
        l.parcela_n &&
          l.parcela_total &&
          !String(l.detalhe || '').includes(`${l.parcela_n}/${l.parcela_total}`) &&
          `Parcela ${l.parcela_n} de ${l.parcela_total}`,
        l.detalhe,
      ]
        .filter(Boolean)
        .join(', ');
      return [
        marca,
        l.vencimento
          ? h('span', { title: dataBR(l.vencimento) }, mes ? dataCurta(l.vencimento) : dataBR(l.vencimento))
          : h('span', null, mes ? 'sem data' : `sem data (${mesCurto(l.mes)})`),
        h(
          'span',
          { class: 'descricao' },
          h('strong', null, l.descricao),
          filtros.tipo === 'tudo' &&
            h('small', { class: `marca-tipo ${l.tipo}` }, l.tipo === 'entrada' ? 'Entrada' : 'Despesa'),
          extras && h('small', null, extras),
          h('small', { class: 'so-estreito' }, l.categoria),
        ),
        l.categoria,
        h(
          'span',
          { class: 'num valor' },
          filtros.tipo === 'tudo' && l.tipo === 'despesa' ? '− ' : '',
          dinheiro(l.pago_em ? (l.valor_pago ?? l.valor) : l.valor),
        ),
        situacaoEl(l),
        acoesDe(l),
      ];
    });

    const t = tabela(
      [
        ['Selecionar', 'col-marca'],
        ['Data', 'col-data'],
        ['Descrição', 'col-descricao'],
        ['Categoria', 'col-categoria'],
        ['Valor', 'num'],
        ['Situação', 'col-situacao'],
        ['Ações', 'col-acoes'],
      ],
      linhas,
      { classe: 'tabela-lancamentos', legenda: 'Lançamentos' },
    );
    t.querySelector('th').replaceChildren(todos);
    resultado.replaceChildren(
      totais(),
      t,
      h('p', { class: 'nota contagem' }, plural(itens.length, 'lançamento', 'lançamentos')),
    );
    atualizarLote();
  }

  function esconderMarcadosAusentes() {
    const ids = new Set(itens.filter((l) => !l.pago_em).map((l) => l.id));
    for (const id of marcados) if (!ids.has(id)) marcados.delete(id);
  }

  const categorias = () => {
    const lista =
      filtros.tipo === 'tudo'
        ? [...new Set([...categoriasDe('entrada'), ...categoriasDe('despesa')])]
        : categoriasDe(filtros.tipo);
    return filtros.categoria && !lista.includes(filtros.categoria) ? [...lista, filtros.categoria] : lista;
  };
  const selCategoria = campoSelect('Categoria', [['', 'Todas'], ...categorias()], {
    valor: filtros.categoria,
  });
  selCategoria.input.addEventListener('change', () => filtrar('categoria', selCategoria.input.value));
  const selSituacao = campoSelect(
    'Situação',
    [
      ['', 'Todas'],
      ['aberto', 'Em aberto'],
      ['atrasado', 'Atrasadas'],
      ['pago', 'Pagas ou recebidas'],
    ],
    { valor: filtros.situacao },
  );
  selSituacao.input.addEventListener('change', () => filtrar('situacao', selSituacao.input.value));
  const busca = campoTexto('Buscar', {
    tipo: 'search',
    valor: filtros.q,
    placeholder: 'Nome ou detalhe',
    classe: 'campo-busca',
  });
  let espera;
  busca.input.addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (busca.input.isConnected) filtrar('q', busca.input.value.trim());
    }, 250);
  });

  const abas = segmentos(
    'Tipo',
    [
      ['despesa', 'Despesas'],
      ['entrada', 'Entradas'],
      ['tudo', 'Tudo'],
    ],
    filtros.tipo,
    (v) => {
      selCategoria.input.replaceChildren();
      filtros.tipo = v;
      filtros.categoria = '';
      selCategoria.input.append(
        ...[['', 'Todas'], ...categorias().map((c) => [c, c])].map(([valor, texto]) =>
          h('option', { value: valor }, texto),
        ),
      );
      filtrar('tipo', v);
    },
  );

  const [primeiro, ultimo] = limitesMeses();
  const periodo = intervalo
    ? h(
        'p',
        { class: 'periodo' },
        `De ${mesExtenso(params.de).toLowerCase()} a ${mesExtenso(params.ate).toLowerCase()}`,
        botao('Ver só um mês', () => ir('lancamentos', { ...filtros }), { pequeno: true }),
      )
    : mes
      ? h(
          'div',
          { class: 'periodo' },
          seletorMes(mes, (m) => ir('lancamentos', { ...filtros, mes: m })),
          botao('Todos os meses', () => ir('lancamentos', { ...filtros, mes: 'todos' }), {
            tipo: 'discreto',
          }),
        )
      : h(
          'p',
          { class: 'periodo' },
          `Todos os meses (${listaMeses(primeiro, ultimo).length > 1 ? `${mesCurto(primeiro)} a ${mesCurto(ultimo)}` : mesCurto(primeiro)})`,
          botao('Ver só um mês', () => ir('lancamentos', { ...filtros }), { pequeno: true }),
        );

  // O arquivo traz o mês (ou o ano) inteiro, sem os filtros da tela; o botão diz qual.
  const alvo = mes ? { mes } : { ano: (params.ate || estado.hoje).slice(0, 4) };
  const rotuloCsv = `Exportar ${mes ? mesExtenso(mes).toLowerCase() : alvo.ano} (CSV)`;
  function exportar() {
    tentar(() => baixarArquivo(comQuery('/api/exportar.csv', alvo), `financas-${alvo.mes || alvo.ano}.csv`));
  }

  await carregar();

  return [
    cabecalho(
      'Lançamentos',
      botao(rotuloCsv, exportar, { icon: 'baixar' }),
      botao('Imprimir', () => window.print(), { icon: 'imprimir' }),
    ),
    h(
      'p',
      { class: 'so-impressao' },
      mes
        ? mesExtenso(mes)
        : intervalo
          ? `${mesExtenso(params.de)} a ${mesExtenso(params.ate)}`
          : 'Todos os meses',
    ),
    h('div', { class: 'barra-filtros nao-imprimir' }, periodo, abas),
    h('div', { class: 'filtros nao-imprimir' }, busca.el, selCategoria.el, selSituacao.el),
    barraLote,
    resultado,
  ];
}
