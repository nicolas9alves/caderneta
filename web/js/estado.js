// Dados globais vindos de /api/inicio e aviso de "algo mudou".
import { api } from './api.js';
import { somaMes } from './util.js';

export const estado = { hoje: '', config: {}, meses: [] };

export const mesAtual = () => estado.hoje.slice(0, 7);

/** Meses que aparecem nos seletores: os com dados, mais o atual e um ano à frente. */
export function limitesMeses() {
  const atual = mesAtual();
  const todos = [...estado.meses, atual, somaMes(atual, 12)].sort();
  return [todos[0], todos[todos.length - 1]];
}

export function aplicarAparencia() {
  const raiz = document.documentElement;
  raiz.dataset.tema = estado.config.tema === 'escuro' ? 'escuro' : 'claro';
  raiz.dataset.letra = estado.config.letra === 'grande' ? 'grande' : 'normal';
  try {
    localStorage.setItem(
      'caderneta-aparencia',
      JSON.stringify({ tema: raiz.dataset.tema, letra: raiz.dataset.letra }),
    );
  } catch {
    /* sem armazenamento: só perde a pintura antecipada */
  }
}

export async function carregarInicio() {
  const d = await api('GET', '/api/inicio');
  estado.hoje = d.hoje;
  estado.config = d.config || {};
  estado.meses = [...(d.meses || [])].sort();
  aplicarAparencia();
}

export const avisarMudanca = () => document.dispatchEvent(new CustomEvent('caderneta:mudou'));
