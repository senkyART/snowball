const $ = id => document.getElementById(id);
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let me, roomId = null, ch = null, retry = null, members = [], online = new Set(), pos = {x:50,y:50}, others = {};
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
    roomId = id; history.replaceState(null, '', '?room=' + id);
    $('lobby').hidden = true; $('room').hidden = false; $('link').value = location.href;
    await refresh(); await connect();
  } catch (e) { fail(e); lobby(); }
}
async function connect() {
  clearTimeout(retry); retry = null;
  if (ch) { const old = ch; ch = null; await db.removeChannel(old); }
  if (!roomId) return;
  await db.realtime.setAuth();
  const c = db.channel('mp:' + roomId, {config:{private:true, presence:{key:me}, broadcast:{self:false}}});
  ch = c; status('Connecting…');
  c.on('presence', {event:'sync'}, () => { online = new Set(Object.keys(c.presenceState())); refresh(); })
   .on('broadcast', {event:'changed'}, refresh)
   .on('broadcast', {event:'move'}, ({payload}) => { others[payload.id] = payload; draw(); })
   .on('broadcast', {event:'wave'}, ({payload}) => $('event').textContent = payload.name + ' waves 👋')
   .subscribe(async s => {
     if (c !== ch) return;
     if (s === 'SUBSCRIBED') { status('Connected 🟢'); await c.track({at:Date.now()}); send('changed'); send('move', {id:me, ...pos}); }
     else { status('Reconnecting… 🟠'); retry ||= setTimeout(connect, 3000); }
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
function draw() {
  $('world').replaceChildren(...members.map(p => {
    const el = document.createElement('div'), n = document.createElement('small');
    const at = p.user_id === me ? pos : others[p.user_id] || {x:50,y:50};
    el.className = 'pl' + (p.user_id === me || online.has(p.user_id) ? '' : ' off');
    el.style.left = at.x + '%'; el.style.top = at.y + '%';
    n.textContent = (p.host ? '👑 ' : '') + p.name + (p.user_id === me ? ' (you)' : '');
    el.append(p.avatar, n); return el;
  }));
}
async function lobby() {
  roomId = null; members = []; others = {};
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
$('copy').onclick = () => { $('link').select(); navigator.clipboard?.writeText($('link').value); };
$('wave').onclick = () => { send('wave', {name:$('pname').value || 'Guest'}); $('event').textContent = 'You wave 👋'; };
$('leave').onclick = async () => { try { await rpc('mp_leave', {r:roomId}); send('changed'); await lobby(); } catch (e) { fail(e); } };
$('close').onclick = async () => { try { await rpc('mp_close', {r:roomId}); send('changed'); await lobby(); } catch (e) { fail(e); } };
$('world').onpointerdown = e => {
  const b = $('world').getBoundingClientRect();
  pos = {x:(e.clientX - b.left) / b.width * 100, y:(e.clientY - b.top) / b.height * 100};
  send('move', {id:me, ...pos}); draw();
};
for (const k of ['pname','avatar']) {
  try { $(k).value = localStorage.getItem('mp_' + k) || $(k).value; } catch {}
  $(k).onchange = () => { try { localStorage.setItem('mp_' + k, $(k).value); } catch {} if (roomId) enter(roomId); };
}
setInterval(async () => {
  if (!roomId) return list();
  try { if (!await rpc('mp_beat', {r:roomId})) return enter(roomId); await refresh(); send('move', {id:me, ...pos}); }
  catch { status('Offline 🔴'); }
}, 10000);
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
  if (id) enter(id); else lobby();
})();
