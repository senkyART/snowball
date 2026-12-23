// Canvas effects only: snowfall, flying snowballs, splats, snow lettering, aim guide.
const Fx = (() => {
  const cv = document.getElementById('fx'), g = cv.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W, H, flakes = [], balls = [], bits = [], words = null, aim = null, last = 0;
  const puff = document.createElement('canvas'); puff.width = puff.height = 32;
  const p = puff.getContext('2d'), q = p.createRadialGradient(16,16,0,16,16,16);
  q.addColorStop(0,'#fff'); q.addColorStop(.6,'#fff'); q.addColorStop(1,'#cfe4ff00'); p.fillStyle = q; p.fillRect(0,0,32,32);
  const dot = (x,y,r) => g.drawImage(puff, x-r, y-r, r*2, r*2);
  function size() {
    W = innerWidth; H = innerHeight; const d = Math.min(devicePixelRatio || 1, 2);
    cv.width = W*d; cv.height = H*d; g.setTransform(d,0,0,d,0,0);
    flakes = Array.from({length: calm ? 25 : Math.min(160, W*H/6000 | 0)}, () => ({x:Math.random()*W, y:Math.random()*H, r:1.5+Math.random()*3.5, p:Math.random()*7}));
  }
  addEventListener('resize', size); size();
  function ball(x,y,r) {
    g.fillStyle = '#fff'; g.strokeStyle = '#7fa3d4'; g.lineWidth = 2;
    g.beginPath(); g.arc(x,y,r,0,7); g.fill(); g.stroke();
  }
  function frame(now) {
    const dt = Math.min(50, now - last) / 16; last = now; g.clearRect(0,0,W,H);
    for (const f of flakes) {
      f.y += f.r*.28*dt; f.x += Math.sin(f.y/40 + f.p)*.4*dt;
      if (f.y > H) { f.y = -5; f.x = Math.random()*W; }
      dot(f.x, f.y, f.r);
    }
    balls = balls.filter(b => {
      const k = (now - b.t)/b.ms; if (k >= 1) return false;
      ball(b.x0 + (b.x1-b.x0)*k, b.y0 + (b.y1-b.y0)*k - Math.sin(k*Math.PI)*90, 14 - k*4); return true;
    });
    bits = bits.filter(b => {
      b.life -= .025*dt; b.x += b.vx*dt; b.y += b.vy*dt; b.vy += .25*dt;
      if (b.life > 0) dot(b.x, b.y, b.r*b.life); return b.life > 0;
    });
    if (words) {
      const t = now - words.t, u = 1 - (1 - Math.min(1, t/900))**3, fall = Math.max(0, t-2600)/1000;
      for (const d of words.d) dot(d.x0+(d.x-d.x0)*u, d.y0+(d.y-d.y0)*u + fall*fall*d.v, 3.2);
      if (t > 4000) words = null;
    }
    if (aim) {
      g.setLineDash([3,9]); g.lineWidth = 4; g.strokeStyle = '#e5566d'; g.beginPath(); g.moveTo(aim.x0,aim.y0);
      g.quadraticCurveTo((aim.x0+aim.x1)/2, (aim.y0+aim.y1)/2-180, aim.x1, aim.y1); g.stroke();
      g.beginPath(); g.setLineDash([]); g.arc(aim.x1,aim.y1,18,0,7); g.stroke(); ball(aim.x0,aim.y0,16);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    throw: (x0,y0,x1,y1,ms) => balls.push({x0,y0,x1,y1,ms,t:performance.now()}),
    aim: a => aim = a,
    splat(x,y) { for (let i=0; i<(calm?10:34); i++) bits.push({x,y,vx:(Math.random()-.5)*11,vy:-Math.random()*7,r:3+Math.random()*6,life:1}); },
    say(text) { // snow letters, like the original snowball page
      const o = document.createElement('canvas'); o.width = W; o.height = H; const c = o.getContext('2d');
      let f = Math.min(80, W/6); c.font = `800 ${f}px system-ui`;
      f *= Math.min(1, W*.9/c.measureText(text).width); c.font = `800 ${f}px system-ui`;
      c.textAlign = 'center'; c.fillText(text, W/2, H*.38);
      const px = c.getImageData(0,0,W,H).data, step = Math.max(3, f/16 | 0), d = [];
      for (let y=0; y<H; y+=step) for (let x=0; x<W; x+=step) if (px[(y*W+x)*4+3] > 128)
        d.push({x,y,x0:W/2+(Math.random()-.5)*W,y0:Math.random()*H,v:60+Math.random()*120});
      words = {d, t:performance.now()};
    }
  };
})();
