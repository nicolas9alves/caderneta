// Um único conjunto de ícones: traço 2px, grade de 24.
import { s } from './dom.js';

const CAMINHOS = {
  painel: 'M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-4H4z',
  analises: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  lancamentos: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  aberto: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  programadas: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  divisao: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21c1-4 4-5 8-5s7 1 8 5',
  dre: 'M3 4h18v16H3zM3 9h18M9 9v11',
  previsao: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  dividas: 'M3 7h18v12H3zM3 11h18M7 15h3',
  economizar: 'M12 3v18M17 7H9.500a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
  ajuda: 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4',
  mais: 'M12 5v14M5 12h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  fechar: 'M6 6l12 12M18 6L6 18',
  voltar: 'M15 5l-7 7 7 7',
  avancar: 'M9 5l7 7-7 7',
  certo: 'M5 12.5l4.500 4.500L19 7',
  alerta: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  relogio: 'M12 7v5h4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  circulo: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  editar: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  excluir: 'M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  estornar: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6',
  baixar: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  enviar: 'M12 20V9M7 13l5-5 5 5M5 4h14',
  copiar: 'M9 9h11v11H9zM15 5V4H4v11h1',
  imprimir: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
  buscar: 'M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM20 20l-4.500-4.500',
  pausar: 'M9 5v14M15 5v14',
  retomar: 'M7 5l12 7-12 7z',
};

export function icone(nome) {
  return s(
    'svg',
    { viewBox: '0 0 24 24', class: 'icone', 'aria-hidden': 'true', focusable: 'false' },
    s('path', { d: CAMINHOS[nome] || CAMINHOS.circulo }),
  );
}
