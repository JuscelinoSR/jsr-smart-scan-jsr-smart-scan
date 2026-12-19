create table public.quote_approvals (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 order_id text not null check (length(order_id) between 1 and 80),
 revision integer not null check (revision > 0),
 token_hash text unique not null check (token_hash ~ '^[a-f0-9]{64}$'),
 snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '30 days'),
 decision text not null default 'pending' check (decision in ('pending','approved','revision_requested')),
 decided_at timestamptz,
 superseded_at timestamptz,
 unique(owner_id,order_id,revision)
);
alter table public.quote_approvals enable row level security;
revoke all on public.quote_approvals from public,anon,authenticated;
grant select,insert,update on public.quote_approvals to service_role;
create unique index quote_active_idx on public.quote_approvals(owner_id,order_id) where superseded_at is null;
create function public.publish_workshop_quote(p_owner uuid,p_order text,p_hash text,p_snapshot jsonb)
returns public.quote_approvals language plpgsql security invoker set search_path='' as $$
declare q public.quote_approvals; next_revision integer;
begin
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text||':'||p_order,0));
select coalesce(max(revision),0)+1 into next_revision from public.quote_approvals where owner_id=p_owner and order_id=p_order;
update public.quote_approvals set superseded_at=now() where owner_id=p_owner and order_id=p_order and superseded_at is null;
insert into public.quote_approvals(owner_id,order_id,revision,token_hash,snapshot) values(p_owner,p_order,next_revision,p_hash,p_snapshot) returning * into q;
return q;
end; $$;
revoke all on function public.publish_workshop_quote(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.publish_workshop_quote(uuid,text,text,jsonb) to service_role;

create table public.workshop_access (email text primary key);
alter table public.workshop_access enable row level security;
revoke all on public.workshop_access from public,anon,authenticated;
grant select on public.workshop_access to service_role;
-- Configure o e-mail autorizado diretamente no banco privado.