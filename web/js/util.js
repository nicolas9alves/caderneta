// Funções puras: dinheiro (centavos inteiros), datas (YYYY-MM-DD / YYYY-MM) e texto.

export const MESES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
export const DIAS_SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compacto = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export const dinheiro = (centavos) => moeda.format((centavos || 0) / 100);

/** Valor para preencher um campo: 123456 -> "1.234,56". */
export const paraCampo = (centavos) => (centavos == null ? '' : decimal.format(centavos / 100));

/** Rótulo curto para gráficos: 1234500 -> "12,3 mil". */
export function curto(centavos) {
  const v = (centavos || 0) / 100;
  const a = Math.abs(v);
  if (a >= 1e6) return `${compacto.format(v / 1e6)} mi`;
  if (a >= 1000) return `${compacto.format(v / 1000)} mil`;
  return String(Math.round(v));
}

/** "1.234,56", "1234,56", "1234.56", "R$ 1.234" -> centavos inteiros. Inválido -> null. */
export function lerDinheiro(texto) {
  const t = String(texto ?? '')
    .replace(/R\$/i, '')
    .replace(/\s/g, '');
  let partes = null;
  if (/^(\d{1,3}(\.\d{3})+|\d+)(,\d{0,2})?$/.test(t)) {
    partes = t.replace(/\./g, '').split(',');
  } else if (/^\d+\.\d{1,2}$/.test(t)) {
    partes = t.split('.');
  } else if (/^,\d{1,2}$/.test(t)) {
    partes = ['0', t.slice(1)];
  }
  if (!partes) return null;
  const total = Number(partes[0]) * 100 + Number((partes[1] || '').padEnd(2, '0'));
  return Number.isSafeInteger(total) ? total : null;
}

const doisDigitos = (n) => String(n).padStart(2, '0');

/** Data de hoje neste computador, em YYYY-MM-DD. */
export const dataLocal = (d = new Date()) =>
  `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;

export function somaMes(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${doisDigitos((t % 12) + 1)}`;
}

export function listaMeses(de, ate) {
  const r = [];
  for (let m = de; m <= ate && r.length < 600; m = somaMes(m, 1)) r.push(m);
  return r;
}

export const nomeMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1];
export const mesExtenso = (mes) => `${nomeMes(mes)} de ${mes.slice(0, 4)}`;
export const mesCurto = (mes) => `${nomeMes(mes).slice(0, 3).toLowerCase()}/${mes.slice(2, 4)}`;
export const dataBR = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : 'sem data');
export const dataCurta = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : 'sem data');

const utc = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
export const diasEntre = (de, ate) => Math.round((utc(ate) - utc(de)) / 86400000);

export const normalizar = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Mesmas somas que a API devolve em `totais`, para listas filtradas na tela. */
export function totaisDe(itens) {
  const t = { entradas: 0, despesas: 0, recebido: 0, pago: 0, a_receber: 0, a_pagar: 0, atrasado: 0 };
  for (const l of itens) {
    const pago = Boolean(l.pago_em);
    const v = pago ? (l.valor_pago ?? l.valor) : l.valor;
    if (l.tipo === 'entrada') {
      t.entradas += v;
      t[pago ? 'recebido' : 'a_receber'] += v;
    } else {
      t.despesas += v;
      t[pago ? 'pago' : 'a_pagar'] += v;
      if (l.situacao === 'atrasado') t.atrasado += v;
    }
  }
  return t;
}

/** Marcas "redondas" para o eixo, sempre incluindo o zero. */
export function marcas(minimo, maximo, alvo = 4) {
  const lo = Math.min(0, minimo);
  const hi = Math.max(0, maximo);
  const faixa = hi - lo || 100;
  const bruto = faixa / alvo;
  const ordem = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((k) => k * ordem).find((p) => p >= bruto);
  const r = [];
  for (let v = Math.floor(lo / passo) * passo; v < hi + passo * 0.999; v += passo) r.push(Math.round(v));
  return r;
}
