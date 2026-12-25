// Lobby, auth, rooms, Realtime and the HUD. The database (game.sql) decides every score.
import {createGame} from './game.js';
import {SEASONS} from './world.js';
import * as sfx from './sfx.js';
import {icon, decorate} from './icons.js';
import {portraits, SPECIES} from './chars.js';

const $ = id => document.getElementById(id);
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {realtime: {params: {eventsPerSecond: 30}}});
let myId, roomId = null, ch = null, retry = null, attempt = 0, online = new Set();
let state = null, stateAt = 0, loading = null, again = false, selected = 'ball', unread = 0, lastChat = 0, lastEmote = 0;
let ammo = 0, lastThrow = 0, lastScoop = 0, shownRound = null, shownWin = null;
let card = null, endedAt = 0, pictures = {}, finalRound = null;
// How losing looks in each season.
const OUT = {winter: ['froze solid', 'froze solid'], spring: ['are stuck in a bubble', 'is stuck in a bubble'], summer: ['are soaked through', 'is soaked through'], autumn: ['are buried in leaves', 'is buried in leaves']};
const outText = id => id === myId ? `You ${OUT[state.room.season][0]}!` : `${nameOf(id)} ${OUT[state.room.season][1]}!`;

const ITEMS = {
  ice:    {short: 'Freeze', name: 'Freeze shot', cost: 30, throws: true, info: 'Target crawls for 5 seconds. 10s cooldown.'},
  double: {short: 'Double', name: 'Double shot', cost: 15, throws: true, info: 'Two at once, side by side. 5s cooldown.'},
  boom:   {short: 'Boom', name: 'Explosive', cost: 25, throws: true, info: 'Splashes everyone in a wide circle. 8s cooldown.'},
  fast:   {short: 'Fast', name: 'Extra-fast', cost: 10, throws: true, info: 'Nearly twice the speed. 4s cooldown.'},
  giant:  {short: 'Giant', name: 'Giant', cost: 35, throws: true, info: 'Huge and counts as 2 hits. 12s cooldown.'},
  boost:  {short: 'Boost', name: 'Speed boost', cost: 20, info: 'Run faster for 8 seconds. 20s cooldown.'},
  shield: {short: 'Shield', name: 'Shield', cost: 30, info: 'Blocks every hit for 6 seconds. 25s cooldown.'},
};
const MODES = {free: 'Free Play', last: 'Last Standing', team: 'Team Battle', score: 'Score Challenge'};
const MSG = {not_found: 'This invitation link is invalid.', closed: 'This room is closed.', expired: 'This invitation has expired.', full: 'This room is full.',
  not_enough_points: 'Not enough points yet. Land some hits!', bag_full: 'You already carry 9 of these.', not_owned: 'Buy it in the shop first', cooling_down: 'Still cooling down…',
  no_ammo: 'Empty hands! Press Scoop or walk to a pile.', not_playing: 'Wait for the round to start.', eliminated: 'You are out until the next round.',
  host_only: 'Only the host can do that.', need_two: 'This mode needs at least 2 players.'};
const fail = e => $('error').textContent = e ? MSG[e.message] || e.message : '';
const status = t => $('status').textContent = t;
const toast = t => { $('event').textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => $('event').textContent = '', 2600); };
const oops = e => toast(MSG[e.message] || e.message);
const profile = () => ({pname: $('pname').value, pavatar: $('avatar').value});
async function rpc(fn, args) { const {data, error} = await db.rpc(fn, args); if (error) throw error; return data; }
const send = (event, payload = {}) => { if (ch?.state === 'joined') ch.send({type: 'broadcast', event, payload: {...payload, id: myId}}); };
const nameOf = id => state?.players.find(p => p.id === id)?.name || 'Someone';
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const net = {
  get id() { return myId; },
  ammo: () => ammo,
  ammoKind: () => selected,
  send,
  savePos: (x, z) => { if (roomId) rpc('mp_pos', {r: roomId, nx: x, nz: z}).catch(() => {}); },
  closePanels: () => closePanels(),
  throwAt(from, to) {
    if (!state || Date.now() - lastThrow < 650) return false;
    const r = state.room;
    if (!r.playing || r.startsIn - (Date.now() - stateAt) > 0) return toast(MSG.not_playing), false;
    if (ammo < 1) return toast(MSG.no_ammo), false;
    if (selected !== 'ball' && !(state.me.inv[selected] > 0)) return toast(MSG.not_owned), false;
    lastThrow = Date.now(); ammo--; drawBelt();
    const room = roomId, kind = selected;
    rpc('mp_throw', {r: room, nx: from.x, nz: from.z, tx: to.x, tz: to.z, kind})
      .then(list => { if (room !== roomId) return; game.throwShots(myId, list, true); send('throw', {list}); if (kind !== 'ball') refresh(); })
      .catch(e => { oops(e); refresh(); });
    return true;
  },
  scoop() {
    if (!roomId || ammo >= 6 || Date.now() - lastScoop < 650) return;
    lastScoop = Date.now(); sfx.play('scoop');
    rpc('mp_reload', {r: roomId, nx: game.me.x, nz: game.me.z}).then(n => { ammo = n; drawBelt(); }).catch(oops);
  },
  atPile() { if (ammo < 6) net.scoop(); },
  reportHit(shot, victim, x = null, z = null) {
    const room = roomId;
    if (!room) return;
    rpc('mp_hit', {t: shot, victim, nx: x, nz: z}).then(h => {
      if (!h.hit || room !== roomId) return;
      showHit(h); send('hit', {h});
    }).catch(() => {});
  },
  pick(i) { const b = $('belt').children[i]; if (b) b.click(); },
};
const game = createGame(net);

function showHit(h) {
  game.hitFx(h);
  if (h.shield) return;
  const by = h.by === myId ? 'You' : nameOf(h.by), victim = h.victim === myId ? 'you' : nameOf(h.victim);
  toast(`${by} hit ${victim}! +${h.gain} pts ${(h.bonus || []).join(' ')}`);
  if (h.by === myId) sfx.play('point');
  if (h.out) { banner(outText(h.victim), 2600); if (h.victim === myId) game.focus(myId, 3.5); }
  refresh();
}
function banner(text, ms) { $('banner').textContent = text; clearTimeout(banner.t); if (ms) banner.t = setTimeout(() => $('banner').textContent = '', ms); }

// ---------- state ----------
// One request at a time; anything that changes meanwhile triggers exactly one more.
function refresh() {
  if (!roomId) return Promise.resolve();
  if (loading) { again = true; return loading; }
  const id = roomId;
  loading = rpc('mp_state', {r: id}).then(s => { if (id === roomId) apply(s); })
    .catch(e => {
      if (id !== roomId) return;
      if (e.message === 'closed') { fail(e); lobby(); }
      else if (e.message === 'not_member') enter(id);
      else console.warn(e.message);
    })
    .finally(() => { loading = null; if (again) { again = false; refresh(); } });
  return loading;
}
function apply(s) {
  state = s; stateAt = Date.now();
  const r = s.room, teams = r.mode === 'team';
  s.players.forEach(p => { p.host = p.id === r.host; p.here = p.id === myId || online.has(p.id); p.teams = teams; p.health = r.mode !== 'score'; });
  ammo = s.me.ammo;
  const countdown = r.mode === 'last' && r.playing && r.endsIn != null;
  if (countdown && finalRound !== r.round) { finalRound = r.round; setTimeout(() => { if (state?.room.playing) { banner('Final countdown! 60 seconds', 2600); sfx.play('win'); } }, shownRound === r.round ? 2700 : 0); }
  $('round').classList.toggle('final', countdown);
  const first = shownRound === null, over = !r.playing && r.mode !== 'free';
  const justEnded = over && !first && shownWin !== r.round;
  if (justEnded) endedAt = Date.now();
  const rank = ranking(s), winners = new Set((r.winner === 'Nobody' ? [] : teams ? rank.filter(p => p.team === winningTeam(r)) : rank.slice(0, 1)).map(p => p.id));
  // Knocked-out players stay that way until the round ends; then everyone who lost plays the scene for a while.
  const scene = over && Date.now() - endedAt < 9000 && r.winner !== 'Nobody';
  s.players.forEach(p => {
    p.down = scene ? rank.includes(p) && !winners.has(p.id) : r.playing && !p.alive && p.taken >= 30;
    p.watching = r.playing && !p.alive && p.taken < 30;
  });
  const mine0 = s.players.find(p => p.id === myId);
  if (mine0 && !mine0.alive && mine0.taken < 30 && r.playing && shownRound !== r.round) toast('Watching: you play from the next round');
  game.setSeason(r.season); game.setPlayers(s.players);
  $('title').textContent = `${r.name} · ${s.players.length}/${r.max}`;
  $('close').hidden = r.host !== myId;
  $('hostBox').hidden = r.host !== myId; $('guestNote').hidden = r.host === myId;
  if (document.activeElement !== $('mode') && $('menu').hidden) { $('mode').value = r.mode; $('season').value = r.rotate ? 'auto' : r.season; }
  if (shownRound !== null && r.round !== shownRound) { closePanels(); banner(''); }
  shownRound = r.round;
  if (justEnded) {
    sfx.play('win'); closePanels();
    const lost = rank.some(p => p.id === myId) && !winners.has(myId) && r.winner !== 'Nobody';
    banner(lost ? outText(myId) : 'Round over!', 2800);
    winners.forEach(id => game.emote(id, 'happy'));
    if (lost) game.focus(myId, 3);
    const round = r.round;
    setTimeout(() => { if (state?.room.round === round && !state.room.playing) showPodium(); }, 3000);
    setTimeout(refresh, 9200);
  }
  if (r.playing && shownWin !== null) banner('');
  shownWin = over ? r.round : null;
  draw();
}
const winningTeam = r => r.winner?.startsWith('Blue') ? 1 : 0;
// Same order the server uses to pick the winner. Late joiners who only watched are left out.
function ranking(s) {
  const r = s.room, played = s.players.filter(p => p.alive || p.taken >= 30);
  const by = r.mode === 'score' ? (a, b) => b.score - a.score || a.taken - b.taken
    : r.mode === 'team' ? (a, b) => (b.team === winningTeam(r)) - (a.team === winningTeam(r)) || b.score - a.score
    : (a, b) => b.alive - a.alive || a.taken - b.taken || b.score - a.score;
  return played.sort((a, b) => (b.name === r.winner) - (a.name === r.winner) || by(a, b));
}
function showPodium() {
  const r = state.room, rank = ranking(state), nobody = r.winner === 'Nobody';
  const step = (p, i) => el('div', {className: 'step place' + (i + 1)},
    el('img', {src: pictures[p.avatar] || '', alt: ''}), el('b', {textContent: p.id === myId ? `${p.name} (you)` : p.name}),
    el('small', {textContent: `${p.score} pts · ${p.hits} hits`}), el('span', {textContent: ['1st', '2nd', '3rd'][i]}));
  closePanels();
  $('podium').replaceChildren(heading(nobody ? 'No winner this round' : `${r.winner} wins the round!`, 'podium'),
    nobody ? el('p', {textContent: 'Nobody landed a hit.'}) : el('div', {className: 'steps'}, ...rank.slice(0, 3).map(step)),
    ...rank.slice(3).map((p, i) => el('p', {className: 'rest', textContent: `${i + 4}. ${p.name} · ${p.score} pts`})),
    r.host === myId ? el('button', {textContent: 'Play again', onclick: () => $('start').click()}) : el('p', {className: 'help', textContent: 'Waiting for the host to start the next round.'}));
  $('podium').hidden = false;
}
function draw() {
  if (!state) return;
  const r = state.room, me = state.players.find(p => p.id === myId), S = SEASONS[r.season];
  $('seasonTag').textContent = `${S.label} · ${MODES[r.mode]}`;
  const max = 30, taken = me?.taken || 0, k = Math.max(0, 1 - taken / max);
  $('health').hidden = r.mode === 'score';
  $('hp').style.width = (r.mode === 'free' ? 100 - (taken % max) / max * 100 : k * 100) + '%';
  $('hp').style.background = k > .5 || r.mode === 'free' ? '#3fbf55' : k > .2 ? '#f0a22e' : '#e5466d';
  $('hpText').textContent = r.mode === 'free' ? `Hit ${taken} times` : `${taken} / ${max} hits`;
  const rank = [...state.players].sort((a, b) => b.score - a.score || a.taken - b.taken).findIndex(p => p.id === myId) + 1;
  $('stats').textContent = `${state.me.points} to spend · ${me?.score || 0} pts · ${me?.hits || 0} hits · #${rank}`;
  drawBelt(); drawWallet(); drawCard(); drawClock();
  if (!$('board').hidden) drawBoard();
  if (!$('shop').hidden) drawShop();
}
function drawClock() {
  if (!state) return;
  const r = state.room, ago = Date.now() - stateAt, wait = Math.ceil((r.startsIn - ago) / 1000);
  if (r.playing && wait > 0) { banner(`Round starts in ${wait}…`); drawClock.counting = true; }
  else if (drawClock.counting) { drawClock.counting = false; banner('GO!', 900); }
  if (!r.playing) $('clock').textContent = 'Round over';
  else if (r.endsIn == null) $('clock').textContent = '∞';
  else {
    const left = Math.max(0, Math.ceil((r.endsIn - ago) / 1000));
    $('clock').textContent = `${left / 60 | 0}:${String(left % 60).padStart(2, '0')}`;
    if (!left) refresh();
  }
}
function drawBelt() {
  if (!state) return;
  const S = SEASONS[state.room.season], ago = Date.now() - stateAt;
  if (selected !== 'ball' && !(state.me.inv[selected] > 0)) selected = 'ball'; // last charge used up
  const list = [['ball', {short: {winter: 'Snow', spring: 'Bubble', summer: 'Balloon', autumn: 'Acorn'}[state.room.season], name: S.ball, throws: true}], ...Object.entries(ITEMS)];
  const art = k => k === 'ball' ? {winter: 'snow', spring: 'bubble', summer: 'balloon', autumn: 'acorn'}[state.room.season] : k;
  if ($('belt').children.length !== list.length) $('belt').replaceChildren(...list.map(([k]) => el('button', {type: 'button', onclick: () => use(k)})));
  list.forEach(([k, item], i) => {
    const b = $('belt').children[i], n = k === 'ball' ? ammo : state.me.inv[k] || 0;
    const cool = Math.ceil(((state.me.cool[k] || 0) - ago) / 1000);
    const label = cool > 0 ? cool + 's' : k === 'ball' || n ? '×' + n : item.cost + ' pts';
    if (b.dataset.k !== art(k) + label) { b.dataset.k = art(k) + label; b.innerHTML = icon(art(k)); b.append(el('b', {textContent: item.short}), el('small', {textContent: label})); }
    b.title = item.name; b.setAttribute('aria-label', `${item.name} ${label}`);
    b.classList.toggle('on', selected === k); b.classList.toggle('empty', !n);
    b.classList.toggle('have', k !== 'ball' && n > 0); b.classList.toggle('afford', !n && state.me.points >= item.cost);
  });
  $('ammo').textContent = ammo;
}
function drawWallet() {
  const pts = String(state.me.points);
  if ($('wallet').dataset.pts === pts) return;
  const spent = Number($('wallet').dataset.pts) - state.me.points;
  $('wallet').dataset.pts = pts; $('wallet').innerHTML = icon('coin');
  $('wallet').append(el('b', {textContent: pts}), ' pts to spend');
  if (spent > 0) $('wallet').append(el('em', {textContent: `−${spent}`}));
}
function drawCard() {
  const item = ITEMS[card];
  $('buy').hidden = !item || !state;
  if ($('buy').hidden) { $('buy').dataset.k = ''; return; }
  const n = state.me.inv[card] || 0, short = item.cost - state.me.points, sig = [card, n, state.me.points].join();
  if ($('buy').dataset.k === sig) return;
  $('buy').dataset.k = sig;
  $('buy').replaceChildren(
    el('span', {innerHTML: icon(card)}),
    el('div', {}, el('b', {textContent: item.name}), el('small', {textContent: item.info}),
      el('small', {className: n ? 'owned' : '', textContent: n ? `You have ${n}. ${item.throws ? 'Tap the ground to throw.' : 'Tap it below to use.'}` : `Price ${item.cost} pts`})),
    el('button', {textContent: short > 0 ? `Need ${short} more` : `Buy · ${item.cost} pts`, disabled: short > 0, onclick: () => buy(card)}),
    el('button', {className: 'x', textContent: '✕', title: 'Close', onclick: () => { card = null; drawCard(); }}));
}
async function buy(k) {
  const item = ITEMS[k];
  try {
    await rpc('mp_buy', {r: roomId, item: k}); sfx.play('point');
    if (item.throws) selected = k;
    await refresh(); toast(`Bought ${item.name}. −${item.cost} pts`);
    const b = [...$('belt').children].find(b => b.title === item.name);
    b?.classList.remove('pop'); void b?.offsetWidth; b?.classList.add('pop');
  } catch (e) { oops(e); }
  drawCard(); if (!$('shop').hidden) drawShop();
}
async function use(k) {
  sfx.unlock();
  if (!state) return;
  const owned = state.me.inv[k] > 0;
  if (k === 'ball') { selected = 'ball'; card = null; drawCard(); return drawBelt(); }
  if (!owned || ITEMS[k].throws) {
    if (owned) selected = k;
    card = card === k ? null : k; drawBelt(); return drawCard();
  }
  card = null; drawCard();
  try { await rpc('mp_use', {r: roomId, item: k}); toast(`${ITEMS[k].name}!`); send('changed'); await refresh(); }
  catch (e) { oops(e); }
}
const heading = (text, id) => el('h3', {}, text, el('button', {textContent: '✕', onclick: () => $(id).hidden = true}));
function drawBoard() {
  const r = state.room;
  const rows = [...state.players].sort((a, b) => b.score - a.score || a.taken - b.taken).map((p, i) => el('tr', {className: p.id === myId ? 'self' : ''},
    ...[i + 1, `${p.name}${p.host ? ' (host)' : ''}${r.mode === 'team' ? (p.team ? ' · Blue' : ' · Red') : ''}${p.alive ? '' : ' (out)'}${p.here ? '' : ' (away)'}`, p.score, p.hits, p.taken, p.total].map(v => el('td', {textContent: v}))));
  const head = el('tr', {}, ...['#', 'Player', 'Score', 'Hits', 'Taken', 'Total'].map(t => el('th', {textContent: t})));
  $('board').replaceChildren(heading('Scoreboard', 'board'), el('table', {}, head, ...rows),
    el('p', {className: 'help', textContent: `Your lifetime: ${state.me.total} pts, ${state.me.hits} hits, ${state.me.taken} times hit, ${state.me.wins} round wins`}),
    el('p', {className: 'help', textContent: 'Hit 10 · long shot +5 · first splat +5 · 3 in a row +15 · round win +50'}));
}
function drawShop() {
  $('shop').replaceChildren(heading(`Shop · ${state.me.points} pts`, 'shop'), ...Object.entries(ITEMS).map(([k, i]) =>
    el('div', {className: 'item'},
      el('span', {className: 'art', innerHTML: icon(k)}), el('div', {}, el('b', {textContent: `${i.name} ×${state.me.inv[k] || 0}`}), el('small', {textContent: i.info})),
      el('button', {textContent: `${i.cost} pts`, disabled: state.me.points < i.cost, onclick: e => { e.currentTarget.disabled = true; buy(k); }}))),
    el('p', {className: 'help', textContent: 'Points are earned by playing. No real money, ever.'}));
}
const PANELS = ['board', 'shop', 'menu', 'wardrobe', 'podium'];
function closePanels() { PANELS.forEach(p => $(p).hidden = true); $('emotes').hidden = true; card = null; $('buy').hidden = true; $('buy').dataset.k = ''; }
function openPanel(name) {
  const open = $(name).hidden; closePanels(); $(name).hidden = !open;
  if (open && state) { if (name === 'board') drawBoard(); if (name === 'shop') drawShop(); }
}

// ---------- rooms and Realtime ----------
async function enter(id) {
  fail();
  try {
    await rpc('mp_join', {r: id, ...profile()});
    let s;
    try { s = await rpc('mp_state', {r: id}); }
    catch (e) {
      // game.sql has not been run on this Supabase project yet: keep invite links working with the 2D room.
      if (e.code === 'PGRST202') return location.replace('/rooms/classic.html?room=' + id);
      throw e;
    }
    roomId = id; history.replaceState(null, '', '?room=' + id);
    $('lobby').hidden = true; $('room').hidden = false; $('link').value = location.href;
    $('meSlot').append($('me')); shownRound = shownWin = finalRound = null; endedAt = 0; $('wallet').dataset.pts = '';
    apply(s); game.start(); await connect();
  } catch (e) { fail(e); lobby(); }
}
async function connect() {
  const run = ++attempt;
  clearTimeout(retry); retry = null;
  if (ch) { const old = ch; ch = null; await db.removeChannel(old); }
  if (!roomId) return;
  // Pass the token explicitly: supabase-js 2.45 does not look it up by itself here.
  const {data: {session}} = await db.auth.getSession();
  if (run !== attempt || !roomId) return; // a newer connect() took over
  db.realtime.setAuth(session?.access_token);
  const c = db.channel('mp:' + roomId, {config: {private: true, presence: {key: myId}, broadcast: {self: false}}});
  ch = c; status('Connecting…');
  const on = (event, fn) => c.on('broadcast', {event}, ({payload}) => fn(payload));
  c.on('presence', {event: 'sync'}, () => { online = new Set(Object.keys(c.presenceState())); refresh(); });
  on('changed', () => { refresh(); game.greet(); });
  on('move', p => game.remoteMove(p));
  on('throw', p => { if (Array.isArray(p.list)) game.throwShots(p.id, p.list, false); });
  on('hit', p => showHit(p.h));
  on('emote', p => game.emote(p.id, p.e));
  on('chat', p => addChat(p.id, p.text));
  c.subscribe(async (s, err) => {
    if (c !== ch) return;
    if (s === 'SUBSCRIBED') { clearTimeout(retry); retry = null; status('Online'); await c.track({at: Date.now()}); send('changed'); game.greet(); refresh(); }
    else { console.warn('Realtime:', s, err?.message); status('Reconnecting…'); retry ||= setTimeout(connect, 8000); }
  });
}
async function lobby() {
  roomId = null; state = null; online = new Set(); selected = 'ball';
  game.clear(); closePanels(); banner(''); openChat(false);
  $('log').replaceChildren(); $('meHome').append($('me')); $('link').hidden = true;
  $('title').textContent = 'Kindred season games'; history.replaceState(null, '', location.pathname);
  $('room').hidden = true; $('lobby').hidden = false;
  game.setSeason('winter'); game.start();
  await connect(); status('In lobby'); list();
}
async function list() {
  if (roomId || !myId) return;
  try {
    const rooms = await rpc('mp_public');
    $('list').replaceChildren(...rooms.map(r => el('button', {textContent: `${r.name} (${r.players}/${r.max_players})`, disabled: r.players >= r.max_players, onclick: () => enter(r.id)})));
    if (!rooms.length) $('list').textContent = 'No public rooms yet.';
  } catch (e) { fail(e); }
}
async function create(pub) {
  fail(); sfx.unlock();
  try { await enter(await rpc('mp_create', {rname: $('rname').value, pub, cap: Number($('cap').value) || 8, ...profile()})); }
  catch (e) { fail(e); }
}

// ---------- chat ----------
function addChat(id, text) {
  const p = state?.players.find(p => p.id === id);
  $('log').append(el('p', {}, el('b', {textContent: `${p?.name || 'Guest'}: `}), String(text).slice(0, 140)));
  if ($('log').children.length > 100) $('log').firstChild.remove();
  $('log').scrollTop = $('log').scrollHeight;
  game.say(id, String(text).slice(0, 24), 2.5);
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
  lastChat = Date.now(); send('chat', {text}); addChat(myId, text); $('say').value = '';
}

// ---------- buttons ----------
$('priv').onclick = () => create(false);
$('pub').onclick = () => create(true);
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('link').value); $('link').hidden = true; toast('Invite link copied!'); }
  catch { $('link').hidden = false; $('link').select(); toast('Copy the link shown above.'); }
};
$('boardBtn').onclick = () => openPanel('board');
$('shopBtn').onclick = () => openPanel('shop');
$('menuBtn').onclick = () => openPanel('menu');
$('meBtn').onclick = () => openPanel('wardrobe');
$('wardrobeClose').onclick = closePanels;
$('jump').onpointerdown = () => game.jump();
$('scoop').onclick = () => { sfx.unlock(); net.scoop(); };
$('emoteBtn').onclick = () => $('emotes').hidden = !$('emotes').hidden;
for (const b of $('emotes').children) b.onclick = () => {
  $('emotes').hidden = true;
  if (Date.now() - lastEmote < 800) return;
  lastEmote = Date.now(); send('emote', {e: b.dataset.e}); game.emote(myId, b.dataset.e);
};
$('start').onclick = async () => {
  $('start').disabled = true;
  try { await rpc('mp_start', {r: roomId, gmode: $('mode').value, gseason: $('season').value}); closePanels(); send('changed'); await refresh(); }
  catch (e) { oops(e); }
  $('start').disabled = false;
};
$('mute').checked = sfx.isMuted(); $('mute').onchange = () => sfx.setMuted($('mute').checked);
try { $('quality').value = localStorage.getItem('mp_quality') || 'auto'; } catch {}
$('quality').onchange = () => { try { localStorage.setItem('mp_quality', $('quality').value); } catch {} game.setQuality($('quality').value); };
$('chatOpen').onclick = () => openChat(true);
$('chatMin').onclick = () => openChat(false);
$('sendChat').onclick = sayIt;
$('say').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) sayIt(); };
$('leave').onclick = async () => { try { await rpc('mp_leave', {r: roomId}); send('changed'); await lobby(); } catch (e) { fail(e); } };
$('close').onclick = async () => { try { await rpc('mp_close', {r: roomId}); send('changed'); await lobby(); } catch (e) { fail(e); } };
for (const k of ['pname', 'avatar']) {
  try { $(k).value = localStorage.getItem('mp_' + k) || $(k).value; } catch {}
  $(k).onchange = async () => {
    try { localStorage.setItem('mp_' + k, $(k).value); } catch {}
    if (roomId) { try { await rpc('mp_join', {r: roomId, ...profile()}); send('changed'); await refresh(); } catch (e) { oops(e); } }
  };
}
decorate();
// Character picker: each card is a snapshot of the real 3D character.
const picker = document.querySelector('.picker');
function markPick() { for (const b of picker.children) b.setAttribute('aria-checked', String(b.dataset.a === $('avatar').value)); }
if (!SPECIES[$('avatar').value]) $('avatar').value = '🦊';
pictures = portraits();
picker.replaceChildren(...Object.entries(SPECIES).map(([key, s]) => {
  const b = el('button', {type: 'button', onclick: () => { $('avatar').value = key; markPick(); $('avatar').onchange(); }},
    el('img', {src: pictures[key] || '', alt: ''}), el('small', {textContent: s.name}));
  b.dataset.a = key; b.setAttribute('role', 'radio'); return b;
}));
markPick();
setInterval(drawClock, 250);
setInterval(() => { if (roomId && !document.hidden) { drawBelt(); refresh(); } }, 3000);
setInterval(async () => {
  if (!roomId) return list();
  try { if (!await rpc('mp_beat', {r: roomId})) return enter(roomId); }
  catch { status('Offline'); }
}, 10000);
// Phones and background tabs drop the socket: reconnect as soon as the player returns.
document.addEventListener('visibilitychange', () => { if (!document.hidden && roomId) { if (ch?.state !== 'joined') connect(); refresh(); } });
addEventListener('offline', () => status('Offline'));
addEventListener('online', () => roomId && enter(roomId));

game.setSeason('winter'); game.setQuality($('quality').value); game.start();
(async () => {
  let {data: {session}} = await db.auth.getSession();
  if (!session) {
    const {data, error} = await db.auth.signInAnonymously();
    if (error) { status('Not signed in'); return fail(error); }
    session = data.session;
  }
  myId = session.user.id;
  const id = new URLSearchParams(location.search).get('room');
  if (!id) return lobby();
  if ($('pname').value.trim()) return enter(id);
  // New friend from an invite link: ask for a name before joining.
  status('Almost there'); $('lobby').classList.add('joining'); $('join').hidden = $('joinTitle').hidden = false;
  $('join').onclick = () => {
    if (!$('pname').value.trim()) return $('pname').focus();
    sfx.unlock();
    try { localStorage.setItem('mp_pname', $('pname').value); localStorage.setItem('mp_avatar', $('avatar').value); } catch {}
    $('lobby').classList.remove('joining'); $('join').hidden = $('joinTitle').hidden = true; enter(id);
  };
})();
