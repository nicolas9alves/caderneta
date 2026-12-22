# Caderneta

Controle de finanças pessoais que responde a uma pergunta logo de cara: **o mês vai fechar no azul ou no vermelho?**

Roda no próprio computador, sem conta e sem internet. O mesmo código também pode ser publicado na Vercel, com login e Postgres.

![Painel com o saldo previsto do mês](docs/painel.png)

Pessoas, valores e datas das imagens e do exemplo são inventados.

## O que faz

- **Lançamentos:** entradas e despesas, parcelas, repetição mensal, baixa parcial, estorno e aviso de lançamento repetido.
- **Painel e análises:** saldo dia a dia, contas atrasadas, comparação entre meses e mapa de gastos por categoria.
- **Previsão e DRE:** próximos meses e resumo do ano, com exportação em CSV.
- **Despesas divididas:** calcula a parte da outra pessoa e gera a cobrança em imagem ou PDF.
- **Dívidas e limites:** quanto falta quitar e aviso quando uma categoria passa do limite.
- **Cópia de segurança:** automática todo dia, com restauração validada antes de substituir os dados.

| Despesas divididas | No celular |
| --- | --- |
| ![Cobrança do mês](docs/divididas.png) | ![Painel no celular](docs/celular.png) |

## Como rodar

Precisa do Python 3.12. O programa local usa só a biblioteca padrão.

```bash
python exemplo.py   # opcional: cria dados fictícios para a primeira abertura
python main.py
```

Os dados ficam em `%LOCALAPPDATA%\Caderneta`. Para usar outra pasta, defina `CADERNETA_DADOS`. Os dados de exemplo só entram se a pasta ainda não tiver um banco.

## Como funciona

```
web/            telas em JavaScript puro, sem build
financas/
  regras.py     cálculos, sem banco nem arquivo
  api/          rotas, um arquivo por assunto, e validação
  db.py         SQLite, configuração e cópias
  servidor.py   servidor local
  nuvem.py      o mesmo esquema e as mesmas consultas no Postgres
  acesso.py     senha e sessão
  web_nuvem.py  servidor da Vercel
```

Decisões que valem explicar:

- **Dinheiro em centavos inteiros.** Não há `float` nos valores, então as somas não perdem centavos.
- **Regras separadas do banco.** `regras.py` só recebe e devolve dados, e é testado sem subir nada.
- **Uma API, dois bancos.** Os testes da API rodam no SQLite e em um Postgres de verdade.
- **Restaurar não confia no arquivo.** Os dados passam para um banco novo, com o esquema e as travas do programa. Antes da troca, o estado atual é copiado.

## Segurança

- **Local:** aceita só `127.0.0.1`, confere o cabeçalho `Host` e exige um token sorteado a cada abertura.
- **Nuvem:** senha com scrypt, cookie assinado `HttpOnly`, `Secure` e `SameSite=Strict`, bloqueio por endereço e limite geral de tentativas. Trocar a senha derruba as sessões abertas.
- As páginas têm Content Security Policy, e os erros mostrados não trazem detalhes internos.

## Publicar na Vercel

Defina `BANCO_URL` (Postgres) e `SEGREDO` (texto longo e aleatório) nas variáveis do projeto. Depois, no computador e com `BANCO_URL` definida:

```bash
pip install -r requirements.txt
python migrar.py caminho/dados.db   # leva os dados e pede a senha do site
python migrar.py --nova-senha       # só cria ou troca a senha
```

O usuário criado é `demo`; para mudar, edite `USUARIO` em `migrar.py`.

## Testes

```bash
pip install -r requirements-dev.txt
python -m pytest
```

São 166 testes: regras de cálculo, API nos dois bancos, login, bloqueio, cópias e pedidos simultâneos. Rodam a cada push no GitHub Actions.

As 12 telas também passaram no axe-core, no computador e no celular, sem falhas automáticas. Isso não substitui o teste com leitor de tela, que não foi feito.

## Limitações

- Uma pessoa por instalação: não há contas separadas.
- Não se conecta a bancos nem importa extratos.
- Na nuvem, os pedidos são atendidos um de cada vez. Serve para uso pessoal, não para muitas pessoas.
- O que a outra pessoa paga nas despesas divididas conta como entrada do mês.

## Uso de IA

O código foi escrito com o Claude Code, sob minha direção.

## Autor

Nícolas Alves. Licença [MIT](LICENSE). As fontes Atkinson Hyperlegible Next e Bricolage Grotesque usam a licença SIL OFL, em `web/fontes`.
