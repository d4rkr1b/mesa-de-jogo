-- Stats App: registo de quem usa a conta das jogadoras.
-- Corre este ficheiro uma vez no SQL Editor do Supabase, depois do consulta.sql.
-- Pode voltar a correr-se sem estragar nada (o registo que já existe fica).
--
-- A conta das jogadoras é partilhada, por isso a app pergunta o nome a quem entra e guarda aqui:
-- o nome escolhido, a hora, o tipo de aparelho e se a app está instalada. Mais nada.
--   - a conta de consulta só acrescenta visitas ao registo da sua conta admin: não o lê, não o muda, não o apaga;
--   - a conta admin vê o registo na app (Atletas → Acessos) e pode apagá-lo.

create table if not exists public.acessos (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  viewer_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  device text,
  installed boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists acessos_owner_at on public.acessos (owner_id, at desc);
create index if not exists acessos_viewer_at on public.acessos (viewer_id, at desc);

-- ninguém mexe na tabela diretamente: passa tudo pelas funções abaixo
alter table public.acessos enable row level security;
revoke all on public.acessos from anon, authenticated;

-- A conta de consulta regista uma visita. A hora é a do servidor e a conta admin é a da ligação.
create or replace function public.log_access(p_name text, p_device text default null, p_installed boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  target uuid;
  who text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 60);
  dev text := case when p_device in ('Telemóvel', 'Tablet', 'Computador') then p_device end;
begin
  select owner_id into target from public.viewers where viewer_id = me;
  if target is null then raise exception 'Só a conta de consulta regista visitas.'; end if;
  if who = '' then raise exception 'Falta o nome.'; end if;
  -- a mesma pessoa no mesmo tipo de aparelho há menos de 10 minutos é a mesma visita
  if exists (
    select 1 from public.acessos a
    where a.viewer_id = me and a.name = who and a.device is not distinct from dev and a.at > now() - interval '10 minutes'
  ) then return; end if;
  -- travão, para ninguém encher o registo de propósito
  if (select count(*) from public.acessos a where a.viewer_id = me and a.at > now() - interval '1 hour') >= 300 then return; end if;
  insert into public.acessos (owner_id, viewer_id, name, device, installed)
  values (target, me, who, dev, coalesce(p_installed, false));
end;
$$;

-- As visitas mais recentes às contas de consulta de quem pergunta.
create or replace function public.my_accesses()
returns table (name text, device text, installed boolean, at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.name, a.device, a.installed, a.at
  from public.acessos a
  where a.owner_id = (select auth.uid())
  order by a.at desc, a.id desc
  limit 1000;
$$;

-- Apaga o registo de quem chama.
create or replace function public.clear_accesses()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.acessos where owner_id = (select auth.uid());
$$;

revoke all on function public.log_access(text, text, boolean) from public, anon;
revoke all on function public.my_accesses() from public, anon;
revoke all on function public.clear_accesses() from public, anon;
grant execute on function public.log_access(text, text, boolean) to authenticated;
grant execute on function public.my_accesses() to authenticated;
grant execute on function public.clear_accesses() to authenticated;
