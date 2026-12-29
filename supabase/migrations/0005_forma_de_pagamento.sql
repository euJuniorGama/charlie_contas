-- Conta fixa manual, em debito automatico ou cobrada direto no cartao. As que ja existem ficam como manuais.
alter table public.contas_fixas
  add column pagamento text not null default 'manual' check (pagamento in ('manual','debito','cartao')),
  add column conta_id uuid references public.contas(id),
  add column automatico_desde date,
  add constraint contas_fixas_pagamento_ok check (
    case when pagamento = 'manual' then conta_id is null
    else conta_id is not null and categoria_id is not null and dia is not null end);
create index on public.contas_fixas (conta_id);

-- Confere o tipo da conta e marca desde quando o app lanca sozinho (meses anteriores nao sao lancados).
create function public.validar_conta_fixa() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare c record;
begin
  if new.pagamento = 'manual' then new.automatico_desde := null; return new; end if;
  select tipo, caixa_id into c from public.contas where id = new.conta_id;
  if c.tipo is distinct from (case new.pagamento when 'cartao' then 'cartao' else 'conta' end) then
    raise exception 'A conta escolhida não combina com a forma de pagamento';
  end if;
  new.caixa_id := c.caixa_id; -- o gasto sai do caixa dono da conta
  if tg_op = 'INSERT' or old.pagamento = 'manual' then
    new.automatico_desde := (now() at time zone 'America/Sao_Paulo')::date;
  else
    new.automatico_desde := old.automatico_desde;
  end if;
  return new;
end $$;
create trigger validar_conta_fixa before insert or update on public.contas_fixas
  for each row execute function public.validar_conta_fixa();
revoke all on function public.validar_conta_fixa() from public, anon, authenticated;

-- O que o app ja lancou sozinho. Se alguem apagar o lancamento, ele nao volta.
create table public.lancadas_sozinhas (
  conta_fixa_id uuid not null references public.contas_fixas(id) on delete cascade,
  competencia date not null,
  primary key (conta_fixa_id, competencia)
);
alter table public.lancadas_sozinhas enable row level security;
revoke all on public.lancadas_sozinhas from anon, authenticated;
grant select on public.lancadas_sozinhas to authenticated;
create policy membros_veem on public.lancadas_sozinhas for select to authenticated using ((select privado.e_membro()));
grant select on public.contas, public.lancadas_sozinhas to service_role;
grant usage on schema privado to service_role;

create function privado.dia_no_mes(mes date, dia int) returns date
language sql immutable set search_path = '' as $$
  select mes + least(dia, extract(day from mes + interval '1 month - 1 day')::int) - 1
$$;
-- Mesma regra de docs/financas.js: compra no dia do fechamento ja vai para a proxima fatura.
create function privado.fatura_de(data date, fecha int, vence int) returns date
language sql immutable set search_path = '' as $$
  with m as (select date_trunc('month', data::timestamp)::date as mes),
  f as (select case when data < privado.dia_no_mes(mes, fecha) then mes else (mes + interval '1 month')::date end as mes from m)
  select case when privado.dia_no_mes(mes, vence) > privado.dia_no_mes(mes, fecha) then mes else (mes + interval '1 month')::date end from f
$$;

-- Contas fixas em aberto ate o mes que vem.
create function privado.ocorrencias(hoje date)
returns table (id uuid, comp date, titulo text, valor bigint, vence date, lembra date, variavel boolean, informado bigint,
  avisar_user uuid, categoria_id uuid, pagamento text, conta_id uuid, conta text, dia_fechamento int, dia_vencimento int, sozinha boolean)
language sql stable security invoker set search_path = '' as $$
  select f.id, m.comp,
    f.nome || case when f.parcela_inicial is null then '' else ' ' ||
      (f.parcela_inicial + (extract(year from age(m.comp, f.inicio)) * 12 + extract(month from age(m.comp, f.inicio)))::int) || '/' ||
      (f.parcela_inicial + (extract(year from age(f.fim, f.inicio)) * 12 + extract(month from age(f.fim, f.inicio)))::int) end,
    coalesce(v.valor, f.valor), d.vence,
    -- Lembrete depois do dia do vencimento vale para a conta do mes seguinte.
    privado.dia_no_mes(case when f.lembrete_dia <= f.dia then m.comp else (m.comp - interval '1 month')::date end, f.lembrete_dia),
    f.valor_variavel, v.valor, f.avisar_user, f.categoria_id, f.pagamento, f.conta_id, c.nome, c.dia_fechamento, c.dia_vencimento,
    f.pagamento <> 'manual' and c.ativa and d.vence >= f.automatico_desde
      and not exists (select 1 from public.lancadas_sozinhas s where s.conta_fixa_id = f.id and s.competencia = m.comp)
  from public.contas_fixas f
  cross join lateral (
    select g::date as comp from generate_series(f.inicio::timestamp, least(f.fim, (date_trunc('month', hoje::timestamp) + interval '1 month')::date)::timestamp, interval '1 month') g
  ) m
  cross join lateral (select privado.dia_no_mes(m.comp, f.dia) as vence) d
  left join public.contas c on c.id = f.conta_id
  left join public.valores_mes v on v.conta_fixa_id = f.id and v.competencia = m.comp
  where f.ativa and f.dia is not null and not exists (
    select 1 from public.lancamentos l where l.conta_fixa_id = f.id and l.competencia = m.comp)
$$;
revoke all on function privado.dia_no_mes(date, int), privado.fatura_de(date, int, int), privado.ocorrencias(date) from public, anon;
grant execute on function privado.dia_no_mes(date, int), privado.fatura_de(date, int, int), privado.ocorrencias(date) to authenticated, service_role;

-- Avisos passam a cobrir tambem as faturas: a chave vira o id da conta fixa ou do cartao.
alter table public.avisos_enviados drop constraint avisos_enviados_conta_fixa_id_fkey;
alter table public.avisos_enviados rename column conta_fixa_id to item_id;
alter table public.avisos_enviados drop constraint avisos_enviados_tipo_check;
alter table public.avisos_enviados add constraint avisos_enviados_tipo_check check (tipo in ('valor','vence','debito','fatura'));

-- valor: informar o valor do mes; vence: pagar; debito: deixar saldo (so avisa); fatura: pagar a fatura.
drop function public.pendencias(date);
create function public.pendencias(hoje date)
returns table (user_id uuid, item_id uuid, competencia date, tipo text, nome text, valor bigint, vencimento date, conta text)
language sql stable security invoker set search_path = '' as $$
  select p.user_id, o.id, o.comp, t.tipo, o.titulo, o.valor, o.vence, o.conta
  from privado.ocorrencias(hoje) o
  join public.membros p on o.avisar_user is null or p.user_id = o.avisar_user
  cross join lateral (values
    ('valor', o.variavel and o.informado is null and hoje >= o.lembra),
    ('vence', not o.sozinha and hoje >= o.vence - 2),
    ('debito', o.sozinha and o.pagamento = 'debito' and hoje between o.vence - 2 and o.vence)
  ) t(tipo, vale)
  where t.vale
  union all
  select p.user_id, f.id, f.fatura, 'fatura', 'Fatura ' || f.nome, f.aberto, f.vence, f.nome
  from (
    select c.id, c.nome, l.fatura, privado.dia_no_mes(l.fatura, c.dia_vencimento) as vence,
      sum(case when l.tipo = 'gasto' then l.valor else -l.valor end)::bigint as aberto
    from public.contas c
    join public.lancamentos l on l.fatura is not null and c.id = case when l.tipo = 'gasto' then l.conta_id else l.conta_destino_id end
    where c.tipo = 'cartao'
    group by c.id, l.fatura
  ) f
  cross join public.membros p
  where f.aberto > 0 and hoje >= f.vence - 2
  order by 7, 5, 4
$$;
revoke all on function public.pendencias(date) from public, anon;
grant execute on function public.pendencias(date) to authenticated, service_role;

-- Lanca no dia o que e debito automatico ou cobrado no cartao. Variavel espera o valor ser informado.
create function privado.lancar_sozinhas(hoje date) returns int
language plpgsql security invoker set search_path = '' as $$
declare o record; n int := 0;
begin
  for o in select * from privado.ocorrencias(hoje) x where x.sozinha and x.vence <= hoje and (not x.variavel or x.informado is not null) loop
    insert into public.lancadas_sozinhas values (o.id, o.comp) on conflict do nothing;
    if not found then continue; end if;
    insert into public.lancamentos (tipo, valor, descricao, data, forma, conta_id, categoria_id, fatura, conta_fixa_id, competencia, criado_por)
    values ('gasto', o.valor, o.titulo, o.vence, case o.pagamento when 'cartao' then 'credito' else 'debito' end, o.conta_id, o.categoria_id,
      case o.pagamento when 'cartao' then privado.fatura_de(o.vence, o.dia_fechamento, o.dia_vencimento) end, o.id, o.comp, null)
    on conflict (conta_fixa_id, competencia) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function privado.lancar_sozinhas(date) from public, anon, authenticated;
