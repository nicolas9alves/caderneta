import { h } from './dom.js';
import { api, baixarArquivo, enviarArquivo, NUVEM } from './api.js';
import { estado, aplicarAparencia, carregarInicio } from './estado.js';
import { cabecalho, secao, segmentos, campoTexto, botao, confirmar, aviso, tentar } from './ui.js';
import { normalizar } from './util.js';

// O programa usa estas categorias em contas e cálculos; por isso não podem ser retiradas.
const FIXAS = ['Despesas divididas', 'Empréstimos e crédito', 'Empréstimos e dívidas', 'Outros'];

async function salvar(parcial, mensagem) {
  const ok = await tentar(() => api('PUT', '/api/config', parcial));
  if (ok) {
    Object.assign(estado.config, parcial);
    aplicarAparencia();
    if (mensagem) aviso(mensagem);
  }
  return ok;
}

function aparencia(chave, rotulo, opcoes, padrao) {
  const atual = estado.config[chave] || padrao;
  const grupo = segmentos(rotulo, opcoes, atual, async (v) => {
    const antes = estado.config[chave] || padrao;
    if (!(await salvar({ [chave]: v }))) grupo.definir(antes);
  });
  return h('div', { class: 'ajuste' }, h('p', { class: 'rotulo' }, rotulo), grupo);
}

function categorias(chave, titulo) {
  const lista = h('ul', { class: 'lista-categorias' });
  const desenhar = () => {
    const itens = estado.config[chave] || [];
    lista.replaceChildren(
      ...itens.map((c) =>
        h(
          'li',
          null,
          h('span', null, c),
          FIXAS.includes(c)
            ? h('small', null, 'usada pelo programa')
            : botao(
                '',
                async () => {
                  const ok = await confirmar({
                    titulo: 'Retirar categoria?',
                    texto: `"${c}" sai da lista de escolha. Os lançamentos que já usam esse nome continuam iguais.`,
                    rotulo: 'Retirar',
                    perigo: true,
                  });
                  if (
                    ok &&
                    (await salvar(
                      { [chave]: (estado.config[chave] || []).filter((x) => x !== c) },
                      `Categoria retirada: ${c}.`,
                    ))
                  )
                    desenhar();
                },
                { icon: 'fechar', titulo: `Retirar ${c}`, tipo: 'discreto', pequeno: true },
              ),
        ),
      ),
    );
  };
  desenhar();
  const nova = campoTexto('Nova categoria', { maxlength: 60 });
  const form = h(
    'form',
    {
      class: 'linha-form',
      novalidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        const itens = estado.config[chave] || [];
        if (!nova.valor) {
          nova.erro('Escreva o nome.');
          return;
        }
        if (itens.some((c) => normalizar(c) === normalizar(nova.valor))) {
          nova.erro('Essa categoria já existe.');
          return;
        }
        if (await salvar({ [chave]: [...itens, nova.valor] }, `Categoria criada: ${nova.valor}.`)) {
          nova.input.value = '';
          desenhar();
        }
      },
    },
    nova.el,
    botao('Adicionar', null, { submit: true, icon: 'mais' }),
  );
  return h('div', null, h('h3', null, titulo), lista, form);
}

export async function render({ recarregar }) {
  await carregarInicio();
  const nome = campoTexto('Seu nome', { valor: estado.config.nome || '', maxlength: 60 });
  const pix = campoTexto('Chave Pix (aparece na cobrança das despesas divididas)', {
    valor: estado.config.pix || '',
    maxlength: 140,
  });
  const dia = campoTexto('Dia do vencimento das despesas divididas', {
    tipo: 'number',
    min: 1,
    max: 31,
    valor: estado.config.dia_divisao ?? 5,
  });
  const dados = h(
    'form',
    {
      novalidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        const n = Number(dia.valor);
        if (!nome.valor) {
          nome.erro('Escreva seu nome.');
          return;
        }
        if (!Number.isInteger(n) || n < 1 || n > 31) {
          dia.erro('Use um dia de 1 a 31.');
          return;
        }
        await salvar({ nome: nome.valor, pix: pix.valor, dia_divisao: n }, 'Dados salvos.');
      },
    },
    h('div', { class: 'linha-campos' }, nome.el, pix.el, dia.el),
    botao('Salvar dados', null, { submit: true, tipo: 'principal' }),
  );

  const arquivo = h('input', {
    type: 'file',
    accept: '.db',
    hidden: true,
    onchange: async () => {
      const [f] = arquivo.files;
      arquivo.value = '';
      if (!f) return;
      const ok = await confirmar({
        titulo: 'Restaurar esta cópia?',
        texto: `Tudo o que está no programa agora será substituído pelo conteúdo de "${f.name}". Antes disso, o programa guarda uma cópia do que você tem hoje.`,
        rotulo: 'Restaurar',
        perigo: true,
      });
      if (ok && (await tentar(() => enviarArquivo('/api/restaurar', f)))) {
        await tentar(carregarInicio);
        aviso('Cópia restaurada.');
        recarregar();
      }
    },
  });

  return [
    cabecalho('Ajustes'),
    secao(
      'Aparência',
      {},
      aparencia(
        'letra',
        'Tamanho da letra',
        [
          ['normal', 'Normal'],
          ['grande', 'Grande'],
        ],
        'normal',
      ),
      aparencia(
        'tema',
        'Tema',
        [
          ['claro', 'Claro'],
          ['escuro', 'Escuro'],
        ],
        'claro',
      ),
    ),
    secao('Seus dados', {}, dados),
    secao(
      'Cópia de segurança',
      {
        nota: NUVEM
          ? 'Seus dados ficam guardados na internet. Salve uma cópia no computador de vez em quando.'
          : 'Seus dados ficam só neste computador. O programa guarda uma cópia automática por dia; salve também uma cópia em um pen drive de vez em quando.',
      },
      h(
        'div',
        { class: 'acoes soltas' },
        botao(
          'Salvar uma cópia',
          () =>
            tentar(async () => {
              await baixarArquivo('/api/backup', `caderneta-${estado.hoje}.db`);
              aviso('Cópia salva na pasta de Downloads.');
            }),
          { tipo: 'principal', icon: 'baixar' },
        ),
        botao('Restaurar de uma cópia', () => arquivo.click(), { icon: 'enviar' }),
        arquivo,
      ),
      !NUVEM &&
        h(
          'p',
          { class: 'campo-ajuda' },
          'Pasta dos dados: %LOCALAPPDATA%\\Caderneta (cópias automáticas na subpasta backups, as 30 mais recentes).',
        ),
    ),
    NUVEM &&
      secao(
        'Conta',
        {},
        h(
          'div',
          { class: 'acoes soltas' },
          botao('Sair', async () => {
            await fetch('/sair', { method: 'POST' });
            location.reload();
          }),
        ),
      ),
    secao(
      'Categorias',
      { classe: 'categorias' },
      h(
        'div',
        { class: 'duas-colunas' },
        categorias('categorias_entrada', 'De entradas'),
        categorias('categorias_despesa', 'De despesas'),
      ),
    ),
  ];
}
