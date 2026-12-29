// The picture of the board: moves along with the real one, lights up what to press, can be played by touch.
import { clamp, isBlack, letter } from './theory.js';
import { emit } from './bus.js';

export const COLORS = { lamp: '#ffae5c', white: '#fff1dc', red: '#ff3b26', cool: '#a9c8e8' };
const W = 2200, H = 1252;
function plain() {                                         // stand-in layout until the photo-real picture is loaded
  const p = {}, box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], kx = 60, kw = 2080 / 15, ky = 640; let w = 0;
  for (let i = 0; i < 25; i++) if (!isBlack(i)) { p['key:' + i] = { hit: box(kx + w * kw + 3, ky, kw - 6, 550) }; w++; } w = 0;
  for (let i = 0; i < 25; i++) if (isBlack(i)) p['key:' + i] = { hit: box(kx + w * kw - 42, ky, 84, 330), black: 1 }; else w++;
  for (let i = 0; i < 8; i++) { p['pad:' + (i + 1)] = { hit: box(430 + (i % 4) * 215, i < 4 ? 365 : 150, 195, 195) }; const c = [1430 + (i % 4) * 180, i < 4 ? 260 : 470]; p['knob:' + (i + 1)] = { c, r: 58, hit: box(c[0] - 85, c[1] - 85, 170, 170) }; }
  [['joystick', 90, 70, 200, 200], ['octave_down', 80, 480, 110, 70], ['octave_up', 210, 480, 110, 70], ['arp', 80, 300, 110, 60], ['tap', 210, 300, 110, 60], ['full_level', 80, 390, 110, 60], ['note_repeat', 210, 390, 110, 60], ['bank', 430, 70, 150, 50], ['cc', 610, 70, 150, 50], ['prog_change', 790, 70, 190, 50], ['prog_select', 1010, 70, 190, 50]].forEach(([n, ...b]) => { p[n] = { hit: box(...b) }; });
  return { w: W, h: H, screen: [1380, 60, 330, 120], parts: p, plain: true };
}
const inside = (h, x, y) => { let c = false; for (let i = 0, j = h.length - 1; i < h.length; j = i++) { const [a, b] = h[i], [d, e] = h[j]; if ((b > y) !== (e > y) && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
const pic = src => new Promise((ok, no) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });

export class Board {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.d = plain(); this.down = new Map(); this.glow = new Map(); this.angle = Array(8).fill(0); this.val = Array(8).fill(50); this.names = Array(8).fill(''); this.text = ''; this.sub = ''; this.calls = []; this.dirty = true; this.tints = {}; this.warms = {}; this.kept = {}; this.touch = new Map(); this.on = true; this.octave = 0; this.pads = []; this.keys = null;
    canvas.addEventListener('pointerdown', e => this.press(e)); canvas.addEventListener('pointermove', e => this.move(e)); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, e => this.lift(e)); canvas.addEventListener('contextmenu', e => e.preventDefault()); canvas.addEventListener('dblclick', e => { const p = this.at(e); if (p?.startsWith('knob:')) emit('knobreset', +p.slice(5)); });
    new ResizeObserver(() => this.size()).observe(canvas); this.size(); requestAnimationFrame(t => this.frame(t));
  }
  async load(base = 'art/board/') {
    const d = await (await fetch(base + 'board.json', { cache: 'no-cache' })).json(), v = d.v ? '?' + d.v : ''; const [b, dn, gl, kn] = await Promise.all([pic(base + d.base + v), pic(base + d.down + v), pic(base + d.glow + v), pic(base + d.knob + v)]);
    this.d = d; this.im = { base: b, down: dn, glow: gl, knob: kn }; this.tints = {}; this.warms = {}; for (let i = 0; i < 25; i++) if (d.parts['key:' + i] && isBlack(i)) d.parts['key:' + i].black = 1; this.size();
  }
  size() { const r = this.cv.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2.5), w = Math.round(r.width * k), h = Math.round(r.height * k); if (!w || !h) return; if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; } this.k = w / this.d.w; this.dirty = true;
    if (this.im) { const c = this.still ||= document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(this.im.base, 0, 0, w, h); } }
  tint(name) { if (this.tints[name]) return this.tints[name]; const i = this.im.glow, c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = COLORS[name] || name; g.fillRect(0, 0, c.width, c.height); return this.tints[name] = c; }
  warm(part, color) { const id = part + '\0' + color; if (this.warms[id]) return this.warms[id]; const c = this.d.parts[part].glow, cv = document.createElement('canvas'); cv.width = c[2]; cv.height = c[3]; const g = cv.getContext('2d'); g.drawImage(this.tint(color), c[0], c[1], c[2], c[3], 0, 0, c[2], c[3]); const grd = g.createLinearGradient(0, 0, 0, c[3]); grd.addColorStop(0, 'rgba(255,255,255,.12)'); grd.addColorStop(0.38, 'rgba(255,255,255,.5)'); grd.addColorStop(1, '#fff'); g.globalCompositeOperation = 'destination-in'; g.fillStyle = grd; g.fillRect(0, 0, c[2], c[3]); return this.warms[id] = cv; }
  light(part, color = 'lamp', o = {}) { this.glow.set(part, { color, a: 0, to: o.to ?? 1, pulse: !!o.pulse, until: o.ms ? performance.now() + o.ms : 0, fade: o.fade || 12 }); this.dirty = true; }
  dark(part) { if (part == null) { for (const g of this.glow.values()) g.to = 0; this.calls = []; } else { const g = this.glow.get(part); if (g) g.to = 0; } this.dirty = true; }
  flash(part, color = 'white', ms = 130) { const g = this.glow.get(part); if (g && g.to > 0 && !g.until) { g.a = 1.5; this.dirty = true; return; } this.light(part, color, { ms, fade: 30 }); this.glow.get(part).a = 0.9; }
  set(part, isDown) { if (isDown) this.down.set(part, 1); else this.down.delete(part); if (part.startsWith('pad:')) this.hold(part, isDown); this.dirty = true; }
  hold(part, on) {                                         // pads stay lit while held, then fade in about 200 ms
    if (on) { const g = this.glow.get(part); if (!g?.hold) this.kept[part] = g && g.to > 0 ? { color: g.color, a: g.a, to: g.to, pulse: g.pulse, until: g.until, fade: g.fade } : null; this.light(part, 'red', { to: 1, fade: 28 }); const n = this.glow.get(part); n.a = 1; n.hold = 1; }
    else { const prev = this.kept[part]; delete this.kept[part]; const g = this.glow.get(part); if (!g?.hold) return; if (prev && prev.to > 0 && !prev.until) this.glow.set(part, prev); else { g.to = 0; g.until = 0; g.pulse = false; g.fade = 15; g.hold = 0; } }
  }
  sink(g, k, q, dip) {                                     // pressed key sits lower and darkens at the front
    if (!q?.hit) return; const ys = q.hit.map(p => p[1]), y0 = Math.min(...ys) + dip, y1 = Math.max(...ys) + dip; g.save(); g.beginPath(); q.hit.forEach(([x, y], i) => i ? g.lineTo(x * k, (y + dip) * k) : g.moveTo(x * k, (y + dip) * k)); g.closePath(); g.clip();
    const grd = g.createLinearGradient(0, (y0 + (y1 - y0) * 0.42) * k, 0, y1 * k); grd.addColorStop(0, 'rgba(18,10,4,0)'); grd.addColorStop(1, q.black ? 'rgba(0,0,0,.58)' : 'rgba(32,16,6,.52)'); g.fillStyle = grd; g.fillRect(0, y0 * k, this.d.w * k, (y1 - y0) * k); g.restore();
  }
  knob(i, v) { const d = v - this.val[i - 1]; this.val[i - 1] = v; this.angle[i - 1] += d * 2.7; this.dirty = true; }
  screen(a, b = '') { this.text = a; this.sub = b; clearTimeout(this.st); this.st = setTimeout(() => { this.text = this.idle || ''; this.sub = this.idleSub || ''; this.dirty = true; }, 1600); this.dirty = true; }
  rest(a, b) { const quiet = !this.text || this.text === this.idle; this.idle = a; this.idleSub = b; if (quiet) { this.text = a; this.sub = b; this.dirty = true; } }
  call(list) { this.calls = list; this.dirty = true; }
  frame(t) {
    requestAnimationFrame(q => this.frame(q)); if (!this.on || !this.k) return; const dt = Math.min(0.05, (t - (this.last || t)) / 1000); this.last = t; let busy = false;
    for (const [n, g] of this.glow) { if (g.until && t > g.until) g.to = 0; const to = g.pulse && g.to > 0 ? g.to * (0.72 + 0.28 * Math.sin(t / 260)) : g.to; if (Math.abs(to - g.a) > 0.004) { g.a += (to - g.a) * Math.min(1, dt * g.fade); busy = true; } if (g.to === 0 && g.a < 0.015) this.glow.delete(n); if (g.pulse || g.until) busy = true; }
    if (busy || this.dirty) { this.dirty = false; this.draw(); }
  }
  draw() {
    const g = this.g, k = this.k, P = this.d.parts; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, this.cv.width, this.cv.height);
    if (this.im) {
      g.drawImage(this.still, 0, 0); g.imageSmoothingQuality = 'high';
      const order = [...this.down.keys()].sort((a, b) => (P[a]?.black || 0) - (P[b]?.black || 0)); for (const n of order) { const c = P[n]?.down; if (!c) continue; const dip = n.startsWith('key:') ? (P[n].black ? 9 : 13) : 0; g.drawImage(this.im.down, c[0], c[1], c[2], c[3], c[4] * k, (c[5] + dip) * k, (c[6] || c[2]) * k, (c[7] || c[3]) * k); if (dip) this.sink(g, k, P[n], dip); }
      const z = this.d.knobSize; for (let i = 0; i < 8; i++) { const q = P['knob:' + (i + 1)]; if (!q || !z) continue; const f = ((Math.round(this.angle[i] / 11.25) % 32) + 32) % 32, w = (this.d.knobDraw || z) * k; g.drawImage(this.im.knob, f * z, 0, z, z, q.c[0] * k - w / 2, q.c[1] * k - w / 2, w, w); }
      g.globalCompositeOperation = 'lighter'; for (const [n, l] of this.glow) { const c = P[n]?.glow; if (!c || l.a < 0.01) continue; g.globalAlpha = clamp(l.a, 0, 1); const key = n.startsWith('key:'), im = key ? this.warm(n, l.color) : this.tint(l.color), s = this.d.glowScale || 1, dip = key && this.down.has(n) ? (P[n].black ? 9 : 13) : 0; const put = () => key ? g.drawImage(im, c[4] * k, (c[5] + dip) * k, c[2] * k / s, c[3] * k / s) : g.drawImage(im, c[0], c[1], c[2], c[3], c[4] * k, c[5] * k, c[2] * k / s, c[3] * k / s); put(); if (l.a > 1) { g.globalAlpha = l.a - 1; put(); } }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    } else this.simple(g, k, P);
    this.labels(g, k, P);
    for (let i = 0; i < 8; i++) { const q = P['knob:' + (i + 1)]; if (!q) continue; const r = (q.r + 17) * k, a0 = Math.PI * 0.75, a = a0 + Math.PI * 1.5 * this.val[i] / 100, x = q.c[0] * k, y = q.c[1] * k; g.lineCap = 'round'; g.lineWidth = Math.max(2, 7 * k); g.strokeStyle = 'rgba(255,255,255,.1)'; g.beginPath(); g.arc(x, y, r, a0, a0 + Math.PI * 1.5); g.stroke(); g.strokeStyle = COLORS.lamp; g.globalAlpha = 0.9; g.beginPath(); g.arc(x, y, r, a0, Math.max(a0 + 0.01, a)); g.stroke(); g.globalAlpha = 1; }
    const s = this.d.screen; if (s && this.text) { g.fillStyle = '#ffd9a8'; g.textBaseline = 'middle'; g.textAlign = 'center'; const big = Math.min(s[3] * (this.sub ? 0.46 : 0.6), 62) * k; g.font = `600 ${big}px "Barlow Condensed", sans-serif`; g.fillText(this.text, (s[0] + s[2] / 2) * k, (s[1] + s[3] * (this.sub ? 0.36 : 0.52)) * k, s[2] * 0.92 * k); if (this.sub) { g.globalAlpha = 0.72; g.font = `500 ${big * 0.66}px "Barlow Condensed", sans-serif`; g.fillText(this.sub, (s[0] + s[2] / 2) * k, (s[1] + s[3] * 0.77) * k, s[2] * 0.92 * k); g.globalAlpha = 1; } }
    for (const c of this.calls) this.tag(g, k, c);
  }
  labels(g, k, P) {                                        // what the pads are, and the names of the keys (the home note of the song stands out)
    const px = Math.max(26, 11.5 * (devicePixelRatio || 1) / k); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    this.pads.forEach((t, i) => { const q = P['pad:' + (i + 1)]; if (!t || !q) return; const x = Math.min(...q.hit.map(p => p[0])), y = Math.max(...q.hit.map(p => p[1])), w = Math.max(...q.hit.map(p => p[0])) - x; g.font = `600 ${px * k}px "Barlow Condensed", sans-serif`; g.fillStyle = 'rgba(240,229,212,.74)'; g.fillText(t, (x + 25) * k, (y - 31) * k, (w - 48) * k); });
    if (!this.keys) return; const f = Math.max(28, 12.5 * (devicePixelRatio || 1) / k); g.textAlign = 'center'; g.font = `600 ${f * k}px Barlow, sans-serif`;
    for (let i = 0; i < 25; i++) { if (isBlack(i)) continue; const q = P0(P['key:' + i]); if (!q) continue; const home = this.keys.root != null && (this.keys.from + i - this.keys.root) % 12 === 0, dn = this.down.has('key:' + i) ? 12 : 0, lit = (this.glow.get('key:' + i)?.a || 0) > 0.1, t = letter(this.keys.from + i), x = q[0] * k, y = (q[2] - 40 + dn) * k; if (lit) { g.lineJoin = 'round'; g.lineWidth = Math.max(2.4, 3.4 * k); g.strokeStyle = home ? 'rgba(255,220,170,.72)' : 'rgba(255,236,210,.84)'; g.strokeText(t, x, y); } g.fillStyle = home ? (lit ? '#6a2c04' : '#a34a08') : (lit ? 'rgba(16,12,9,.92)' : 'rgba(30,26,22,.56)'); g.fillText(t, x, y); }
  }
  tag(g, k, c) { const q = P0(this.d.parts[c.at]); if (!q) return; const f = Math.max(26, 15 * (devicePixelRatio || 1) / k * 1) * k; g.font = `600 ${f}px "Barlow Condensed", sans-serif`; const w = g.measureText(c.text).width + f * 1.1, h = f * 1.65; let x = q[0] * k - w / 2, y = q[1] * k - h - 8 * k; x = clamp(x, 4, this.cv.width - w - 4); if (y < 4) y = q[2] * k + 8 * k; g.fillStyle = 'rgba(12,11,10,.92)'; g.strokeStyle = 'rgba(255,190,120,.75)'; g.lineWidth = Math.max(1, 2 * k); g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, h * 0.28) : g.rect(x, y, w, h); g.fill(); g.stroke(); g.fillStyle = '#ffe6c8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(c.text, x + w / 2, y + h * 0.53); }
  simple(g, k, P) {
    const poly = h => { g.beginPath(); h.forEach(([x, y], i) => i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)); g.closePath(); }; g.fillStyle = '#17171a'; g.beginPath(); g.roundRect ? g.roundRect(20 * k, 20 * k, (W - 40) * k, (H - 40) * k, 40 * k) : g.rect(20 * k, 20 * k, (W - 40) * k, (H - 40) * k); g.fill();
    const one = (n, f) => { const q = P[n]; if (!q) return; poly(q.hit); g.fillStyle = f; g.fill(); if (this.down.has(n)) { g.fillStyle = n.startsWith('key:') ? 'rgba(0,0,0,.42)' : 'rgba(0,0,0,.25)'; g.fill(); } const l = this.glow.get(n); if (l) { g.globalAlpha = clamp(l.a, 0, 1); g.fillStyle = COLORS[l.color] || l.color; g.fill(); g.globalAlpha = 1; } };
    for (let i = 0; i < 25; i++) if (!isBlack(i)) one('key:' + i, '#d6d2ca'); for (let i = 0; i < 25; i++) if (isBlack(i)) one('key:' + i, '#1d1d20'); for (const n in P) if (!n.startsWith('key:')) one(n, n.startsWith('pad:') ? '#2a2a2e' : n.startsWith('knob:') ? '#17171a' : '#26262a');
    for (let i = 0; i < 8; i++) { const c = P['knob:' + (i + 1)].c; g.fillStyle = '#34343a'; g.beginPath(); g.arc(c[0] * k, c[1] * k, 56 * k, 0, 7); g.fill(); }
    const s = this.d.screen; g.fillStyle = '#050506'; g.fillRect(s[0] * k, s[1] * k, s[2] * k, s[3] * k);
  }
  // ---------- touch ----------
  at(e) { const r = this.cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * this.d.w, y = (e.clientY - r.top) / r.height * this.d.h; let hit = null; for (const n in this.d.parts) { const q = this.d.parts[n]; if (q.hit && inside(q.hit, x, y)) { if (q.black || !n.startsWith('key:')) return n; hit = n; } } return hit; }
  press(e) {
    const n = this.at(e); if (!n) return; e.preventDefault(); try { this.cv.setPointerCapture(e.pointerId); } catch { /* fine without */ } const t = { n, y: e.clientY, x: e.clientX }; this.touch.set(e.pointerId, t);
    if (n.startsWith('knob:')) { emit('knobtouch', +n.slice(5)); return; } this.set(n, true); emit('touch', { part: n, on: true, vel: this.force(e, n), id: e.pointerId, t: e.timeStamp });
  }
  force(e, n) { if (e.pointerType === 'pen' && e.pressure) return Math.round(40 + e.pressure * 87); if (!n.startsWith('key:')) return 104; const q = this.d.parts[n].hit, r = this.cv.getBoundingClientRect(), y = (e.clientY - r.top) / r.height * this.d.h, a = Math.min(...q.map(p => p[1])), b = Math.max(...q.map(p => p[1])); return Math.round(66 + 48 * clamp((y - a) / (b - a), 0, 1)); }
  move(e) {
    const t = this.touch.get(e.pointerId); if (!t) return;
    if (t.n.startsWith('knob:')) { const d = (t.y - e.clientY) + (e.clientX - t.x); t.y = e.clientY; t.x = e.clientX; if (d) emit('knobturn', { knob: +t.n.slice(5), d: d * 0.55 }); return; }
    if (!t.n.startsWith('key:')) return; const n = this.at(e); if (n && n !== t.n && n.startsWith('key:')) { this.set(t.n, false); emit('touch', { part: t.n, on: false, id: e.pointerId }); t.n = n; this.set(n, true); emit('touch', { part: n, on: true, vel: this.force(e, n), id: e.pointerId, t: e.timeStamp }); }
  }
  lift(e) { const t = this.touch.get(e.pointerId); if (!t) return; this.touch.delete(e.pointerId); if (t.n.startsWith('knob:')) return emit('knobfree', +t.n.slice(5)); this.set(t.n, false); emit('touch', { part: t.n, on: false, id: e.pointerId }); }
  rect(part) { const q = P0(this.d.parts[part]), r = this.cv.getBoundingClientRect(); return q && { x: r.left + q[0] / this.d.w * r.width, y: r.top + (q[1] + q[2]) / 2 / this.d.h * r.height }; }
}
const P0 = q => q?.hit && (() => { const xs = q.hit.map(p => p[0]), ys = q.hit.map(p => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...ys), Math.max(...ys)]; })();
