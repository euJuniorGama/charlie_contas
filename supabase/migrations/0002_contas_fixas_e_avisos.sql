-- Contas fixas de valor variavel, parcelamentos e avisos no celular. So acrescenta; nada do que existe muda.
alter table public.contas_fixas
  alter column valor drop not null,
  add column valor_variavel boolean not null default false,
  add column lembrete_dia int check (lembrete_dia between 1 and 31),
  add column avisar_user uuid references public.membros(user_id) on delete set null, -- nulo = todos
  add column parcela_inicial int check (parcela_inicial >= 1), -- preenchido = parcelamento
  add constraint contas_fixas_valor_ok check (case when valor_variavel then valor is null and lembrete_dia is not null else valor is not null end),
  add constraint contas_fixas_parcelamento_ok check (parcela_inicial is null or fim is not null);
create index on public.contas_fixas (avisar_user);

-- Valor informado em cada mes para as contas variaveis.
create table public.valores_mes (
  conta_fixa_id uuid not null references public.contas_fixas(id) on delete cascade,
  competencia date not null check (extract(day from competencia) = 1),
  valor bigint not null check (valor > 0),
  primary key (conta_fixa_id, competencia)
);

-- Aparelhos que aceitaram receber avisos.
create table public.aparelhos (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) <= 1000),
  user_id uuid not null references public.membros(user_id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  criado_em timestamptz not null default now()
);
create index on public.aparelhos (user_id);

create table public.avisos_enviados (
  conta_fixa_id uuid not null references public.contas_fixas(id) on delete cascade,
  competencia date not null,
  tipo text not null check (tipo in ('valor','vence')),
  user_id uuid not null references public.membros(user_id) on delete cascade,
  enviado_em timestamptz not null default now(),
  primary key (conta_fixa_id, competencia, tipo, user_id)
);
create index on public.avisos_enviados (user_id);

-- Chaves do push (geradas pela funcao "avisos") e segredo que so o agendador do banco conhece.
create table public.config_push (
  id int primary key default 1 check (id = 1),
  publica text,
  privada text,
  segredo text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into public.config_push default values;

alter table public.valores_mes enable row level security;
alter table public.aparelhos enable row level security;
alter table public.avisos_enviados enable row level security;
alter table public.config_push enable row level security;
revoke all on public.valores_mes, public.aparelhos, public.avisos_enviados, public.config_push from anon, authenticated;
grant select, insert, update, delete on public.valores_mes to authenticated;
grant select (publica) on public.config_push to authenticated;
create policy so_membros on public.valores_mes for all to authenticated
  using ((select privado.e_membro())) with check ((select privado.e_membro()));
create policy membros_veem_chave_publica on public.config_push for select to authenticated using ((select privado.e_membro()));
grant select on public.membros, public.contas_fixas, public.lancamentos, public.valores_mes to service_role;
grant all on public.aparelhos, public.avisos_enviados, public.config_push to service_role;

-- O que pede atencao de cada pessoa: valor do mes a informar e contas que vencem em ate 2 dias ou ja venceram.
create function public.pendencias(hoje date)
returns table (user_id uuid, conta_fixa_id uuid, competencia date, tipo text, nome text, valor bigint, vencimento date)
language sql stable security invoker set search_path = '' as $$
  with ocorrencias as (
    select f.id, f.nome, f.valor_variavel, f.avisar_user, m.comp, v.valor as informado,
      coalesce(v.valor, f.valor) as valor,
      f.nome || case when f.parcela_inicial is null then '' else ' ' ||
        (f.parcela_inicial + (extract(year from age(m.comp, f.inicio)) * 12 + extract(month from age(m.comp, f.inicio)))::int) || '/' ||
        (f.parcela_inicial + (extract(year from age(f.fim, f.inicio)) * 12 + extract(month from age(f.fim, f.inicio)))::int) end as titulo,
      m.comp + least(f.dia, extract(day from m.comp + interval '1 month - 1 day')::int) - 1 as vence,
      -- Lembrete depois do dia do vencimento vale para a conta do mes seguinte.
      r.mes + least(f.lembrete_dia, extract(day from r.mes + interval '1 month - 1 day')::int) - 1 as lembra
    from public.contas_fixas f
    cross join lateral (
      select g::date as comp from generate_series(f.inicio::timestamp, least(f.fim, (date_trunc('month', hoje::timestamp) + interval '1 month')::date)::timestamp, interval '1 month') g
    ) m
    cross join lateral (
      select case when f.lembrete_dia <= f.dia then m.comp else (m.comp - interval '1 month')::date end as mes
    ) r
    left join public.valores_mes v on v.conta_fixa_id = f.id and v.competencia = m.comp
    where f.ativa and not exists (
      select 1 from public.lancamentos l where l.conta_fixa_id = f.id and l.competencia = m.comp)
  )
  select p.user_id, o.id, o.comp, t.tipo, o.titulo, o.valor, o.vence
  from ocorrencias o
  join public.membros p on o.avisar_user is null or p.user_id = o.avisar_user
  cross join lateral (values
    ('valor', o.valor_variavel and o.informado is null and hoje >= o.lembra),
    ('vence', hoje >= o.vence - 2)
  ) t(tipo, vale)
  where t.vale
  order by o.vence, o.titulo, t.tipo
$$;
revoke all on function public.pendencias(date) from public, anon;
grant execute on function public.pendencias(date) to authenticated, service_role;

create function public.registrar_aparelho(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.e_membro() then raise exception 'Sem acesso'; end if;
  insert into public.aparelhos (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create function public.remover_aparelho(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.aparelhos where endpoint = p_endpoint and user_id = auth.uid()
$$;
revoke all on function public.registrar_aparelho(text, text, text), public.remover_aparelho(text) from public, anon;
grant execute on function public.registrar_aparelho(text, text, text), public.remover_aparelho(text) to authenticated;
