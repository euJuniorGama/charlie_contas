-- Entradas que se repetem ou tem mes certo (salario, pro-labore), para projetar o equilibrio dos proximos meses.
create table public.entradas_previstas (
  id uuid primary key default gen_random_uuid(),
  caixa_id uuid not null references public.caixas(id),
  origem_caixa_id uuid references public.caixas(id), -- preenchido quando vem de outro caixa: la, conta como saida
  nome text not null check (length(nome) between 1 and 60),
  valor bigint not null check (valor > 0),
  dia int check (dia between 1 and 31),
  inicio date not null check (extract(day from inicio) = 1),
  fim date check (extract(day from fim) = 1 and fim >= inicio),
  categoria_id uuid references public.categorias(id),
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  check (origem_caixa_id is null or origem_caixa_id <> caixa_id)
);
create index on public.entradas_previstas (caixa_id);
create index on public.entradas_previstas (origem_caixa_id);
create index on public.entradas_previstas (categoria_id);
alter table public.entradas_previstas enable row level security;
revoke all on public.entradas_previstas from anon, authenticated;
grant select, insert, update, delete on public.entradas_previstas to authenticated;
create policy so_membros on public.entradas_previstas for all to authenticated using ((select privado.e_membro())) with check ((select privado.e_membro()));

-- Liga o que entrou de verdade ao que estava previsto, para nao contar duas vezes.
alter table public.lancamentos
  add column entrada_id uuid references public.entradas_previstas(id),
  add column entrada_mes date check (extract(day from entrada_mes) = 1),
  add constraint lancamentos_entrada_ok check ((entrada_id is null) = (entrada_mes is null) and (entrada_id is null or tipo in ('receita','transferencia')));
create unique index lancamentos_entrada_prevista_mes on public.lancamentos (entrada_id, entrada_mes);

-- Dia em que o saldo informado valia. O que for lancado com data anterior ja esta dentro dele e nao soma de novo.
alter table public.contas add column saldo_em date;
update public.contas set saldo_em = (criado_em at time zone 'America/Sao_Paulo')::date;
alter table public.contas alter column saldo_em set default (now() at time zone 'America/Sao_Paulo')::date, alter column saldo_em set not null;
