-- Agenda (so no Supabase, usa pg_cron): de hora em hora, 5 minutos antes dos avisos. A data vale pelo horario de Brasilia.
select cron.schedule('lancar-sozinhas', '55 * * * *', $$ select privado.lancar_sozinhas((now() at time zone 'America/Sao_Paulo')::date) $$);
