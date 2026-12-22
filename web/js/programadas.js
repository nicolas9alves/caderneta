import { h } from './dom.js';
import { api, buscar } from './api.js';
import { mesAtual, avisarMudanca } from './estado.js';
import {
  cabecalho,
  seletorMes,
  secao,
  segmentos,
  campoTexto,
  campoDinheiro,
  campoSelect,
  opcao,
  janela,
  confirmar,
  botao,
  vazio,
  aviso,
  tentar,
  selo,
  tabela,
} from './ui.js';
import { categoriasDe } from './lancar.js';
import { dinheiro, mesExtenso, mesCurto, nomeMes, plural } from './util.js';

const ativa = (p) => p.ativa !== 0 && p.ativa !== false;
const CAMPOS = [
  'tipo',
  'descricao',
  'categoria',
  'detalhe',
  'valor',
  'dia',
  'inicio',
  'fim',
  'parcela_inicial',
  'parcela_total',
];
const dadosDe = (p, mudancas) => ({
  ...Object.fromEntries(CAMPOS.map((k) => [k, p[k] ?? null])),
  ativa: ativa(p),
  ...mudancas,
});

function formulario(mes, p) {
  let tipo = p?.tipo || 'despesa';
  const descricao = campoTexto('Descrição', { valor: p?.descricao || '', maxlength: 200 });
  const valor = campoDinheiro('Valor por mês (R$)', { valor: p?.valor });
  const categoria = campoSelect('Categoria', [], {});
  const preencher = () => {
    const lista = categoriasDe(tipo);
    const todas =
      p?.categoria && !lista.includes(p.categoria) && p.tipo === tipo ? [...lista, p.categoria] : lista;
    categoria.input.replaceChildren(opcao(['', 'Escolha...']), ...todas.map(opcao));
    categoria.input.value = p && p.tipo === tipo ? p.categoria : '';
  };
  preencher();
  const dia = campoTexto('Dia do mês', {
    tipo: 'number',
    min: 1,
    max: 31,
    valor: p?.dia ?? '',
    inputmode: 'numeric',
    ajuda: 'Dia 31 vira o último dia nos meses mais curtos. Sem dia certo, deixe vazio.',
  });
  const detalhe = campoTexto('Detalhe (opcional)', { valor: p?.detalhe || '', maxlength: 200 });
  const inicio = campoTexto('Começa em', { tipo: 'month', valor: p?.inicio || mes });
  const fim = campoTexto('Termina em (vazio: sem fim)', { tipo: 'month', valor: p?.fim || '' });
  const pInicial = campoTexto('Parcelado: número da primeira', {
    tipo: 'number',
    min: 1,
    valor: p?.parcela_inicial ?? '',
  });
  const pTotal = campoTexto('Total de parcelas', { tipo: 'number', min: 1, valor: p?.parcela_total ?? '' });

  janela({
    titulo: p ? `Editar: ${p.descricao}` : 'Nova programada',
    gaveta: true,
    corpo: [
      segmentos(
        'Tipo',
        [
          ['despesa', 'Despesa'],
          ['entrada', 'Entrada'],
        ],
        tipo,
        (v) => {
          tipo = v;
          preencher();
        },
      ),
      descricao.el,
      h('div', { class: 'linha-campos' }, valor.el, categoria.el),
      dia.el,
      detalhe.el,
      h('div', { class: 'linha-campos' }, inicio.el, fim.el),
      h('div', { class: 'linha-campos' }, pInicial.el, pTotal.el),
      h('p', { class: 'campo-ajuda' }, 'Mudar aqui não altera o que já foi lançado.'),
    ],
    aoEnviar: async () => {
      const v = valor.centavos();
      const n = dia.valor ? Number(dia.valor) : null;
      const diaOk = n === null || (Number.isInteger(n) && n >= 1 && n <= 31);
      if (!descricao.valor) descricao.erro('Escreva uma descrição.');
      if (!categoria.valor) categoria.erro('Escolha a categoria.');
      if (!diaOk) dia.erro('Use um dia de 1 a 31.');
      if (!inicio.valor) inicio.erro('Escolha o mês.');
      if (v === undefined || !descricao.valor || !categoria.valor || !diaOk || !inicio.valor) return false;
      if (fim.valor && fim.valor < inicio.valor) {
        fim.erro('O fim não pode ser antes do começo.');
        return false;
      }
      const a = pInicial.valor ? Number(pInicial.valor) : null;
      const b = pTotal.valor ? Number(pTotal.valor) : null;
      if ((a === null) !== (b === null) || (a !== null && (a < 1 || a > b))) {
        pTotal.erro('Preencha os dois números; a primeira não pode passar do total.');
        return false;
      }
      const dados = {
        tipo,
        descricao: descricao.valor,
        categoria: categoria.valor,
        detalhe: detalhe.valor,
        valor: v,
        dia: n,
        inicio: inicio.valor,
        fim: fim.valor || null,
        parcela_inicial: a,
        parcela_total: b,
        ativa: p ? ativa(p) : true,
      };
      if (p) await api('PUT', `/api/programadas/${p.id}`, dados);
      else await api('POST', '/api/programadas', dados);
      aviso(`Programada salva: ${dados.descricao}.`);
      avisarMudanca();
      return true;
    },
  });
}

async function alternar(p) {
  if (await tentar(() => api('PUT', `/api/programadas/${p.id}`, dadosDe(p, { ativa: !ativa(p) })))) {
    aviso(ativa(p) ? `Pausada: ${p.descricao}.` : `Voltou a valer: ${p.descricao}.`);
    avisarMudanca();
  }
}

async function excluir(p) {
  const ok = await confirmar({
    titulo: 'Excluir programada?',
    texto: `"${p.descricao}" deixa de aparecer nos próximos meses. O que já foi lançado continua em Lançamentos.`,
    rotulo: 'Excluir',
    perigo: true,
  });
  if (ok && (await tentar(() => api('DELETE', `/api/programadas/${p.id}`)))) {
    aviso(`Excluída: ${p.descricao}.`);
    avisarMudanca();
  }
}

async function lancarFaltantes(mes, faltam) {
  const ok = await confirmar({
    titulo: `Lançar ${plural(faltam.length, 'conta', 'contas')} em ${mesExtenso(mes).toLowerCase()}?`,
    texto: 'Serão criados em aberto, sem baixa:',
    lista: h(
      'ul',
      { class: 'lista-simples' },
      faltam.map((p) =>
        h(
          'li',
          null,
          h(
            'span',
            null,
            `${p.descricao}, ${p.dia ? `dia ${p.dia}` : 'sem dia certo'}${p.tipo === 'entrada' ? ' (entrada)' : ''}`,
          ),
          h('span', { class: 'num' }, dinheiro(p.valor)),
        ),
      ),
    ),
    rotulo: 'Lançar',
  });
  if (!ok) return;
  await tentar(async () => {
    const r = await api('POST', '/api/programadas/lancar', { mes, ids: faltam.map((p) => p.id) });
    const n = r.criados.length;
    aviso(
      n
        ? `${plural(n, 'lançamento criado', 'lançamentos criados')}.`
        : 'Nada novo para lançar: já estava tudo no mês.',
    );
    avisarMudanca();
  });
}

export async function render({ params, ir }) {
  const mes = params.mes || mesAtual();
  const r = await buscar('/api/programadas', { mes });
  const itens = [...r.itens].sort(
    (a, b) =>
      Number(b.aplicavel) - Number(a.aplicavel) ||
      (a.dia || 99) - (b.dia || 99) ||
      a.descricao.localeCompare(b.descricao),
  );
  const doMes = itens.filter((p) => p.aplicavel && ativa(p));
  const faltam = doMes.filter((p) => !p.lancada);
  const fora = itens.filter((p) => !(p.aplicavel && ativa(p)));
  const soma = (lista, tipo) => lista.filter((p) => p.tipo === tipo).reduce((t, p) => t + p.valor, 0);

  const situacao = (p) =>
    !ativa(p)
      ? selo('Pausada', 'neutro', 'pausar')
      : !p.aplicavel
        ? selo('Não vale neste mês', 'neutro', 'circulo')
        : p.lancada
          ? selo('Já lançada', 'ok', 'certo')
          : selo('Falta lançar', 'atencao', 'relogio');

  const lista = (grupo) =>
    tabela(
      [
        ['Dia', 'col-data'],
        ['Descrição', 'col-descricao'],
        ['Categoria', 'col-categoria'],
        ['Valor', 'num'],
        ['Situação', 'col-situacao'],
        ['Ações', 'col-acoes'],
      ],
      grupo.map((p) => [
        p.dia ? String(p.dia) : 'sem dia',
        h(
          'span',
          { class: 'descricao' },
          h('strong', null, p.descricao),
          p.tipo === 'entrada' && h('small', { class: 'marca-tipo entrada' }, 'Entrada'),
          h(
            'small',
            null,
            [
              p.parcela && `Parcela ${String(p.parcela).replace('/', ' de ')}`,
              p.detalhe,
              p.fim && `até ${mesCurto(p.fim)}`,
            ]
              .filter(Boolean)
              .join(', '),
          ),
          h('small', { class: 'so-estreito' }, p.categoria),
        ),
        p.categoria,
        dinheiro(p.valor),
        situacao(p),
        h(
          'div',
          { class: 'acoes', 'data-linha': `p${p.id}` },
          botao('', () => formulario(mes, p), {
            icon: 'editar',
            titulo: `Editar ${p.descricao}`,
            pequeno: true,
            tipo: 'discreto',
          }),
          botao(ativa(p) ? 'Pausar' : 'Retomar', () => alternar(p), {
            icon: ativa(p) ? 'pausar' : 'retomar',
            pequeno: true,
            tipo: 'discreto',
          }),
          botao('', () => excluir(p), {
            icon: 'excluir',
            titulo: `Excluir ${p.descricao}`,
            pequeno: true,
            tipo: 'discreto',
          }),
        ),
      ]),
      { classe: 'tabela-lancamentos', legenda: 'Contas programadas' },
    );

  const entradas = soma(doMes, 'entrada');
  const proximo = itens
    .filter((p) => ativa(p) && p.inicio > mes)
    .map((p) => p.inicio)
    .sort()[0];
  return [
    cabecalho(
      'Programadas',
      seletorMes(mes, (m) => ir('programadas', { mes: m })),
      botao('Nova programada', () => formulario(mes, null), { icon: 'mais' }),
    ),
    h(
      'p',
      { class: 'nota' },
      'São as contas e entradas fixas, que se repetem todo mês. Nada é lançado sozinho: você confere e manda lançar.',
    ),
    secao(
      null,
      { classe: 'destaque faltam' },
      h(
        'p',
        { class: 'frase-grande' },
        !doMes.length
          ? `Nenhuma programada vale em ${nomeMes(mes).toLowerCase()}.`
          : !faltam.length
            ? `Tudo certo: as ${doMes.length} programadas de ${nomeMes(mes).toLowerCase()} já estão lançadas.`
            : `${faltam.length === 1 ? 'Falta lançar 1 conta' : `Faltam lançar ${faltam.length} contas`} em ${nomeMes(mes).toLowerCase()}.`,
      ),
      !doMes.length &&
        proximo &&
        botao(`Ver ${mesExtenso(proximo).toLowerCase()}, quando começam`, () =>
          ir('programadas', { mes: proximo }),
        ),
      doMes.length > 0 &&
        h(
          'p',
          null,
          `Programado no mês: ${dinheiro(soma(doMes, 'despesa'))} em despesas${entradas ? ` e ${dinheiro(entradas)} em entradas` : ''}.`,
        ),
      faltam.length > 0 &&
        botao('Lançar as que faltam', () => lancarFaltantes(mes, faltam), {
          tipo: 'principal',
          icon: 'mais',
        }),
    ),
    doMes.length > 0 && secao(`Valem em ${mesExtenso(mes).toLowerCase()}`, {}, lista(doMes)),
    fora.length > 0 && secao('Pausadas ou fora deste mês', {}, lista(fora)),
    !itens.length &&
      vazio(
        'Nenhuma conta programada',
        'Cadastre as contas que se repetem todo mês.',
        botao('Nova programada', () => formulario(mes, null), { tipo: 'principal' }),
      ),
  ];
}
