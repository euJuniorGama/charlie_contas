-- Conta fixa pode ser cadastrada sem o dia do vencimento. Enquanto faltar o dia, ela nao gera aviso nenhum.
alter table public.contas_fixas alter column dia drop not null;
alter table public.contas_fixas add constraint contas_fixas_variavel_com_dia check (not valor_variavel or dia is not null);

create or replace function public.pendencias(hoje date)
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
    where f.ativa and f.dia is not null and not exists (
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
