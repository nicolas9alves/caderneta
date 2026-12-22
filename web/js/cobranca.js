// A cobrança das despesas divididas em imagem PNG (canvas) e folha para PDF.
import { h } from './dom.js';
import { salvarBlob } from './api.js';
import { botao, aviso, tentar } from './ui.js';
import { dinheiro, mesExtenso, dataBR } from './util.js';

const LARGURA = 1080;
const MARGEM = 72;
const TITULO = '"Bricolage Grotesque"';
const TEXTO = '"Atkinson Hyperlegible Next"';
const COR = {
  ameixa: '#35122f',
  framboesa: '#b5155f',
  dourado: '#f2bb3d',
  rosa: '#f8bfd8',
  tinta: '#1f1520',
  suave: '#5d5360',
  linha: '#e2dde4',
  fundo: '#f5f4f6',
  verde: '#14693a',
};

const ehExtra = (i) => i.tipo === 'extra';
export const ehFixa = (i) => i.tipo !== 'extra' && i.tipo !== 'abatimento';
export const ROTULO_DIRETO = 'Pago direto pela outra pessoa';
export const menos = (centavos) => `−${dinheiro(centavos)}`;

/** Texto secundário de um item: detalhe e número da parcela. */
export function notaDoItem(i) {
  const detalhe = String(i.detalhe || '').trim();
  const p = String(i.parcela || '').trim();
  const parcela = p && !detalhe.includes(p) ? `Parcela ${p.replace('/', ' de ')}` : '';
  return [parcela, detalhe].filter(Boolean).join(', ');
}

function resumo(c) {
  const linhas = [['Total de ' + mesExtenso(c.mes).toLowerCase(), dinheiro(c.total)]];
  if (c.total_abatido > 0) linhas.push([ROTULO_DIRETO, menos(c.total_abatido)]);
  if (c.recebido > 0) linhas.push(['Já recebido', dinheiro(c.recebido)]);
  return linhas;
}

async function garantirFontes(amostra) {
  await Promise.all([
    ...[700, 800].map((p) => document.fonts.load(`${p} 40px ${TITULO}`, amostra)),
    ...[400, 700].map((p) => document.fonts.load(`${p} 30px ${TEXTO}`, amostra)),
  ]);
  await document.fonts.ready;
}

/** Quebra o texto em linhas que cabem na largura (palavras enormes são cortadas em pedaços). */
function quebrar(ctx, texto, largura) {
  const linhas = [];
  let linha = '';
  for (const palavra of String(texto).split(/\s+/).filter(Boolean)) {
    const tentativa = linha ? `${linha} ${palavra}` : palavra;
    if (ctx.measureText(tentativa).width <= largura) {
      linha = tentativa;
      continue;
    }
    if (linha) linhas.push(linha);
    linha = '';
    for (const letra of palavra) {
      if (linha && ctx.measureText(linha + letra).width > largura) {
        linhas.push(linha);
        linha = '';
      }
      linha += letra;
    }
  }
  if (linha) linhas.push(linha);
  return linhas.length ? linhas : [''];
}

/** Funções de desenho; com pintar = false só medem. */
function pincel(ctx, pintar) {
  const escrever = (t, x, y, { fonte, cor = COR.tinta, alinhar = 'left' }) => {
    ctx.font = fonte;
    if (!pintar) return;
    ctx.fillStyle = cor;
    ctx.textAlign = alinhar;
    ctx.fillText(t, x, y);
  };
  const caixa = (x, y, w, a, cor, raio = 0) => {
    if (!pintar) return;
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.roundRect(x, y, w, a, raio);
    ctx.fill();
  };

  /** Parágrafo com quebra; devolve o novo y. */
  const paragrafo = (t, x, y, largura, altura, estilo) => {
    ctx.font = estilo.fonte;
    for (const linha of quebrar(ctx, t, largura)) {
      escrever(linha, x, y, estilo);
      y += altura;
    }
    return y;
  };

  /** Faixa do alto com título e mês; devolve a altura dela. */
  const topo = (nome, mes) => {
    ctx.font = `800 64px ${TITULO}`;
    const titulo = quebrar(ctx, nome, LARGURA - MARGEM * 2);
    const altura = 230 + (titulo.length - 1) * 70;
    caixa(0, 0, LARGURA, altura, COR.ameixa);
    titulo.forEach((l, i) =>
      escrever(l, MARGEM, 116 + i * 70, { fonte: `800 64px ${TITULO}`, cor: '#ffffff' }),
    );
    escrever(mesExtenso(mes), MARGEM, altura - 52, { fonte: `700 40px ${TITULO}`, cor: COR.dourado });
    return altura;
  };
  return { escrever, caixa, paragrafo, topo };
}

/** Desenha (pintar = true) ou só mede; devolve a altura usada. */
function compor(ctx, c, pintar) {
  const direita = LARGURA - MARGEM;
  const { escrever, caixa, paragrafo, topo } = pincel(ctx, pintar);
  let y = topo('Despesas divididas', c.mes) + 20;

  const grupo = (nome, itens, subtotal) => {
    if (!itens.length) return;
    y += 62;
    escrever(nome, MARGEM, y, { fonte: `700 36px ${TITULO}`, cor: COR.framboesa });
    escrever(dinheiro(subtotal), direita, y, {
      fonte: `700 32px ${TEXTO}`,
      cor: COR.framboesa,
      alinhar: 'right',
    });
    y += 20;
    caixa(MARGEM, y, LARGURA - MARGEM * 2, 3, COR.ameixa);
    for (const item of itens) {
      const valor = dinheiro(item.valor);
      ctx.font = `700 32px ${TEXTO}`;
      const larguraTexto = LARGURA - MARGEM * 2 - ctx.measureText(valor).width - 40;
      y += 50;
      escrever(valor, direita, y, { fonte: `700 32px ${TEXTO}`, alinhar: 'right' });
      y = paragrafo(item.descricao, MARGEM, y, larguraTexto, 40, { fonte: `400 32px ${TEXTO}` });
      const nota = notaDoItem(item);
      if (nota)
        y =
          paragrafo(nota, MARGEM, y - 4, larguraTexto, 32, { fonte: `400 25px ${TEXTO}`, cor: COR.suave }) +
          4;
      y -= 18;
      caixa(MARGEM, y, LARGURA - MARGEM * 2, 1, COR.linha);
    }
  };

  grupo('Despesas fixas', c.itens.filter(ehFixa), c.total_fixo);
  grupo('Despesas extras', c.itens.filter(ehExtra), c.total_extra);
  if (!c.itens.length) {
    y += 70;
    escrever('Nenhum item neste mês.', MARGEM, y, { fonte: `400 32px ${TEXTO}`, cor: COR.suave });
  }

  // Totais
  y += 46;
  const linhas = resumo(c);
  const alturaCaixa = 190 + linhas.length * 52;
  caixa(MARGEM - 24, y, LARGURA - (MARGEM - 24) * 2, alturaCaixa, COR.fundo, 20);
  y += 20;
  for (const [r, v] of linhas) {
    y += 48;
    escrever(r, MARGEM + 8, y, { fonte: `400 32px ${TEXTO}` });
    escrever(v, direita - 8, y, { fonte: `700 32px ${TEXTO}`, alinhar: 'right' });
  }
  y += 60;
  const quitado = c.total > 0 && c.falta === 0;
  escrever(quitado ? 'Pago por inteiro' : 'Falta pagar', MARGEM + 8, y, {
    fonte: `700 34px ${TITULO}`,
    cor: COR.tinta,
  });
  escrever(`Vencimento: ${dataBR(c.vencimento)}`, MARGEM + 8, y + 44, {
    fonte: `400 28px ${TEXTO}`,
    cor: COR.suave,
  });
  escrever(dinheiro(quitado ? c.total : c.falta), direita - 8, y + 36, {
    fonte: `800 68px ${TITULO}`,
    cor: quitado ? COR.verde : COR.framboesa,
    alinhar: 'right',
  });
  y += 102;

  // Pix e assinatura
  if (c.pix) {
    y += 62;
    escrever('Chave Pix', MARGEM, y, { fonte: `700 30px ${TITULO}`, cor: COR.suave });
    y = paragrafo(c.pix, MARGEM, y + 48, LARGURA - MARGEM * 2, 46, { fonte: `700 38px ${TEXTO}` }) - 46;
  }
  y += 62;
  y = paragrafo(`Enviado por ${c.nome || 'você'}`, MARGEM, y, LARGURA - MARGEM * 2, 34, {
    fonte: `400 28px ${TEXTO}`,
    cor: COR.suave,
  });
  return Math.ceil(y + 30);
}

/** Mede com `desenho(ctx, false)`, cria a tela dessa altura e pinta. */
async function desenharTela(desenho, amostra) {
  await garantirFontes(`Março R$ 0123456789 çãõéê ${amostra}`);
  const tela = document.createElement('canvas');
  tela.width = LARGURA;
  tela.height = 10;
  const altura = desenho(tela.getContext('2d'), false);
  tela.height = altura;
  const ctx = tela.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, LARGURA, altura);
  desenho(ctx, true);
  return tela;
}

export const desenharCobranca = (c) =>
  desenharTela(
    (ctx, pintar) => compor(ctx, c, pintar),
    [
      'Despesas divididas Chave Pix',
      c.pix,
      c.nome,
      ...c.itens.map((i) => `${i.descricao} ${notaDoItem(i)}`),
    ].join(' '),
  );

const comoPng = (tela) =>
  new Promise((ok, falha) =>
    tela.toBlob((b) => (b ? ok(b) : falha(new Error('Não consegui gerar a imagem.'))), 'image/png'),
  );

/** Botões de mandar a folha: baixar PNG, copiar a imagem e salvar em PDF. */
export function blocoEnviar(titulo, { desenhar, arquivo, pdf, desligado }) {
  const copiar = async () => {
    try {
      // A promessa vai direto para o ClipboardItem: o navegador exige que a cópia nasça do clique.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': desenhar().then(comoPng) })]);
      aviso('Imagem copiada. Abra a conversa no WhatsApp e cole (Ctrl+V).');
    } catch {
      aviso('Não consegui copiar. Use "Baixar imagem (PNG)" e anexe o arquivo no WhatsApp.', { tom: 'ruim' });
    }
  };
  const png = () =>
    tentar(async () => {
      salvarBlob(await comoPng(await desenhar()), arquivo);
      aviso('Imagem salva na pasta de Downloads.');
    });
  const acoes = [
    botao('Baixar imagem (PNG)', png, { icon: 'baixar' }),
    botao('Copiar imagem', copiar, { icon: 'copiar' }),
    botao('Salvar em PDF', () => tentar(pdf), { icon: 'imprimir' }),
  ];
  acoes.forEach((b) => {
    b.disabled = desligado;
  });
  return h(
    'div',
    { class: 'enviar nao-imprimir' },
    h('h3', null, titulo),
    acoes,
    h('p', { class: 'campo-ajuda' }, 'No PDF, escolha "Salvar como PDF" na janela de impressão.'),
  );
}

function folha(c) {
  const grupo = (nome, itens, subtotal) =>
    itens.length > 0 &&
    h(
      'table',
      null,
      h('thead', null, h('tr', null, h('th', null, nome), h('th', { class: 'num' }, dinheiro(subtotal)))),
      h(
        'tbody',
        null,
        itens.map((i) =>
          h(
            'tr',
            null,
            h('td', null, i.descricao, notaDoItem(i) && h('small', null, notaDoItem(i))),
            h('td', { class: 'num' }, dinheiro(i.valor)),
          ),
        ),
      ),
    );
  const quitado = c.total > 0 && c.falta === 0;
  return h(
    'div',
    { class: 'folha' },
    h('header', null, h('div', null, h('h1', null, 'Despesas divididas'), h('p', null, mesExtenso(c.mes)))),
    grupo('Despesas fixas', c.itens.filter(ehFixa), c.total_fixo),
    grupo('Despesas extras', c.itens.filter(ehExtra), c.total_extra),
    !c.itens.length && h('p', null, 'Nenhum item neste mês.'),
    h(
      'div',
      { class: 'folha-totais' },
      resumo(c).map(([r, v]) => h('p', null, h('span', null, r), h('strong', null, v))),
      h(
        'p',
        { class: 'folha-falta' },
        h('span', null, quitado ? 'Pago por inteiro' : 'Falta pagar'),
        h('strong', null, dinheiro(quitado ? c.total : c.falta)),
      ),
      h('p', null, h('span', null, 'Vencimento'), h('strong', null, dataBR(c.vencimento))),
    ),
    c.pix && h('p', { class: 'folha-pix' }, 'Chave Pix: ', h('strong', null, c.pix)),
    h('p', null, `Enviado por ${c.nome || 'você'}`),
  );
}

export const imprimirCobranca = (c) => imprimirFolha(folha(c), `Despesas divididas ${c.mes}`);

/** Abre a impressão só com a folha (a pessoa escolhe "Salvar como PDF"). */
async function imprimirFolha(conteudo, nomeArquivo) {
  const area = document.getElementById('impressao');
  area.replaceChildren(conteudo);
  document.body.classList.add('so-cobranca');
  const tituloAntes = document.title;
  document.title = nomeArquivo; // vira o nome sugerido do arquivo
  window.addEventListener(
    'afterprint',
    () => {
      document.body.classList.remove('so-cobranca');
      area.replaceChildren();
      document.title = tituloAntes;
    },
    { once: true },
  );
  await garantirFontes(conteudo.textContent);
  window.print();
}
