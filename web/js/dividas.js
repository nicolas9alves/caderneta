import { h } from './dom.js';
import { api, buscar } from './api.js';
import { estado, avisarMudanca } from './estado.js';
import {
  cabecalho,
  secao,
  campoTexto,
  campoArea,
  campoDinheiro,
  caixa,
  janela,
  confirmar,
  comConfirmacao,
  botao,
  vazio,
  aviso,
  tentar,
  selo,
} from './ui.js';
import { dinheiro, dataBR, diasEntre, plural } from './util.js';

const ativa = (d) => d.ativa !== 0 && d.ativa !== false;

function prazo(vencimento) {
  const dias = diasEntre(estado.hoje, vencimento);
  if (dias < 0) return [`venceu há ${plural(-dias, 'dia', 'dias')}`, 'ruim', 'alerta'];
  if (dias === 0) return ['vence hoje', 'ruim', 'alerta'];
  return [`faltam ${plural(dias, 'dia', 'dias')}`, dias <= 15 ? 'atencao' : 'neutro', 'relogio'];
}

function pagar(d) {
  const valor = campoDinheiro('Quanto você pagou? (R$)', { valor: d.mensal || d.falta || null });
  const data = campoTexto('Em que dia?', { tipo: 'date', valor: estado.hoje });
  const abater = caixa('Diminuir esse valor do que falta pagar', true);
  const lancar = caixa('Registrar também como despesa paga neste mês', true);
  janela({
    titulo: `Pagamento: ${d.nome}`,
    rotulo: 'Registrar pagamento',
    corpo: [
      valor.el,
      data.el,
      abater.el,
      h(
        'p',
        { class: 'campo-ajuda' },
        'Se a parcela for só de juros, desmarque: ela não diminui o que falta.',
      ),
      lancar.el,
      h(
        'p',
        { class: 'campo-ajuda' },
        'A despesa entra em "Empréstimos e dívidas". Se já existir uma conta em aberto com o mesmo nome e valor (até o mês seguinte ao do pagamento), a mais antiga recebe a baixa, sem criar outra. Se o valor for o do mês, o vencimento da dívida passa para o mês seguinte.',
      ),
    ],
    aoEnviar: async () => {
      const v = valor.centavos();
      if (!data.valor) data.erro('Escolha o dia.');
      if (v === undefined || !data.valor) return false;
      const dados = {
        valor: v,
        data: data.valor,
        abater: abater.input.checked,
        lancar: lancar.input.checked,
      };
      const ok = await comConfirmacao((extra) =>
        api('POST', `/api/dividas/${d.id}/pagar`, { ...dados, ...extra }),
      );
      if (!ok) return false;
      aviso(`Pagamento registrado: ${d.nome}, ${dinheiro(v)}.`);
      avisarMudanca();
      return true;
    },
  });
}

function editar(d) {
  const nome = campoTexto('Nome (para quem você deve)', { valor: d?.nome || '', maxlength: 120 });
  const falta = campoDinheiro('Quanto falta pagar (R$)', { valor: d?.falta });
  const original = campoDinheiro('Valor original (opcional)', { valor: d?.original });
  const mensal = campoDinheiro('Parcela ou valor por mês (opcional)', { valor: d?.mensal });
  const vencimento = campoTexto('Próximo vencimento (opcional)', {
    tipo: 'date',
    valor: d?.vencimento || '',
  });
  const observacao = campoArea('Observação (opcional)', { valor: d?.observacao || '', maxlength: 500 });
  const ligada = d && caixa('Dívida ativa (desmarque quando quitar, para tirar do total)', ativa(d));
  janela({
    titulo: d ? `Editar: ${d.nome}` : 'Nova dívida',
    corpo: [
      nome.el,
      h('div', { class: 'linha-campos' }, falta.el, original.el),
      h('div', { class: 'linha-campos' }, mensal.el, vencimento.el),
      observacao.el,
      ligada && ligada.el,
    ],
    aoEnviar: async () => {
      if (!nome.valor) nome.erro('Escreva o nome.');
      const f = falta.centavos({ zero: true });
      const o = original.centavos({ obrigatorio: false, zero: true });
      const m = mensal.centavos({ obrigatorio: false, zero: true });
      if (!nome.valor || [f, o, m].includes(undefined)) return false;
      const dados = {
        nome: nome.valor,
        falta: f,
        original: o,
        mensal: m,
        vencimento: vencimento.valor || null,
        observacao: observacao.valor,
        ativa: ligada ? ligada.input.checked : true,
      };
      if (d) await api('PUT', `/api/dividas/${d.id}`, dados);
      else await api('POST', '/api/dividas', dados);
      aviso(`Dívida salva: ${dados.nome}.`);
      avisarMudanca();
      return true;
    },
  });
}

async function excluir(d) {
  const ok = await confirmar({
    titulo: 'Excluir dívida?',
    texto: `"${d.nome}" sai da lista. Os pagamentos já registrados em Lançamentos continuam lá.`,
    rotulo: 'Excluir',
    perigo: true,
  });
  if (ok && (await tentar(() => api('DELETE', `/api/dividas/${d.id}`)))) {
    aviso(`Dívida excluída: ${d.nome}.`);
    avisarMudanca();
  }
}

function linha(d) {
  const pago =
    d.original && d.original > d.falta ? Math.round(((d.original - d.falta) / d.original) * 100) : 0;
  const p = d.vencimento && ativa(d) ? prazo(d.vencimento) : null;
  return h(
    'li',
    { class: ativa(d) ? null : 'inativa' },
    h(
      'div',
      { class: 'divida-info' },
      h('h3', null, d.nome),
      h(
        'p',
        null,
        [d.mensal && `${dinheiro(d.mensal)} por mês`, d.vencimento && `vencimento ${dataBR(d.vencimento)}`]
          .filter(Boolean)
          .join(', ') || 'Sem parcela ou data definida',
      ),
      p && selo(p[0][0].toUpperCase() + p[0].slice(1), p[1], p[2]),
      d.observacao && h('p', { class: 'observacao' }, d.observacao),
      pago > 0 &&
        h(
          'div',
          { class: 'progresso' },
          h(
            'span',
            { class: 'barra-trilho', 'aria-hidden': 'true' },
            h('span', { class: 'barra-cheia s-entrou', estilo: { width: `${pago}%` } }),
          ),
          h('small', null, `${pago}% já pago de ${dinheiro(d.original)}`),
        ),
    ),
    h(
      'p',
      { class: 'divida-falta' },
      h('span', null, ativa(d) ? 'Falta' : 'Encerrada'),
      h('strong', { class: 'num' }, dinheiro(d.falta)),
    ),
    h(
      'div',
      { class: 'acoes', 'data-linha': `d${d.id}` },
      ativa(d) && botao('Registrar pagamento', () => pagar(d), { tipo: 'principal', pequeno: true }),
      botao('Editar', () => editar(d), { icon: 'editar', pequeno: true }),
      botao('', () => excluir(d), {
        icon: 'excluir',
        titulo: `Excluir ${d.nome}`,
        tipo: 'discreto',
        pequeno: true,
      }),
    ),
  );
}

export async function render() {
  const r = await buscar('/api/dividas');
  const itens = [...r.itens].sort((a, b) => Number(ativa(b)) - Number(ativa(a)) || b.falta - a.falta);
  const comData = itens
    .filter((d) => ativa(d) && d.vencimento)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const destaque = comData[0];
  const p = destaque && prazo(destaque.vencimento);

  return [
    cabecalho(
      'Dívidas',
      botao('Nova dívida', () => editar(null), { tipo: 'principal', icon: 'mais' }),
    ),
    h(
      'div',
      { class: 'dividas-topo' },
      h(
        'section',
        { class: 'bloco total-dividas' },
        h('h2', null, 'Total que falta pagar'),
        h('p', { class: 'enorme num' }, dinheiro(r.total)),
        h('p', null, plural(itens.filter(ativa).length, 'dívida ativa', 'dívidas ativas')),
      ),
      destaque &&
        h(
          'section',
          { class: `bloco prazo ${p[1]}` },
          h('h2', null, `Próximo vencimento: ${destaque.nome}`),
          h('p', { class: 'enorme num' }, dataBR(destaque.vencimento)),
          h(
            'p',
            null,
            `${p[0][0].toUpperCase()}${p[0].slice(1)}${destaque.mensal ? `. Valor do mês: ${dinheiro(destaque.mensal)}` : ''}.`,
          ),
          botao('Registrar pagamento', () => pagar(destaque), { icon: 'certo' }),
        ),
    ),
    itens.length
      ? secao('Cada dívida', {}, h('ul', { class: 'lista-dividas' }, itens.map(linha)))
      : vazio('Nenhuma dívida cadastrada', 'Que bom. Se precisar, use o botão "Nova dívida".'),
  ];
}
