export const TOKEN = document.querySelector('meta[name="token"]').content;
export const NUVEM = TOKEN === 'nuvem';

export class ErroApi extends Error {
  constructor(status, dados) {
    super(dados?.mensagem || 'Alguma coisa não deu certo. Tente de novo.');
    this.status = status;
    this.dados = dados || {};
  }
}

const SEM_CONTATO = NUVEM
  ? 'Sem internet. Confira a conexão e tente de novo.'
  : 'Não consegui falar com o programa. Feche esta janela e abra o programa de novo.';

export function comQuery(url, params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {}))
    if (v !== undefined && v !== null && v !== '') q.set(k, v);
  const t = q.toString();
  return t ? `${url}?${t}` : url;
}

async function pedir(url, opcoes) {
  let resposta;
  try {
    resposta = await fetch(url, {
      cache: 'no-store',
      ...opcoes,
      headers: { 'X-Token': TOKEN, ...opcoes.headers },
    });
  } catch {
    throw new ErroApi(0, { mensagem: SEM_CONTATO });
  }
  if (NUVEM && resposta.status === 401) location.reload(); // sessão venceu: volta à tela de entrada
  if (!resposta.ok) {
    let dados = null;
    try {
      dados = await resposta.json();
    } catch {
      /* corpo não era JSON */
    }
    if (resposta.status === 401 || resposta.status === 403) dados = { mensagem: SEM_CONTATO };
    throw new ErroApi(resposta.status, dados);
  }
  return resposta;
}

export async function api(metodo, url, corpo) {
  const opcoes = { method: metodo, headers: {} };
  if (corpo !== undefined) {
    opcoes.body = JSON.stringify(corpo);
    opcoes.headers['Content-Type'] = 'application/json';
  }
  const resposta = await pedir(url, opcoes);
  const texto = await resposta.text();
  return texto ? JSON.parse(texto) : {};
}

export const buscar = (url, params) => api('GET', comQuery(url, params));

export async function enviarArquivo(url, arquivo) {
  const resposta = await pedir(url, {
    method: 'POST',
    body: arquivo,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  const texto = await resposta.text();
  return texto ? JSON.parse(texto) : {};
}

export function salvarBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function baixarArquivo(url, nome) {
  const resposta = await pedir(url, { method: 'GET', headers: {} });
  salvarBlob(await resposta.blob(), nome);
}
