-- AI so'rovlari hisobi. Har yig'ishda ishga tushadi, qayta ishlatish xavfsiz.
create table if not exists public.ai_usage (
  day date not null,
  user_id uuid not null,
  n int not null default 0,
  primary key (day, user_id)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.ai_take(p_user uuid, p_user_max int, p_total_max int)
returns text language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'utc')::date;
  v_total int;
  v_n int;
begin
  perform pg_catalog.pg_advisory_xact_lock(727201);
  select coalesce(sum(u.n), 0) into v_total from public.ai_usage u where u.day = d;
  if v_total >= p_total_max then return 'total'; end if;
  select u.n into v_n from public.ai_usage u where u.day = d and u.user_id = p_user;
  if coalesce(v_n, 0) >= p_user_max then return 'user'; end if;
  insert into public.ai_usage as u (day, user_id, n) values (d, p_user, 1)
    on conflict (day, user_id) do update set n = u.n + 1;
  delete from public.ai_usage u where u.day < d - 30;
  return 'ok';
end $$;
revoke all on function public.ai_take(uuid, int, int) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, int, int) to service_role;
notify pgrst, 'reload schema';
