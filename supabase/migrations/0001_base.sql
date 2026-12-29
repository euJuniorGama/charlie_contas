-- Base do app Contas da Casa. Valores em centavos (inteiro).
create table public.membros (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nome text not null check (length(nome) between 1 and 40),
  criado_em timestamptz not null default now()
);

create table public.convites (
  codigo_hash text primary key,
  user_id uuid references auth.users(id) on delete cascade, -- preenchido = nova senha para quem ja tem acesso
  expira_em timestamptz not null default now() + interval '7 days',
  usado_em timestamptz
);

create table public.caixas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 60),
  tipo text not null check (tipo in ('casa','empresa')),
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index caixas_uma_casa on public.caixas (tipo) where tipo = 'casa';

create table public.contas (
  id uuid primary key default gen_random_uuid(),
  caixa_id uuid not null references public.caixas(id),
  nome text not null check (length(nome) between 1 and 60),
  tipo text not null check (tipo in ('conta','cartao','dinheiro')),
  saldo_inicial bigint not null default 0,
  dia_fechamento int check (dia_fechamento between 1 and 31),
  dia_vencimento int check (dia_vencimento between 1 and 31),
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  check (tipo <> 'cartao' or (dia_fechamento is not null and dia_vencimento is not null))
);
create index on public.contas (caixa_id);

create table public.categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 40),
  tipo text not null check (tipo in ('gasto','receita')),
  palavras text[] not null default '{}',
  ativa boolean not null default true,
  unique (tipo, nome)
);

create table public.metas (
  id uuid primary key default gen_random_uuid(),
  caixa_id uuid not null references public.caixas(id),
  nome text not null check (length(nome) between 1 and 60),
  valor_alvo bigint not null check (valor_alvo > 0),
  guardado_inicial bigint not null default 0 check (guardado_inicial >= 0),
  prazo date,
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);
create index on public.metas (caixa_id);

create table public.contas_fixas (
  id uuid primary key default gen_random_uuid(),
  caixa_id uuid not null references public.caixas(id),
  categoria_id uuid references public.categorias(id),
  nome text not null check (length(nome) between 1 and 60),
  valor bigint not null check (valor > 0),
  dia int not null check (dia between 1 and 31),
  inicio date not null check (extract(day from inicio) = 1),
  fim date check (extract(day from fim) = 1), -- igual ao inicio = conta avulsa
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  check (fim is null or fim >= inicio)
);
create index on public.contas_fixas (caixa_id);
create index on public.contas_fixas (categoria_id);

create table public.lancamentos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('gasto','receita','transferencia','pagamento_fatura','meta','resgate')),
  valor bigint not null check (valor > 0),
  descricao text not null default '' check (length(descricao) <= 200),
  data date not null,
  forma text check (forma in ('credito','debito','pix','boleto','dinheiro','transferencia')),
  conta_id uuid not null references public.contas(id),
  conta_destino_id uuid references public.contas(id),
  natureza text check (natureza in ('pro_labore','retirada','aporte','repasse')),
  categoria_id uuid references public.categorias(id),
  meta_id uuid references public.metas(id),
  fatura date check (extract(day from fatura) = 1), -- mes de vencimento da fatura
  parcela int check (parcela >= 1),
  parcelas int check (parcelas between 1 and 72),
  grupo uuid,
  conta_fixa_id uuid references public.contas_fixas(id),
  competencia date check (extract(day from competencia) = 1),
  criado_por uuid default auth.uid() references auth.users(id) on delete set null,
  criado_em timestamptz not null default now(),
  check ((tipo in ('transferencia','pagamento_fatura')) = (conta_destino_id is not null)),
  check (conta_destino_id is null or conta_destino_id <> conta_id),
  check ((tipo in ('meta','resgate')) = (meta_id is not null)),
  check (tipo not in ('gasto','receita') or categoria_id is not null),
  check (tipo <> 'pagamento_fatura' or fatura is not null),
  check ((parcela is null) = (parcelas is null) and (parcela is null or parcela <= parcelas)),
  check ((conta_fixa_id is null) = (competencia is null))
);
create index on public.lancamentos (data);
create index on public.lancamentos (conta_id);
create index on public.lancamentos (conta_destino_id);
create index on public.lancamentos (categoria_id);
create index on public.lancamentos (meta_id);
create index on public.lancamentos (criado_por);
create index on public.lancamentos (grupo);
-- Impede que os dois paguem a mesma conta do mes.
create unique index lancamentos_conta_fixa_mes on public.lancamentos (conta_fixa_id, competencia);
create index on public.convites (user_id);

-- Regras que dependem do tipo da conta: cartao so recebe gasto e pagamento de fatura.
create function public.validar_lancamento() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare origem text; destino text;
begin
  select tipo into origem from public.contas where id = new.conta_id;
  if new.conta_destino_id is not null then
    select tipo into destino from public.contas where id = new.conta_destino_id;
  end if;
  if origem = 'cartao' and (new.tipo <> 'gasto' or new.fatura is null) then
    raise exception 'Cartão só aceita gasto, com fatura definida';
  end if;
  if new.tipo = 'gasto' and origem <> 'cartao' and new.fatura is not null then
    raise exception 'Fatura só existe em cartão';
  end if;
  if new.tipo = 'pagamento_fatura' and destino <> 'cartao' then
    raise exception 'Pagamento de fatura precisa de um cartão';
  end if;
  if new.tipo = 'transferencia' and destino = 'cartao' then
    raise exception 'Transferência não vai para cartão';
  end if;
  return new;
end $$;
create trigger validar_lancamento before insert or update on public.lancamentos
  for each row execute function public.validar_lancamento();

-- Acesso: so quem esta em membros enxerga qualquer coisa.
create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;
create function privado.e_membro() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membros where user_id = (select auth.uid()))
$$;
revoke all on function privado.e_membro() from public, anon;
grant execute on function privado.e_membro() to authenticated;

revoke all on public.membros, public.convites, public.caixas, public.contas, public.categorias,
  public.metas, public.contas_fixas, public.lancamentos from anon, authenticated;
grant select on public.membros to authenticated;
grant select, insert, update, delete on public.caixas, public.contas, public.categorias,
  public.metas, public.contas_fixas, public.lancamentos to authenticated;
grant all on public.membros, public.convites to service_role;

alter table public.convites enable row level security;
alter table public.membros enable row level security;
create policy membros_ver on public.membros for select to authenticated using ((select privado.e_membro()));
do $$ declare t text; begin
  foreach t in array array['caixas','contas','categorias','metas','contas_fixas','lancamentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy so_membros on public.%I for all to authenticated using ((select privado.e_membro())) with check ((select privado.e_membro()))', t);
  end loop;
end $$;

-- Quem ja tem acesso gera um codigo de uso unico: para outra pessoa entrar ou trocar a senha.
create function public.criar_convite(para uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare codigo text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  if not privado.e_membro() then raise exception 'Sem acesso'; end if;
  if para is not null and not exists (select 1 from public.membros where user_id = para) then
    raise exception 'Pessoa não encontrada';
  end if;
  insert into public.convites (codigo_hash, user_id)
  values (encode(sha256(convert_to(codigo, 'UTF8')), 'hex'), para);
  return codigo;
end $$;
revoke all on function public.criar_convite(uuid) from public, anon;
grant execute on function public.criar_convite(uuid) to authenticated;
revoke all on function public.validar_lancamento() from public, anon, authenticated;

insert into public.caixas (nome, tipo) values ('Casa', 'casa');
insert into public.categorias (nome, tipo, palavras) values
 ('Mercado','gasto','{mercado,supermercado,feira,acougue,padaria,hortifruti,atacadao,assai,carrefour}'),
 ('Comer fora','gasto','{restaurante,lanche,ifood,pizza,hamburguer,almoco,jantar,cafe,bar,sorvete,delivery}'),
 ('Moradia','gasto','{aluguel,condominio,luz,energia,agua,gas,internet,iptu,reforma,manutencao}'),
 ('Transporte','gasto','{uber,99,gasolina,combustivel,posto,estacionamento,pedagio,onibus,metro,ipva,oficina,mecanico}'),
 ('Saúde','gasto','{farmacia,remedio,medico,consulta,dentista,exame,academia,plano de saude,psicologo}'),
 ('Lazer','gasto','{cinema,viagem,hotel,passeio,show,ingresso,futebol,streaming,netflix,spotify}'),
 ('Compras','gasto','{roupa,sapato,amazon,shopee,mercado livre,shein,presente,celular,movel,eletrodomestico}'),
 ('Educação','gasto','{curso,escola,faculdade,livro,mensalidade}'),
 ('Beleza e cuidados','gasto','{cabelo,salao,barbeiro,barbearia,manicure,unha,cosmetico}'),
 ('Impostos e taxas','gasto','{imposto,das,mei,taxa,tarifa,juros,multa,anuidade,contador}'),
 ('Fornecedores e serviços','gasto','{fornecedor,freelancer,anuncio,trafego,software,ferramenta,hospedagem}'),
 ('Outros gastos','gasto','{}'),
 ('Salário e pró-labore','receita','{salario,adiantamento,decimo terceiro}'),
 ('Vendas e serviços','receita','{venda,cliente,mentoria,consultoria,palestra,projeto,comissao}'),
 ('Outras entradas','receita','{reembolso,rendimento,cashback,devolucao}');
