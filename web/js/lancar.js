// Gaveta "Novo lançamento" (e edição).
import { h } from './dom.js';
import { api } from './api.js';
import { estado, avisarMudanca } from './estado.js';
import {
  janela,
  campoTexto,
  campoDinheiro,
  campoSelect,
  opcao,
  caixa,
  segmentos,
  botao,
  aviso,
} from './ui.js';
import { dinheiro, lerDinheiro, dataBR, mesExtenso } from './util.js';

export const categoriasDe = (tipo) =>
  estado.config[tipo === 'entrada' ? 'categorias_entrada' : 'categorias_despesa'] || [];

export function abrirLancamento({ tipo = 'despesa', existente, semAnimacao } = {}) {
  const e = existente;
  let tipoAtual = e?.tipo || tipo;
  let forcar = false;

  const descricao = campoTexto('Descrição', { valor: e?.descricao || '', maxlength: 200, autofocus: true });
  const valor = campoDinheiro('Valor (R$)', { valor: e?.valor });
  const categoria = campoSelect('Categoria', [], {});
  const preencherCategorias = () => {
    const lista = categoriasDe(tipoAtual);
    const atual = categoria.input.value || e?.categoria;
    const opcoes = e && e.categoria && !lista.includes(e.categoria) ? [...lista, e.categoria] : lista;
    categoria.input.replaceChildren(opcao(['', 'Escolha...']), ...opcoes.map(opcao));
    categoria.input.value = opcoes.includes(atual) ? atual : '';
  };
  preencherCategorias();

  const semData = caixa('Sem data certa', Boolean(e && !e.vencimento));
  const vencimento = campoTexto('Vencimento', { tipo: 'date', valor: e ? e.vencimento || '' : estado.hoje });
  const mes = campoTexto('Mês a que pertence', { tipo: 'month', valor: e?.mes || estado.hoje.slice(0, 7) });
  const detalhe = campoTexto('Detalhe (opcional)', { valor: e?.detalhe || '', maxlength: 200 });

  // Repetição (só em lançamento novo)
  let modo = 'uma';
  const quantas = campoTexto('Em quantas parcelas?', {
    tipo: 'number',
    min: 2,
    max: 60,
    valor: 2,
    inputmode: 'numeric',
  });
  const meses = campoTexto('Repetir por quantos meses a mais?', {
    tipo: 'number',
    min: 1,
    max: 60,
    valor: 11,
    inputmode: 'numeric',
  });
  const resumoRep = h('p', { class: 'nota-valor', 'aria-live': 'polite' });

  // Já foi pago
  const jaPago = caixa('Já foi pago', false, () => atualizar());
  const pagoEm = campoTexto('Dia do pagamento', { tipo: 'date', valor: estado.hoje });
  const valorPago = campoDinheiro('Valor pago (R$)', { ajuda: 'Deixe vazio se foi o mesmo valor.' });
  const blocoPago = h(
    'div',
    { class: 'grupo' },
    jaPago.el,
    h('div', { class: 'linha-campos' }, pagoEm.el, valorPago.el),
  );

  const blocoRep =
    !e &&
    h(
      'div',
      { class: 'grupo' },
      h('p', { class: 'rotulo' }, 'Repetição'),
      segmentos(
        'Repetição',
        [
          ['uma', 'Uma vez'],
          ['parcelas', 'Parcelado'],
          ['repetir', 'Todo mês'],
        ],
        modo,
        (v) => {
          modo = v;
          atualizar();
        },
      ),
      quantas.el,
      meses.el,
      resumoRep,
    );

  const escopo =
    e?.serie &&
    campoSelect(
      'Aplicar a mudança em',
      [
        ['este', 'Só este mês'],
        ['proximos', 'Este e os próximos em aberto'],
      ],
      {
        valor: 'este',
        ajuda: 'Nos próximos meses mudam a descrição, a categoria, o detalhe, o valor e o dia.',
      },
    );

  const duplicado = h('div', { class: 'alerta-duplicado', role: 'alert', hidden: true });
  const salvo = h('p', { class: 'form-ok', role: 'status', hidden: true });

  const tipos = e
    ? null
    : segmentos(
        'Tipo de lançamento',
        [
          ['despesa', 'Despesa'],
          ['entrada', 'Entrada'],
        ],
        tipoAtual,
        (v) => {
          tipoAtual = v;
          categoria.input.value = '';
          preencherCategorias();
          atualizar();
        },
      );

  function atualizar() {
    const entrada = tipoAtual === 'entrada';
    mes.el.hidden = !semData.input.checked;
    vencimento.el.hidden = semData.input.checked;
    descricao.input.placeholder = entrada ? 'Ex.: Salário, venda, reembolso' : 'Ex.: Conta de luz, mercado';
    vencimento.el.querySelector('label').textContent = entrada ? 'Data prevista para receber' : 'Vencimento';
    jaPago.rotulo.textContent = entrada ? 'Já recebi' : 'Já foi pago';
    pagoEm.el.querySelector('label').textContent = entrada ? 'Dia do recebimento' : 'Dia do pagamento';
    valorPago.el.querySelector('label').textContent = entrada ? 'Valor recebido (R$)' : 'Valor pago (R$)';
    blocoPago.hidden = Boolean(e) || modo !== 'uma';
    pagoEm.el.parentElement.hidden = !jaPago.input.checked;
    quantas.el.hidden = modo !== 'parcelas';
    meses.el.hidden = modo !== 'repetir';
    valor.el.querySelector('label').textContent =
      modo === 'parcelas' ? 'Valor de cada parcela (R$)' : e?.pago_em ? 'Valor previsto (R$)' : 'Valor (R$)';
    const v = lerDinheiro(valor.input.value);
    const n = Number(quantas.input.value);
    const r = Number(meses.input.value);
    resumoRep.textContent =
      modo === 'parcelas' && v && n >= 2
        ? `${n} parcelas de ${dinheiro(v)} = ${dinheiro(v * n)} no total.`
        : modo === 'repetir' && r >= 1
          ? `Este mês e mais ${r}: ${r + 1} lançamentos, um por mês.`
          : '';
  }
  semData.input.addEventListener('change', atualizar);
  for (const c of [valor, quantas, meses]) c.input.addEventListener('input', atualizar);

  const corpo = [
    tipos,
    salvo,
    descricao.el,
    h('div', { class: 'linha-campos' }, valor.el, categoria.el),
    h('div', { class: 'grupo' }, h('div', { class: 'linha-campos' }, vencimento.el, mes.el), semData.el),
    detalhe.el,
    blocoRep,
    !e && blocoPago,
    escopo && escopo.el,
    e?.pago_em &&
      h(
        'p',
        { class: 'campo-ajuda' },
        `Esta conta já tem baixa em ${dataBR(e.pago_em)}, de ${dinheiro(e.valor_pago ?? e.valor)}. Mudar o valor aqui altera só o valor previsto: o que foi pago não muda. Para mudar o dia ou o valor pago, estorne e dê baixa de novo.`,
      ),
    duplicado,
  ];

  let outro = false;
  const salvarOutro =
    !e &&
    botao('Salvar e lançar outro', () => {
      outro = true;
      dialogo.form.requestSubmit(dialogo.enviar);
    });

  async function enviar() {
    const continuar = outro;
    outro = false;
    salvo.hidden = true;
    let ok = true;
    if (!descricao.valor) {
      descricao.erro('Escreva uma descrição.');
      ok = false;
    }
    const v = valor.centavos({ zero: Boolean(e) });
    if (v === undefined) ok = false;
    if (!categoria.valor) {
      categoria.erro('Escolha a categoria.');
      ok = false;
    }
    if (!semData.input.checked && !vencimento.valor) {
      vencimento.erro('Escolha a data ou marque "Sem data certa".');
      ok = false;
    }
    if (semData.input.checked && !mes.valor) {
      mes.erro('Escolha o mês.');
      ok = false;
    }
    const dados = {
      descricao: descricao.valor,
      categoria: categoria.valor,
      detalhe: detalhe.valor,
      valor: v,
      vencimento: semData.input.checked ? null : vencimento.valor,
    };
    if (semData.input.checked) dados.mes = mes.valor;
    if (!e && modo === 'parcelas') {
      const n = Number(quantas.valor);
      if (!Number.isInteger(n) || n < 2 || n > 60) {
        quantas.erro('Use um número de 2 a 60.');
        ok = false;
      }
      dados.parcelas = n;
    }
    if (!e && modo === 'repetir') {
      const n = Number(meses.valor);
      if (!Number.isInteger(n) || n < 1 || n > 60) {
        meses.erro('Use um número de 1 a 60.');
        ok = false;
      }
      dados.repetir = n;
    }
    if (!blocoPago.hidden && !e && jaPago.input.checked) {
      if (!pagoEm.valor) {
        pagoEm.erro('Escolha o dia.');
        ok = false;
      }
      const vp = valorPago.centavos({ obrigatorio: false });
      if (vp === undefined) ok = false;
      dados.pago_em = pagoEm.valor;
      dados.valor_pago = vp ?? v;
    }
    if (!ok) return false;

    if (e) {
      await api('PUT', `/api/lancamentos/${e.id}`, {
        ...dados,
        escopo: escopo ? escopo.input.value : 'este',
      });
      aviso(`Alterações salvas: ${dados.descricao}.`);
      avisarMudanca();
      return true;
    }
    try {
      await api('POST', '/api/lancamentos', { tipo: tipoAtual, ...dados, forcar });
    } catch (erro) {
      if (erro.status === 409 && erro.dados.erro === 'duplicado') {
        mostrarDuplicado(erro, continuar);
        return false;
      }
      throw erro;
    }
    forcar = false;
    duplicado.hidden = true;
    avisarMudanca();
    const quando = dados.vencimento ? `para ${dataBR(dados.vencimento)}` : `em ${mesExtenso(dados.mes)}`;
    if (!continuar) {
      aviso(`Lançado: ${dados.descricao}, ${dinheiro(v)} ${quando}.`);
      return true;
    }
    salvo.textContent = `Salvo: ${dados.descricao}, ${dinheiro(v)} ${quando}. Pode lançar o próximo.`;
    salvo.hidden = false;
    for (const c of [descricao, valor, detalhe, valorPago]) c.input.value = '';
    jaPago.input.checked = false;
    atualizar();
    setTimeout(() => descricao.input.focus());
    // devolve false para a gaveta continuar aberta
    return false;
  }

  function mostrarDuplicado(erro, continuar) {
    duplicado.replaceChildren(
      h('p', null, h('strong', null, erro.message)),
      h(
        'ul',
        { class: 'lista-simples' },
        (erro.dados.parecidos || []).map((p) =>
          h(
            'li',
            null,
            h('span', null, `${p.descricao} (${p.vencimento ? dataBR(p.vencimento) : mesExtenso(p.mes)})`),
            h('span', { class: 'num' }, dinheiro(p.valor)),
          ),
        ),
      ),
      botao('Lançar mesmo assim', () => {
        forcar = true;
        outro = continuar;
        duplicado.hidden = true;
        dialogo.form.requestSubmit(dialogo.enviar);
      }),
    );
    duplicado.hidden = false;
    setTimeout(() => {
      duplicado.scrollIntoView({ block: 'nearest' });
      duplicado.querySelector('button').focus();
    });
  }

  const dialogo = janela({
    titulo: e ? 'Editar lançamento' : 'Novo lançamento',
    gaveta: true,
    semAnimacao,
    corpo,
    rotulo: 'Salvar',
    extras: salvarOutro ? [salvarOutro] : [],
    aoEnviar: enviar,
  });
  // Mexeu em algum campo: o aviso de repetido deixa de valer.
  dialogo.form.addEventListener('input', () => {
    forcar = false;
    duplicado.hidden = true;
  });
  atualizar();
}
