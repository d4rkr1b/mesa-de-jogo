-- Stats App: contas de consulta (só de leitura), por exemplo a conta geral das jogadoras.
-- Corre este ficheiro uma vez no SQL Editor do Supabase, depois do schema.sql.
-- Pode voltar a correr-se sem estragar nada.
--
-- Uma conta de consulta fica ligada à conta admin (a que tem os dados) e:
--   - vê os jogos e o plantel público (sem notas, estado físico nem data de nascimento);
--   - não grava nada na nuvem: nem nos dados da conta admin, nem em dados seus
--     (só deixa o nome de quem a está a usar, se correres também o acessos.sql);
--   - não muda a palavra-passe nem o email (é partilhada: só a conta admin a muda, na app).
-- A ligação faz-se na app, com a conta admin: Atletas → Conta e dados → Conta das jogadoras.

-- Ligações: cada conta de consulta pertence a uma conta admin.
create table if not exists public.viewers (
  viewer_id uuid primary key references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint viewers_not_self check (viewer_id <> owner_id)
);
create index if not exists viewers_owner on public.viewers (owner_id);

alter table public.viewers enable row level security;
drop policy if exists "ligações da própria conta" on public.viewers;
create policy "ligações da própria conta" on public.viewers
  for select to authenticated
  using ((select auth.uid()) in (viewer_id, owner_id));
-- só se lê diretamente; ligar, desligar e mudar a palavra-passe passam pelas funções abaixo
revoke all on public.viewers from anon, authenticated;
grant select on public.viewers to authenticated;

-- Documentos: a conta admin lê e grava os seus; a conta de consulta só lê os jogos e o plantel público da sua conta admin.
drop policy if exists "docs do próprio utilizador" on public.docs;
drop policy if exists "ler docs próprios e partilhados" on public.docs;
drop policy if exists "criar docs próprios" on public.docs;
drop policy if exists "alterar docs próprios" on public.docs;
drop policy if exists "apagar docs próprios" on public.docs;

create policy "ler docs próprios e partilhados" on public.docs
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    or (
      (key like 'game:%' or key = 'roster:public')
      and exists (select 1 from public.viewers v where v.viewer_id = (select auth.uid()) and v.owner_id = docs.user_id)
    )
  );

create policy "criar docs próprios" on public.docs
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and not exists (select 1 from public.viewers v where v.viewer_id = (select auth.uid()))
  );

create policy "alterar docs próprios" on public.docs
  for update to authenticated
  using (
    (select auth.uid()) = user_id
    and not exists (select 1 from public.viewers v where v.viewer_id = (select auth.uid()))
  )
  with check ((select auth.uid()) = user_id);

create policy "apagar docs próprios" on public.docs
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    and not exists (select 1 from public.viewers v where v.viewer_id = (select auth.uid()))
  );

-- Contas de consulta ligadas à conta que pergunta (com o email, para a app as mostrar).
create or replace function public.my_viewers()
returns table (viewer_id uuid, email text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select v.viewer_id, u.email::text, v.created_at
  from public.viewers v
  join auth.users u on u.id = v.viewer_id
  where v.owner_id = (select auth.uid())
  order by v.created_at;
$$;

-- Liga uma conta já criada (Authentication → Users → Add user) como conta de consulta de quem chama.
create or replace function public.link_viewer(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  target uuid;
  current_owner uuid;
begin
  if me is null then raise exception 'Sem sessão iniciada.'; end if;
  if exists (select 1 from public.viewers where viewer_id = me) then
    raise exception 'Uma conta de consulta não pode ligar outras contas.';
  end if;
  select id into target from auth.users where lower(email) = lower(trim(p_email));
  if target is null then
    raise exception 'Não existe nenhuma conta com o email %. Cria-a primeiro no Supabase (Authentication → Users → Add user).', trim(p_email);
  end if;
  if target = me then raise exception 'Esse é o email da tua conta.'; end if;
  select owner_id into current_owner from public.viewers where viewer_id = target;
  if current_owner = me then return target; end if;
  if current_owner is not null then raise exception 'Essa conta já é de consulta de outra conta.'; end if;
  if exists (select 1 from public.docs where user_id = target and not deleted) then
    raise exception 'Essa conta já tem dados próprios, por isso não pode ser só de consulta.';
  end if;
  if exists (select 1 from public.viewers where owner_id = target) then
    raise exception 'Essa conta tem contas de consulta ligadas, por isso não pode ser só de consulta.';
  end if;
  insert into public.viewers (viewer_id, owner_id) values (target, me);
  return target;
end;
$$;

-- Desliga uma conta de consulta: deixa de ver os dados (a conta continua a existir no Supabase).
create or replace function public.unlink_viewer(p_viewer uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.viewers where viewer_id = p_viewer and owner_id = auth.uid();
  if not found then raise exception 'Essa conta não é uma conta de consulta tua.'; end if;
end;
$$;

-- Muda a palavra-passe de uma conta de consulta e termina as sessões abertas nela
-- (quem tinha a palavra-passe antiga tem de voltar a entrar com a nova).
-- Devolve true se as sessões foram terminadas.
create or replace function public.set_viewer_password(p_viewer uuid, p_password text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  ended boolean := true;
begin
  if not exists (select 1 from public.viewers where viewer_id = p_viewer and owner_id = auth.uid()) then
    raise exception 'Essa conta não é uma conta de consulta tua.';
  end if;
  if p_password is null or length(p_password) < 8 then
    raise exception 'A palavra-passe tem de ter pelo menos 8 caracteres.';
  end if;
  -- bcrypt com custo 10, o mesmo que o Supabase usa
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = p_viewer;
  begin
    delete from auth.sessions where user_id = p_viewer;
  exception when others then
    ended := false;
  end;
  return ended;
end;
$$;

revoke all on function public.my_viewers() from public, anon;
revoke all on function public.link_viewer(text) from public, anon;
revoke all on function public.unlink_viewer(uuid) from public, anon;
revoke all on function public.set_viewer_password(uuid, text) from public, anon;
grant execute on function public.my_viewers() to authenticated;
grant execute on function public.link_viewer(text) to authenticated;
grant execute on function public.unlink_viewer(uuid) to authenticated;
grant execute on function public.set_viewer_password(uuid, text) to authenticated;

-- A conta de consulta é partilhada: não pode mudar a palavra-passe, o email nem o telefone por si.
-- (Só trava os pedidos que chegam pelo serviço de contas do Supabase; a função acima e o SQL Editor continuam a poder.)
create or replace function public.viewer_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if session_user = 'supabase_auth_admin'
     and exists (select 1 from public.viewers where viewer_id = old.id)
     and (new.encrypted_password is distinct from old.encrypted_password
          or new.email is distinct from old.email
          or new.email_change is distinct from old.email_change
          or new.phone is distinct from old.phone) then
    raise exception 'A conta de consulta não pode mudar a palavra-passe nem o email. Pede à conta admin.';
  end if;
  return new;
end;
$$;
revoke all on function public.viewer_guard() from public, anon, authenticated;

drop trigger if exists viewer_guard on auth.users;
create trigger viewer_guard
  before update on auth.users
  for each row execute function public.viewer_guard();
