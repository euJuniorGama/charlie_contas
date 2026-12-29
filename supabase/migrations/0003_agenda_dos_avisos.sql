-- Das 9h as 20h de Brasilia, de hora em hora. Cada aviso sai uma vez por pessoa; as outras horas cobrem falhas e cadastros do dia.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('avisos-contas', '0 12-23 * * *', $$
  select net.http_post(
    url := 'https://guoyvyfygdurpgcqnkkm.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('content-type', 'application/json', 'x-segredo', (select segredo from public.config_push)),
    body := '{}'::jsonb, timeout_milliseconds := 30000)
$$);
