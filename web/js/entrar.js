const form = document.getElementById('entrar');
const erro = document.getElementById('erro');
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  erro.textContent = '';
  try {
    const r = await fetch('/entrar', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    if (r.ok) {
      location.replace('/');
      return;
    }
    erro.textContent = (await r.json()).mensagem;
  } catch {
    erro.textContent = 'Sem internet. Confira a conexão e tente de novo.';
  }
});
