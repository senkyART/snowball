create table if not exists public.mp_rooms(
 id uuid primary key default gen_random_uuid(),
 name text not null check(char_length(name) between 1 and 40),
 is_public boolean not null default false,
 max_players int not null default 8 check(max_players between 2 and 16),
 status text not null default 'open' check(status in('open','closed')),
 host_id uuid,
 expires_at timestamptz not null default now()+interval '24 hours',
 created_at timestamptz not null default now());
create table if not exists public.mp_members(
 room_id uuid not null references public.mp_rooms on delete cascade,
 user_id uuid not null,
 name text not null, avatar text not null default '🙂',
 joined_at timestamptz not null default clock_timestamp(),
 last_seen timestamptz not null default now(),
 primary key(room_id,user_id));
alter table public.mp_rooms enable row level security;
alter table public.mp_members enable row level security;

create or replace function public.mp_is_member(r uuid) returns boolean language sql stable security definer set search_path=public as
$$select exists(select 1 from mp_members where room_id=r and user_id=auth.uid())$$;

drop policy if exists mp_rooms_read on public.mp_rooms;
create policy mp_rooms_read on public.mp_rooms for select to authenticated using(is_public or public.mp_is_member(id));
drop policy if exists mp_members_read on public.mp_members;
create policy mp_members_read on public.mp_members for select to authenticated using(public.mp_is_member(room_id));
-- no insert/update/delete policies: all writes go through the functions below

create or replace function public.mp_prune(r uuid) returns void language plpgsql security definer set search_path=public as $$
begin
 delete from mp_members where room_id=r and last_seen<now()-interval '90 seconds';
 update mp_rooms set host_id=(select user_id from mp_members where room_id=r order by joined_at limit 1)
 where id=r and not exists(select 1 from mp_members m where m.room_id=r and m.user_id=mp_rooms.host_id);
end$$;

create or replace function public.mp_join(r uuid,pname text,pavatar text) returns void language plpgsql security definer set search_path=public as $$
declare room mp_rooms;
begin
 if auth.uid() is null then raise exception 'not_authenticated'; end if;
 select * into room from mp_rooms where id=r for update; -- serialises joins
 if not found then raise exception 'not_found'; end if;
 if room.status='closed' then raise exception 'closed'; end if;
 if room.expires_at<now() then raise exception 'expired'; end if;
 perform mp_prune(r);
 if not mp_is_member(r) and (select count(*) from mp_members where room_id=r)>=room.max_players then raise exception 'full'; end if;
 insert into mp_members(room_id,user_id,name,avatar) values(r,auth.uid(),left(coalesce(nullif(trim(pname),''),'Guest'),20),left(coalesce(pavatar,'🙂'),8))
 on conflict(room_id,user_id) do update set name=excluded.name,avatar=excluded.avatar,last_seen=now();
 perform mp_prune(r);
end$$;

create or replace function public.mp_create(rname text,pub boolean,cap int,pname text,pavatar text) returns uuid language plpgsql security definer set search_path=public as $$
declare r uuid;
begin
 if auth.uid() is null then raise exception 'not_authenticated'; end if;
 insert into mp_rooms(name,is_public,max_players,host_id) values(coalesce(nullif(trim(rname),''),'Cozy room'),pub,cap,auth.uid()) returning id into r;
 perform mp_join(r,pname,pavatar);
 return r;
end$$;

create or replace function public.mp_beat(r uuid) returns boolean language plpgsql security definer set search_path=public as $$
begin
 perform 1 from mp_rooms where id=r for update;
 update mp_members set last_seen=now() where room_id=r and user_id=auth.uid();
 if not found then return false; end if;
 update mp_rooms set expires_at=now()+interval '24 hours' where id=r;
 perform mp_prune(r);
 return true;
end$$;

create or replace function public.mp_leave(r uuid) returns void language plpgsql security definer set search_path=public as $$
begin
 perform 1 from mp_rooms where id=r for update;
 delete from mp_members where room_id=r and user_id=auth.uid();
 if not found then return; end if;
 perform mp_prune(r);
 update mp_rooms set status='closed' where id=r and not exists(select 1 from mp_members where room_id=r);
end$$;

create or replace function public.mp_close(r uuid) returns void language sql security definer set search_path=public as
$$update mp_rooms set status='closed' where id=r and host_id=auth.uid()$$;

create or replace function public.mp_public() returns table(id uuid,name text,players bigint,max_players int) language sql stable security definer set search_path=public as
$$select r.id,r.name,count(m.user_id),r.max_players from mp_rooms r join mp_members m on m.room_id=r.id and m.last_seen>now()-interval '90 seconds'
where r.is_public and r.status='open' and r.expires_at>now() group by r.id order by r.created_at desc limit 50$$;

revoke execute on function public.mp_prune(uuid) from public,anon,authenticated;
revoke execute on function public.mp_join(uuid,text,text),public.mp_create(text,boolean,int,text,text),public.mp_beat(uuid),public.mp_leave(uuid),public.mp_close(uuid),public.mp_public() from public,anon;
grant execute on function public.mp_join(uuid,text,text),public.mp_create(text,boolean,int,text,text),public.mp_beat(uuid),public.mp_leave(uuid),public.mp_close(uuid),public.mp_public() to authenticated;

-- private Realtime channels: members only
drop policy if exists mp_rt_read on realtime.messages;
create policy mp_rt_read on realtime.messages for select to authenticated
using(exists(select 1 from public.mp_members m where 'mp:'||m.room_id=realtime.topic() and m.user_id=auth.uid()));
drop policy if exists mp_rt_write on realtime.messages;
create policy mp_rt_write on realtime.messages for insert to authenticated
with check(exists(select 1 from public.mp_members m where 'mp:'||m.room_id=realtime.topic() and m.user_id=auth.uid()));
grant select on public.mp_rooms,public.mp_members to authenticated;
