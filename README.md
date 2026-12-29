# Contas da Casa

App de controle de gastos (PWA, sem build): `public/` é o site inteiro. Banco e login no Supabase.

- `public/leitor.js`: entende "mercado 180 pix nubank" por regras e palavras cadastradas, sem IA.
- `public/financas.js`: contas do mês, faturas, parcelas, metas. Transferência entre contas e pagamento de fatura não são gasto.
- `supabase/`: migração do banco e função `cadastro` (cria acesso com código de uso único).

Testes: `npm test`. Ponta a ponta: `testes/navegador.mjs` (Postgres local na porta 5544, PostgREST na 3055 e Playwright).
