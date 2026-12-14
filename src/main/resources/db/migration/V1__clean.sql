create sequence shop_number;
create table tenants(id text primary key, public_id text unique not null, slug text unique not null,
 settings jsonb not null, account jsonb not null);
create table users(login text primary key, hash text not null, tenant text unique references tenants,
 version int not null default 0);
create table refresh_tokens(digest text primary key, login text references users not null, expires timestamptz not null);
create table leads(id text primary key, data jsonb not null);
create table staff(tenant text references tenants,id text,data jsonb not null,primary key(tenant,id));
create table services(tenant text references tenants,id text,data jsonb not null,primary key(tenant,id));
create table clients(tenant text references tenants,id text,data jsonb not null,primary key(tenant,id));
create unique index client_phone on clients(tenant,(data->>'phone')) where data->>'phone'<>'';
create extension if not exists btree_gist;
create table bookings(tenant text references tenants,id text,data jsonb not null,
 primary key(tenant,id),
 staff_id text generated always as (data->>'staffId') stored,
 service_id text generated always as (data->>'serviceId') stored,
 client_id text generated always as (data->>'clientId') stored,
 foreign key(tenant,staff_id) references staff,
 foreign key(tenant,service_id) references services,
 foreign key(tenant,client_id) references clients,
 exclude using gist(tenant with =, (data->>'staffId') with =, (data->>'date') with =,
 int4range((data->>'start')::int,(data->>'start')::int+(data->>'dur')::int) with &&)
 where (data->>'status' not in ('cancelled','noshow')));
create unique index manage_token on bookings((data->>'tok'));
create unique index booking_code on bookings(tenant,(data->>'code'));
create table message_outbox(id bigserial primary key,tenant text references tenants,booking text, channel text,
 event text,recipient text,body text,due timestamptz,status text default 'queued',attempts int default 0,
 created timestamptz default now());
create index pending on message_outbox(due) where status='queued';
create table telegram_chats(tenant text,client text,chat text,primary key(tenant,client),
 foreign key(tenant,client) references clients);
create table audit(id bigserial primary key,at timestamptz default now(),actor text,tenant text,action text);
