// The playground: one scene, rebuilt per season, plus weather and a pooled particle system.
import * as THREE from 'three';

// Same positions as in game.sql, so what blocks a shot on screen blocks it on the server.
export const OBSTACLES = [[-7, -2], [7, 2], [0, -6], [0, 6]];
export const PILES = [[-13, 0], [13, 0], [0, 0]];
export const ARENA = {x: 18, z: 12};

export const SEASONS = {
  winter: {icon: '❄️', label: 'Winter', ball: 'Snowball', sky: '#9dbfe6', ground: '#eef5ff', sun: '#fff2dd', sunPower: 1.7, ambient: '#cfe0ff',
    leaves: ['#3f7d6a', '#56927d'], snowCap: true, weather: '#ffffff', fall: 1.1, wind: .4, shot: '#ffffff', splash: ['#ffffff', '#dcecff', '#b9d8ff'], wet: false},
  spring: {icon: '🌸', label: 'Spring', ball: 'Blossom bubble', sky: '#bfe4ff', ground: '#86d06a', sun: '#fff6e0', sunPower: 1.9, ambient: '#e6f4ff',
    leaves: ['#ffb3cf', '#ff94bd', '#8fd175'], weather: '#ffc2da', fall: .7, wind: .9, shot: '#ff8fc7', splash: ['#ff8fc7', '#ffd1e8', '#9be7ff', '#fff27a'], wet: true},
  summer: {icon: '☀️', label: 'Summer', ball: 'Water balloon', sky: '#6fcdf5', ground: '#f2d58c', sun: '#fff0c0', sunPower: 2.3, ambient: '#fff0d8',
    leaves: ['#2fae5a', '#48c46a'], weather: null, fall: 0, wind: 0, shot: null, splash: ['#4ab8ff', '#9be0ff', '#e4f8ff'], wet: true},
  autumn: {icon: '🍂', label: 'Autumn', ball: 'Acorn bomb', sky: '#f3c79a', ground: '#c99a4b', sun: '#ffd9a0', sunPower: 1.8, ambient: '#ffe2c4',
    leaves: ['#e8762c', '#c9462f', '#f0b02f'], weather: '#e8862c', fall: 1.3, wind: 2.4, shot: '#a5662b', splash: ['#e8762c', '#f0b02f', '#c9462f'], wet: false},
};
export const BALLOONS = ['#ff5d7a', '#ffb22e', '#57d163', '#3fb6ff', '#b16cff'];

const rnd = (a, b) => a + Math.random() * (b - a);
const dummy = new THREE.Object3D();

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: devicePixelRatio < 2, powerPreference: 'default'});
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, .5, 160);
  const hemi = new THREE.HemisphereLight('#fff', '#8a8f9c', 1.5), sun = new THREE.DirectionalLight('#fff', 1.8);
  sun.position.set(-12, 24, 14); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {left: -24, right: 24, top: 20, bottom: -20, near: 4, far: 60});
  scene.add(hemi, sun);
  let season = null, key = '', decor = null, weather = null, flyers = [], low = false;

  // ---------- particles (one instanced mesh, no allocation while playing) ----------
  const MAX = 500;
  const bits = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial(), MAX);
  bits.frustumCulled = false; scene.add(bits);
  const P = Array.from({length: MAX}, () => ({life: 0}));
  let next = 0;
  const tint = new THREE.Color();
  for (let i = 0; i < MAX; i++) { dummy.scale.setScalar(0); dummy.updateMatrix(); bits.setMatrixAt(i, dummy.matrix); bits.setColorAt(i, tint.set('#fff')); }
  function emit(x, y, z, color, size, vx, vy, vz, life, gravity = 14) {
    const i = next; next = (next + 1) % (low ? 180 : MAX);
    Object.assign(P[i], {x, y, z, size, vx, vy, vz, life, max: life, gravity});
    bits.setColorAt(i, tint.set(color)); bits.instanceColor.needsUpdate = true;
  }
  function burst(x, y, z, colors, n, power, size) {
    for (let i = 0; i < (low ? n / 2 : n); i++) {
      const a = Math.random() * 6.283, s = rnd(.2, 1) * power;
      emit(x, y, z, colors[i % colors.length], size * rnd(.5, 1.3), Math.cos(a) * s, rnd(.3, 1.2) * power, Math.sin(a) * s, rnd(.5, 1.1));
    }
  }
  // Flat marks left on the ground: puddles, snow splats.
  const marks = [];
  const disc = new THREE.CircleGeometry(1, 20);
  function mark(x, z, color, radius) {
    const m = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({color, transparent: true, opacity: .65, depthWrite: false}));
    m.rotation.x = -Math.PI / 2; m.position.set(x, .03 + marks.length * .001, z); m.scale.setScalar(radius);
    scene.add(m); marks.push({m, life: 6});
    if (marks.length > (low ? 6 : 16)) drop(marks.shift());
  }
  const drop = k => { scene.remove(k.m); k.m.material.dispose(); };

  // ---------- scenery ----------
  function instances(group, geo, color, list, shadow = true) {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({color: '#ffffff'}), list.length);
    list.forEach((t, i) => {
      dummy.position.set(t[0], t[1], t[2]); dummy.scale.set(t[3], t[4] ?? t[3], t[5] ?? t[3]); dummy.rotation.set(0, t[6] ?? 0, 0); dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, tint.set(Array.isArray(color) ? color[i % color.length] : color));
    });
    m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m;
  }
  function build(name) {
    const S = SEASONS[name], g = new THREE.Group();
    const sphere = new THREE.SphereGeometry(1, 12, 9), cyl = new THREE.CylinderGeometry(1, 1.2, 1, 8), cone = new THREE.ConeGeometry(1, 1, 9), box = new THREE.BoxGeometry(1, 1, 1);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 120), new THREE.MeshLambertMaterial({color: S.ground}));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);

    const trees = [];
    for (let i = 0; i < (low ? 20 : 38); i++) {
      // ring outside the arena; fewer near the camera side so they never hide players
      const side = i % 4;
      const x = side < 2 ? rnd(-30, 30) : (side === 2 ? -1 : 1) * rnd(21, 32);
      const z = side === 0 ? rnd(-26, -15) : side === 1 ? rnd(-20, -15) : rnd(-15, 10);
      trees.push([x, z, rnd(.8, 1.5)]);
    }
    instances(g, cyl, '#8a5a3a', trees.map(([x, z, s]) => [x, s * .8, z, s * .28, s * 1.6, s * .28]));
    if (name === 'winter') {
      for (const [y, w] of [[2, 1.5], [2.9, 1.15], [3.7, .8]]) {
        instances(g, cone, S.leaves, trees.map(([x, z, s]) => [x, s * y, z, s * w, s * 1.4, s * w]));
        instances(g, cone, '#ffffff', trees.map(([x, z, s]) => [x, s * (y + .42), z, s * w * .55, s * .6, s * w * .55]), false);
      }
    } else {
      for (const [dx, y, w] of [[0, 2.4, 1.3], [-.8, 1.9, .85], [.8, 2, .9]])
        instances(g, sphere, S.leaves, trees.map(([x, z, s]) => [x + dx * s, s * y, z, s * w]));
    }

    // fence around the arena
    const posts = [];
    for (let x = -19; x <= 19; x += 2) posts.push([x, .4, -13]);
    for (let z = -11; z <= 13; z += 2) posts.push([-19, .4, z], [19, .4, z]);
    instances(g, box, name === 'winter' ? '#9a6b4b' : '#c08a5a', posts.map(([x, y, z]) => [x, y, z, .22, .8, .22]));
    instances(g, box, '#c99a6a', [[0, .62, -13, 38, .12, .1], [-19, .62, 0, .1, .12, 26], [19, .62, 0, .1, .12, 26]]);

    // cover in the arena: snowmen, flower bushes, beach huts, pumpkins
    for (const [x, z] of OBSTACLES) {
      if (name === 'winter') {
        instances(g, sphere, '#ffffff', [[x, .75, z, 1.05, .85, 1.05], [x, 1.85, z, .7], [x, 2.65, z, .48]]);
        instances(g, sphere, '#22304d', [[x - .16, 2.75, z + .43, .07], [x + .16, 2.75, z + .43, .07], [x, 1.9, z + .7, .08]], false);
        instances(g, cone, '#ff8b2b', [[x, 2.62, z + .55, .1, .35, .1]], false);
        instances(g, cyl, '#e5566d', [[x, 3.1, z, .34, .45, .34]]);
      } else if (name === 'autumn') {
        instances(g, sphere, ['#e8762c', '#f28c38'], [[x, .7, z, 1.1, .75, 1.1], [x, 1.75, z, .65, .5, .65]]);
        instances(g, cyl, '#5c7a2e', [[x, 2.3, z, .12, .4, .12]]);
      } else if (name === 'summer') {
        instances(g, cyl, '#ffffff', [[x, 1.2, z, .09, 2.4, .09]]);
        instances(g, cone, ['#ff5d7a'], [[x, 2.6, z, 1.6, .8, 1.6]]);
        instances(g, cyl, ['#3fb6ff'], [[x, .55, z, .9, 1.1, .9]]);
      } else {
        instances(g, sphere, ['#4fae55', '#62bf5e', '#46a04d'], [[x, .8, z, 1.1, .95, 1.1], [x - .5, 1.4, z, .65], [x + .5, 1.3, z + .2, .6]]);
        instances(g, sphere, ['#ff86b3', '#ffffff', '#ffe25c'], Array.from({length: 14}, (_, i) => [x + Math.cos(i * 2.4) * .95, .6 + (i % 5) * .28, z + Math.sin(i * 2.4) * .95, .14]), false);
      }
    }
    // ammo piles
    for (const [x, z] of PILES) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, .09, 6, 30), new THREE.MeshBasicMaterial({color: '#ffd966'}));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, .06, z); g.add(ring);
      instances(g, name === 'summer' ? sphere : new THREE.IcosahedronGeometry(1, 1), name === 'summer' ? BALLOONS : [S.shot || '#ffffff'],
        [[x - .3, .25, z, .28], [x + .3, .25, z, .28], [x, .25, z + .35, .28], [x, .25, z - .35, .28], [x, .62, z, .28]]);
    }
    // small things on the ground
    const scatter = n => Array.from({length: low ? n / 2 : n}, () => [rnd(-24, 24), rnd(-18, 15)]);
    if (name === 'winter') instances(g, sphere, '#ffffff', scatter(50).map(([x, z]) => [x, 0, z, rnd(.3, .9), .16, rnd(.3, .9)]), false);
    if (name === 'spring') instances(g, sphere, ['#ff86b3', '#fff', '#ffe25c', '#c59bff'], scatter(220).map(([x, z]) => [x, .12, z, .13, .09, .13]), false);
    if (name === 'summer') instances(g, sphere, ['#fff0c2', '#ffb0a0', '#ffffff'], scatter(90).map(([x, z]) => [x, .04, z, .17, .06, .14, rnd(0, 6)]), false);
    if (name === 'autumn') instances(g, sphere, S.leaves, scatter(260).map(([x, z]) => [x, .05, z, .26, .03, .16, rnd(0, 6)]), false);
    // a cosy cabin at the back
    instances(g, box, '#8d5a44', [[-13, 1.5, -19, 5, 3, 4]]);
    instances(g, new THREE.ConeGeometry(1, 1, 4), name === 'winter' ? '#ffffff' : '#c4485a', [[-13, 4.1, -19, 4.2, 2.3, 3.6, Math.PI / 4]]);
    for (const x of [-14.2, -11.8]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(.9, .9), new THREE.MeshBasicMaterial({color: '#ffdd77'}));
      w.position.set(x, 1.6, -16.98); g.add(w);
    }
    return g;
  }
  function makeWeather(S) {
    if (!S.weather) return null;
    const n = low ? 150 : 550, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([rnd(-28, 28), rnd(0, 18), rnd(-22, 18)], i * 3);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tex = document.createElement('canvas'); tex.width = tex.height = 32;
    const c = tex.getContext('2d'); c.fillStyle = '#fff'; c.beginPath(); c.ellipse(16, 16, 14, season === 'winter' ? 14 : 8, .6, 0, 7); c.fill();
    return new THREE.Points(geo, new THREE.PointsMaterial({color: S.weather, map: new THREE.CanvasTexture(tex), size: season === 'winter' ? .22 : .34, transparent: true, alphaTest: .3}));
  }
  function makeFlyers() {
    if (season !== 'spring' && season !== 'summer') return [];
    const wing = new THREE.CircleGeometry(.18, 8);
    return Array.from({length: low ? 3 : 8}, (_, i) => {
      const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({color: BALLOONS[i % 5], side: THREE.DoubleSide});
      const wings = [-1, 1].map(x => { const p = new THREE.Group(), w = new THREE.Mesh(wing, m); w.rotation.x = -Math.PI / 2; w.position.x = x * .17; p.add(w); g.add(p); return p; });
      scene.add(g); return {g, wings, m, wing, o: rnd(0, 20), x: rnd(-15, 15), z: rnd(-10, 8)};
    });
  }
  function dispose(obj) {
    obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } if (o.isInstancedMesh) o.dispose(); });
    scene.remove(obj);
  }
  function setSeason(name) {
    const next = name + (low ? '-low' : '');
    if (next === key) return;
    key = next; season = name;
    const S = SEASONS[name];
    if (decor) dispose(decor);
    if (weather) dispose(weather);
    flyers.forEach(f => { scene.remove(f.g); f.wing.dispose(); f.m.dispose(); });
    marks.splice(0).forEach(drop);
    scene.background = new THREE.Color(S.sky); scene.fog = new THREE.Fog(S.sky, 45, 90);
    hemi.color.set(S.ambient); sun.color.set(S.sun); sun.intensity = S.sunPower;
    decor = build(name); weather = makeWeather(S); flyers = makeFlyers();
    scene.add(decor); if (weather) scene.add(weather);
  }

  function update(dt, time) {
    let dirty = false;
    for (let i = 0; i < MAX; i++) {
      const p = P[i];
      if (p.life <= 0) continue;
      p.life -= dt; p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < .05) { p.y = .05; p.vx *= .6; p.vz *= .6; p.vy = 0; }
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(p.life > 0 ? p.size * Math.min(1, p.life / p.max * 2) : 0);
      dummy.updateMatrix(); bits.setMatrixAt(i, dummy.matrix); dirty = true;
    }
    if (dirty) bits.instanceMatrix.needsUpdate = true;
    for (let i = marks.length - 1; i >= 0; i--) {
      const k = marks[i]; k.life -= dt; k.m.material.opacity = Math.min(.65, k.life / 3);
      if (k.life <= 0) { drop(k); marks.splice(i, 1); }
    }
    if (weather) {
      const S = SEASONS[season], a = weather.geometry.attributes.position, v = a.array;
      const gust = S.wind * (1 + Math.sin(time * .6) * .8);
      for (let i = 0; i < v.length; i += 3) {
        v[i] += (gust + Math.sin(time + i) * .5) * dt; v[i + 1] -= S.fall * (1 + (i % 7) / 9) * dt;
        if (v[i + 1] < 0) v[i + 1] = 18;
        if (v[i] > 28) v[i] = -28;
      }
      a.needsUpdate = true;
    }
    for (const f of flyers) {
      const t = time * .35 + f.o;
      f.g.position.set(f.x + Math.sin(t) * 4, 1.8 + Math.sin(t * 3) * .5, f.z + Math.cos(t * 1.3) * 3);
      f.g.rotation.y = t; f.wings[0].rotation.z = Math.sin(time * 16 + f.o) * .9; f.wings[1].rotation.z = -f.wings[0].rotation.z;
    }
  }
  function setQuality(isLow) {
    low = isLow;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, low ? 1 : 1.75));
    renderer.shadowMap.enabled = !low; sun.castShadow = !low;
    scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    if (season) setSeason(season);
    resize();
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 62 : 48; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  return {THREE, renderer, scene, camera, setSeason, setQuality, update, emit, burst, mark, get season() { return season; }, render: () => renderer.render(scene, camera)};
}
