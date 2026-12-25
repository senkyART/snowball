const $ = id => document.getElementById(id);
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let me, roomId = null, ch = null, retry = null, members = [], online = new Set(), pos = {x:20+Math.random()*60, y:25+Math.random()*45}, others = {};
let holding = false, drag = null, unread = 0, lastThrow = 0, lastChat = 0;
const els = new Map(), FLIGHT = 650, COST = 3;
let score = 0, placing = false, walls = [];
// Boxes are in stage percentages, so cover is the same on every screen size.
const COVER = [{x:30,y:48,w:5,h:24,icon:'🌲'}, {x:70,y:52,w:5,h:24,icon:'⛄'}];
const inBox = (p,b) => Math.abs(p.x-b.x) < b.w/2 && Math.abs(p.y-b.y) < b.h/2;
function outside(p) { const b = COVER.find(b => inBox(p,b)); return b ? {x:b.x + (p.x < b.x ? -1 : 1)*(b.w/2+2), y:p.y} : p; }
// First point where the straight line from a to z runs into cover, or null.
function blocker(a, z) {
  const boxes = [...COVER, ...walls].filter(b => !inBox(a,b));
  for (let i=1; i<=200; i++) {
    const p = {x:a.x+(z.x-a.x)*i/200, y:a.y+(z.y-a.y)*i/200};
    if (boxes.some(b => inBox(p,b))) return p;
  }
  return null;
}
function box(b, cls) {
  const el = document.createElement('div'); el.className = cls; el.textContent = b.icon || '';
  Object.assign(el.style, {left:b.x-b.w/2+'%', top:b.y-b.h/2+'%', width:b.w+'%', height:b.h+'%'});
  $('stage').append(el); return el;
}
COVER.forEach(b => box(b, 'cover'));
function addWall(p) {
  const w = {x:clamp(p.x,0,100), y:clamp(p.y,0,100), w:4, h:28};
  w.el = box(w, 'wall'); walls.push(w);
  setTimeout(() => { w.el.remove(); walls = walls.filter(o => o !== w); }, 5000);
}
function setScore(v) {
  score = v; try { sessionStorage.setItem('pts_'+roomId, v); } catch {}
  $('build').disabled = score < COST; sendMove(); draw();
}
const clamp = (v,a=4,b=96) => Math.min(b, Math.max(a, Number(v) || 50));
const myName = () => $('pname').value.trim() || 'Guest';
const sendMove = () => send('move', {id:me, ...pos, h:holding, s:score});
const toast = t => { $('event').textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => $('event').textContent = '', 2500); };
const MSG = {not_found:'This invitation link is invalid.', closed:'This room is closed.', expired:'This invitation has expired.', full:'This room is full.'};
const fail = e => $('error').textContent = e ? MSG[e.message] || e.message : '';
const status = t => $('status').textContent = t;
const profile = () => ({pname: $('pname').value, pavatar: $('avatar').value});
async function rpc(fn, args) { const {data, error} = await db.rpc(fn, args); if (error) throw error; return data; }
const send = (event, payload = {}) => ch?.state === 'joined' && ch.send({type:'broadcast', event, payload});

async function enter(id) {
  fail();
  try {
    await rpc('mp_join', {r:id, ...profile()});
    roomId = id; try { score = Number(sessionStorage.getItem('pts_'+id)) || 0; } catch {}
    $('build').disabled = score < COST; pos = outside(pos); history.replaceState(null, '', '?room=' + id);
    $('lobby').hidden = true; $('room').hidden = false; $('link').value = location.href;
    $('meSlot').append($('me')); await refresh(); await connect();
  } catch (e) { fail(e); lobby(); }
}
let attempt = 0;
async function connect() {
  const run = ++attempt;
  clearTimeout(retry); retry = null;
  if (ch) { const old = ch; ch = null; await db.removeChannel(old); }
  if (!roomId) return;
  // Pass the token explicitly: supabase-js 2.45 does not look it up by itself here.
  const {data:{session}} = await db.auth.getSession();
  if (run !== attempt || !roomId) return; // a newer connect() took over
  db.realtime.setAuth(session?.access_token);
  const c = db.channel('mp:' + roomId, {config:{private:true, presence:{key:me}, broadcast:{self:false}}});
  ch = c; status('Connecting…');
  c.on('presence', {event:'sync'}, () => { online = new Set(Object.keys(c.presenceState())); refresh(); })
   .on('broadcast', {event:'changed'}, () => { refresh(); sendMove(); })
   .on('broadcast', {event:'move'}, ({payload}) => { others[payload.id] = {x:clamp(payload.x), y:clamp(payload.y), h:!!payload.h, s:Number(payload.s) || 0}; draw(); })
   .on('broadcast', {event:'wall'}, ({payload}) => addWall(payload))
   .on('broadcast', {event:'throw'}, ({payload}) => fly(payload))
   .on('broadcast', {event:'hit'}, ({payload}) => land(payload))
   .on('broadcast', {event:'chat'}, ({payload}) => addChat(payload.name, payload.text))
   .on('broadcast', {event:'wave'}, ({payload}) => waved(payload.id, payload.name))
   .subscribe(async (s, err) => {
     if (c !== ch) return;
     if (s === 'SUBSCRIBED') { clearTimeout(retry); retry = null; status('Connected 🟢'); await c.track({at:Date.now()}); send('changed'); sendMove(); }
     else { console.warn('Realtime:', s, err?.message); status('Reconnecting… 🟠'); retry ||= setTimeout(connect, 8000); }
   });
}
async function refresh() {
  if (!roomId) return;
  const id = roomId;
  const [r, m] = await Promise.all([db.from('mp_rooms').select().eq('id', id).maybeSingle(),
    db.from('mp_members').select().eq('room_id', id).order('joined_at')]);
  if (id !== roomId || r.error || m.error) return;
  if (!r.data || r.data.status === 'closed') { fail({message:'closed'}); return lobby(); }
  members = m.data;
  $('title').textContent = `${r.data.name} · ${members.length}/${r.data.max_players}`;
  $('close').hidden = r.data.host_id !== me;
  members.forEach(p => p.host = p.user_id === r.data.host_id);
  draw();
}
const here = p => p.user_id === me || online.has(p.user_id);
const where = id => id === me ? pos : others[id] || {x:50,y:50};
// Elements are reused so animations and movement stay smooth.
function draw() {
  for (const p of members) {
    let el = els.get(p.user_id);
    if (!el) {
      el = document.createElement('div'); el.className = 'pl';
      el.append(document.createElement('span'), document.createElement('small'));
      el.firstChild.className = 'av'; els.set(p.user_id, el); $('stage').append(el);
    }
    const at = where(p.user_id);
    el.style.left = at.x + '%'; el.style.top = at.y + '%';
    el.classList.toggle('self', p.user_id === me);
    el.classList.toggle('off', !here(p));
    el.classList.toggle('holding', p.user_id === me ? holding : !!at.h);
    el.firstChild.textContent = p.avatar;
    el.querySelector('small').textContent = (p.host ? '👑 ' : '') + p.name + (p.user_id === me ? ' (you)' : '');
  }
  for (const [id, el] of els) if (!members.some(p => p.user_id === id)) { el.remove(); els.delete(id); }
  const pts = p => p.user_id === me ? score : others[p.user_id]?.s || 0;
  $('who').replaceChildren(...[...members].sort((a,b) => pts(b)-pts(a)).map(p => {
    const li = document.createElement('li');
    li.textContent = `${here(p) ? '🟢' : '⚪'} ${p.host ? '👑 ' : ''}${p.name} ⭐${pts(p)}`; return li;
  }));
}
function react(id, cls, text) {
  const el = els.get(id); if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  el.querySelector('b')?.remove();
  const b = document.createElement('b'); b.textContent = text; el.append(b);
  setTimeout(() => { el.classList.remove(cls); b.remove(); }, 1800);
}
const waved = (id, name) => { react(id, 'hop', '👋'); toast(name + ' waves 👋'); };
// Stage percentages -> screen pixels, so every screen size shows the same spot.
function px(at) { const b = $('stage').getBoundingClientRect(); return [b.left + at.x/100*b.width, b.top + at.y/100*b.height]; }
function fly(t) { Fx.throw(...px(where(t.from)), ...px({x:clamp(t.x,0,100), y:clamp(t.y,0,100)}), FLIGHT); }
function land(h) {
  const [x,y] = px(h.victim ? where(h.victim) : {x:clamp(h.x,0,100), y:clamp(h.y,0,100)});
  Fx.splat(x, y);
  if (h.blocked) toast('Blocked by cover! 🛡️');
  if (h.from !== me && others[h.from]) { others[h.from].s = Number(h.s) || 0; draw(); }
  const v = members.find(p => p.user_id === h.victim);
  if (!v) return;
  react(h.victim, 'hit', ['Brrr! 🥶','Oof! 😵','Hey! 😂','Splat! 🤭'][h.face % 4 || 0]);
  toast(`${String(h.by).slice(0,20)} hit ${v.name}! +1⭐`);
  if (h.msg) Fx.say(String(h.msg).slice(0,30));
  if (h.victim === me) navigator.vibrate?.(150);
}
// The thrower alone judges the hit and tells everyone, so all players agree.
function throwAt(to) {
  if (!holding || ch?.state !== 'joined' || Date.now() - lastThrow < 700) return;
  lastThrow = Date.now();
  const start = {...pos}, t = {from:me, ...(blocker(start,to) || to)}, msg = $('inside').value.trim(), room = roomId;
  setHolding(false); $('inside').value = ''; send('throw', t); fly(t);
  setTimeout(() => {
    if (room !== roomId) return;
    const stop = blocker(start,to), end = stop || to, [x,y] = px(end);
    const v = !stop && members.find(p => { const [a,b] = px(where(p.user_id)); return p.user_id !== me && here(p) && Math.hypot(a-x, b-y) < 48; });
    if (v) setScore(score + 1);
    const h = {...end, from:me, s:score, blocked:!!stop, victim:v?.user_id || null, by:myName(), msg, face:Math.random()*4 | 0};
    send('hit', h); land(h);
  }, FLIGHT);
}
function setHolding(v) {
  holding = v; $('make').textContent = v ? '🎯 Drag to aim, let go' : '⚪ Make snowball';
  sendMove(); draw();
}
function addChat(name, text) {
  const p = document.createElement('p'), b = document.createElement('b');
  b.textContent = String(name).slice(0,20) + ': '; p.append(b, String(text).slice(0,140));
  $('log').append(p); if ($('log').children.length > 100) $('log').firstChild.remove();
  $('log').scrollTop = $('log').scrollHeight;
  if (!$('room').classList.contains('chatting')) { $('badge').textContent = ++unread; $('badge').hidden = false; }
}
function openChat(open) {
  $('room').classList.toggle('chatting', open);
  if (open) { unread = 0; $('badge').hidden = true; $('log').scrollTop = $('log').scrollHeight; }
}
function sayIt() {
  const text = $('say').value.trim();
  if (!text || Date.now() - lastChat < 500) return;
  if (ch?.state !== 'joined') return toast('Not connected yet. Try again in a moment.');
  lastChat = Date.now(); send('chat', {name:myName(), text}); addChat(myName(), text); $('say').value = '';
}
async function lobby() {
  roomId = null; members = []; others = {}; holding = false; placing = false; walls.forEach(w => w.el.remove()); walls = [];
  draw(); $('log').replaceChildren(); $('meHome').append($('me')); $('link').hidden = true;
  $('title').textContent = '❄️ Kindred snow rooms'; openChat(false);
  history.replaceState(null, '', location.pathname);
  $('room').hidden = true; $('lobby').hidden = false;
  await connect(); status('In lobby'); list();
}
async function list() {
  if (roomId || !me) return;
  try {
    const rooms = await rpc('mp_public');
    $('list').replaceChildren(...rooms.map(r => {
      const b = document.createElement('button');
      b.textContent = `${r.name} (${r.players}/${r.max_players})`;
      b.disabled = r.players >= r.max_players; b.onclick = () => enter(r.id); return b;
    }));
    if (!rooms.length) $('list').textContent = 'No public rooms yet.';
  } catch (e) { fail(e); }
}
async function create(pub) {
  fail();
  try { await enter(await rpc('mp_create', {rname:$('rname').value, pub, cap:Number($('cap').value) || 8, ...profile()})); }
  catch (e) { fail(e); }
}
$('priv').onclick = () => create(false);
$('pub').onclick = () => create(true);
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('link').value); toast('Invite link copied!'); }
  catch { $('link').hidden = false; $('link').select(); toast('Copy the link shown above.'); }
};
$('wave').onclick = () => { send('wave', {id:me, name:myName()}); waved(me, myName()); };
$('make').onclick = () => setHolding(true);
$('build').onclick = () => { if (score >= COST) { placing = true; toast('Tap the snow to place your wall'); } };
$('chatOpen').onclick = () => openChat(true);
$('chatMin').onclick = () => openChat(false);
$('sendChat').onclick = sayIt;
$('say').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) sayIt(); };
$('leave').onclick = async () => { try { await rpc('mp_leave', {r:roomId}); send('changed'); await lobby(); } catch (e) { fail(e); } };
$('close').onclick = async () => { try { await rpc('mp_close', {r:roomId}); send('changed'); await lobby(); } catch (e) { fail(e); } };
// Tap to walk. With a snowball: press, drag to aim, release. Or drag up from the snowbank.
const point = e => { const b = $('stage').getBoundingClientRect(); return {x:clamp((e.clientX-b.left)/b.width*100,0,100), y:clamp((e.clientY-b.top)/b.height*100,0,100)}; };
const guide = e => { const [x0,y0] = px(pos); Fx.aim({x0, y0, x1:e.clientX, y1:e.clientY}); };
$('stage').onpointerdown = e => {
  if (!e.isPrimary) return;
  const at = point(e), scoop = at.y > 84;
  if (placing) {
    if (ch?.state !== 'joined' || score < COST) return;
    placing = false; setScore(score - COST); addWall(at); return send('wall', at);
  }
  if (!holding && !scoop) { pos = outside({x:clamp(at.x,8,92), y:clamp(at.y,10,82)}); sendMove(); return draw(); }
  if (!holding) setHolding(true);
  drag = {scoop}; $('stage').setPointerCapture(e.pointerId); guide(e);
};
$('stage').onpointermove = e => { if (drag) guide(e); };
$('stage').onpointercancel = () => { drag = null; Fx.aim(null); };
$('stage').onpointerup = e => {
  if (!drag) return;
  const at = point(e), keep = drag.scoop && at.y > 84;
  drag = null; Fx.aim(null); if (!keep) throwAt(at);
};
for (const k of ['pname','avatar']) {
  try { $(k).value = localStorage.getItem('mp_' + k) || $(k).value; } catch {}
  $(k).onchange = () => { try { localStorage.setItem('mp_' + k, $(k).value); } catch {} if (roomId) enter(roomId); };
}
setInterval(async () => {
  if (!roomId) return list();
  try { if (!await rpc('mp_beat', {r:roomId})) return enter(roomId); await refresh(); sendMove(); }
  catch { status('Offline 🔴'); }
}, 10000);
// Phones and background tabs drop the socket: reconnect as soon as the player returns.
document.addEventListener('visibilitychange', () => { if (!document.hidden && roomId && ch?.state !== 'joined') connect(); });
addEventListener('offline', () => status('Offline 🔴'));
addEventListener('online', () => roomId && enter(roomId));
(async () => {
  let {data:{session}} = await db.auth.getSession();
  if (!session) {
    const {data, error} = await db.auth.signInAnonymously();
    if (error) { status('Not signed in'); return fail(error); }
    session = data.session;
  }
  me = session.user.id;
  const id = new URLSearchParams(location.search).get('room');
  if (!id) return lobby();
  if ($('pname').value.trim()) return enter(id);
  // New friend from an invite link: ask for a name before joining.
  status('Almost there'); $('lobby').classList.add('joining'); $('join').hidden = $('joinTitle').hidden = false;
  $('join').onclick = () => {
    if (!$('pname').value.trim()) return $('pname').focus();
    try { localStorage.setItem('mp_pname', $('pname').value); localStorage.setItem('mp_avatar', $('avatar').value); } catch {}
    $('lobby').classList.remove('joining'); $('join').hidden = $('joinTitle').hidden = true; enter(id);
  };
})();
