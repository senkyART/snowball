// Real-time part: render loop, movement, input, projectiles. Talks to the server through `net`.
import * as THREE from 'three';
import {createWorld, SEASONS, BALLOONS, OBSTACLES, PILES, ARENA} from './world.js';
import {makeCharacter} from './chars.js';
import * as sfx from './sfx.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const radiusOf = kind => kind === 'boom' ? 3.2 : kind === 'giant' ? 2.2 : 1.15;

export function createGame(net) {
  const world = createWorld($('view')), {scene, camera} = world;
  camera.position.set(0, 12.5, 22); camera.lookAt(0, .5, 2.5);
  const players = new Map(), shots = [];
  const me = {x: 0, z: 9, y: 0, vy: 0, ry: Math.PI, speed: 0};
  let running = false, last = 0, frame = 0, time = 0;
  let lastSent = 0, sentMoving = false, lastSaved = 0, saved = {x: 0, z: 0};
  let aim = null, shake = 0, quality = 'auto', low = false, slow = 0, frames = 0;
  const keys = new Set(), stick = {x: 0, y: 0};
  const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;

  // ---------- aim guide ----------
  const dotGeo = new THREE.SphereGeometry(.09, 6, 5), dotMat = new THREE.MeshBasicMaterial({color: '#e5566d'});
  const dots = Array.from({length: 14}, () => { const d = new THREE.Mesh(dotGeo, dotMat); d.visible = false; scene.add(d); return d; });
  const reticle = new THREE.Mesh(new THREE.TorusGeometry(1, .08, 6, 32), dotMat);
  reticle.rotation.x = -Math.PI / 2; reticle.visible = false; scene.add(reticle);
  const arc = (o, t, k, out) => out.set(o.x + (t.x - o.x) * k, 1.3 * (1 - k) + .25 * k + Math.sin(k * Math.PI) * clamp(Math.hypot(t.x - o.x, t.z - o.z) * .18, .5, 3.2), o.z + (t.z - o.z) * k);
  function showAim(target) {
    reticle.visible = !!target; dots.forEach(d => d.visible = !!target);
    if (!target) return;
    reticle.position.set(target.x, .08, target.z); reticle.scale.setScalar(radiusOf(net.ammoKind()));
    dots.forEach((d, i) => arc(me, target, (i + 1) / (dots.length + 1), d.position));
  }

  // ---------- players ----------
  function setPlayers(list) {
    const ids = new Set(list.map(p => p.id));
    for (const [id, p] of players) if (!ids.has(id)) { scene.remove(p.c.root); p.tag.remove(); players.delete(id); }
    for (const d of list) {
      let p = players.get(d.id);
      if (p && p.avatar !== d.avatar) { scene.remove(p.c.root); p.tag.remove(); p = null; }
      if (!p) {
        const c = makeCharacter(d.avatar, d.id), tag = document.createElement('div');
        tag.className = 'tag'; tag.innerHTML = '<em></em><span></span><i><b></b></i>'; $('labels').append(tag);
        p = {id: d.id, avatar: d.avatar, c, tag, x: d.x, z: d.z, tx: d.x, tz: d.z, ry: 0, y: 0, vx: 0, vz: 0, at: 0, speed: 0};
        if (d.id === net.id) { me.x = d.x; me.z = d.z; saved = {x: d.x, z: d.z}; tag.classList.add('self'); }
        c.root.position.set(d.x, 0, d.z); scene.add(c.root); players.set(d.id, p);
      }
      p.data = d;
      // a stored position is only used until the first live movement message arrives
      if (!p.at) { p.tx = d.x; p.tz = d.z; }
      p.c.frozen = d.frozen / 1000; p.c.shield = d.shield / 1000; p.boostUntil = performance.now() + d.boost;
      const down = d.down, watching = d.watching;
      if (down && !p.c.down) sfx.play('faint');
      p.c.down = down;
      p.tag.querySelector('span').textContent = d.name + (watching ? ' (watching)' : d.host ? ' (host)' : '') + (d.here ? '' : ' (away)');
      p.tag.classList.toggle('t0', d.teams && d.team === 0); p.tag.classList.toggle('t1', d.teams && d.team === 1);
      p.tag.querySelector('b').style.width = clamp(100 - d.taken / 30 * 100, 0, 100) + '%';
      p.tag.querySelector('i').hidden = !d.health;
    }
  }
  function remoteMove(m) {
    const p = players.get(m.id);
    if (!p || m.id === net.id) return;
    p.tx = clamp(+m.x || 0, -ARENA.x, ARENA.x); p.tz = clamp(+m.z || 0, -ARENA.z, ARENA.z);
    p.vx = clamp(+m.vx || 0, -12, 12); p.vz = clamp(+m.vz || 0, -12, 12); p.ry = +m.ry || 0; p.at = performance.now();
    if (m.j) p.vy = 7;
  }
  function say(id, text, secs = 1.8) {
    const p = players.get(id); if (!p) return;
    const em = p.tag.querySelector('em'); em.textContent = text;
    clearTimeout(p.sayT); p.sayT = setTimeout(() => em.textContent = '', secs * 1000);
  }
  function emote(id, name) {
    const p = players.get(id); if (!p || p.c.down) return;
    p.c.emote = name; p.c.emoteT = 2;
    say(id, {wave: 'Hi!', happy: 'Yay!', laugh: 'Haha!', sad: 'Aww…', love: 'Love it!'}[name] || '');
  }

  // ---------- projectiles ----------
  const shotGeo = new THREE.SphereGeometry(.28, 12, 9), acornGeo = new THREE.IcosahedronGeometry(.3, 0), shotMats = new Map();
  const shotMat = c => shotMats.get(c) || shotMats.set(c, new THREE.MeshLambertMaterial({color: c, emissive: c, emissiveIntensity: .25})).get(c);
  const colorFor = (kind, n) => kind === 'ice' ? '#7fe3ff' : kind === 'boom' ? '#ff6a3d' : kind === 'fast' ? '#ffe14d' : SEASONS[world.season].shot || BALLOONS[n % 5];
  let thrown = 0;
  function throwShots(from, list, mine) {
    const p = players.get(from);
    if (p && !mine) { p.c.throwT = .4; p.ry = Math.atan2(list[0].ix - p.x, list[0].iz - p.z); }
    sfx.play('throw');
    for (const s of list.slice(0, 2)) {
      const color = colorFor(s.kind, thrown++);
      const m = new THREE.Mesh(world.season === 'autumn' && s.kind !== 'ice' ? acornGeo : shotGeo, shotMat(color));
      m.scale.setScalar(s.kind === 'giant' ? 2.4 : s.kind === 'boom' ? 1.4 : 1);
      if (world.season === 'summer') m.scale.y *= 1.2;
      m.castShadow = true; scene.add(m);
      shots.push({m, color, mine, from, id: s.id, kind: s.kind, o: {x: +s.ox, z: +s.oz}, t: {x: +s.ix, z: +s.iz}, ms: clamp(+s.ms || 500, 200, 3000), start: performance.now()});
    }
  }
  function impact(s) {
    const S = SEASONS[world.season], r = radiusOf(s.kind), big = s.kind === 'boom' || s.kind === 'giant';
    const colors = s.kind === 'ice' ? ['#ffffff', '#9fe8ff', '#63c9ff'] : S.shot ? S.splash : [s.color, ...S.splash];
    world.burst(s.t.x, .5, s.t.z, colors, big ? 90 : 34, big ? 7 : 4.5, big ? .2 : .13);
    world.mark(s.t.x, s.t.z, S.shot ? S.splash[1] : s.color, r * .9);
    const d = Math.hypot(s.t.x - me.x, s.t.z - me.z);
    sfx.play(s.kind === 'boom' ? 'boom' : s.kind === 'ice' ? 'freeze' : S.wet ? 'splash' : 'snow');
    if (big && d < 10) shake = .35;
    if (s.from !== net.id && d < r) net.reportHit(s.id, net.id, me.x, me.z);
    if (s.mine) {
      const near = [...players.values()].filter(p => p.id !== net.id && p.data.here && Math.hypot(s.t.x - p.x, s.t.z - p.z) < r).map(p => p.id);
      // backstop in case the victim's own report is lost
      setTimeout(() => near.forEach(id => net.reportHit(s.id, id)), 1300);
    }
  }
  // A hit the server confirmed: react on every screen.
  function hitFx(h) {
    const p = players.get(h.victim); if (!p) return;
    if (h.shield) { say(h.victim, 'Blocked!'); world.burst(p.x, 1.4, p.z, ['#ffe36b'], 20, 3, .1); return; }
    p.c.hitT = .8;
    if (SEASONS[world.season].wet) p.c.wet = 4;
    if (h.frozen) { p.c.frozen = h.frozen / 1000; say(h.victim, 'Frozen!', 2.5); sfx.play('freeze'); }
    else say(h.victim, (SEASONS[world.season].wet ? ['Splash!', 'I’m soaked!', 'Hey!', 'Brrr!'] : ['Oof!', 'Hey!', 'Splat!', 'Brrr!'])[Math.random() * 4 | 0]);
    world.burst(p.x, 1.5, p.z, SEASONS[world.season].splash, 18, 3, .1);
    if (h.out) { p.c.down = true; sfx.play('faint'); say(h.victim, 'Out!', 3); }
    p.c.season = world.season;
    if (h.victim === net.id) { sfx.play('ouch'); shake = .25; navigator.vibrate?.(h.out ? [200, 80, 200] : 90); }
  }

  // ---------- input ----------
  const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPoint = new THREE.Vector3(), ndc = new THREE.Vector2();
  function groundAt(e) {
    // Aim assist: pointing at a character's body targets that character, not the ground behind them.
    let best = null, bestD = 46;
    for (const p of players.values()) {
      if (p.id === net.id || p.c.down) continue;
      hitPoint.set(p.x, 1.1 + p.y, p.z).project(camera);
      const d = Math.hypot((hitPoint.x + 1) / 2 * innerWidth - e.clientX, (1 - hitPoint.y) / 2 * innerHeight - e.clientY);
      if (d < bestD) { best = p; bestD = d; }
    }
    if (best) return {x: best.x, z: best.z};
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(floor, hitPoint)) return null;
    return {x: clamp(hitPoint.x, -ARENA.x, ARENA.x), z: clamp(hitPoint.z, -ARENA.z, ARENA.z)};
  }
  const view = $('view');
  let aimId = null;
  view.addEventListener('pointerdown', e => {
    sfx.unlock(); net.closePanels();
    if (aimId !== null || e.button > 0) return;
    aimId = e.pointerId; view.setPointerCapture(e.pointerId); aim = groundAt(e);
  });
  view.addEventListener('pointermove', e => { if (e.pointerId === aimId) aim = groundAt(e); });
  view.addEventListener('pointercancel', e => { if (e.pointerId === aimId) { aimId = null; aim = null; } });
  view.addEventListener('pointerup', e => {
    if (e.pointerId !== aimId) return;
    const t = groundAt(e); aimId = null; aim = null;
    if (t) throwAt(t);
  });
  view.addEventListener('contextmenu', e => e.preventDefault());
  function throwAt(t) {
    const p = players.get(net.id);
    if (!p || p.c.down) return;
    me.ry = Math.atan2(t.x - me.x, t.z - me.z);
    if (net.throwAt(me, t)) p.c.throwT = .4;
  }
  function jump() { if (me.y === 0 && !players.get(net.id)?.c.down) { me.vy = 7; jumped = true; } }
  let jumped = false;
  const typing = e => /INPUT|SELECT|TEXTAREA/.test(e.target.tagName);
  addEventListener('keydown', e => {
    if (!running || typing(e) || e.ctrlKey || e.metaKey) return;
    if (e.code === 'Space') { e.preventDefault(); jump(); }
    else if (e.code === 'KeyR' && !e.repeat) net.scoop();
    else if (/^(Key[WASD]|Arrow)/.test(e.code)) { e.preventDefault(); keys.add(e.code); sfx.unlock(); }
    else if (/^Digit[1-9]$/.test(e.code)) net.pick(+e.code[5] - 1);
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  const pad = $('stick'), knob = pad.firstElementChild;
  let padId = null;
  const padMove = e => {
    const b = pad.getBoundingClientRect(), R = b.width / 2;
    let x = (e.clientX - b.left - R) / (R * .75), y = (e.clientY - b.top - R) / (R * .75);
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    stick.x = x; stick.y = y; knob.style.translate = `${x * R * .6}px ${y * R * .6}px`;
  };
  const padEnd = e => { if (e.pointerId === padId) { padId = null; stick.x = stick.y = 0; knob.style.translate = '0 0'; } };
  pad.addEventListener('pointerdown', e => { sfx.unlock(); padId = e.pointerId; pad.setPointerCapture(padId); padMove(e); });
  pad.addEventListener('pointermove', e => { if (e.pointerId === padId) padMove(e); });
  pad.addEventListener('pointerup', padEnd); pad.addEventListener('pointercancel', padEnd);

  // ---------- simulation ----------
  function moveMe(dt, p) {
    let dx = stick.x, dz = stick.y;
    dx += (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    dz += (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
    let len = Math.hypot(dx, dz);
    if (len > 1) { dx /= len; dz /= len; len = 1; }
    if (p.c.down || len < .12) dx = dz = len = 0;
    const max = p.c.frozen > 0 ? 1.6 : performance.now() < p.boostUntil ? 10 : 6.8;
    let x = me.x + dx * max * dt, z = me.z + dz * max * dt;
    for (const [ox, oz] of OBSTACLES) { // slide around cover
      const ex = x - ox, ez = z - oz, d = Math.hypot(ex, ez);
      if (d < 1.55 && d > 0) { x = ox + ex / d * 1.55; z = oz + ez / d * 1.55; }
    }
    me.x = clamp(x, -ARENA.x, ARENA.x); me.z = clamp(z, -ARENA.z, ARENA.z);
    me.speed = len * max;
    if (len) me.ry = Math.atan2(dx, dz);
    me.vy -= 20 * dt; me.y = Math.max(0, me.y + me.vy * dt); if (me.y === 0) me.vy = 0;
    p.x = me.x; p.z = me.z; p.ry = me.ry; p.y = me.y; p.speed = me.speed;

    const now = performance.now(), moving = len > 0;
    // live movement: 4 messages a second while moving (Realtime quotas count every delivery), one on stop, and a slow heartbeat
    if (jumped || (moving && now - lastSent > 240) || (!moving && sentMoving) || now - lastSent > 3000) {
      net.send('move', {x: +me.x.toFixed(2), z: +me.z.toFixed(2), vx: +(dx * max).toFixed(2), vz: +(dz * max).toFixed(2), ry: +me.ry.toFixed(2), j: jumped});
      lastSent = now; sentMoving = moving; jumped = false;
    }
    // the server keeps a coarse copy for validating hits
    if (now - lastSaved > (Math.hypot(me.x - saved.x, me.z - saved.z) > .2 ? 700 : 1800)) { lastSaved = now; saved = {x: me.x, z: me.z}; net.savePos(me.x, me.z); }
    if (PILES.some(([px, pz]) => Math.hypot(me.x - px, me.z - pz) < 1.8)) net.atPile();
  }
  function moveRemote(dt, p) {
    const age = p.at ? Math.min(.3, (performance.now() - p.at) / 1000) : 0;
    const gx = p.tx + p.vx * age, gz = p.tz + p.vz * age, k = Math.min(1, dt * 12);
    const ox = p.x, oz = p.z;
    p.x += (gx - p.x) * k; p.z += (gz - p.z) * k;
    p.speed = Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, .001);
    p.vy = (p.vy || 0) - 20 * dt; p.y = Math.max(0, p.y + p.vy * dt); if (p.y === 0) p.vy = 0;
  }
  const v = new THREE.Vector3(), camGoal = new THREE.Vector3(), look = new THREE.Vector3(0, 0, 4);
  function tick(now) {
    if (!running) return;
    frame = requestAnimationFrame(tick);
    const raw = now - last;
    if (raw < 15) return; // cap at 60 fps on high refresh screens
    last = now;
    const dt = Math.min(.1, raw / 1000); time += dt; // below 10 fps the game slows rather than tunnels through cover
    // Auto quality: drop to the battery saver if frames stay slow.
    if (quality === 'auto' && !low && time > 4) {
      frames++; if (raw > 26) slow++;
      if (frames >= 120) { if (slow > 60) applyQuality(true); frames = slow = 0; }
    }
    const spectate = !players.has(net.id);
    for (const p of players.values()) {
      p.id === net.id ? moveMe(dt, p) : moveRemote(dt, p);
      p.c.root.position.set(p.x, 0, p.z);
      let turn = p.ry - p.c.root.rotation.y; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      p.c.root.rotation.y += turn * Math.min(1, dt * 14);
      p.c.held.visible = p.id === net.id && net.ammo() > 0 && !p.c.down;
      if (p.c.held.visible) p.c.held.material = shotMat(colorFor(net.ammoKind(), 0));
      p.c.season = world.season;
      p.c.animate(dt, p.speed, p.y, time);
    }
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i], k = (now - s.start) / s.ms;
      if (k >= 1) { shots.splice(i, 1); scene.remove(s.m); impact(s); continue; }
      arc(s.o, s.t, Math.max(0, k), s.m.position); s.m.rotation.x += dt * 9; s.m.rotation.z += dt * 7;
      if (Math.random() < (low ? .3 : .8)) world.emit(s.m.position.x, s.m.position.y, s.m.position.z, s.color, s.kind === 'giant' ? .18 : .09, 0, 0, 0, .3, 2);
    }
    for (const p of players.values()) {
      if (p.c.frozen > 0 && Math.random() < .15) world.emit(p.x + Math.random() - .5, 2 * Math.random() + .2, p.z + Math.random() - .5, '#d9f6ff', .07, 0, .4, 0, .7, 0);
      if (performance.now() < p.boostUntil && p.speed > 1) world.emit(p.x, .2, p.z, '#ffe14d', .1, 0, 1, 0, .4, 2);
    }
    world.update(dt, time);
    showAim(aim);
    // follow camera
    const fx = spectate ? 0 : clamp(me.x, -13, 13), fz = spectate ? 0 : clamp(me.z, -8, 9);
    const portrait = innerWidth < innerHeight;
    // close-up while a losing scene plays
    const star = focus && now < focus.until ? players.get(focus.id) : null;
    if (star) camGoal.set(star.x, 4.6, star.z + (portrait ? 9 : 6.5));
    else camGoal.set(fx, portrait ? 17 : 12.5, fz + (portrait ? 14.5 : 13));
    if (aimId === null) { camera.position.lerp(camGoal, Math.min(1, dt * 4)); look.lerp(star ? v.set(star.x, 1.2, star.z) : v.set(fx, .5, fz - 1.5), Math.min(1, dt * 4)); }
    camera.lookAt(look);
    if (shake > 0) { shake -= dt; camera.position.x += (Math.random() - .5) * shake * .6; camera.position.y += (Math.random() - .5) * shake * .6; }
    world.render();
    for (const p of players.values()) {
      v.set(p.x, p.c.down ? 2.9 : 2.45 + p.y, p.z).project(camera);
      p.tag.style.visibility = v.z < 1 ? '' : 'hidden';
      p.tag.style.transform = `translate(-50%,-100%) translate(${((v.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - v.y) / 2 * innerHeight).toFixed(1)}px)`;
    }
  }
  let focus = null;
  const zoom = (id, secs) => { focus = {id, until: performance.now() + secs * 1000}; };
  function applyQuality(isLow) { low = isLow; world.setQuality(low); }
  function setQuality(q) { quality = q; frames = slow = 0; applyQuality(q === 'low' || (q === 'auto' && weak)); }
  function start() {
    if (running || document.hidden) return;
    running = true; last = performance.now(); frame = requestAnimationFrame(tick);
  }
  function stop() { running = false; cancelAnimationFrame(frame); keys.clear(); aim = null; aimId = null; }
  // Nothing is drawn or simulated while the page is in the background.
  let wanted = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { wanted = running; stop(); }
    else if (wanted) { shots.splice(0).forEach(s => scene.remove(s.m)); start(); }
  });
  function clear() {
    focus = null; setPlayers([]); shots.splice(0).forEach(s => scene.remove(s.m));
    me.x = 0; me.z = 9; me.y = me.vy = 0;
  }
  return {me, players, focus: zoom, setPlayers, remoteMove, throwShots, hitFx, emote, say, setSeason: world.setSeason, setQuality, start, stop, clear, jump,
    greet: () => { lastSent = 0; }, get low() { return low; }};
}
