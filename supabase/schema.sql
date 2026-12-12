-- =====================================================================
-- QEZEK — схема базы для Supabase (PostgreSQL 15+)
-- Запуск: Supabase Dashboard → SQL Editor → вставить файл целиком → Run.
-- Скрипт можно запускать повторно на пустом проекте; на проекте с данными — только новые блоки.
--
-- Принципы:
--  * Один проект Supabase, много салонов. Каждая строка несёт tenant_id.
--  * Row Level Security на всех таблицах: пользователь видит только салоны,
--    в которых у него есть роль (owner / admin / master).
--  * Анонимный клиент (страница записи) НЕ имеет доступа к таблицам.
--    Он вызывает только функции public_* (security definer), которые
--    отдают минимум данных и проверяют всё на сервере.
--  * Двойная запись к одному мастеру невозможна: EXCLUDE-ограничение в базе.
-- =====================================================================

create extension if not exists btree_gist;
create extension if not exists pgcrypto;
create extension if not exists citext;

-- ---------- helpers ----------
create or replace function public.hm_to_min(p text) returns int
language sql immutable as $$
  select case when coalesce(p,'') ~ '^\d{1,2}:\d{2}$'
    then split_part(p,':',1)::int*60 + split_part(p,':',2)::int end
$$;

create or replace function public.norm_phone(p text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p,''),'\D','','g');
begin
  if length(d)=11 and left(d,1)='8' then d := '7'||substr(d,2); end if;
  if length(d)=10 then d := '7'||d; end if;
  return d;
end $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- ---------- tables ----------
create table if not exists public.tenants (
  id          text primary key default gen_random_uuid()::text,
  slug        citext not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name        text not null check (length(name) between 1 and 120),
  city        text,
  address     text,
  phone       text,
  description text,
  timezone    text not null default 'Asia/Almaty',
  plan        text not null default 'start' check (plan in ('start','pro','net')),
  -- open, close, step, notice, horizon, autoConfirm, cancelH, lang, templates
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.memberships (
  tenant_id  text not null references public.tenants(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('owner','admin','master')),
  staff_id   text,                       -- для роли master: чей календарь
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table if not exists public.staff (
  id         text primary key default gen_random_uuid()::text,
  tenant_id  text not null references public.tenants(id) on delete cascade,
  name       text not null,
  role       text,
  bio        text,
  phone      text,
  color      text default '#C4F36B',
  active     boolean not null default true,
  photo_url  text,                         -- data URL (MVP) или ссылка Supabase Storage
  schedule   jsonb not null default '[]'::jsonb,  -- 7 элементов, индекс = день недели (0 = вс)
  days_off   date[] not null default '{}',
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.services (
  id           text primary key default gen_random_uuid()::text,
  tenant_id    text not null references public.tenants(id) on delete cascade,
  name         text not null,
  category     text,
  description  text,
  duration_min int not null check (duration_min between 5 and 600),
  price_kzt    int not null check (price_kzt >= 0),
  online       boolean not null default true,
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.staff_services (
  tenant_id  text not null references public.tenants(id) on delete cascade,
  staff_id   text not null references public.staff(id) on delete cascade,
  service_id text not null references public.services(id) on delete cascade,
  primary key (staff_id, service_id)
);

create table if not exists public.clients (
  id          text primary key default gen_random_uuid()::text,
  tenant_id   text not null references public.tenants(id) on delete cascade,
  name        text not null,
  phone       text,
  note        text,
  tg_chat_id  bigint,                     -- привязка Telegram (/start <токен записи>)
  created_at  timestamptz not null default now(),
  unique (tenant_id, phone)
);

create table if not exists public.bookings (
  id           text primary key default gen_random_uuid()::text,
  tenant_id    text not null references public.tenants(id) on delete cascade,
  code         text not null default upper(substr(encode(gen_random_bytes(4),'hex'),1,6)),
  manage_token text not null unique default encode(gen_random_bytes(16),'hex'),
  client_id    text references public.clients(id) on delete set null,
  staff_id     text not null references public.staff(id),
  service_id   text references public.services(id) on delete set null,
  date         date not null,
  start_min    int  not null check (start_min between 0 and 1439),
  dur_min      int  not null check (dur_min between 5 and 600),
  price_kzt    int  not null default 0,
  status       text not null default 'confirmed'
               check (status in ('pending','confirmed','arrived','done','cancelled','noshow')),
  source       text not null default 'admin' check (source in ('online','admin','walkin')),
  note         text,
  starts_at    timestamp generated always as (date + start_min * interval '1 minute') stored,
  ends_at      timestamp generated always as (date + (start_min + dur_min) * interval '1 minute') stored,
  reminded_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tenant_id, code),
  -- ГЛАВНАЯ ЗАЩИТА: два активных визита одного мастера не могут пересекаться.
  -- Даже если два клиента нажмут «Записаться» в одну миллисекунду, вторая вставка упадёт.
  constraint no_double_booking exclude using gist (
    staff_id with =, tsrange(starts_at, ends_at) with &&
  ) where (status in ('pending','confirmed','arrived','done'))
);
create index if not exists bookings_tenant_date on public.bookings (tenant_id, date);
drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings
  for each row execute function public.touch_updated_at();

-- Каналы уведомлений салона. Секреты (токены WhatsApp / Telegram) здесь НЕ хранятся:
-- они лежат в переменных окружения Edge Function (supabase secrets set ...).
create table if not exists public.integrations (
  tenant_id  text not null references public.tenants(id) on delete cascade,
  channel    text not null check (channel in ('whatsapp','telegram')),
  enabled    boolean not null default false,
  config     jsonb not null default '{}'::jsonb,   -- owner_chat_id и т.п., без секретов
  updated_at timestamptz not null default now(),
  primary key (tenant_id, channel)
);

create table if not exists public.message_outbox (
  id          text primary key default gen_random_uuid()::text,
  tenant_id   text not null references public.tenants(id) on delete cascade,
  booking_id  text references public.bookings(id) on delete cascade,
  channel     text not null check (channel in ('whatsapp','telegram')),
  event       text not null check (event in ('created','cancelled','moved','reminder','owner_new')),
  recipient   text,
  body        text,
  status      text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  attempts    int not null default 0,
  last_error  text,
  send_after  timestamptz not null default now(),
  sent_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists outbox_queue on public.message_outbox (status, send_after);

-- ---------- role checks (security definer, чтобы не зациклить RLS) ----------
create or replace function public.has_role(p_tenant text, p_roles text[] default array['owner','admin','master'])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships
                 where tenant_id = p_tenant and user_id = auth.uid() and role = any(p_roles))
$$;

create or replace function public.my_staff_id(p_tenant text)
returns text language sql stable security definer set search_path = public as $$
  select staff_id from memberships where tenant_id = p_tenant and user_id = auth.uid()
$$;

-- ---------- Row Level Security ----------
alter table public.tenants        enable row level security;
alter table public.memberships    enable row level security;
alter table public.staff          enable row level security;
alter table public.services       enable row level security;
alter table public.staff_services enable row level security;
alter table public.clients        enable row level security;
alter table public.bookings       enable row level security;
alter table public.integrations   enable row level security;
alter table public.message_outbox enable row level security;

-- анонимным посетителям таблицы недоступны совсем
revoke all on all tables in schema public from anon;

drop policy if exists t_sel on public.tenants;
create policy t_sel on public.tenants for select to authenticated using (has_role(id));
drop policy if exists t_upd on public.tenants;
create policy t_upd on public.tenants for update to authenticated
  using (has_role(id, array['owner','admin'])) with check (has_role(id, array['owner','admin']));

drop policy if exists m_sel on public.memberships;
create policy m_sel on public.memberships for select to authenticated
  using (user_id = auth.uid() or has_role(tenant_id, array['owner','admin']));
-- изменение ролей — только через функции add_member / remove_member

-- справочники: читают все сотрудники салона, меняют owner/admin
do $$ declare tb text; begin
  foreach tb in array array['staff','services','staff_services'] loop
    execute format('drop policy if exists %1$s_sel on public.%1$s', tb);
    execute format('create policy %1$s_sel on public.%1$s for select to authenticated using (has_role(tenant_id))', tb);
    execute format('drop policy if exists %1$s_wr on public.%1$s', tb);
    execute format('create policy %1$s_wr on public.%1$s for all to authenticated using (has_role(tenant_id, array[''owner'',''admin''])) with check (has_role(tenant_id, array[''owner'',''admin'']))', tb);
  end loop;
end $$;

-- клиенты: owner/admin — все; мастер — только свои клиенты
drop policy if exists c_sel on public.clients;
create policy c_sel on public.clients for select to authenticated using (
  has_role(tenant_id, array['owner','admin'])
  or (has_role(tenant_id, array['master']) and exists (
      select 1 from bookings b where b.client_id = clients.id and b.staff_id = my_staff_id(clients.tenant_id)))
);
drop policy if exists c_wr on public.clients;
create policy c_wr on public.clients for all to authenticated
  using (has_role(tenant_id, array['owner','admin'])) with check (has_role(tenant_id, array['owner','admin']));

-- записи: owner/admin — все; мастер видит и меняет статус только своих
drop policy if exists b_sel on public.bookings;
create policy b_sel on public.bookings for select to authenticated using (
  has_role(tenant_id, array['owner','admin']) or staff_id = my_staff_id(tenant_id));
drop policy if exists b_ins on public.bookings;
create policy b_ins on public.bookings for insert to authenticated
  with check (has_role(tenant_id, array['owner','admin']));
drop policy if exists b_upd on public.bookings;
create policy b_upd on public.bookings for update to authenticated
  using (has_role(tenant_id, array['owner','admin']) or staff_id = my_staff_id(tenant_id))
  with check (has_role(tenant_id, array['owner','admin']) or staff_id = my_staff_id(tenant_id));
drop policy if exists b_del on public.bookings;
create policy b_del on public.bookings for delete to authenticated using (has_role(tenant_id, array['owner']));

drop policy if exists i_all on public.integrations;
create policy i_all on public.integrations for all to authenticated
  using (has_role(tenant_id, array['owner','admin'])) with check (has_role(tenant_id, array['owner','admin']));
drop policy if exists o_sel on public.message_outbox;
create policy o_sel on public.message_outbox for select to authenticated using (has_role(tenant_id, array['owner','admin']));

-- ---------- slot validation (internal) ----------
create or replace function public._check_slot(p_tenant text, p_staff text, p_service text, p_date date, p_start int, p_ignore text default null)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  t tenants; s services; m staff; d jsonb; v_from int; v_to int; v_bf int; v_bt int;
  v_now timestamp; v_notice int; v_horizon int;
begin
  select * into t from tenants where id = p_tenant;
  select * into s from services where id = p_service and tenant_id = p_tenant;
  if not found then raise exception 'bad_service'; end if;
  select * into m from staff where id = p_staff and tenant_id = p_tenant and active;
  if not found then raise exception 'bad_staff'; end if;
  if not exists (select 1 from staff_services where staff_id = m.id and service_id = s.id) then raise exception 'bad_staff'; end if;

  v_now := now() at time zone t.timezone;
  v_notice  := coalesce((t.settings->>'notice')::int, 1);
  v_horizon := coalesce((t.settings->>'horizon')::int, 30);
  if p_date + p_start * interval '1 minute' < v_now + v_notice * interval '1 hour' then raise exception 'too_soon'; end if;
  if p_date > v_now::date + v_horizon then raise exception 'too_far'; end if;
  if p_date = any(m.days_off) then raise exception 'slot_taken'; end if;

  d := m.schedule -> extract(dow from p_date)::int;
  if d is null or not coalesce((d->>'on')::boolean, false) then raise exception 'slot_taken'; end if;
  v_from := hm_to_min(d->>'from'); v_to := hm_to_min(d->>'to');
  v_bf := hm_to_min(d->>'bf');     v_bt := hm_to_min(d->>'bt');
  if p_start < v_from or p_start + s.duration_min > v_to then raise exception 'slot_taken'; end if;
  if v_bf is not null and v_bt is not null and p_start < v_bt and p_start + s.duration_min > v_bf then raise exception 'slot_taken'; end if;
  return s.duration_min;
end $$;
revoke execute on function public._check_slot(text,text,text,date,int,text) from public, anon, authenticated;

create or replace function public._booking_json(b bookings) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'code', b.code, 'manage_token', b.manage_token, 'status', b.status,
    'date', b.date, 'start_min', b.start_min, 'dur_min', b.dur_min, 'price_kzt', b.price_kzt,
    'staff_id', b.staff_id, 'service_id', b.service_id,
    'salon_slug', (select slug from tenants where id = b.tenant_id))
$$;
revoke execute on function public._booking_json(bookings) from public, anon, authenticated;

-- ---------- PUBLIC API для страницы записи (anon) ----------
create or replace function public.public_salon(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tenants;
begin
  select * into t from tenants where slug = p_slug;
  if not found then return null; end if;
  return jsonb_build_object(
    'tenant', jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'city', t.city, 'address', t.address,
              'phone', t.phone, 'description', t.description, 'settings', t.settings - 'templates'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category,
              'description', s.description, 'duration_min', s.duration_min, 'price_kzt', s.price_kzt) order by s.sort, s.name)
              from services s where s.tenant_id = t.id and s.online), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'bio', m.bio,
              'photo_url', m.photo_url, 'color', m.color, 'schedule', m.schedule, 'days_off', m.days_off,
              'services', (select coalesce(jsonb_agg(ss.service_id), '[]'::jsonb) from staff_services ss where ss.staff_id = m.id))
              order by m.sort, m.name) from staff m where m.tenant_id = t.id and m.active), '[]'::jsonb),
    -- только занятые интервалы: без имён и телефонов
    'busy', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'staff_id', b.staff_id, 'date', b.date,
              'start_min', b.start_min, 'dur_min', b.dur_min))
              from bookings b where b.tenant_id = t.id and b.status in ('pending','confirmed','arrived','done')
              and b.date between current_date - 1 and current_date + 92), '[]'::jsonb)
  );
end $$;

create or replace function public.public_create_booking(
  p_slug text, p_service text, p_staff text, p_date date, p_start int,
  p_name text, p_phone text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare t tenants; v_dur int; v_price int; v_phone text := norm_phone(p_phone); v_client text; b bookings;
begin
  select * into t from tenants where slug = p_slug;
  if not found then raise exception 'salon_not_found'; end if;
  if v_phone !~ '^7[0-9]{10}$' then raise exception 'bad_phone'; end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then raise exception 'bad_name'; end if;
  if not exists (select 1 from services where id = p_service and tenant_id = t.id and online) then raise exception 'bad_service'; end if;
  v_dur := _check_slot(t.id, p_staff, p_service, p_date, p_start);
  select price_kzt into v_price from services where id = p_service;

  -- антиспам: не больше 3 будущих активных записей на один номер в салоне
  if (select count(*) from bookings x join clients y on y.id = x.client_id
      where x.tenant_id = t.id and y.phone = v_phone and x.date >= current_date
        and x.status in ('pending','confirmed')) >= 3 then
    raise exception 'too_many';
  end if;

  insert into clients (tenant_id, name, phone) values (t.id, trim(p_name), v_phone)
  on conflict (tenant_id, phone) do update set name = excluded.name
  returning id into v_client;

  begin
    insert into bookings (tenant_id, client_id, staff_id, service_id, date, start_min, dur_min, price_kzt, status, source, note)
    values (t.id, v_client, p_staff, p_service, p_date, p_start, v_dur, v_price,
            case when coalesce((t.settings->>'autoConfirm')::boolean, true) then 'confirmed' else 'pending' end,
            'online', left(p_note, 500))
    returning * into b;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;
  return _booking_json(b);
end $$;

create or replace function public.public_booking_by_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b bookings;
begin
  if length(coalesce(p_token,'')) < 24 then return null; end if;
  select * into b from bookings where manage_token = p_token;
  if not found then return null; end if;
  return _booking_json(b);
end $$;

create or replace function public.public_find_booking(p_slug text, p_code text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b bookings;
begin
  select bk.* into b from bookings bk join tenants t on t.id = bk.tenant_id join clients c on c.id = bk.client_id
   where t.slug = p_slug and bk.code = upper(trim(p_code)) and c.phone = norm_phone(p_phone);
  if not found then return null; end if;
  return _booking_json(b);
end $$;

create or replace function public.public_cancel_by_token(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b bookings; t tenants;
begin
  select * into b from bookings where manage_token = p_token for update;
  if not found then raise exception 'not_found'; end if;
  select * into t from tenants where id = b.tenant_id;
  if b.status not in ('pending','confirmed') then raise exception 'not_allowed'; end if;
  if b.starts_at - coalesce((t.settings->>'cancelH')::int, 0) * interval '1 hour' < now() at time zone t.timezone then
    raise exception 'too_late';
  end if;
  update bookings set status = 'cancelled' where id = b.id returning * into b;
  return _booking_json(b);
end $$;

create or replace function public.public_reschedule_by_token(p_token text, p_date date, p_start int, p_staff text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare b bookings; t tenants;
begin
  select * into b from bookings where manage_token = p_token for update;
  if not found then raise exception 'not_found'; end if;
  select * into t from tenants where id = b.tenant_id;
  if b.status not in ('pending','confirmed') then raise exception 'not_allowed'; end if;
  if b.starts_at - coalesce((t.settings->>'cancelH')::int, 0) * interval '1 hour' < now() at time zone t.timezone then
    raise exception 'too_late';
  end if;
  perform _check_slot(t.id, p_staff, b.service_id, p_date, p_start);
  begin
    update bookings set date = p_date, start_min = p_start, staff_id = p_staff where id = b.id returning * into b;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;
  return _booking_json(b);
end $$;

create or replace function public.slug_available(p_slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_slug ~ '^[a-z0-9][a-z0-9-]{2,39}$' and not exists (select 1 from tenants where slug = p_slug)
$$;

grant execute on function public.public_salon(text), public.public_create_booking(text,text,text,date,int,text,text,text),
  public.public_booking_by_token(text), public.public_find_booking(text,text,text),
  public.public_cancel_by_token(text), public.public_reschedule_by_token(text,date,int,text),
  public.slug_available(text) to anon, authenticated;

-- ---------- accounts: салон и роли ----------
create or replace function public.create_tenant(p_name text, p_slug text, p_city text default null, p_phone text default null)
returns text language plpgsql volatile security definer set search_path = public as $$
declare v_id text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from memberships where user_id = auth.uid() and role = 'owner') >= 5 then raise exception 'too_many_salons'; end if;
  if not slug_available(p_slug) then raise exception 'slug_taken'; end if;
  insert into tenants (name, slug, city, phone, settings)
  values (p_name, p_slug, p_city, norm_phone(p_phone),
          jsonb_build_object('open','09:00','close','21:00','step',30,'notice',1,'horizon',30,'autoConfirm',true,'cancelH',3,'lang','ru'))
  returning id into v_id;
  insert into memberships (tenant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into integrations (tenant_id, channel) values (v_id, 'whatsapp'), (v_id, 'telegram');
  return v_id;
end $$;

create or replace function public.list_members(p_tenant text)
returns table (user_id uuid, email text, role text, staff_id text)
language sql stable security definer set search_path = public, auth as $$
  select m.user_id, u.email::text, m.role, m.staff_id
  from memberships m join auth.users u on u.id = m.user_id
  where m.tenant_id = p_tenant and has_role(p_tenant, array['owner','admin'])
$$;

-- добавить сотрудника, который уже зарегистрировался в QEZEK
create or replace function public.add_member(p_tenant text, p_email text, p_role text, p_staff text default null)
returns void language plpgsql volatile security definer set search_path = public, auth as $$
declare v_user uuid;
begin
  if not has_role(p_tenant, array['owner']) then raise exception 'forbidden'; end if;
  if p_role not in ('admin','master') then raise exception 'bad_role'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'user_not_found'; end if;
  insert into memberships (tenant_id, user_id, role, staff_id) values (p_tenant, v_user, p_role, p_staff)
  on conflict (tenant_id, user_id) do update set role = excluded.role, staff_id = excluded.staff_id
  where memberships.role <> 'owner';
end $$;

create or replace function public.remove_member(p_tenant text, p_user uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not has_role(p_tenant, array['owner']) then raise exception 'forbidden'; end if;
  delete from memberships where tenant_id = p_tenant and user_id = p_user and role <> 'owner';
end $$;

grant execute on function public.create_tenant(text,text,text,text), public.list_members(text),
  public.add_member(text,text,text,text), public.remove_member(text,uuid) to authenticated;
revoke execute on function public.create_tenant(text,text,text,text), public.list_members(text),
  public.add_member(text,text,text,text), public.remove_member(text,uuid) from anon;

-- ---------- уведомления: событие → очередь (в той же транзакции) ----------
create or replace function public.queue_booking_messages() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_event text; r record;
begin
  if tg_op = 'INSERT' then v_event := 'created';
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then v_event := 'cancelled';
  elsif (new.date, new.start_min, new.staff_id) is distinct from (old.date, old.start_min, old.staff_id) then v_event := 'moved';
  else return new; end if;

  for r in select channel, config from integrations where tenant_id = new.tenant_id and enabled loop
    insert into message_outbox (tenant_id, booking_id, channel, event) values (new.tenant_id, new.id, r.channel, v_event);
    if r.channel = 'telegram' and v_event = 'created' and new.source = 'online' and (r.config->>'owner_chat_id') is not null then
      insert into message_outbox (tenant_id, booking_id, channel, event, recipient)
      values (new.tenant_id, new.id, 'telegram', 'owner_new', r.config->>'owner_chat_id');
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists bookings_queue on public.bookings;
create trigger bookings_queue after insert or update on public.bookings
  for each row execute function public.queue_booking_messages();

-- напоминания за 2 часа: вызывать раз в 5–10 минут (pg_cron, см. SETUP.md)
create or replace function public.queue_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; b record;
begin
  for b in
    select bk.id, bk.tenant_id from bookings bk join tenants t on t.id = bk.tenant_id
    where bk.status in ('confirmed','pending') and bk.reminded_at is null
      and bk.starts_at between (now() at time zone t.timezone) and (now() at time zone t.timezone) + interval '2 hours'
  loop
    insert into message_outbox (tenant_id, booking_id, channel, event)
      select b.tenant_id, b.id, channel, 'reminder' from integrations where tenant_id = b.tenant_id and enabled;
    update bookings set reminded_at = now() where id = b.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.queue_reminders() from public, anon, authenticated;

-- ---------- realtime: синхронизация между устройствами ----------
do $$ begin
  alter publication supabase_realtime add table public.bookings, public.clients, public.staff, public.services;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- =====================================================================
-- v2. ПЛАТФОРМА: суперадминистратор создаёт учётную запись и активирует
-- подписку, администратор барбершопа сам заполняет профиль и публикует.
-- Профиль, публикация, подписка и режим доступа — независимые параметры.
-- =====================================================================
create sequence if not exists public.tenant_num_seq start 123;
-- название заполняет администратор после первого входа: пустое значение допустимо
alter table public.tenants drop constraint if exists tenants_name_check;
do $$ begin alter table public.tenants add constraint tenants_name_len check (length(name) <= 120); exception when duplicate_object then null; end $$;
alter table public.tenants add column if not exists num bigint;
alter table public.tenants alter column num set default nextval('public.tenant_num_seq');
update public.tenants set num = nextval('public.tenant_num_seq') where num is null;
do $$ begin alter table public.tenants add constraint tenants_num_key unique (num); exception when duplicate_table or duplicate_object then null; end $$;
alter table public.tenants
  add column if not exists owner_name text,
  add column if not exists whatsapp text,
  add column if not exists instagram text,
  add column if not exists telegram text,
  add column if not exists logo_url text,
  add column if not exists photos jsonb not null default '[]'::jsonb,
  add column if not exists profile_status text not null default 'NOT_COMPLETED' check (profile_status in ('NOT_COMPLETED','COMPLETED')),
  add column if not exists pub_status text not null default 'DRAFT' check (pub_status in ('DRAFT','PUBLISHED')),
  add column if not exists setup_step int not null default 0,
  add column if not exists setup_completed_at timestamptz,
  add column if not exists published_at timestamptz,
  add column if not exists sub_start date,
  add column if not exists sub_end date,
  add column if not exists access_mode text not null default 'FULL_ACCESS' check (access_mode in ('FULL_ACCESS','READ_ONLY','BLOCKED')),
  add column if not exists booking_disabled boolean not null default false;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- учётная запись администратора барбершопа (роль SHOP_ADMIN = owner в memberships)
create table if not exists public.shop_accounts (
  tenant_id  text primary key references public.tenants(id) on delete cascade,
  user_id    uuid not null unique references auth.users(id) on delete cascade,
  login      citext not null unique,
  must_change_password boolean not null default true,
  first_login_at timestamptz,
  last_login_at  timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.payments (
  id          text primary key default gen_random_uuid()::text,
  tenant_id   text not null references public.tenants(id) on delete cascade,
  amount_kzt  int not null check (amount_kzt >= 0),
  method      text not null check (method in ('transfer','cash')),
  months      int not null check (months between 1 and 36),
  period_from date not null,
  period_to   date not null,
  comment     text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create table if not exists public.access_log (
  id         bigint generated always as identity primary key,
  tenant_id  text not null references public.tenants(id) on delete cascade,
  field      text not null,
  old_value  text,
  new_value  text,
  note       text,
  actor      uuid,
  created_at timestamptz not null default now()
);
create table if not exists public.leads (
  id         text primary key default gen_random_uuid()::text,
  salon      text, name text, phone text, city text, plan text, comment text,
  status     text not null default 'new' check (status in ('new','contacted','converted','rejected')),
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
alter table public.shop_accounts   enable row level security;
alter table public.payments        enable row level security;
alter table public.access_log      enable row level security;
alter table public.leads           enable row level security;
revoke all on public.platform_admins, public.shop_accounts, public.payments, public.access_log, public.leads from anon;

create or replace function public.is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;
grant execute on function public.is_superadmin() to authenticated;

-- роль в салоне не действует, если доступ BLOCKED
create or replace function public.has_role(p_tenant text, p_roles text[] default array['owner','admin','master'])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m join tenants t on t.id = m.tenant_id
                 where m.tenant_id = p_tenant and m.user_id = auth.uid() and m.role = any(p_roles)
                   and t.access_mode <> 'BLOCKED')
$$;
-- изменять данные можно только в режиме FULL_ACCESS (READ_ONLY = только просмотр)
create or replace function public.can_write(p_tenant text, p_roles text[] default array['owner','admin'])
returns boolean language sql stable security definer set search_path = public as $$
  select has_role(p_tenant, p_roles) and exists (select 1 from tenants where id = p_tenant and access_mode = 'FULL_ACCESS')
$$;

-- политики записи: has_role → can_write
do $$ declare tb text; begin
  foreach tb in array array['staff','services','staff_services'] loop
    execute format('drop policy if exists %1$s_wr on public.%1$s', tb);
    execute format('create policy %1$s_wr on public.%1$s for all to authenticated using (can_write(tenant_id)) with check (can_write(tenant_id))', tb);
  end loop;
end $$;
drop policy if exists c_wr on public.clients;
create policy c_wr on public.clients for all to authenticated using (can_write(tenant_id)) with check (can_write(tenant_id));
drop policy if exists b_ins on public.bookings;
create policy b_ins on public.bookings for insert to authenticated with check (can_write(tenant_id));
drop policy if exists b_upd on public.bookings;
create policy b_upd on public.bookings for update to authenticated
  using (can_write(tenant_id) or (staff_id = my_staff_id(tenant_id) and can_write(tenant_id, array['master'])))
  with check (can_write(tenant_id) or (staff_id = my_staff_id(tenant_id) and can_write(tenant_id, array['master'])));
drop policy if exists b_del on public.bookings;
create policy b_del on public.bookings for delete to authenticated using (can_write(tenant_id, array['owner']));
drop policy if exists i_all on public.integrations;
create policy i_all on public.integrations for all to authenticated using (can_write(tenant_id)) with check (can_write(tenant_id));
drop policy if exists t_upd on public.tenants;
create policy t_upd on public.tenants for update to authenticated using (can_write(id)) with check (can_write(id));
-- статусы, подписку и доступ владелец менять не может: разрешены только поля профиля
revoke update on public.tenants from authenticated;
grant update (name, slug, city, address, phone, description, timezone, settings, owner_name, whatsapp, instagram, telegram, logo_url, photos)
  on public.tenants to authenticated;

-- суперадминистратор видит все барбершопы
do $$ declare tb text; begin
  foreach tb in array array['tenants','memberships','staff','services','staff_services','clients','bookings','integrations','message_outbox','shop_accounts','payments','access_log','leads'] loop
    execute format('drop policy if exists sa_sel on public.%1$s', tb);
    execute format('create policy sa_sel on public.%1$s for select to authenticated using (is_superadmin())', tb);
  end loop;
end $$;
drop policy if exists sa_upd on public.leads;
create policy sa_upd on public.leads for update to authenticated using (is_superadmin()) with check (is_superadmin());
drop policy if exists own_sel on public.shop_accounts;
create policy own_sel on public.shop_accounts for select to authenticated using (user_id = auth.uid());
drop policy if exists own_sel on public.payments;
create policy own_sel on public.payments for select to authenticated using (has_role(tenant_id, array['owner']));
grant select on public.platform_admins, public.shop_accounts, public.payments, public.access_log to authenticated;
grant select, update on public.leads to authenticated;

-- ---------- проверки ----------
create or replace function public.profile_missing(p_tenant text) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when coalesce(trim(t.name),'') = '' then 'Наименование' end,
    case when coalesce(trim(t.owner_name),'') = '' then 'ФИО владельца' end,
    case when coalesce(trim(t.city),'') = '' then 'Город' end,
    case when coalesce(trim(t.address),'') = '' then 'Адрес' end,
    case when coalesce(t.phone,'') !~ '^7[0-9]{10}$' then 'Контактный телефон' end,
    case when not exists (select 1 from staff m where m.tenant_id = t.id and m.active) then 'Хотя бы один активный мастер' end,
    case when not exists (select 1 from services s join staff_services ss on ss.service_id = s.id join staff m on m.id = ss.staff_id and m.active
                          where s.tenant_id = t.id and s.online) then 'Хотя бы одна активная услуга' end,
    case when not exists (select 1 from staff m, jsonb_array_elements(m.schedule) d where m.tenant_id = t.id and m.active
                          and coalesce((d->>'on')::boolean,false) and hm_to_min(d->>'to') > hm_to_min(d->>'from')) then 'Расписание мастеров' end
  ], null) from tenants t where t.id = p_tenant
$$;
-- раздел 6 ТЗ: все условия одновременно
create or replace function public.booking_open(p_tenant text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(t.sub_end >= (now() at time zone t.timezone)::date, false)
     and t.profile_status = 'COMPLETED' and t.pub_status = 'PUBLISHED' and not t.booking_disabled
     and cardinality(coalesce(profile_missing(t.id), '{}')) = 0
  from tenants t where t.id = p_tenant
$$;

-- запись клиента разрешена только при booking_open
create or replace function public._check_slot(p_tenant text, p_staff text, p_service text, p_date date, p_start int, p_ignore text default null)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  t tenants; s services; m staff; d jsonb; v_from int; v_to int; v_bf int; v_bt int;
  v_now timestamp; v_notice int; v_horizon int;
begin
  if not coalesce(booking_open(p_tenant), false) then raise exception 'booking_closed'; end if;
  select * into t from tenants where id = p_tenant;
  select * into s from services where id = p_service and tenant_id = p_tenant;
  if not found then raise exception 'bad_service'; end if;
  select * into m from staff where id = p_staff and tenant_id = p_tenant and active;
  if not found then raise exception 'bad_staff'; end if;
  if not exists (select 1 from staff_services where staff_id = m.id and service_id = s.id) then raise exception 'bad_staff'; end if;
  v_now := now() at time zone t.timezone;
  v_notice  := coalesce((t.settings->>'notice')::int, 1);
  v_horizon := coalesce((t.settings->>'horizon')::int, 30);
  if p_date + p_start * interval '1 minute' < v_now + v_notice * interval '1 hour' then raise exception 'too_soon'; end if;
  if p_date > v_now::date + v_horizon then raise exception 'too_far'; end if;
  if p_date = any(m.days_off) then raise exception 'slot_taken'; end if;
  d := m.schedule -> extract(dow from p_date)::int;
  if d is null or not coalesce((d->>'on')::boolean, false) then raise exception 'slot_taken'; end if;
  v_from := hm_to_min(d->>'from'); v_to := hm_to_min(d->>'to');
  v_bf := hm_to_min(d->>'bf');     v_bt := hm_to_min(d->>'bt');
  if p_start < v_from or p_start + s.duration_min > v_to then raise exception 'slot_taken'; end if;
  if v_bf is not null and v_bt is not null and p_start < v_bt and p_start + s.duration_min > v_bf then raise exception 'slot_taken'; end if;
  return s.duration_min;
end $$;
revoke execute on function public._check_slot(text,text,text,date,int,text) from public, anon, authenticated;

-- публичные данные: черновик не показывается, флаг open — итог проверки условий
create or replace function public.public_salon(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tenants;
begin
  select * into t from tenants where slug = p_slug;
  if not found then return null; end if;
  if t.pub_status <> 'PUBLISHED' then
    return jsonb_build_object('tenant', jsonb_build_object('id', t.id, 'slug', t.slug, 'name', '', 'settings', '{}'::jsonb), 'published', false, 'open', false);
  end if;
  return jsonb_build_object(
    'published', true, 'open', coalesce(booking_open(t.id), false),
    'tenant', jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'city', t.city, 'address', t.address,
              'phone', t.phone, 'description', t.description, 'whatsapp', t.whatsapp, 'instagram', t.instagram,
              'telegram', t.telegram, 'logo_url', t.logo_url, 'photos', t.photos, 'settings', t.settings - 'templates'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category,
              'description', s.description, 'duration_min', s.duration_min, 'price_kzt', s.price_kzt) order by s.sort, s.name)
              from services s where s.tenant_id = t.id and s.online), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'bio', m.bio,
              'photo_url', m.photo_url, 'color', m.color, 'schedule', m.schedule, 'days_off', m.days_off,
              'services', (select coalesce(jsonb_agg(ss.service_id), '[]'::jsonb) from staff_services ss where ss.staff_id = m.id))
              order by m.sort, m.name) from staff m where m.tenant_id = t.id and m.active), '[]'::jsonb),
    'busy', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'staff_id', b.staff_id, 'date', b.date,
              'start_min', b.start_min, 'dur_min', b.dur_min))
              from bookings b where b.tenant_id = t.id and b.status in ('pending','confirmed','arrived','done')
              and b.date between current_date - 1 and current_date + 92), '[]'::jsonb)
  );
end $$;

-- заявка с сайта (анонимно, не больше 3 в сутки с одного номера)
create or replace function public.public_create_lead(p_salon text, p_name text, p_phone text, p_city text, p_plan text, p_comment text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_phone text := norm_phone(p_phone);
begin
  if v_phone !~ '^7[0-9]{10}$' then raise exception 'bad_phone'; end if;
  if (select count(*) from leads where phone = v_phone and created_at > now() - interval '1 day') >= 3 then raise exception 'too_many'; end if;
  insert into leads (salon, name, phone, city, plan, comment)
  values (left(p_salon,120), left(p_name,80), v_phone, left(p_city,60), left(p_plan,30), left(p_comment,500));
  return true;
end $$;
grant execute on function public.public_create_lead(text,text,text,text,text,text) to anon, authenticated;

-- самостоятельная регистрация салонов отключена: аккаунты создаёт только суперадмин
revoke execute on function public.create_tenant(text,text,text,text) from authenticated;

-- ---------- суперадминистратор ----------
create or replace function public.sa_log(p_tenant text, p_field text, p_old text, p_new text, p_note text)
returns void language sql security definer set search_path = public as $$
  insert into access_log (tenant_id, field, old_value, new_value, note, actor) values (p_tenant, p_field, p_old, p_new, p_note, auth.uid())
$$;
revoke execute on function public.sa_log(text,text,text,text,text) from public, anon, authenticated;

create or replace function public.sa_next_num() returns bigint language sql volatile security definer set search_path = public as $$ select nextval('tenant_num_seq') $$;
-- вызывается Edge Function qezek-admin (service_role) после создания пользователя Auth
create or replace function public.sa_create_shop(p_num bigint, p_user uuid, p_login text, p_amount int, p_method text, p_months int,
  p_start date, p_comment text, p_actor uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_id text; v_from date := coalesce(p_start, current_date); v_to date;
begin
  v_to := (v_from + make_interval(months => p_months))::date - 1;
  insert into tenants (num, slug, name, city, sub_start, sub_end, settings)
  values (p_num, 'barber-' || lpad(p_num::text, 6, '0'), '', '', v_from, v_to,
          jsonb_build_object('open','10:00','close','21:00','step',30,'notice',1,'horizon',30,'autoConfirm',true,'cancelH',3,'lang','ru'))
  returning id into v_id;
  insert into shop_accounts (tenant_id, user_id, login) values (v_id, p_user, p_login);
  insert into memberships (tenant_id, user_id, role) values (v_id, p_user, 'owner');
  insert into integrations (tenant_id, channel) values (v_id, 'whatsapp'), (v_id, 'telegram');
  insert into payments (tenant_id, amount_kzt, method, months, period_from, period_to, comment, created_by)
  values (v_id, p_amount, p_method, p_months, v_from, v_to, p_comment, p_actor);
  insert into access_log (tenant_id, field, old_value, new_value, note, actor) values (v_id, 'account', '', 'ACTIVE · FULL_ACCESS', 'Учётная запись создана', p_actor);
  return jsonb_build_object('tenant_id', v_id, 'num', lpad(p_num::text, 6, '0'), 'login', p_login, 'sub_end', v_to);
end $$;
revoke execute on function public.sa_next_num(), public.sa_create_shop(bigint,uuid,text,int,text,int,date,text,uuid) from public, anon, authenticated;

create or replace function public.sa_add_payment(p_tenant text, p_amount int, p_method text, p_months int, p_comment text)
returns date language plpgsql volatile security definer set search_path = public as $$
declare t tenants; v_from date; v_to date; v_active boolean;
begin
  if not is_superadmin() then raise exception 'forbidden'; end if;
  select * into t from tenants where id = p_tenant for update;
  v_active := t.sub_end >= current_date;
  v_from := case when v_active then t.sub_end + 1 else current_date end;
  v_to := (v_from + make_interval(months => p_months))::date - 1;
  insert into payments (tenant_id, amount_kzt, method, months, period_from, period_to, comment, created_by)
  values (p_tenant, p_amount, p_method, p_months, v_from, v_to, p_comment, auth.uid());
  update tenants set sub_end = v_to, sub_start = case when v_active then sub_start else v_from end where id = p_tenant;
  perform sa_log(p_tenant, 'subscription', t.sub_end::text, v_to::text, 'Продление');
  return v_to;
end $$;
create or replace function public.sa_set_access(p_tenant text, p_mode text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_old text;
begin
  if not is_superadmin() then raise exception 'forbidden'; end if;
  select access_mode into v_old from tenants where id = p_tenant;
  if v_old = p_mode then return; end if;
  update tenants set access_mode = p_mode where id = p_tenant;
  perform sa_log(p_tenant, 'access', v_old, p_mode, p_note);
end $$;
create or replace function public.sa_set_booking(p_tenant text, p_disabled boolean, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_old boolean;
begin
  if not is_superadmin() then raise exception 'forbidden'; end if;
  select booking_disabled into v_old from tenants where id = p_tenant;
  update tenants set booking_disabled = p_disabled where id = p_tenant;
  perform sa_log(p_tenant, 'online_booking', case when v_old then 'OFF' else 'ON' end, case when p_disabled then 'OFF' else 'ON' end, p_note);
end $$;
create or replace function public.sa_mark_password_reset(p_tenant text, p_actor uuid) returns void
language sql volatile security definer set search_path = public as $$
  update shop_accounts set must_change_password = true where tenant_id = p_tenant;
  insert into access_log (tenant_id, field, old_value, new_value, note, actor) values (p_tenant, 'password', '', 'temporary', 'Пароль сброшен', p_actor);
$$;
revoke execute on function public.sa_mark_password_reset(text,uuid) from public, anon, authenticated;
grant execute on function public.sa_add_payment(text,int,text,int,text), public.sa_set_access(text,text,text), public.sa_set_booking(text,boolean,text) to authenticated;

-- ---------- администратор барбершопа ----------
create or replace function public.shop_me() returns jsonb
language sql stable security definer set search_path = public as $$
  -- SHOP_ADMIN (shop_accounts) или приглашённый сотрудник (memberships)
  select jsonb_build_object('tenant_id', t.id, 'num', lpad(t.num::text, 6, '0'),
    'login', coalesce(a.login::text, (select email from auth.users where id = auth.uid())), 'role', case when a.user_id is not null then 'SHOP_ADMIN' else upper(m.role) end,
    'must_change', coalesce(a.must_change_password, false), 'created_at', coalesce(a.created_at, m.created_at), 'first_login_at', a.first_login_at, 'last_login_at', a.last_login_at,
    'profile', t.profile_status, 'setup_step', t.setup_step, 'setup_completed_at', t.setup_completed_at,
    'pub', t.pub_status, 'published_at', t.published_at, 'sub_start', t.sub_start, 'sub_end', t.sub_end,
    'access', t.access_mode, 'booking_disabled', t.booking_disabled,
    'payments', case when m.role = 'owner' then coalesce((select jsonb_agg(jsonb_build_object('ts', p.created_at, 'amount', p.amount_kzt, 'method', p.method, 'months', p.months,
       'from', p.period_from, 'to', p.period_to) order by p.created_at desc) from payments p where p.tenant_id = t.id), '[]'::jsonb) else '[]'::jsonb end)
  from memberships m join tenants t on t.id = m.tenant_id
  left join shop_accounts a on a.tenant_id = t.id and a.user_id = m.user_id
  where m.user_id = auth.uid()
  order by (a.user_id is not null) desc, m.created_at
  limit 1
$$;
create or replace function public.shop_touch_login() returns void
language sql volatile security definer set search_path = public as $$
  update shop_accounts set first_login_at = coalesce(first_login_at, now()), last_login_at = now() where user_id = auth.uid()
$$;
create or replace function public.shop_password_changed() returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_t text;
begin
  update shop_accounts set must_change_password = false where user_id = auth.uid() returning tenant_id into v_t;
  if v_t is not null then insert into access_log (tenant_id, field, old_value, new_value, note, actor) values (v_t, 'password', 'temporary', 'changed', 'Пароль изменён администратором', auth.uid()); end if;
end $$;
create or replace function public.shop_save_step(p_tenant text, p_step int) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not can_write(p_tenant, array['owner']) then raise exception 'forbidden'; end if;
  update tenants set setup_step = greatest(setup_step, least(p_step, 4)) where id = p_tenant;
end $$;
create or replace function public.shop_complete_setup(p_tenant text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare miss text[];
begin
  if not can_write(p_tenant, array['owner']) then raise exception 'forbidden'; end if;
  miss := profile_missing(p_tenant);
  if cardinality(miss) > 0 then raise exception 'incomplete:%', array_to_string(miss, ', '); end if;
  update tenants set profile_status = 'COMPLETED', setup_step = 4, setup_completed_at = coalesce(setup_completed_at, now()) where id = p_tenant;
end $$;
create or replace function public.shop_publish(p_tenant text, p_on boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare miss text[];
begin
  if not can_write(p_tenant, array['owner','admin']) then raise exception 'read_only'; end if;
  if p_on then
    miss := profile_missing(p_tenant);
    if cardinality(miss) > 0 then raise exception 'incomplete:%', array_to_string(miss, ', '); end if;
    update tenants set pub_status = 'PUBLISHED', published_at = now(), profile_status = 'COMPLETED',
      setup_completed_at = coalesce(setup_completed_at, now()) where id = p_tenant;
  else
    update tenants set pub_status = 'DRAFT' where id = p_tenant;
  end if;
end $$;
grant execute on function public.shop_me(), public.shop_touch_login(), public.shop_password_changed(), public.shop_save_step(text,int),
  public.shop_complete_setup(text), public.shop_publish(text,boolean), public.profile_missing(text), public.booking_open(text) to authenticated;
revoke execute on function public.shop_me(), public.shop_touch_login(), public.shop_password_changed(), public.shop_save_step(text,int),
  public.shop_complete_setup(text), public.shop_publish(text,boolean) from anon;

-- =====================================================================
-- v3. ИНДИВИДУАЛЬНАЯ КЛИЕНТСКАЯ СТРАНИЦА: неизменяемый public_id, ссылка /shop/{public_id}
-- Ссылка и QR-код строятся только из public_id и не меняются при изменении названия и других сведений.
-- =====================================================================
create or replace function public.gen_public_id() returns text
language plpgsql volatile as $$
declare a text := 'abcdefghjkmnpqrstuvwxyz23456789'; v text; b bytea;
begin
  loop
    b := gen_random_bytes(6); v := '';
    for i in 0..5 loop v := v || substr(a, (get_byte(b, i) % length(a)) + 1, 1); end loop;
    exit when v ~ '[a-z]' and v ~ '[0-9]' and not exists (select 1 from tenants where public_id = v);
  end loop;
  return v;
end $$;
alter table public.tenants add column if not exists public_id text;
update public.tenants set public_id = gen_public_id() where public_id is null;
alter table public.tenants alter column public_id set default gen_public_id();
alter table public.tenants alter column public_id set not null;
do $$ begin alter table public.tenants add constraint tenants_public_id_key unique (public_id); exception when duplicate_table or duplicate_object then null; end $$;
do $$ begin alter table public.tenants add constraint tenants_public_id_fmt check (public_id ~ '^[a-z0-9]{6,12}$'); exception when duplicate_object then null; end $$;
-- признак из ТЗ 5.2 (зеркало booking_disabled)
alter table public.tenants add column if not exists online_booking_enabled boolean generated always as (not booking_disabled) stored;

-- public_id неизменяем: даже суперадмин и служебный ключ не могут его поменять
create or replace function public.lock_public_id() returns trigger language plpgsql as $$
begin
  if new.public_id is distinct from old.public_id then raise exception 'public_id_immutable'; end if;
  return new;
end $$;
drop trigger if exists tenants_public_id_lock on public.tenants;
create trigger tenants_public_id_lock before update on public.tenants for each row execute function public.lock_public_id();

-- поиск барбершопа по ссылке: public_id (новые ссылки) или slug (старые ссылки продолжают работать)
create or replace function public.tenant_by_key(p_key text) returns tenants
language sql stable security definer set search_path = public as $$
  select * from tenants where public_id = lower(p_key) or slug = p_key order by (public_id = lower(p_key)) desc limit 1
$$;
revoke execute on function public.tenant_by_key(text) from public, anon, authenticated;

-- ТЗ 4: просмотр страницы = профиль заполнен И опубликована; новая запись = booking_open()
create or replace function public.public_salon(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tenants;
begin
  t := tenant_by_key(p_slug);
  if t.id is null then return null; end if;
  if t.pub_status <> 'PUBLISHED' or t.profile_status <> 'COMPLETED' then
    return jsonb_build_object('tenant', jsonb_build_object('id', t.id, 'public_id', t.public_id, 'slug', t.slug, 'name', '', 'settings', '{}'::jsonb), 'published', false, 'open', false);
  end if;
  return jsonb_build_object(
    'published', true, 'open', coalesce(booking_open(t.id), false),
    'tenant', jsonb_build_object('id', t.id, 'public_id', t.public_id, 'slug', t.slug, 'name', t.name, 'city', t.city, 'address', t.address,
              'phone', t.phone, 'description', t.description, 'whatsapp', t.whatsapp, 'instagram', t.instagram,
              'telegram', t.telegram, 'logo_url', t.logo_url, 'photos', t.photos, 'settings', t.settings - 'templates'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category,
              'description', s.description, 'duration_min', s.duration_min, 'price_kzt', s.price_kzt) order by s.sort, s.name)
              from services s where s.tenant_id = t.id and s.online), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'bio', m.bio,
              'photo_url', m.photo_url, 'color', m.color, 'schedule', m.schedule, 'days_off', m.days_off,
              'services', (select coalesce(jsonb_agg(ss.service_id), '[]'::jsonb) from staff_services ss where ss.staff_id = m.id))
              order by m.sort, m.name) from staff m where m.tenant_id = t.id and m.active), '[]'::jsonb),
    'busy', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'staff_id', b.staff_id, 'date', b.date,
              'start_min', b.start_min, 'dur_min', b.dur_min))
              from bookings b where b.tenant_id = t.id and b.status in ('pending','confirmed','arrived','done')
              and b.date between current_date - 1 and current_date + 92), '[]'::jsonb)
  );
end $$;

create or replace function public.public_create_booking(
  p_slug text, p_service text, p_staff text, p_date date, p_start int,
  p_name text, p_phone text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare t tenants; v_dur int; v_price int; v_phone text := norm_phone(p_phone); v_client text; b bookings;
begin
  t := tenant_by_key(p_slug);
  if t.id is null then raise exception 'salon_not_found'; end if;
  if v_phone !~ '^7[0-9]{10}$' then raise exception 'bad_phone'; end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then raise exception 'bad_name'; end if;
  -- услуга и мастер обязаны принадлежать этому барбершопу (критерий 12)
  if not exists (select 1 from services where id = p_service and tenant_id = t.id and online) then raise exception 'bad_service'; end if;
  v_dur := _check_slot(t.id, p_staff, p_service, p_date, p_start);   -- внутри: booking_open + принадлежность мастера
  select price_kzt into v_price from services where id = p_service;
  if (select count(*) from bookings x join clients y on y.id = x.client_id
      where x.tenant_id = t.id and y.phone = v_phone and x.date >= current_date and x.status in ('pending','confirmed')) >= 3 then
    raise exception 'too_many';
  end if;
  insert into clients (tenant_id, name, phone) values (t.id, trim(p_name), v_phone)
  on conflict (tenant_id, phone) do update set name = excluded.name returning id into v_client;
  begin
    insert into bookings (tenant_id, client_id, staff_id, service_id, date, start_min, dur_min, price_kzt, status, source, note)
    values (t.id, v_client, p_staff, p_service, p_date, p_start, v_dur, v_price,
            case when coalesce((t.settings->>'autoConfirm')::boolean, true) then 'confirmed' else 'pending' end, 'online', left(p_note, 500))
    returning * into b;
  exception when exclusion_violation then raise exception 'slot_taken';
  end;
  return _booking_json(b);
end $$;

create or replace function public.public_find_booking(p_slug text, p_code text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b bookings; t tenants;
begin
  t := tenant_by_key(p_slug);
  select bk.* into b from bookings bk join clients c on c.id = bk.client_id
   where bk.tenant_id = t.id and bk.code = upper(trim(p_code)) and c.phone = norm_phone(p_phone);
  if not found then return null; end if;
  return _booking_json(b);
end $$;

-- ссылка управления записью ведёт на страницу по public_id
create or replace function public._booking_json(b bookings) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'code', b.code, 'manage_token', b.manage_token, 'status', b.status,
    'date', b.date, 'start_min', b.start_min, 'dur_min', b.dur_min, 'price_kzt', b.price_kzt,
    'staff_id', b.staff_id, 'service_id', b.service_id,
    'salon_slug', (select public_id from tenants where id = b.tenant_id))
$$;
revoke execute on function public._booking_json(bookings) from public, anon, authenticated;

-- ТЗ 3.4: публикация — только при выполнении всех 8 условий
create or replace function public.publish_missing(p_tenant text) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(profile_missing(p_tenant), '{}') || array_remove(array[
    case when not exists (select 1 from staff_services ss join staff m on m.id = ss.staff_id and m.active join services s on s.id = ss.service_id and s.online
                          where ss.tenant_id = p_tenant) then 'Мастер связан с услугами' end,
    case when coalesce(t.sub_end, '1900-01-01') < (now() at time zone t.timezone)::date then 'Подписка активна' end,
    case when t.access_mode <> 'FULL_ACCESS' then 'Есть право редактирования' end,
    case when t.booking_disabled then 'Онлайн-запись не отключена суперадминистратором' end], null)
  from tenants t where t.id = p_tenant
$$;
create or replace function public.shop_publish(p_tenant text, p_on boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare miss text[];
begin
  if not has_role(p_tenant, array['owner','admin']) then raise exception 'forbidden'; end if;
  if p_on then
    miss := publish_missing(p_tenant);
    if cardinality(miss) > 0 then raise exception 'incomplete:%', array_to_string(miss, ', '); end if;
    update tenants set pub_status = 'PUBLISHED', published_at = now(), profile_status = 'COMPLETED',
      setup_completed_at = coalesce(setup_completed_at, now()) where id = p_tenant;
  else
    if not can_write(p_tenant) then raise exception 'read_only'; end if;
    update tenants set pub_status = 'DRAFT' where id = p_tenant;
  end if;
end $$;

-- ТЗ 5.4: GET /api/v1/admin/online-booking (bookingAvailable считает база)
create or replace function public.shop_online_booking(p_tenant text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('barbershopId', t.num, 'publicId', t.public_id,
    'bookingUrl', coalesce(current_setting('app.shop_url_base', true), 'https://qezek.kz/shop/') || t.public_id,
    'profileStatus', t.profile_status, 'publicationStatus', t.pub_status,
    'subscriptionStatus', case when t.sub_end >= (now() at time zone t.timezone)::date then 'ACTIVE' else 'EXPIRED' end,
    'onlineBookingEnabled', t.online_booking_enabled, 'bookingAvailable', coalesce(booking_open(t.id), false),
    'publishedAt', t.published_at)
  from tenants t where t.id = p_tenant and (has_role(p_tenant) or is_superadmin())
$$;
-- счётчики для карточки суперадмина
create or replace function public.sa_shop_counts() returns table (tenant_id text, masters int, services int, bookings int)
language sql stable security definer set search_path = public as $$
  select t.id,
    (select count(*) from staff m where m.tenant_id = t.id and m.active)::int,
    (select count(*) from services s where s.tenant_id = t.id and s.online)::int,
    (select count(*) from bookings b where b.tenant_id = t.id)::int
  from tenants t where is_superadmin()
$$;
grant execute on function public.shop_online_booking(text), public.sa_shop_counts(), public.publish_missing(text) to authenticated;
revoke execute on function public.shop_online_booking(text), public.sa_shop_counts() from anon;

-- создание барбершопа возвращает public_id и ссылку (RQ.BB.03.01)
create or replace function public.sa_create_shop(p_num bigint, p_user uuid, p_login text, p_amount int, p_method text, p_months int,
  p_start date, p_comment text, p_actor uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_id text; v_pid text; v_from date := coalesce(p_start, current_date); v_to date;
begin
  v_to := (v_from + make_interval(months => p_months))::date - 1;
  insert into tenants (num, slug, name, city, sub_start, sub_end, settings)
  values (p_num, 'barber-' || lpad(p_num::text, 6, '0'), '', '', v_from, v_to,
          jsonb_build_object('open','10:00','close','21:00','step',30,'notice',1,'horizon',30,'autoConfirm',true,'cancelH',3,'lang','ru'))
  returning id, public_id into v_id, v_pid;
  insert into shop_accounts (tenant_id, user_id, login) values (v_id, p_user, p_login);
  insert into memberships (tenant_id, user_id, role) values (v_id, p_user, 'owner');
  insert into integrations (tenant_id, channel) values (v_id, 'whatsapp'), (v_id, 'telegram');
  insert into payments (tenant_id, amount_kzt, method, months, period_from, period_to, comment, created_by)
  values (v_id, p_amount, p_method, p_months, v_from, v_to, p_comment, p_actor);
  insert into access_log (tenant_id, field, old_value, new_value, note, actor) values (v_id, 'account', '', 'ACTIVE · FULL_ACCESS', 'Учётная запись создана', p_actor);
  return jsonb_build_object('tenant_id', v_id, 'num', lpad(p_num::text, 6, '0'), 'login', p_login, 'sub_end', v_to, 'public_id', v_pid);
end $$;
revoke execute on function public.sa_create_shop(bigint,uuid,text,int,text,int,date,text,uuid) from public, anon, authenticated;
