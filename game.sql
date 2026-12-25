-- 3D seasonal game. Run AFTER migration.sql (Supabase → SQL Editor). Safe to run again.
-- Every score, purchase, hit and round result is decided here; clients only ask.

alter table public.mp_rooms
 add column if not exists mode text not null default 'free' check(mode in('free','last','team','score')),
 add column if not exists season text not null default 'winter' check(season in('winter','spring','summer','autumn')),
 add column if not exists rotate boolean not null default false,
 add column if not exists round int not null default 0,
 add column if not exists playing boolean not null default true,
 add column if not exists starts_at timestamptz,
 add column if not exists ends_at timestamptz,
 add column if not exists winner text;

create table if not exists public.mp_profiles(
 user_id uuid primary key,
 points int not null default 0 check(points>=0),   -- spendable
 total int not null default 0,                     -- lifetime
 hits int not null default 0,
 taken int not null default 0,
 wins int not null default 0,
 inv jsonb not null default '{}',
 cool jsonb not null default '{}');

create table if not exists public.mp_players(
 room_id uuid not null references public.mp_rooms on delete cascade,
 user_id uuid not null,
 x float8 not null default 0, z float8 not null default 9,
 pos_at timestamptz not null default clock_timestamp(),
 round int not null default 0,
 team int not null default 0,
 alive boolean not null default true,
 hits int not null default 0, taken int not null default 0, score int not null default 0, streak int not null default 0,
 ammo int not null default 3,
 threw_at timestamptz, loaded_at timestamptz,
 frozen_until timestamptz, shield_until timestamptz, boost_until timestamptz,
 primary key(room_id,user_id));

create table if not exists public.mp_throws(
 id uuid primary key default gen_random_uuid(),
 room_id uuid not null references public.mp_rooms on delete cascade,
 by_user uuid not null, round int not null, kind text not null,
 ox float8 not null, oz float8 not null, ix float8 not null, iz float8 not null,
 lands_at timestamptz not null);
create index if not exists mp_throws_age on public.mp_throws(room_id,lands_at);

create table if not exists public.mp_hits(
 throw_id uuid not null references public.mp_throws on delete cascade,
 victim uuid not null,
 primary key(throw_id,victim)); -- one result per projectile per player, whoever reports it

-- No policies: these tables are only reachable through the functions below.
alter table public.mp_profiles enable row level security;
alter table public.mp_players enable row level security;
alter table public.mp_throws enable row level security;
alter table public.mp_hits enable row level security;

-- Locks the room (serialises every game action in it) and makes sure the caller has a player.
create or replace function public.mp_enter(r uuid) returns mp_rooms language plpgsql security definer set search_path=public as $$
declare room mp_rooms;
begin
 select * into room from mp_rooms where id=r for update;
 if not found or not mp_is_member(r) then raise exception 'not_member'; end if;
 if room.status='closed' then raise exception 'closed'; end if;
 insert into mp_profiles(user_id) values(auth.uid()) on conflict do nothing;
 -- Joining an elimination round late means watching until the next one.
 insert into mp_players(room_id,user_id,x,z,round,alive,team)
 values(r,auth.uid(),random()*16-8,7+random()*3,room.round,
  not(room.playing and room.mode in('last','team')),
  (select count(*) from mp_players where room_id=r)%2)
 on conflict do nothing;
 return room;
end$$;

create or replace function public.mp_ms(t timestamptz) returns int language sql volatile as
$$select greatest(0,coalesce(extract(epoch from t-clock_timestamp())*1000,0))::int$$;

-- Accepts a reported position only as far as the player could really have walked.
create or replace function public.mp_move(r uuid,u uuid,nx float8,nz float8) returns mp_players language plpgsql security definer set search_path=public as $$
declare p mp_players; dt float8; speed float8; d float8; allow float8;
begin
 select * into p from mp_players where room_id=r and user_id=u;
 if nx is null or nz is null or nx<>nx or nz<>nz then return p; end if;
 nx:=greatest(-18,least(18,nx)); nz:=greatest(-12,least(12,nz));
 dt:=least(5,extract(epoch from clock_timestamp()-p.pos_at));
 speed:=case when p.frozen_until>clock_timestamp() then 2.2 when p.boost_until>clock_timestamp() then 11 else 7.5 end;
 d:=sqrt((nx-p.x)^2+(nz-p.z)^2); allow:=speed*dt*1.25+least(0.6,dt*2);
 if d>allow then nx:=p.x+(nx-p.x)*allow/d; nz:=p.z+(nz-p.z)*allow/d; end if;
 update mp_players set x=nx,z=nz,pos_at=clock_timestamp() where room_id=r and user_id=u returning * into p;
 return p;
end$$;

create or replace function public.mp_award(u uuid,n int) returns void language sql security definer set search_path=public as
$$update mp_profiles set points=points+n,total=total+n where user_id=u$$;

-- Ends the round once. Caller must hold the room lock.
create or replace function public.mp_check(r uuid) returns void language plpgsql security definer set search_path=public as $$
declare room mp_rooms; alive_n int; teams int; timeup boolean; w text; wteam int;
begin
 select * into room from mp_rooms where id=r;
 if not room.playing or room.mode='free' then return; end if;
 timeup:=coalesce(room.ends_at<=clock_timestamp(),false);
 select count(*),count(distinct p.team) into alive_n,teams from mp_players p join mp_members m using(room_id,user_id)
  where p.room_id=r and p.round=room.round and p.alive;
 -- Last Player Standing has no clock until a knockout leaves three or fewer standing; then 60 seconds.
 if room.mode='last' and room.ends_at is null and alive_n between 2 and 3
  and exists(select 1 from mp_players where room_id=r and round=room.round and not alive and taken>=30) then
  update mp_rooms set ends_at=clock_timestamp()+interval '60 seconds' where id=r;
  return;
 end if;
 if not timeup and not (room.mode='last' and alive_n<=1) and not (room.mode='team' and teams<=1) then return; end if;

 if room.mode='team' then
  select p.team into wteam from mp_players p join mp_members m using(room_id,user_id)
   where p.room_id=r and p.round=room.round
   group by p.team order by count(*) filter(where p.alive) desc, sum(p.score) desc limit 1;
  w:=case wteam when 0 then 'Red team' else 'Blue team' end;
  perform mp_award(p.user_id,50) from mp_players p join mp_members m using(room_id,user_id)
   where p.room_id=r and p.round=room.round and p.team=wteam;
  update mp_profiles set wins=wins+1 where user_id in(select p.user_id from mp_players p join mp_members m using(room_id,user_id)
   where p.room_id=r and p.round=room.round and p.team=wteam);
 else
  declare wid uuid;
  begin
   select p.user_id,m.name into wid,w from mp_players p join mp_members m using(room_id,user_id)
    where p.room_id=r and p.round=room.round and (room.mode='score' or p.alive)
    order by case when room.mode='last' then p.taken else 0 end, p.score desc, p.taken limit 1;
   -- A round in which nothing happened has no winner and pays nothing.
   if not exists(select 1 from mp_players where room_id=r and round=room.round and (hits>0 or taken>0))
    then wid:=null; w:=null; end if;
   if wid is not null then perform mp_award(wid,50); update mp_profiles set wins=wins+1 where user_id=wid; end if;
  end;
 end if;
 update mp_rooms set playing=false,winner=coalesce(w,'Nobody') where id=r;
end$$;

create or replace function public.mp_state(r uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare room mp_rooms;
begin
 room:=mp_enter(r);
 perform mp_check(r);
 select * into room from mp_rooms where id=r;
 return jsonb_build_object(
  'room',jsonb_build_object('name',room.name,'max',room.max_players,'host',room.host_id,'mode',room.mode,'season',room.season,
    'rotate',room.rotate,'round',room.round,'playing',room.playing,'startsIn',mp_ms(room.starts_at),
    'endsIn',case when room.ends_at is null then null else mp_ms(room.ends_at) end,'winner',room.winner),
  'players',(select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',m.name,'avatar',m.avatar,
    'x',p.x,'z',p.z,'team',coalesce(p.team,0),'alive',coalesce(p.alive,true),'hits',coalesce(p.hits,0),'taken',coalesce(p.taken,0),
    'score',coalesce(p.score,0),'total',coalesce(f.total,0),'wins',coalesce(f.wins,0),
    'frozen',mp_ms(p.frozen_until),'shield',mp_ms(p.shield_until),'boost',mp_ms(p.boost_until)) order by m.joined_at),'[]')
    from mp_members m left join mp_players p using(room_id,user_id) left join mp_profiles f on f.user_id=m.user_id where m.room_id=r),
  'me',(select jsonb_build_object('points',f.points,'total',f.total,'hits',f.hits,'taken',f.taken,'wins',f.wins,'inv',f.inv,'ammo',p.ammo,
    'cool',(select coalesce(jsonb_object_agg(key,greatest(0,(value::float8-extract(epoch from clock_timestamp()))*1000)::int),'{}') from jsonb_each_text(f.cool)))
    from mp_profiles f join mp_players p on p.user_id=f.user_id and p.room_id=r where f.user_id=auth.uid()));
end$$;

create or replace function public.mp_pos(r uuid,nx float8,nz float8) returns void language plpgsql security definer set search_path=public as $$
begin
 perform mp_enter(r);
 perform mp_move(r,auth.uid(),nx,nz);
end$$;

-- Scoop one projectile anywhere, or fill up at a pile.
create or replace function public.mp_reload(r uuid,nx float8,nz float8) returns int language plpgsql security definer set search_path=public as $$
declare p mp_players; pile boolean;
begin
 perform mp_enter(r);
 p:=mp_move(r,auth.uid(),nx,nz);
 if p.loaded_at>clock_timestamp()-interval '600 milliseconds' then return p.ammo; end if;
 pile:=exists(select 1 from (values(-13.0,0.0),(13.0,0.0),(0.0,0.0)) v(px,pz) where sqrt((p.x-px)^2+(p.z-pz)^2)<2.2);
 update mp_players set ammo=case when pile then 6 else least(6,ammo+1) end, loaded_at=clock_timestamp()
  where room_id=r and user_id=auth.uid() returning ammo into p.ammo;
 return p.ammo;
end$$;

-- Spends one charge of a bought item and starts its cooldown.
create or replace function public.mp_consume(item text) returns void language plpgsql security definer set search_path=public as $$
declare f mp_profiles; cd int; t float8:=extract(epoch from clock_timestamp());
begin
 cd:=case item when 'ice' then 10 when 'double' then 5 when 'boom' then 8 when 'fast' then 4 when 'giant' then 12 when 'boost' then 20 when 'shield' then 25 end;
 if cd is null then raise exception 'unknown_item'; end if;
 select * into f from mp_profiles where user_id=auth.uid() for update;
 if coalesce((f.inv->>item)::int,0)<1 then raise exception 'not_owned'; end if;
 if coalesce((f.cool->>item)::float8,0)>t then raise exception 'cooling_down'; end if;
 update mp_profiles set inv=jsonb_set(inv,array[item],to_jsonb((inv->>item)::int-1)), cool=jsonb_set(cool,array[item],to_jsonb(t+cd))
  where user_id=auth.uid();
end$$;

create or replace function public.mp_buy(r uuid,item text) returns void language plpgsql security definer set search_path=public as $$
declare price int; f mp_profiles;
begin
 perform mp_enter(r);
 price:=case item when 'ice' then 30 when 'double' then 15 when 'boom' then 25 when 'fast' then 10 when 'giant' then 35 when 'boost' then 20 when 'shield' then 30 end;
 if price is null then raise exception 'unknown_item'; end if;
 select * into f from mp_profiles where user_id=auth.uid() for update;
 if f.points<price then raise exception 'not_enough_points'; end if;
 if coalesce((f.inv->>item)::int,0)>=9 then raise exception 'bag_full'; end if;
 update mp_profiles set points=points-price, inv=jsonb_set(inv,array[item],to_jsonb(coalesce((inv->>item)::int,0)+1)) where user_id=auth.uid();
end$$;

create or replace function public.mp_use(r uuid,item text) returns void language plpgsql security definer set search_path=public as $$
declare room mp_rooms;
begin
 room:=mp_enter(r);
 if item not in('boost','shield') then raise exception 'unknown_item'; end if;
 perform mp_consume(item);
 if item='boost' then update mp_players set boost_until=clock_timestamp()+interval '8 seconds' where room_id=r and user_id=auth.uid();
 else update mp_players set shield_until=clock_timestamp()+interval '6 seconds' where room_id=r and user_id=auth.uid(); end if;
end$$;

-- The server picks where each projectile lands (range and cover included), so everyone sees one path.
create or replace function public.mp_throw(r uuid,nx float8,nz float8,tx float8,tz float8,kind text) returns jsonb language plpgsql security definer set search_path=public as $$
declare room mp_rooms; p mp_players; out jsonb:='[]'; n int; i int; side float8; dx float8; dz float8; len float8;
 ex float8; ez float8; k float8; hit_k float8; fx float8; fz float8; a float8; b float8; c float8; disc float8; o record; speed float8; ms int; tid uuid;
begin
 room:=mp_enter(r);
 if kind not in('ball','ice','double','boom','fast','giant') then raise exception 'unknown_item'; end if;
 if tx is null or tz is null or tx<>tx or tz<>tz then raise exception 'bad_target'; end if;
 p:=mp_move(r,auth.uid(),nx,nz);
 if not p.alive and room.playing and room.mode<>'free' then raise exception 'eliminated'; end if;
 if not room.playing or room.starts_at>clock_timestamp() then raise exception 'not_playing'; end if;
 if p.threw_at>clock_timestamp()-interval '550 milliseconds' then raise exception 'too_fast'; end if;
 if p.ammo<1 then raise exception 'no_ammo'; end if;
 if kind<>'ball' then perform mp_consume(kind); end if;
 update mp_players set ammo=ammo-1, threw_at=clock_timestamp() where room_id=r and user_id=auth.uid();
 delete from mp_throws where room_id=r and lands_at<clock_timestamp()-interval '10 seconds';
 dx:=greatest(-18,least(18,tx))-p.x; dz:=greatest(-12,least(12,tz))-p.z;
 len:=greatest(0.01,sqrt(dx^2+dz^2));
 if len>20 then dx:=dx*20/len; dz:=dz*20/len; len:=20; end if;
 n:=case when kind='double' then 2 else 1 end;
 speed:=case kind when 'fast' then 34 when 'giant' then 13 else 18 end;
 for i in 1..n loop
  side:=case when n=1 then 0 when i=1 then -0.9 else 0.9 end;
  ex:=greatest(-18,least(18,p.x+dx-dz/len*side)); ez:=greatest(-12,least(12,p.z+dz+dx/len*side));
  hit_k:=1;
  -- same four obstacles as OBSTACLES in rooms/game.js
  for o in select * from (values(-7.0,-2.0,1.1),(7.0,2.0,1.1),(0.0,-6.0,1.1),(0.0,6.0,1.1)) v(cx,cz,cr) loop
   fx:=p.x-o.cx; fz:=p.z-o.cz; a:=(ex-p.x)^2+(ez-p.z)^2; b:=2*(fx*(ex-p.x)+fz*(ez-p.z)); c:=fx^2+fz^2-o.cr^2;
   disc:=b*b-4*a*c;
   if a>0 and c>0 and disc>0 then k:=(-b-sqrt(disc))/(2*a); if k>0 and k<hit_k then hit_k:=k; end if; end if;
  end loop;
  ex:=p.x+(ex-p.x)*hit_k; ez:=p.z+(ez-p.z)*hit_k;
  ms:=greatest(250,(sqrt((ex-p.x)^2+(ez-p.z)^2)/speed*1000)::int);
  insert into mp_throws(room_id,by_user,round,kind,ox,oz,ix,iz,lands_at)
   values(r,auth.uid(),room.round,kind,p.x,p.z,ex,ez,clock_timestamp()+ms*interval '1 millisecond') returning id into tid;
  out:=out||jsonb_build_object('id',tid,'ox',p.x,'oz',p.z,'ix',ex,'iz',ez,'ms',ms,'kind',kind,'blocked',hit_k<1);
 end loop;
 return out;
end$$;

-- Reported by the player who was hit (with their position), or by the thrower as a backstop.
create or replace function public.mp_hit(t uuid,victim uuid,nx float8,nz float8) returns jsonb language plpgsql security definer set search_path=public as $$
declare th mp_throws; room mp_rooms; v mp_players; s mp_players; radius float8; n int; gain int; bonus text[]:='{}'; out_now boolean;
 miss jsonb:='{"hit":false}';
begin
 select * into th from mp_throws where id=t;
 if not found then return miss; end if;
 room:=mp_enter(th.room_id);
 if auth.uid() not in(victim,th.by_user) or victim=th.by_user or not mp_is_member(th.room_id) then return miss; end if;
 if not room.playing or room.round<>th.round then return miss; end if;
 if clock_timestamp()<th.lands_at-interval '300 milliseconds' or clock_timestamp()>th.lands_at+interval '4 seconds' then return miss; end if;
 if not exists(select 1 from mp_members where room_id=th.room_id and user_id=victim) then return miss; end if;
 radius:=case th.kind when 'boom' then 3.2 when 'giant' then 2.2 else 1.15 end;
 if auth.uid()=victim then
  v:=mp_move(th.room_id,victim,nx,nz);
 else
  -- the thrower may only use what the victim told the server around the moment of impact
  if clock_timestamp()<th.lands_at+interval '900 milliseconds' then return miss; end if;
  select * into v from mp_players where room_id=th.room_id and user_id=victim;
  if v.pos_at<th.lands_at-interval '400 milliseconds' then return miss; end if;
 end if;
 if v.user_id is null or sqrt((v.x-th.ix)^2+(v.z-th.iz)^2)>radius+0.35 then return miss; end if;
 select * into s from mp_players where room_id=th.room_id and user_id=th.by_user;
 if room.mode<>'free' and not v.alive then return miss; end if;
 if room.mode='team' and s.team=v.team then return miss; end if;
 insert into mp_hits(throw_id,victim) values(t,victim) on conflict do nothing;
 if not found then return miss; end if;
 if v.shield_until>clock_timestamp() then return jsonb_build_object('hit',true,'shield',true,'victim',victim,'by',th.by_user,'kind',th.kind); end if;

 n:=case when th.kind='giant' then 2 else 1 end;
 out_now:=room.mode in('last','team') and v.taken+n>=30;
 update mp_players set taken=case when room.mode in('last','team') then least(30,taken+n) else taken+n end,
   alive=alive and not out_now, streak=0,
   frozen_until=case when th.kind='ice' then clock_timestamp()+interval '5 seconds' else frozen_until end
  where room_id=th.room_id and user_id=victim returning * into v;
 update mp_profiles set taken=taken+n where user_id=victim;

 gain:=10;
 if sqrt((th.ix-th.ox)^2+(th.iz-th.oz)^2)>=13 then gain:=gain+5; bonus:=array_append(bonus,'Long shot +5'); end if;
 if not exists(select 1 from mp_players where room_id=th.room_id and round=th.round and hits>0) then gain:=gain+5; bonus:=array_append(bonus,'First splat +5'); end if;
 if (s.streak+1)%3=0 then gain:=gain+15; bonus:=array_append(bonus,'Hat-trick +15'); end if;
 update mp_players set hits=hits+1, streak=streak+1, score=score+gain where room_id=th.room_id and user_id=th.by_user;
 update mp_profiles set hits=hits+1 where user_id=th.by_user;
 perform mp_award(th.by_user,gain);
 perform mp_check(th.room_id);
 return jsonb_build_object('hit',true,'victim',victim,'by',th.by_user,'kind',th.kind,'gain',gain,'bonus',to_jsonb(bonus),
   'taken',v.taken,'out',out_now,'frozen',case when th.kind='ice' then 5000 else 0 end);
end$$;

-- Host only: change mode / season and start a fresh round.
create or replace function public.mp_start(r uuid,gmode text,gseason text) returns void language plpgsql security definer set search_path=public as $$
declare room mp_rooms; nseason text; seasons text[]:=array['winter','spring','summer','autumn'];
begin
 room:=mp_enter(r);
 if room.host_id is distinct from auth.uid() then raise exception 'host_only'; end if;
 if gmode not in('free','last','team','score') or gseason not in('winter','spring','summer','autumn','auto') then raise exception 'bad_setting'; end if;
 perform mp_prune(r);
 if gmode in('last','team') and (select count(*) from mp_members where room_id=r)<2 then raise exception 'need_two'; end if;
 nseason:=case when gseason<>'auto' then gseason when room.rotate then seasons[array_position(seasons,room.season)%4+1] else room.season end;
 update mp_rooms set mode=gmode, season=nseason, rotate=(gseason='auto'), round=round+1, playing=true, winner=null,
   starts_at=clock_timestamp()+interval '3 seconds',
   ends_at=case when gmode in('free','last') then null when gmode='score' then clock_timestamp()+interval '183 seconds' else clock_timestamp()+interval '303 seconds' end
  where id=r;
 insert into mp_players(room_id,user_id) select r,user_id from mp_members where room_id=r on conflict do nothing;
 update mp_players p set round=room.round+1, alive=true, hits=0, taken=0, score=0, streak=0, ammo=3,
   frozen_until=null, shield_until=null, boost_until=null, team=q.t
  from (select user_id,((row_number() over(order by joined_at))-1)%2 t from mp_members where room_id=r) q
  where p.room_id=r and p.user_id=q.user_id;
end$$;

revoke execute on function public.mp_enter(uuid),public.mp_move(uuid,uuid,float8,float8),public.mp_award(uuid,int),
 public.mp_check(uuid),public.mp_consume(text) from public,anon,authenticated;
revoke execute on function public.mp_state(uuid),public.mp_pos(uuid,float8,float8),public.mp_reload(uuid,float8,float8),public.mp_buy(uuid,text),
 public.mp_use(uuid,text),public.mp_throw(uuid,float8,float8,float8,float8,text),public.mp_hit(uuid,uuid,float8,float8),public.mp_start(uuid,text,text) from public,anon;
grant execute on function public.mp_state(uuid),public.mp_pos(uuid,float8,float8),public.mp_reload(uuid,float8,float8),public.mp_buy(uuid,text),
 public.mp_use(uuid,text),public.mp_throw(uuid,float8,float8,float8,float8,text),public.mp_hit(uuid,uuid,float8,float8),public.mp_start(uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
