import { h } from './dom.js';
import { cabecalho, secao, campoTexto, vazio } from './ui.js';
import { normalizar, plural } from './util.js';

// Cada guia: [título, passos (lista numerada) ou parágrafos, ligação opcional]
const passos = (...p) => ({ passos: p });
const texto = (...p) => ({ texto: p });

const SECOES = [
  [
    'Como fazer',
    [
      [
        'Lançar uma despesa ou uma entrada',
        passos(
          'Clique em "Novo lançamento" (ou aperte a tecla D para despesa, E para entrada).',
          'Escreva a descrição, o valor e escolha a categoria.',
          'Confira a data de vencimento. Se não houver data certa, marque "Sem data certa" e escolha o mês.',
          'Se já foi pago, marque "Já foi pago" (ou "Já recebi") e informe o dia e o valor.',
          'Clique em "Salvar". Para lançar vários seguidos, use "Salvar e lançar outro".',
        ),
      ],
      [
        'Lançar uma compra parcelada',
        passos(
          'Abra "Novo lançamento".',
          'Em "Repetição", escolha "Parcelado" e informe o número de parcelas (de 2 a 60).',
          'No valor, digite o valor de cada parcela, não o total. O programa mostra o total embaixo.',
          'Salve: é criada uma conta por mês, numerada. Se o dia for 31, nos meses curtos vale o último dia.',
        ),
      ],
      [
        'Lançar algo que se repete todo mês',
        passos(
          'Abra "Novo lançamento" e, em "Repetição", escolha "Todo mês".',
          'Informe por quantos meses a mais ela se repete.',
          'Se for uma conta fixa sem prazo para acabar, cadastre em "Programadas".',
        ),
      ],
      [
        'O aviso de lançamento repetido',
        texto(
          'Se já existir, no mesmo mês, um lançamento do mesmo tipo, com o mesmo valor e o mesmo nome (sem ligar para acentos, maiúsculas ou espaços), o programa avisa e mostra o que encontrou.',
          'Se for mesmo outro gasto, clique em "Lançar mesmo assim". Se for o mesmo, clique em "Cancelar".',
        ),
      ],
      [
        'Dar baixa (marcar como pago ou recebido)',
        passos(
          'No Painel, em Lançamentos ou em "A pagar e receber", clique em "Dar baixa".',
          'Informe o dia em que pagou e o valor pago. O programa já sugere o dia de hoje e o valor da conta.',
          'Se pagou menos e marcar "O restante continua em aberto", a diferença vira uma nova conta em aberto.',
          'Se pagou menos e desmarcar, a diferença conta como desconto. Se pagou mais (juros ou multa), é só digitar o valor.',
          'Clique em "Confirmar baixa".',
        ),
      ],
      [
        'Dar baixa em várias contas de uma vez',
        passos(
          'Em Lançamentos, marque os quadradinhos das contas (o quadradinho do topo marca todas as que estão em aberto).',
          'Clique em "Dar baixa nas selecionadas".',
          'Escolha o dia. Cada conta é baixada pelo próprio valor.',
        ),
      ],
      [
        'Desfazer uma baixa (estornar)',
        passos(
          'Em Lançamentos, encontre a conta paga e clique em "Estornar".',
          'Confirme. A conta volta para "em aberto". Se a baixa tinha deixado um restante que ainda não foi pago, ele é somado de volta.',
        ),
      ],
      [
        'Editar ou excluir um lançamento',
        passos(
          'Em Lançamentos, use o lápis para editar ou a lixeira para excluir.',
          'Se o lançamento faz parte de uma série (parcelas ou repetição), escolha entre "Só este mês" e "Este e os próximos".',
          'Excluiu sem querer? Clique em "Desfazer" no aviso que aparece embaixo. Ele fica na tela por alguns segundos.',
          'Numa conta que já tem baixa, mudar o valor altera só o valor previsto: o que foi pago não muda.',
          'Para mudar o dia ou o valor pago, estorne e dê baixa de novo.',
        ),
      ],
      [
        'Encontrar um lançamento',
        passos(
          'Em Lançamentos, escolha o mês e a aba Despesas, Entradas ou Tudo.',
          'Use a busca, a categoria e a situação para filtrar.',
          'Para procurar em todos os meses, clique em "Todos os meses".',
        ),
        ['#/lancamentos', 'Abrir Lançamentos'],
      ],
      [
        'Cobrar a parte da outra pessoa',
        passos(
          'Abra "Despesas divididas" e escolha o mês. As despesas fixas já vêm preenchidas.',
          'Gastou algo a mais? No bloco "Despesas extras", escreva o que foi e o valor, e clique em "Adicionar extra".',
          'Para mandar no WhatsApp: clique em "Copiar imagem", abra a conversa e aperte Ctrl+V. Ou "Baixar imagem (PNG)" e anexe o arquivo, que fica em Downloads.',
          'Para PDF: clique em "Salvar em PDF" e, na janela de impressão, escolha "Salvar como PDF".',
          'A imagem traz as despesas fixas, as extras, o total, o que a outra pessoa já pagou direto (se houver), o que já foi recebido, o que falta, o vencimento e a sua chave Pix.',
        ),
        ['#/divisao', 'Abrir Despesas divididas'],
      ],
      [
        'Descontar o que a outra pessoa pagou direto',
        passos(
          'Em "Despesas divididas", escolha o mês.',
          'No bloco "Pago direto pela outra pessoa (desconta do total)", escreva o que foi, digite o valor e clique em "Descontar".',
          'O total continua mostrando tudo o que foi cobrado; esse valor é abatido do que falta receber, no programa, na imagem e no PDF.',
          'Vale só para aquele mês: nos próximos, lance de novo se acontecer. Use o lápis para corrigir ou a lixeira para tirar.',
          'Não lance esse valor também como recebimento, senão ele é descontado duas vezes.',
        ),
        ['#/divisao', 'Abrir Despesas divididas'],
      ],
      [
        'Registrar que a outra pessoa pagou',
        passos(
          'Em "Despesas divididas", clique em "Registrar recebimento".',
          'Informe quanto chegou e o dia. Pode ser só uma parte: o que falta continua aparecendo.',
          'Se já havia uma entrada de despesas divididas em aberto no mês, é nela que a baixa é feita, sem lançar duas vezes.',
          'Registre por aqui, e não por "Novo lançamento", para a cobrança saber que foi paga.',
        ),
      ],
      [
        'Mudar um item fixo da divisão',
        passos(
          'Na cobrança do mês, clique no lápis do item.',
          'Escolha se a mudança vale só naquele mês ou daquele mês em diante (para itens que se repetem).',
          'Para criar, mudar ou encerrar itens que se repetem, use a aba "Itens fixos".',
          'Para tirar um item, clique na lixeira.',
        ),
      ],
      [
        'Usar as contas programadas',
        passos(
          'Abra "Programadas" e escolha o mês.',
          'Cada conta aparece como "Já lançada" ou "Falta lançar".',
          'Clique em "Lançar as que faltam", confira a lista e confirme. Apertar de novo não cria repetidas.',
          'Use "Pausar" quando uma conta parar por um tempo. Editar uma programada não muda o que já foi lançado.',
        ),
        ['#/programadas', 'Abrir Programadas'],
      ],
      [
        'Registrar o pagamento de uma dívida',
        passos(
          'Abra "Dívidas" e clique em "Registrar pagamento".',
          'Informe o valor e o dia.',
          'Marque "Diminuir esse valor do que falta pagar" quando o pagamento abate a dívida. Se a parcela for só de juros, desmarque.',
          'Deixe marcado "Registrar também como despesa paga" para entrar nos lançamentos. Se já houver uma conta em aberto com o mesmo nome e valor, é ela que recebe a baixa.',
          'Se o valor pago for o valor do mês, o vencimento da dívida passa sozinho para o mês seguinte.',
        ),
        ['#/dividas', 'Abrir Dívidas'],
      ],
      [
        'Colocar um limite de gasto',
        passos(
          'Abra "Onde economizar".',
          'Na categoria, digite o limite por mês e clique em "Salvar limite". Para retirar, apague o valor e salve.',
          'Quando o mês passar do limite, o Painel avisa.',
          'O controle "Simular corte" só mostra quanto você economizaria; não muda nenhum lançamento.',
        ),
        ['#/economizar', 'Abrir Onde economizar'],
      ],
      [
        'Salvar em planilha ou imprimir',
        passos(
          'Em Lançamentos, o botão "Exportar ... (CSV)" diz o que vai no arquivo: o mês inteiro que está na tela ou, quando a lista mostra vários meses, um ano inteiro (o do fim do período ou o atual). O arquivo abre no Excel. Os filtros da tela não se aplicam a ele.',
          'O botão "Imprimir" em Lançamentos, DRE e Análises abre a impressão; escolha "Salvar como PDF" se quiser um arquivo.',
        ),
      ],
    ],
  ],
  [
    'O que cada tela faz',
    [
      [
        'Painel',
        texto(
          'Mostra se o mês fecha no azul ou no vermelho, o saldo dia a dia, quanto entrou, saiu e falta pagar, as contas atrasadas e dos próximos 7 dias, para onde foi o dinheiro, a comparação com o mês anterior, os últimos 12 meses, as despesas divididas e as dívidas.',
        ),
      ],
      [
        'Análises',
        texto(
          'Escolha o período (3, 6, 12 meses, este ano ou tudo até agora). Mostra destaques, o que entrou e saiu por mês, os gastos por categoria, um mapa mês a mês, a comparação entre dois meses, os 15 maiores gastos e o gasto por dia da semana. Em muitos lugares, tocar no valor abre os lançamentos.',
        ),
      ],
      [
        'Lançamentos',
        texto('A lista de tudo o que entrou e saiu, com filtros, totais, baixa, estorno, edição e exclusão.'),
      ],
      [
        'A pagar e receber',
        texto(
          'Tudo o que está em aberto, separado em Atrasados, Hoje, Próximos 7 dias e Depois. Contas zeradas com a data vencida ficam no fim, em "Sem valor", para você preencher ou excluir.',
        ),
      ],
      ['Programadas', texto('As contas e entradas que se repetem todo mês, e quais ainda faltam lançar.')],
      [
        'Despesas divididas',
        texto(
          'A cobrança de cada mês, as despesas extras, o que foi pago direto, o recebimento e os itens fixos.',
        ),
      ],
      ['DRE', texto('O resumo do ano em uma tabela, com uma coluna por mês, total e média.')],
      [
        'Previsão',
        texto(
          'Os próximos meses: quanto está lançado, quanto ainda falta e quanto deve faltar de verdade, contando o gasto do dia a dia.',
        ),
      ],
      ['Dívidas', texto('Quanto falta de cada dívida, o próximo vencimento e o registro de pagamentos.')],
      [
        'Onde economizar',
        texto('A média de gasto por categoria, a simulação de corte e os limites mensais.'),
      ],
      [
        'Ajustes',
        texto(
          'Tamanho da letra, tema claro ou escuro, seu nome, chave Pix, dia da cobrança das despesas divididas, categorias e cópia de segurança.',
        ),
      ],
    ],
  ],
  [
    'O que as palavras querem dizer',
    [
      [
        'Baixa',
        texto('Marcar que uma conta foi paga (ou que um dinheiro foi recebido), com o dia e o valor.'),
      ],
      ['Estorno', texto('Desfazer uma baixa feita por engano.')],
      [
        'Competência (o mês a que pertence)',
        texto(
          'É o mês da conta, mesmo que o pagamento aconteça em outro. Uma conta que vence em outubro e é paga em novembro continua sendo de outubro. Quando há data de vencimento, o mês é o do vencimento.',
        ),
      ],
      [
        'Em aberto, atrasado e vence hoje',
        texto(
          'Em aberto: ainda sem baixa. Atrasado: o vencimento já passou. Vence hoje: o vencimento é hoje.',
        ),
      ],
      [
        'DRE',
        texto(
          'Demonstrativo de resultado: a soma do ano por tipo de renda e de gasto, para ver o que sobrou. Quando a conta foi paga, vale o valor pago; senão, o valor previsto.',
        ),
      ],
      [
        'Renda',
        texto(
          'O dinheiro que entra e é seu: salário, vendas, ajuda da família e outros. Empréstimos e a sobra do mês anterior (categoria Saldo anterior) não contam como renda.',
        ),
      ],
      [
        'Resultado real',
        texto(
          'Renda menos saídas, sem empréstimos e sem a sobra do mês anterior. Mostra se o seu dinheiro dá conta do mês.',
        ),
      ],
      [
        'Saldo com empréstimos',
        texto('O resultado real somado aos empréstimos que entraram e à sobra do mês anterior.'),
      ],
      [
        'Falta lançada e falta realista',
        texto(
          'Falta lançada: o que já está no programa e não é coberto pelas entradas. Falta realista: soma também o gasto do dia a dia que costuma aparecer (mercado, lanches, saúde, beleza, jogos, carro e outros).',
        ),
      ],
      [
        'Parcela e série',
        texto(
          'Parcelas e repetições formam uma série: ao editar ou excluir, você escolhe se vale só para aquele mês ou para os próximos.',
        ),
      ],
    ],
  ],
  [
    'Atalhos do teclado',
    [
      [
        'Todos os atalhos',
        {
          atalhos: [
            ['D', 'Nova despesa'],
            ['E', 'Nova entrada'],
            ['Ctrl + Enter', 'Salvar a janela aberta'],
            ['Esc', 'Fechar a janela'],
            ['F1', 'Abrir esta Ajuda (com uma janela aberta, feche antes)'],
            ['Tab', 'Passar para o próximo campo ou botão'],
          ],
        },
      ],
    ],
  ],
  [
    'Cópia de segurança',
    [
      [
        'Onde ficam os meus dados',
        texto(
          'Só neste computador, na pasta %LOCALAPPDATA%\\Caderneta. Nada vai para a internet e o programa funciona sem conexão.',
          'Uma vez por dia o programa guarda uma cópia automática na subpasta backups (as 30 mais recentes).',
        ),
      ],
      [
        'Salvar uma cópia',
        passos(
          'Abra "Ajustes".',
          'Em "Cópia de segurança", clique em "Salvar uma cópia".',
          'O arquivo vai para a pasta Downloads. Guarde também em um pen drive.',
        ),
        ['#/ajustes', 'Abrir Ajustes'],
      ],
      [
        'Restaurar uma cópia',
        passos(
          'Abra "Ajustes" e clique em "Restaurar de uma cópia".',
          'Escolha o arquivo terminado em .db.',
          'Confirme. Os dados atuais são substituídos; antes disso o programa guarda uma cópia deles.',
        ),
      ],
    ],
  ],
  [
    'Perguntas comuns',
    [
      [
        'Posso fechar a janela?',
        texto('Pode. Cada coisa é salva na hora em que você confirma. Para voltar, abra o programa de novo.'),
      ],
      [
        'Apareceu "O programa não está respondendo"',
        texto('Feche a janela e abra o programa de novo. O que já tinha sido salvo continua guardado.'),
      ],
      [
        'A letra está pequena',
        texto('Em "Ajustes", escolha a letra "Grande". Você também pode apertar Ctrl e o sinal de mais.'),
      ],
      [
        'Como eu digito os valores?',
        texto('Pode ser 1.234,56, 1234,56 ou 1234.56. Não precisa escrever R$.'),
      ],
      [
        'As contas dos próximos meses aparecem sozinhas?',
        texto(
          'As parcelas e repetições que você lançou já ficam nos meses seguintes. As programadas só entram quando você clica em "Lançar as que faltam". Os itens fixos das despesas divididas aparecem sozinhos na cobrança dos meses em que valem.',
        ),
      ],
      [
        'Por que a entrada de um empréstimo não conta como renda?',
        texto(
          'Porque é um dinheiro que você vai ter que devolver. Ele aparece separado, como "dinheiro emprestado".',
        ),
      ],
    ],
  ],
];

function conteudo(c, ligacao) {
  const corpo = c.passos
    ? h(
        'ol',
        null,
        c.passos.map((p) => h('li', null, p)),
      )
    : c.texto
      ? c.texto.map((p) => h('p', null, p))
      : h(
          'table',
          { class: 'tabela atalhos' },
          h(
            'tbody',
            null,
            c.atalhos.map(([t, d]) =>
              h('tr', null, h('th', { scope: 'row' }, h('kbd', null, t)), h('td', null, d)),
            ),
          ),
        );
  return h(
    'div',
    { class: 'guia-corpo' },
    corpo,
    ligacao && h('p', null, h('a', { class: 'botao pequeno', href: ligacao[0] }, ligacao[1])),
  );
}

export async function render() {
  const guias = [];
  const blocos = SECOES.map(([titulo, itens]) => {
    const lista = itens.map(([nome, c, ligacao]) => {
      const el = h('details', { class: 'guia' }, h('summary', null, nome), conteudo(c, ligacao));
      guias.push({
        el,
        texto: normalizar([titulo, nome, ...(c.passos || c.texto || c.atalhos.flat())].join(' ')),
      });
      return el;
    });
    return secao(titulo, { classe: 'ajuda-secao' }, lista);
  });
  const contagem = h('p', { class: 'nota', role: 'status' });
  const nada = vazio('Não achei nada com essas palavras', 'Tente uma palavra só, como "baixa" ou "parcela".');
  nada.hidden = true;
  const busca = campoTexto('O que você quer saber?', {
    tipo: 'search',
    placeholder: 'Ex.: baixa, parcela, cópia',
    classe: 'busca-ajuda',
  });
  busca.input.addEventListener('input', () => {
    const termos = normalizar(busca.input.value).split(/\s+/).filter(Boolean);
    let achados = 0;
    for (const g of guias) {
      const bate = termos.every((t) => g.texto.includes(t));
      g.el.hidden = !bate;
      g.el.open = bate && termos.length > 0;
      if (bate) achados += 1;
    }
    for (const b of blocos) b.hidden = !b.querySelector('details:not([hidden])');
    nada.hidden = achados > 0;
    contagem.textContent = termos.length
      ? plural(achados, 'resposta encontrada', 'respostas encontradas')
      : '';
  });
  return [cabecalho('Ajuda'), busca.el, contagem, nada, ...blocos];
}
