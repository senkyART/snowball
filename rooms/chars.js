// Procedural animal characters: a small joint hierarchy, animated in code (no model downloads).
import * as THREE from 'three';

const G = {
  cube: new THREE.BoxGeometry(1, 1, 1),
  disc: new THREE.CircleGeometry(1, 24),
  ball: new THREE.SphereGeometry(1, 16, 12),
  cap: new THREE.CapsuleGeometry(1, 1, 4, 10),
  cone: new THREE.ConeGeometry(1, 1, 10),
  ring: new THREE.TorusGeometry(1, .28, 8, 18),
  ice: new THREE.IcosahedronGeometry(1, 0),
};
const mats = new Map();
const mat = c => mats.get(c) || mats.set(c, new THREE.MeshLambertMaterial({color: c})).get(c);
const iceMat = new THREE.MeshPhongMaterial({color: '#bfeaff', transparent: true, opacity: .45, shininess: 120, flatShading: true, depthWrite: false});
const shieldMat = new THREE.MeshPhongMaterial({color: '#ffe36b', transparent: true, opacity: .25, depthWrite: false});
const dropMat = new THREE.MeshBasicMaterial({color: '#6fc8ff'});
const puddleMat = new THREE.MeshBasicMaterial({color: '#4ab8ff', transparent: true, opacity: .7, depthWrite: false});
const bubbleMat = new THREE.MeshPhongMaterial({color: '#ffc6e4', transparent: true, opacity: .35, shininess: 150, depthWrite: false});
const starMat = new THREE.MeshBasicMaterial({color: '#ffe14d'});

export const SPECIES = {
  '🦊': {name: 'Fox', fur: '#f08a3c', belly: '#fff1dd', ear: 'point', nose: '#3a2418', tail: true},
  '🐻': {name: 'Bear', fur: '#9a6440', belly: '#e8c9a0', ear: 'round', nose: '#2c1a10'},
  '🐰': {name: 'Bunny', fur: '#eee6ee', belly: '#ffd3df', ear: 'long', nose: '#e5768d', tail: true},
  '🐸': {name: 'Frog', fur: '#62c45a', belly: '#e9f8b5', ear: 'eyes', nose: null},
  '🐧': {name: 'Penguin', fur: '#35456b', belly: '#ffffff', ear: null, nose: '#ffa82e'},
  '🐱': {name: 'Kitty', fur: '#b9b4cc', belly: '#ffffff', ear: 'point', nose: '#ff8fab', tail: true, whiskers: true},
  '🐼': {name: 'Panda', fur: '#ffffff', belly: '#f4f4f8', ear: 'round', earColor: '#2b2b38', limb: '#2b2b38', patch: '#2b2b38', nose: '#2b2b38'},
};
const SCARF = ['#e5566d', '#3d9be0', '#ffcc33', '#8d6adf', '#2fbf93', '#ff8243'];

function part(parent, geo, color, x, y, z, sx, sy = sx, sz = sx) {
  const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m;
}
function joint(parent, x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

export function makeCharacter(avatar, id) {
  const s = SPECIES[avatar] || SPECIES['🦊'];
  const root = new THREE.Group(), body = joint(root, 0, 0, 0);
  const hips = joint(body, 0, .55, 0);
  part(hips, G.ball, s.fur, 0, .28, 0, .45, .52, .4);
  part(hips, G.ball, s.belly, 0, .24, .17, .32, .4, .27);
  const scarf = SCARF[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % SCARF.length];
  const collar = part(hips, G.ring, scarf, 0, .7, 0, .28); collar.rotation.x = Math.PI / 2;
  part(hips, G.ball, scarf, .17, .53, .34, .09, .18, .05);

  const head = joint(hips, 0, 1.04, 0);
  part(head, G.ball, s.fur, 0, 0, 0, .43, .4, .4);
  if (avatar !== '🐸') part(head, G.ball, s.belly, 0, -.1, .2, .27, .2, .23);
  const eyeY = s.ear === 'eyes' ? .34 : .06, eyeZ = s.ear === 'eyes' ? .2 : .36;
  const eyes = [-.17, .17].map(x => {
    if (s.ear === 'eyes') { part(head, G.ball, s.fur, x, .3, .08, .17); part(head, G.ball, '#ffffff', x, .33, .16, .11); }
    return part(head, G.ball, '#141c2e', x, eyeY, eyeZ, .055, .075, .05);
  });
  if (s.nose) avatar === '🐧' ? part(head, G.cone, s.nose, 0, -.08, .47, .1, .22, .08).rotation.x = Math.PI / 2 : part(head, G.ball, s.nose, 0, -.05, .43, .07, .05, .05);
  part(head, G.ball, '#c4485a', 0, -.19, .39, .08, .025, .03);
  for (const x of [-1, 1]) {
    if (s.ear === 'point') { const e = part(head, G.cone, s.fur, x * .25, .4, 0, .15, .34, .1); e.rotation.z = -x * .3; }
    if (s.ear === 'round') { part(head, G.ball, s.earColor || s.fur, x * .3, .33, 0, .15, .15, .09); part(head, G.ball, s.earColor || s.belly, x * .3, .33, .06, .08, .08, .05); }
    if (s.ear === 'long') { const e = joint(head, x * .17, .3, -.02); e.rotation.z = -x * .18; part(e, G.cap, s.fur, 0, .32, 0, .1, .22, .07); part(e, G.cap, s.belly, 0, .32, .05, .05, .19, .03); }
    part(head, G.ball, '#ff9db0', x * .29, -.08, .29, .07, .05, .03);
    if (s.patch) part(head, G.ball, s.patch, x * .18, .05, .32, .12, .14, .06).rotation.z = x * .5;
    if (s.whiskers) for (const y of [-.06, -.13]) part(head, G.ball, '#5b566e', x * .34, y, .32, .13, .008, .008).rotation.z = x * (y + .09) * 4;
  }
  if (s.patch) for (const x of [-.17, .17]) part(head, G.ball, '#ffffff', x + .02, .09, .41, .02);
  const arms = [-1, 1].map(x => {
    const a = joint(hips, x * .42, .55, 0);
    part(a, G.cap, s.limb || s.fur, x * .03, -.22, 0, .11, .17, .11);
    return a;
  });
  const legs = [-1, 1].map(x => {
    const l = joint(body, x * .2, .55, 0);
    part(l, G.cap, s.limb || s.fur, 0, -.24, 0, .13, .14, .13);
    part(l, G.ball, avatar === '🐧' ? '#ffa82e' : s.limb || s.belly, 0, -.49, .08, .16, .09, .23);
    return l;
  });
  if (s.tail) part(hips, G.ball, avatar === '🐰' ? '#ffffff' : s.fur, 0, .1, -.46, .2, avatar === '🦊' ? .2 : .18, avatar === '🦊' ? .4 : .18);
  if (avatar === '🦊') part(hips, G.ball, '#ffffff', 0, .1, -.8, .11);

  const held = part(arms[1], G.ball, '#ffffff', .05, -.48, .1, .15); held.visible = false;
  const ice = part(root, G.ice, iceMat, 0, 1.15, 0, .9, 1.35, .9); ice.visible = false;
  const shield = part(root, G.ball, shieldMat, 0, 1.15, 0, 1.1, 1.4, 1.1); shield.visible = false;
  const drops = joint(root, 0, 0, 0); drops.visible = false;
  for (let i = 0; i < 8; i++) part(drops, G.ball, dropMat, Math.cos(i * 2.4) * .45, 1, Math.sin(i * 2.4) * .45, .05, .09, .05);
  const stars = joint(root, 0, 1.1, 0); stars.visible = false;
  for (let i = 0; i < 4; i++) part(stars, G.ice, starMat, Math.cos(i * 1.57) * .6, 0, Math.sin(i * 1.57) * .6, .12);
  // Losing scenes, one per season.
  const block = part(root, G.cube, iceMat, 0, 1.15, 0, 1.3, 2.5, 1.2);
  const cap = part(head, G.ball, '#ffffff', 0, .36, 0, .34, .16, .34);
  const puddle = part(root, G.disc, puddleMat, 0, .04, 0, 1); puddle.rotation.x = -Math.PI / 2;
  const bubble = part(root, G.ball, bubbleMat, 0, 1.15, 0, 1.25);
  const pile = joint(root, 0, 0, 0);
  for (let i = 0; i < 46; i++) {
    const a = i * 2.4, h = (i % 7) / 7, r = .25 + (1 - h) * .75;
    part(pile, G.ball, ['#e8762c', '#c9462f', '#f0b02f'][i % 3], Math.cos(a) * r, .1 + h * 1.05, Math.sin(a) * r, .3, .09, .2).rotation.set(a, a, h);
  }
  const extras = [block, cap, puddle, bubble, pile];
  extras.forEach(o => o.visible = false);
  root.traverse(o => { if (o.isMesh && o.material.type === 'MeshLambertMaterial') o.castShadow = true; });

  // Timers are seconds remaining.
  const c = {root, held, phase: Math.random() * 7, throwT: 0, hitT: 0, emote: null, emoteT: 0, wet: 0, frozen: 0, shield: 0, down: false, fall: 0, season: 'winter'};
  c.animate = (dt, speed, airY, time) => {
    for (const k of ['throwT', 'hitT', 'emoteT', 'wet', 'frozen', 'shield']) c[k] = Math.max(0, c[k] - dt);
    const slow = c.frozen > 0 ? .3 : 1, moving = speed > .3 && !c.down, run = speed > 5;
    c.phase += dt * slow * (moving ? 3 + speed * 1.5 : 2.2);
    const swing = moving ? Math.sin(c.phase) * (run ? 1.1 : .65) : 0;
    legs[0].rotation.x = swing; legs[1].rotation.x = -swing;
    arms[0].rotation.set(-swing, 0, -.12); arms[1].rotation.set(swing, 0, .12);
    hips.position.y = .55 + (moving ? Math.abs(Math.cos(c.phase)) * .09 : Math.sin(c.phase) * .025);
    hips.rotation.set(run && moving ? .2 : 0, 0, 0); head.rotation.set(0, moving ? 0 : Math.sin(c.phase * .4) * .2, 0);
    let lift = airY;
    if (airY > .05) { legs[0].rotation.x = -.7; legs[1].rotation.x = .4; arms[0].rotation.z = -1.7; arms[1].rotation.z = 1.7; }
    if (c.emoteT > 0 && !c.down) {
      const w = Math.sin(time * 14);
      if (c.emote === 'wave') arms[1].rotation.set(0, 0, 2.5 + w * .4);
      if (c.emote === 'happy') { arms[0].rotation.z = -2.6 - w * .2; arms[1].rotation.z = 2.6 + w * .2; lift += Math.abs(Math.sin(time * 9)) * .45; }
      if (c.emote === 'laugh') { hips.rotation.x = -.2 + w * .1; head.rotation.x = -.25 + w * .12; }
      if (c.emote === 'sad') { head.rotation.x = .55; hips.rotation.x = .25; arms[0].rotation.z = arms[1].rotation.z = 0; }
      if (c.emote === 'love') { arms[0].rotation.set(-1.4, 0, .5); arms[1].rotation.set(-1.4, 0, -.5); head.rotation.z = w * .1; }
    }
    if (c.throwT > 0) { const k = 1 - c.throwT / .4; arms[1].rotation.set(k < .35 ? 2.2 * (k / .35) : 2.2 - 4.4 * ((k - .35) / .65), 0, .3); hips.rotation.y = (k - .5) * .5; }
    if (c.hitT > 0) { const w = Math.sin(c.hitT * 25) * c.hitT; hips.rotation.z = w * .7; head.rotation.z = -w * .9; arms[0].rotation.z = -1.8; arms[1].rotation.z = 1.8; }
    // Losing scene: frozen in ice, soaked in a puddle, floating in a bubble or buried in leaves.
    c.fall += ((c.down ? 1 : 0) - c.fall) * Math.min(1, dt * 2.5);
    const k = c.fall > .02 ? c.fall : 0, at = c.season;
    body.position.set(0, lift, 0);
    extras.forEach(o => o.visible = false);
    if (k) {
      if (at === 'winter') {
        body.position.x = Math.sin(time * 45) * .04 * (1 - k * .6); // shivering, less as the ice sets
        arms[0].rotation.set(-1.3, 0, .9); arms[1].rotation.set(-1.3, 0, -.9); head.rotation.x = .2;
        block.visible = cap.visible = true; block.scale.set(1.3, 2.5 * k, 1.2); block.position.y = 1.25 * k;
      } else if (at === 'summer') {
        body.position.y = lift - .4 * k; legs[0].rotation.x = legs[1].rotation.x = -1.45 * k; head.rotation.x = .45 * k;
        arms[0].rotation.set(0, 0, -.35); arms[1].rotation.set(0, 0, .35);
        puddle.visible = true; puddle.scale.setScalar(.4 + k * 1.1);
      } else if (at === 'spring') {
        body.position.y = lift + k * (.7 + Math.sin(time * 2) * .12); arms[0].rotation.z = -2; arms[1].rotation.z = 2;
        bubble.visible = true; bubble.scale.setScalar(1.3 * k); bubble.position.y = 1.15 + body.position.y - lift;
      } else {
        head.rotation.z = Math.sin(time * 2) * .25; pile.visible = true; pile.scale.setScalar(k);
      }
    }
    stars.visible = c.hitT > 0; stars.rotation.y += dt * 6; stars.position.y = 2.25;
    const blink = c.down ? .15 : (time + c.phase * .01) % 3.5 < .12 ? .15 : 1;
    eyes.forEach(e => e.scale.y = .075 * blink);
    ice.visible = c.frozen > 0; ice.rotation.y += dt * .4;
    shield.visible = c.shield > 0; shield.scale.setScalar(1.15 + Math.sin(time * 6) * .04);
    drops.visible = c.wet > 0 || (k > 0 && c.season === 'summer');
    if (drops.visible) drops.children.forEach((d, i) => d.position.y = 1.8 - ((time * 1.6 + i * .37) % 1) * 1.6);
  };
  return c;
}

// Small head-and-shoulders pictures for the picker, rendered once with a throwaway renderer.
export function portraits() {
  const out = {};
  try {
    const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
    renderer.setSize(128, 128);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, .1, 20);
    camera.position.set(0, 1.85, 4.3); camera.lookAt(0, 1.55, 0);
    const sun = new THREE.DirectionalLight('#fff', 1.6); sun.position.set(-2, 4, 5);
    scene.add(new THREE.HemisphereLight('#fff', '#b9b0c8', 2), sun);
    for (const key of Object.keys(SPECIES)) {
      const c = makeCharacter(key, 'preview'); c.animate(0, 0, 0, 1); c.root.rotation.y = -.25;
      scene.add(c.root); renderer.render(scene, camera); out[key] = renderer.domElement.toDataURL(); scene.remove(c.root);
    }
    renderer.dispose(); renderer.forceContextLoss();
  } catch (e) { console.warn('portraits', e.message); }
  return out;
}
