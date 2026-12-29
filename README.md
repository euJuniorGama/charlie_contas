# Contas da Casa

App de controle de gastos (PWA, sem build): `docs/` é o site inteiro. Banco e login no Supabase.

- `docs/leitor.js`: entende "mercado 180 pix nubank" por regras e palavras cadastradas, sem IA.
- `docs/financas.js`: contas do mês, faturas, parcelas, metas. Transferência entre contas e pagamento de fatura não são gasto.
- `supabase/`: migrações do banco, função `cadastro` (cria acesso com código de uso único) e função `avisos` (push das contas fixas, chamada pelo agendador do banco das 9h às 20h).

Testes: `npm test`. Ponta a ponta: `testes/navegador.mjs` e `testes/avisos.mjs` (Postgres local na porta 5544, PostgREST na 3055, Playwright e Deno).

Publicação: GitHub Pages, a partir da pasta `docs/` do branch `main`, no endereço de `docs/CNAME`. Todo envio ao `main` atualiza o app.
