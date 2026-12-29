-- Foto de perfil, ja reduzida pelo app. Fica no banco: so os membros veem, e cada pessoa so muda a sua.
create table public.fotos (
  user_id uuid primary key default auth.uid() references public.membros(user_id) on delete cascade,
  imagem text not null check (imagem ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and length(imagem) <= 200000)
);
alter table public.fotos enable row level security;
revoke all on public.fotos from anon, authenticated;
grant select, insert, update, delete on public.fotos to authenticated;
create policy ver on public.fotos for select to authenticated using ((select privado.e_membro()));
create policy criar on public.fotos for insert to authenticated with check (user_id = (select auth.uid()) and (select privado.e_membro()));
create policy trocar on public.fotos for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select privado.e_membro()));
create policy tirar on public.fotos for delete to authenticated using (user_id = (select auth.uid()));
