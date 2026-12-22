import { h } from './dom.js';
import { api, buscar } from './api.js';
import { estado, mesAtual, avisarMudanca } from './estado.js';
import {
  cabecalho,
  seletorMes,
  segmentos,
  secao,
  campoTexto,
  campoDinheiro,
  janela,
  confirmar,
  comConfirmacao,
  botao,
  vazio,
  aviso,
  tentar,
  situacaoEl,
  selo,
  tabela,
} from './ui.js';
import { estornar } from './acoes.js';
import {
  desenharCobranca,
  blocoEnviar,
  imprimirCobranca,
  notaDoItem,
  ehFixa,
  menos,
  ROTULO_DIRETO,
} from './cobranca.js';
import { dinheiro, mesExtenso, mesCurto, dataBR, diasEntre, nomeMes, plural } from './util.js';

let focarExtra = false;

function radios(legenda, opcoes) {
  const grupo = h(
    'fieldset',
    null,
    h('legend', null, legenda),
    opcoes.map(([v, t], i) => {
      const r = h('input', { type: 'radio', name: 'escopo-divisao', value: v });
      r.checked = i === 0;
      return h('label', { class: 'caixa' }, r, h('span', null, t));
    }),
  );
  return {
    el: grupo,
    get valor() {
      return grupo.querySelector('input:checked').value;
    },
  };
}

function editarItem(mes, item) {
  const doModelo = item.modelo_id != null && item.id == null;
  const descricao = campoTexto('Descrição', { valor: item.descricao, maxlength: 200 });
  const valor = campoDinheiro('Valor (R$)', { valor: item.valor });
  const detalhe = campoTexto('Detalhe (opcional)', { valor: item.detalhe || '', maxlength: 200 });
  const escopo =
    doModelo &&
    radios('Quando vale a mudança?', [
      ['mes', `Só em ${mesExtenso(mes).toLowerCase()}`],
      ['frente', `De ${mesExtenso(mes).toLowerCase()} em diante`],
    ]);
  janela({
    titulo: 'Editar item da cobrança',
    corpo: [
      descricao.el,
      valor.el,
      detalhe.el,
      escopo
        ? escopo.el
        : h('p', { class: 'campo-ajuda' }, `Este item vale só para ${mesExtenso(mes).toLowerCase()}.`),
    ],
    aoEnviar: async () => {
      if (!descricao.valor) {
        descricao.erro('Escreva uma descrição.');
        return false;
      }
      const v = valor.centavos({ zero: item.tipo !== 'abatimento' });
      if (v === undefined) return false;
      const dados = { descricao: descricao.valor, valor: v, detalhe: detalhe.valor };
      if (!doModelo) {
        await api('PUT', `/api/divisao/itens/${item.id}`, { ...dados, mes, tipo: item.tipo });
      } else if (escopo.valor === 'frente') {
        await api('PUT', `/api/divisao/modelos/${item.modelo_id}`, { a_partir: mes, ...dados });
      } else {
        // Só este mês: cria o item avulso e esconde o fixo neste mês (desfaz o avulso se falhar).
        if (item.parcela && !dados.detalhe.includes(item.parcela))
          dados.detalhe = notaDoItem({ ...item, detalhe: dados.detalhe });
        const r = await api('POST', '/api/divisao/itens', { mes, ...dados, tipo: 'mes' });
        try {
          await api('POST', '/api/divisao/pular', { mes, modelo_id: item.modelo_id });
        } catch (e) {
          const id = r.id ?? r.ids?.[0];
          if (id != null) await api('DELETE', `/api/divisao/itens/${id}`).catch(() => {});
          throw e;
        }
      }
      aviso(`Cobrança atualizada: ${dados.descricao}.`);
      avisarMudanca();
      return true;
    },
  });
}

async function removerItem(mes, item) {
  if (item.id != null) {
    if (!(await tentar(() => api('DELETE', `/api/divisao/itens/${item.id}`)))) return;
    aviso(`Removido: ${item.descricao}.`, {
      acao: {
        rotulo: 'Desfazer',
        fazer: async () => {
          const { descricao, valor, detalhe, tipo } = item;
          if (await tentar(() => api('POST', '/api/divisao/itens', { mes, descricao, valor, detalhe, tipo })))
            avisarMudanca();
        },
      },
    });
    avisarMudanca();
    return;
  }
  const escopo = radios('O que você quer fazer?', [
    ['mes', `Tirar só de ${mesExtenso(mes).toLowerCase()}`],
    ['frente', `Parar de cobrar de ${mesExtenso(mes).toLowerCase()} em diante`],
  ]);
  janela({
    titulo: `Remover "${item.descricao}"`,
    rotulo: 'Remover',
    perigo: true,
    corpo: escopo.el,
    aoEnviar: async () => {
      if (escopo.valor === 'mes') await api('POST', '/api/divisao/pular', { mes, modelo_id: item.modelo_id });
      else await api('DELETE', `/api/divisao/modelos/${item.modelo_id}?a_partir=${mes}`);
      aviso(`Removido: ${item.descricao}.`);
      avisarMudanca();
    },
  });
}

const listaItens = (mes, itens) =>
  h(
    'ul',
    { class: 'itens-divisao' },
    itens.map((i) =>
      h(
        'li',
        null,
        h(
          'div',
          { class: 'conta-info' },
          h('strong', null, i.descricao),
          notaDoItem(i) && h('span', null, notaDoItem(i)),
        ),
        h('span', { class: 'conta-valor num' }, dinheiro(i.valor)),
        h(
          'div',
          { class: 'acoes', 'data-linha': i.id != null ? `i${i.id}` : `m${i.modelo_id}` },
          botao('', () => editarItem(mes, i), {
            icon: 'editar',
            titulo: `Editar ${i.descricao}`,
            tipo: 'discreto',
            pequeno: true,
          }),
          botao('', () => removerItem(mes, i), {
            icon: 'excluir',
            titulo: `Remover ${i.descricao}`,
            tipo: 'discreto',
            pequeno: true,
          }),
        ),
      ),
    ),
  );

function formularioExtra(mes) {
  const descricao = campoTexto('O que foi?', {
    placeholder: 'Ex.: Conserto, faxina, presente',
    maxlength: 200,
  });
  const valor = campoDinheiro('Valor (R$)');
  const detalhe = campoTexto('Detalhe (opcional)', { maxlength: 200 });
  const enviar = botao('Adicionar extra', null, { submit: true, tipo: 'principal', icon: 'mais' });
  const form = h(
    'form',
    {
      class: 'form-extra nao-imprimir',
      novalidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        if (enviar.disabled) return;
        if (!descricao.valor) descricao.erro('Escreva o que foi.');
        const v = valor.centavos();
        if (!descricao.valor || v === undefined) {
          form.querySelector('[aria-invalid="true"]').focus();
          return;
        }
        enviar.disabled = true;
        const ok = await tentar(() =>
          api('POST', '/api/divisao/itens', {
            mes,
            descricao: descricao.valor,
            valor: v,
            detalhe: detalhe.valor,
            tipo: 'extra',
          }),
        );
        enviar.disabled = false;
        if (!ok) return;
        focarExtra = true;
        aviso(`Extra adicionado: ${descricao.valor}, ${dinheiro(v)}.`);
        avisarMudanca();
      },
    },
    descricao.el,
    valor.el,
    detalhe.el,
    enviar,
  );
  if (focarExtra) {
    focarExtra = false;
    setTimeout(() => descricao.input.focus({ preventScroll: true }), 50);
  }
  return form;
}

/** O que a outra pessoa já pagou direto: sai do total da cobrança, só no mês escolhido. */
function formularioDireto(mes) {
  const descricao = campoTexto('Descrição', { placeholder: 'Ex.: Gás, conserto', maxlength: 200 });
  const valor = campoDinheiro('Valor pago (R$)');
  const enviar = botao('Descontar', null, { submit: true, icon: 'certo' });
  const form = h(
    'form',
    {
      class: 'form-extra nao-imprimir',
      novalidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        if (enviar.disabled) return;
        if (!descricao.valor) descricao.erro('Escreva uma descrição.');
        const v = valor.centavos();
        if (!descricao.valor || v === undefined) {
          form.querySelector('[aria-invalid="true"]').focus();
          return;
        }
        enviar.disabled = true;
        const ok = await tentar(() =>
          api('POST', '/api/divisao/itens', {
            mes,
            descricao: descricao.valor,
            valor: v,
            tipo: 'abatimento',
          }),
        );
        enviar.disabled = false;
        if (!ok) return;
        aviso(`Desconto lançado: ${descricao.valor}, ${dinheiro(v)}.`);
        avisarMudanca();
      },
    },
    descricao.el,
    valor.el,
    enviar,
  );
  return form;
}

function receber(c) {
  const valor = campoDinheiro('Quanto você recebeu? (R$)', {
    valor: c.falta,
    ajuda: `Falta ${dinheiro(c.falta)}. Se veio só uma parte, digite o que chegou.`,
  });
  const data = campoTexto('Em que dia?', { tipo: 'date', valor: estado.hoje });
  janela({
    titulo: `Registrar recebimento de ${nomeMes(c.mes).toLowerCase()}`,
    rotulo: 'Registrar',
    corpo: [valor.el, data.el],
    aoEnviar: async () => {
      const v = valor.centavos();
      if (!data.valor) data.erro('Escolha o dia.');
      if (v === undefined || !data.valor) return false;
      const ok = await comConfirmacao((extra) =>
        api('POST', '/api/divisao/receber', { mes: c.mes, valor: v, data: data.valor, ...extra }),
      );
      if (!ok) return false;
      aviso(`Recebimento registrado: ${dinheiro(v)}.`);
      avisarMudanca();
      return true;
    },
  });
}

function resumoLateral(c) {
  const dias = c.vencimento ? diasEntre(estado.hoje, c.vencimento) : 0;
  const quitada = c.total > 0 && c.falta === 0;
  const situacao = !c.total
    ? null
    : quitada
      ? selo('Quitada', 'ok', 'certo')
      : dias < 0
        ? selo(`Venceu há ${plural(-dias, 'dia', 'dias')}`, 'ruim', 'alerta')
        : dias === 0
          ? selo('Vence hoje', 'atencao', 'relogio')
          : selo(`Vence em ${plural(dias, 'dia', 'dias')}`, 'neutro', 'relogio');
  const linha = (r, v) => h('div', null, h('dt', null, r), h('dd', { class: 'num' }, dinheiro(v)));
  const semItens = !c.itens.length;

  return h(
    'aside',
    { class: 'bloco resumo-divisao', 'aria-label': 'Resumo da cobrança' },
    h('h2', null, `Cobrança de ${mesExtenso(c.mes).toLowerCase()}`),
    h(
      'dl',
      { class: 'somas' },
      linha('Despesas fixas', c.total_fixo),
      linha('Despesas extras', c.total_extra),
      h('div', { class: 'forte' }, h('dt', null, 'Total'), h('dd', { class: 'num' }, dinheiro(c.total))),
      c.total_abatido > 0 &&
        h('div', null, h('dt', null, ROTULO_DIRETO), h('dd', { class: 'num' }, menos(c.total_abatido))),
      linha('Já recebido', c.recebido),
    ),
    h(
      'div',
      { class: `falta ${quitada ? 'quitada' : ''}` },
      h('p', null, 'Falta receber'),
      h('p', { class: 'grande num' }, dinheiro(c.falta)),
      h('p', null, `Vencimento: ${dataBR(c.vencimento)}`),
      situacao,
    ),
    c.falta > 0 &&
      botao('Registrar recebimento', () => receber(c), { tipo: 'principal largo', icon: 'certo' }),
    blocoEnviar('Mandar a cobrança', {
      desenhar: () => desenharCobranca(c),
      arquivo: `despesas-divididas-${c.mes}.png`,
      pdf: () => imprimirCobranca(c),
      desligado: semItens,
    }),
    h(
      'p',
      { class: 'pix' },
      c.pix
        ? ['Chave Pix na cobrança: ', h('strong', null, c.pix)]
        : ['Sem chave Pix. ', h('a', { href: '#/ajustes' }, 'Cadastrar nos Ajustes')],
    ),
    c.recebimentos.length > 0 &&
      h(
        'div',
        { class: 'recebimentos' },
        h('h3', null, 'Lançamentos deste mês'),
        h(
          'ul',
          null,
          c.recebimentos.map((l) =>
            h(
              'li',
              { 'data-linha': `r${l.id}` },
              h(
                'div',
                null,
                h('span', null, l.descricao),
                h('span', { class: 'num' }, dinheiro(l.pago_em ? (l.valor_pago ?? l.valor) : l.valor)),
              ),
              situacaoEl(l),
              l.pago_em &&
                botao('Estornar', () => estornar(l), { pequeno: true, tipo: 'discreto', icon: 'estornar' }),
            ),
          ),
        ),
      ),
  );
}

async function abaCobranca(mes) {
  const c = await buscar('/api/divisao', { mes });
  const fixas = c.itens.filter(ehFixa);
  const extras = c.itens.filter((i) => i.tipo === 'extra');
  const diretos = c.itens.filter((i) => i.tipo === 'abatimento');
  return h(
    'div',
    { class: 'divisao-grade' },
    h(
      'div',
      { class: 'divisao-itens' },
      secao(
        'Despesas fixas',
        { nota: 'Já vêm preenchidas. Para mudar um valor, use o lápis.' },
        fixas.length
          ? listaItens(c.mes, fixas)
          : vazio('Nenhuma despesa fixa neste mês', 'Cadastre na aba "Itens fixos".'),
      ),
      secao(
        'Despesas extras',
        {
          classe: 'extras',
          nota: `Gastos que só aconteceram em ${nomeMes(c.mes).toLowerCase()}. Entram no total da cobrança.`,
        },
        formularioExtra(c.mes),
        extras.length ? listaItens(c.mes, extras) : h('p', { class: 'nota' }, 'Nenhum extra neste mês.'),
      ),
      secao(
        'Pago direto pela outra pessoa (desconta do total)',
        {
          nota: `Vale só para ${nomeMes(c.mes).toLowerCase()}: não se repete nos outros meses.`,
        },
        formularioDireto(c.mes),
        diretos.length > 0 && listaItens(c.mes, diretos),
      ),
    ),
    resumoLateral(c),
  );
}

function janelaModelo(mes, modelo) {
  const novo = !modelo;
  const descricao = campoTexto('Descrição', { valor: modelo?.descricao || '', maxlength: 200 });
  const valor = campoDinheiro('Valor por mês (R$)', { valor: modelo?.valor });
  const detalhe = campoTexto('Detalhe (opcional)', { valor: modelo?.detalhe || '', maxlength: 200 });
  const inicio = campoTexto(novo ? 'Cobrar a partir de' : 'A mudança vale a partir de', {
    tipo: 'month',
    valor: modelo && modelo.inicio > mes ? modelo.inicio : mes,
    min: modelo?.inicio,
  });
  const fim = novo && campoTexto('Até (deixe vazio se não tem fim)', { tipo: 'month' });
  const pInicial =
    novo && campoTexto('Se for parcelado: número da primeira parcela', { tipo: 'number', min: 1, max: 600 });
  const pTotal = novo && campoTexto('Total de parcelas', { tipo: 'number', min: 1, max: 600 });
  janela({
    titulo: novo ? 'Novo item fixo' : `Mudar "${modelo.descricao}"`,
    corpo: [
      descricao.el,
      valor.el,
      detalhe.el,
      inicio.el,
      novo && [fim.el, h('div', { class: 'linha-campos' }, pInicial.el, pTotal.el)],
    ],
    aoEnviar: async () => {
      if (!descricao.valor) {
        descricao.erro('Escreva uma descrição.');
        return false;
      }
      const v = valor.centavos();
      if (v === undefined) return false;
      if (!inicio.valor) {
        inicio.erro('Escolha o mês.');
        return false;
      }
      const dados = { descricao: descricao.valor, valor: v, detalhe: detalhe.valor };
      if (novo) {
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
        await api('POST', '/api/divisao/modelos', {
          ...dados,
          inicio: inicio.valor,
          fim: fim.valor || null,
          parcela_inicial: a,
          parcela_total: b,
        });
      } else {
        await api('PUT', `/api/divisao/modelos/${modelo.id}`, { a_partir: inicio.valor, ...dados });
      }
      aviso(`Item fixo salvo: ${dados.descricao}.`);
      avisarMudanca();
      return true;
    },
  });
}

function encerrarModelo(mes, m) {
  const campo = campoTexto('Parar de cobrar a partir de', {
    tipo: 'month',
    valor: m.inicio > mes ? m.inicio : mes,
  });
  janela({
    titulo: `Encerrar "${m.descricao}"`,
    rotulo: 'Encerrar',
    perigo: true,
    corpo: [h('p', null, 'Os meses anteriores continuam como estão.'), campo.el],
    aoEnviar: async () => {
      if (!campo.valor) {
        campo.erro('Escolha o mês.');
        return false;
      }
      const ok = await confirmar({
        titulo: 'Confirmar',
        texto: `"${m.descricao}" deixa de ser cobrado a partir de ${mesExtenso(campo.valor).toLowerCase()}.`,
        rotulo: 'Encerrar',
        perigo: true,
      });
      if (!ok) return false;
      await api('DELETE', `/api/divisao/modelos/${m.id}?a_partir=${campo.valor}`);
      aviso(`Encerrado: ${m.descricao}.`);
      avisarMudanca();
      return true;
    },
  });
}

async function abaFixos(mes) {
  const r = await buscar('/api/divisao/modelos');
  const modelos = Array.isArray(r) ? r : r.itens || r.modelos || [];
  const atual = mesAtual();
  const encerrado = (m) => m.fim && m.fim < atual;
  const linhas = (lista, comAcoes) =>
    lista.map((m) => [
      h(
        'span',
        { class: 'descricao' },
        h('strong', null, m.descricao),
        m.detalhe && h('small', null, m.detalhe),
      ),
      dinheiro(m.valor),
      `${mesCurto(m.inicio)} ${m.fim ? `até ${mesCurto(m.fim)}` : 'em diante'}`,
      m.parcela_total ? `Começa na ${m.parcela_inicial} de ${m.parcela_total}` : 'Todo mês',
      comAcoes
        ? h(
            'div',
            { class: 'acoes', 'data-linha': `f${m.id}` },
            botao('Mudar', () => janelaModelo(mes, m), { pequeno: true, icon: 'editar' }),
            botao('Encerrar', () => encerrarModelo(mes, m), { pequeno: true, tipo: 'discreto' }),
          )
        : 'Encerrado',
    ]);
  const colunas = [
    ['Item', 'col-descricao'],
    ['Valor', 'num'],
    ['Vale', ''],
    ['Repetição', ''],
    ['Ações', 'col-acoes'],
  ];
  const ativos = modelos.filter((m) => !encerrado(m));
  const antigos = modelos.filter(encerrado);
  return secao(
    'Itens que se repetem todo mês',
    {
      nota: 'Eles entram sozinhos na cobrança dos meses em que valem.',
      acoes: botao('Novo item fixo', () => janelaModelo(mes, null), { tipo: 'principal', icon: 'mais' }),
    },
    ativos.length ? tabela(colunas, linhas(ativos, true)) : vazio('Nenhum item fixo cadastrado'),
    antigos.length > 0 &&
      h(
        'details',
        null,
        h('summary', null, `Encerrados (${antigos.length})`),
        tabela(colunas, linhas(antigos, false)),
      ),
  );
}

export async function render({ params, ir, guardar }) {
  const mes = params.mes || mesAtual();
  const aba = params.aba === 'fixos' ? 'fixos' : 'cobranca';
  const corpo = aba === 'fixos' ? await abaFixos(mes) : await abaCobranca(mes);
  return [
    cabecalho('Despesas divididas', aba === 'cobranca' && seletorMes(mes, (m) => ir('divisao', { mes: m }))),
    segmentos(
      'Parte',
      [
        ['cobranca', 'Cobrança do mês'],
        ['fixos', 'Itens fixos'],
      ],
      aba,
      (v) => ir('divisao', { mes, aba: v }),
    ),
    corpo,
  ];
}
