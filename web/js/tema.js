// Script clássico no <head>: aplica tema e tamanho de letra antes da primeira pintura.
try {
  const a = JSON.parse(localStorage.getItem('caderneta-aparencia'));
  if (a) {
    document.documentElement.dataset.tema = a.tema;
    document.documentElement.dataset.letra = a.letra;
  }
} catch (e) {
  /* segue com o padrão */
}
