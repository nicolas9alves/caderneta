// Entrada: menu, rotas por hash, atalhos e aviso de "estou aberto" para o programa.
import { h } from './dom.js';
import { api, NUVEM, TOKEN } from './api.js';
import { estado, carregarInicio } from './estado.js';
import { carregando, erroTela, vazio, botao } from './ui.js';
import { dataLocal } from './util.js';
import { guardarFoco } from './foco.js';
import { icone } from './icones.js';
import { esconderDica } from './graficos.js';
import { abrirLancamento } from './lancar.js';
import * as painel from './painel.js';
import * as analises from './analises.js';
import * as lancamentos from './lancamentos.js';
import * as aberto from './aberto.js';
import * as programadas from './programadas.js';
import * as divisao from './divisao.js';
import * as dre from './dre.js';
import * as previsao from './previsao.js';
import * as dividas from './dividas.js';
import * as economizar from './economizar.js';
import * as ajuda from './ajuda.js';
import * as ajustes from './ajustes.js';

const TELAS = [
  ['painel', 'Painel', painel],
  ['analises', 'Análises', analises],
  ['lancamentos', 'Lançamentos', lancamentos],
  ['aberto', 'A pagar e receber', aberto],
  ['programadas', 'Programadas', programadas],
  ['divisao', 'Despesas divididas', divisao],
  ['dre', 'DRE', dre],
  ['previsao', 'Previsão', previsao],
  ['dividas', 'Dívidas', dividas],
  ['economizar', 'Onde economizar', economizar],
  ['ajuda', 'Ajuda', ajuda],
  ['ajustes', 'Ajustes', ajustes],
];

const principal = document.getElementById('conteudo');
const menu = document.getElementById('menu');
const botaoMenu = document.getElementById('botao-menu');

menu.append(
  ...TELAS.map(([id, nome]) =>
    h(
      'li',
      { class: id === 'ajuda' ? 'separado' : null },
      h('a', { href: `#/${id}`, 'data-rota': id }, icone(id), h('span', null, nome)),
    ),
  ),
);

const novoBotao = () =>
  botao('Novo lançamento', () => abrirLancamento(), {
    icon: 'mais',
    tipo: 'novo',
    titulo: 'Novo lançamento (teclas D ou E)',
  });
document.getElementById('novo-lateral').append(novoBotao());
document.getElementById('novo-topo').append(novoBotao());

function abrirMenu(abrir) {
  document.body.classList.toggle('menu-aberto', abrir);
  botaoMenu.setAttribute('aria-expanded', String(abrir));
  if (abrir) menu.querySelector('a[aria-current], a').focus();
}
botaoMenu.append(icone('menu'));
botaoMenu.addEventListener('click', () => abrirMenu(!document.body.classList.contains('menu-aberto')));
document.getElementById('veu').addEventListener('click', () => abrirMenu(false));
menu.addEventListener('click', (ev) => {
  if (ev.target.closest('a')) abrirMenu(false);
});
document.querySelector('.pular').addEventListener('click', (ev) => {
  ev.preventDefault();
  principal.focus();
});

function lerHash() {
  const [caminho, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { rota: caminho || 'painel', params: Object.fromEntries(new URLSearchParams(query)) };
}

const montarHash = (rota, params = {}) => {
  const q = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ).toString();
  return `#/${rota}${q ? `?${q}` : ''}`;
};

let sequencia = 0;
let rotaNaTela = null;

async function desenhar() {
  const meu = ++sequencia;
  const { rota, params } = lerHash();
  const tela = TELAS.find(([id]) => id === rota);
  const mudouDeTela = rota !== rotaNaTela;
  esconderDica();
  for (const a of menu.querySelectorAll('a')) {
    if (a.dataset.rota === rota) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const nome = tela ? tela[1] : 'Página não encontrada';
  document.title = `${nome} - Caderneta`;
  document.getElementById('topo-titulo').textContent = nome;
  if (mudouDeTela) principal.replaceChildren(carregando());
  principal.classList.add('atualizando');
  principal.setAttribute('aria-busy', 'true');

  try {
    if (!estado.hoje) await carregarInicio();
    let nos;
    if (!tela) {
      nos = vazio(
        'Página não encontrada',
        'Esse endereço não existe no programa.',
        h('a', { class: 'botao principal', href: '#/painel' }, 'Ir para o Painel'),
      );
    } else {
      nos = await tela[2].render({
        params,
        ir: (r, p) => {
          location.hash = montarHash(r, p);
        },
        // guarda filtros no endereço sem recarregar a tela
        guardar: (p) => history.replaceState(null, '', montarHash(rota, p)),
        recarregar: desenhar,
      });
    }
    if (meu !== sequencia) return;
    const y = window.scrollY;
    const devolverFoco = !mudouDeTela && guardarFoco(principal);
    principal.replaceChildren(...[nos].flat(Infinity).filter(Boolean));
    principal.dataset.rota = rota;
    rotaNaTela = rota;
    window.scrollTo(0, mudouDeTela ? 0 : y);
    if (mudouDeTela && !document.querySelector('dialog[open]')) principal.focus({ preventScroll: true });
    if (devolverFoco) devolverFoco();
  } catch (erro) {
    if (meu !== sequencia) return;
    console.warn(erro.message);
    rotaNaTela = null;
    principal.replaceChildren(erroTela(erro, desenhar));
  }
  principal.classList.remove('atualizando');
  principal.removeAttribute('aria-busy');
}

window.addEventListener('hashchange', () => {
  abrirMenu(false);
  desenhar();
});
document.addEventListener('caderneta:mudou', async () => {
  try {
    await carregarInicio();
  } catch {
    /* a própria tela mostra o erro */
  }
  desenhar();
});
window.addEventListener('scroll', esconderDica, { passive: true, capture: true });
// No papel não dá para clicar em "ver mais": abre o que estiver recolhido e fecha depois.
window.addEventListener('beforeprint', () => {
  const fechados = [...principal.querySelectorAll('details:not([open], .ver-tabela)')];
  fechados.forEach((d) => {
    d.open = true;
  });
  window.addEventListener(
    'afterprint',
    () =>
      fechados.forEach((d) => {
        d.open = false;
      }),
    { once: true },
  );
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'F1') {
    ev.preventDefault();
    // Com uma janela aberta não faz nada: fechar perderia o que foi digitado.
    if (!document.querySelector('dialog[open]')) location.hash = '#/ajuda';
    return;
  }
  if (ev.key === 'Escape') {
    if (document.body.classList.contains('menu-aberto')) {
      abrirMenu(false);
      botaoMenu.focus();
    }
    esconderDica();
    return;
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
  if (
    ev.target.closest?.('input, textarea, select, [contenteditable]') ||
    document.querySelector('dialog[open]')
  )
    return;
  const tipo = { d: 'despesa', e: 'entrada' }[ev.key.toLowerCase()];
  if (tipo && estado.hoje) {
    ev.preventDefault();
    abrirLancamento({ tipo, semAnimacao: true });
  }
});

const semContato = document.getElementById('sem-contato');
let falhas = 0;
async function ping() {
  try {
    await api('POST', '/api/ping', {});
    falhas = 0;
    await virouODia();
  } catch {
    falhas += 1;
  }
  semContato.hidden = falhas < 2;
}

// Programa aberto de um dia para o outro: busca o novo "hoje" para atrasos e datas sugeridas.
let diaVisto = dataLocal();
async function virouODia() {
  const dia = dataLocal();
  if (dia === diaVisto || !estado.hoje) return;
  diaVisto = dia;
  try {
    await carregarInicio();
  } catch {
    diaVisto = ''; // tenta de novo no próximo ping
    return;
  }
  // Não redesenha por cima de um campo em que se está digitando.
  if (!(
    principal.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')
  ))
    desenhar();
}
// Na nuvem não há programa para manter aberto: só confere a virada do dia.
const conferir = NUVEM ? () => virouODia().catch(() => {}) : ping;
setInterval(conferir, NUVEM ? 60000 : 5000);
conferir();
window.addEventListener('pageshow', conferir);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) conferir();
});
if (!NUVEM)
  window.addEventListener('pagehide', () =>
    navigator.sendBeacon('/api/sair', JSON.stringify({ token: TOKEN })),
  );

desenhar();
