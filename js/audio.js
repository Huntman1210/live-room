// The sound engine: recorded instruments, drum kits, own sounds, analog-style synths, effects.
// The same code plays live and writes the finished song to a file (OfflineAudioContext).
import { clamp } from './theory.js';
import { get, put } from './store.js';

export const CTL = { volume: 75, tone: 100, space: 16, echo: 0, drive: 0, wobble: 0, bass: 50, treble: 50, attack: 0, release: 50, squash: 0, side: 50 };
export const CTL_NAMES = { volume: 'Volume', tone: 'Tone', space: 'Space', echo: 'Echo', drive: 'Drive', wobble: 'Wobble', bass: 'Bass', treble: 'Treble', attack: 'Attack', release: 'Release', squash: 'Squash', side: 'Side', swing: 'Swing', tempo: 'Tempo' };
export const CTL_HELP = {
  volume: 'How loud it is.', tone: 'Dark on the left, bright on the right.', space: 'How big the room sounds.', echo: 'Repeats what you play, in time.',
  drive: 'Heats the sound up until it growls.', wobble: 'Makes the note shake, like a singer.', bass: 'More or less low end.', treble: 'More or less sparkle.',
  attack: 'Left: hits at once. Right: swells in.', release: 'How long it rings after you let go.', squash: 'Makes it punchy and even.', side: 'Moves it left or right.',
  swing: 'Makes the beat lean and bounce.', tempo: 'How fast the song is.',
};

// ---------- built-in synths (made live, nothing to load) ----------
export const SYNTHS = [
  { id: 'syn_pad', name: 'Warm pad', group: 'Synths', spot: 'synth', synth: 1, lo: 24, hi: 100, home: 48, sustain: 1, gain: -15, release: 1.4, poly: 12, osc: [['sawtooth', -9, 0, 1], ['sawtooth', 8, 0, 1], ['triangle', 0, -12, 0.8]], f: [300, 1500, 0.9, 1.1, 0.6], q: 1.2, att: 0.28 },
  { id: 'syn_lead', name: 'Lead synth', group: 'Synths', spot: 'synth', synth: 1, lo: 24, hi: 108, home: 60, sustain: 1, gain: -14, release: 0.18, mono: 1, glide: 0.045, osc: [['sawtooth', -6, 0, 1], ['square', 6, 0, 0.55], ['sawtooth', 0, -12, 0.4]], f: [900, 5200, 0.02, 0.5, 0.45], q: 2.4, att: 0.004 },
  { id: 'syn_bass', name: 'Sub bass', group: 'Synths', spot: 'synth', synth: 1, lo: 12, hi: 84, home: 24, sustain: 1, gain: -9, release: 0.12, mono: 1, glide: 0.03, osc: [['sine', 0, 0, 1], ['sawtooth', 4, 0, 0.32], ['square', -4, 0, 0.16]], f: [140, 900, 0.005, 0.28, 0.22], q: 3, att: 0.003 },
  { id: 'syn_pluck', name: 'Pluck synth', group: 'Synths', spot: 'synth', synth: 1, lo: 24, hi: 108, home: 48, sustain: 0, gain: -12, release: 0.35, poly: 16, osc: [['sawtooth', -7, 0, 1], ['sawtooth', 7, 0, 1], ['square', 0, 12, 0.18]], f: [220, 6200, 0.002, 0.22, 0.02], q: 2.8, att: 0.002, amp: 0.55 },
];

const db = x => Math.pow(10, x / 20);
const files = new Map();                                   // path -> { p, buf, t0, at }
export const list = { v: 0, instruments: [...SYNTHS], kits: [], rooms: [] };
let decoder = null;
const decode = ab => new Promise((ok, no) => {
  decoder ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 48000, 48000);
  const r = decoder.decodeAudioData(ab, ok, e => no(e || new Error('decode'))); r?.catch?.(no);
});
export const decodeAny = decode;

export async function loadList(base = 'snd/') {
  const r = await fetch(base + 'list.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('list');
  const j = await r.json();
  list.v = j.v; list.base = base; list.instruments = [...(j.instruments || []), ...SYNTHS]; list.kits = j.kits || []; list.rooms = j.rooms || [];
  return list;
}
function clickAt(buf) {                                    // every sound file starts with one click: all times count from there
  const d = buf.getChannelData(0), sr = buf.sampleRate, a = Math.floor(0.03 * sr), b = Math.min(d.length, Math.floor(0.19 * sr));
  let k = -1, m = 0.25;
  for (let i = a; i < b; i++) { const v = Math.abs(d[i]); if (v > m) { m = v; k = i; } }
  return k < 0 ? 0.1 : k / sr;
}
export const watch = new Set();                            // called when something finished loading
export function loadFile(name) {
  let f = files.get(name);
  if (f) { f.at = Date.now(); return f.p; }
  f = { buf: null, t0: 0, at: Date.now() }; files.set(name, f);
  f.p = (async () => {
    const url = list.base + name, key = name + '?' + (list.v || 0);
    let ab = await get('files', key);
    if (!ab) {
      const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${name}`);
      ab = await r.arrayBuffer(); put('files', key, ab.slice(0));
    }
    f.buf = await decode(ab); f.t0 = clickAt(f.buf);
    for (const w of watch) w(name);
    return f;
  })();
  f.p.catch(() => files.delete(name));
  return f.p;
}
export const isReady = x => !x || x.synth || x.own ? true : !!files.get(x.files[0])?.buf;
export const loadSound = (x, all = false) => !x || x.synth || x.own ? Promise.resolve() : Promise.all((all ? x.files : x.files.slice(0, 1)).map(loadFile));
export function forget(keep) {                             // frees memory: what no part uses and nobody touched for 4 minutes
  for (const [n, f] of files) if (f.buf && !keep.has(n) && Date.now() - f.at > 240000) files.delete(n);
  const size = f => f.buf.length * f.buf.numberOfChannels * 4, has = [...files].filter(x => x[1].buf).sort((a, b) => a[1].at - b[1].at); let sum = has.reduce((a, x) => a + size(x[1]), 0);
  for (const [n, f] of has) if (sum > 170e6 && !keep.has(n) && Date.now() - f.at > 20000) { sum -= size(f); files.delete(n); }   // an iPad closes a page that holds too much
  return sum;
}
export const instById = id => list.instruments.find(x => x.id === id) || null;
export const kitById = id => list.kits.find(x => x.id === id) || null;

function noiseRoom(ctx, len = 1.6, bright = 5200) {        // stand-in room until the measured ones are there
  const n = Math.floor(len * ctx.sampleRate), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let y = 0;
    for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate, k = Math.exp(-2 * Math.PI * bright * Math.exp(-2.2 * t) / ctx.sampleRate); y = (Math.random() * 2 - 1) * (1 - k) + y * k; d[i] = y * Math.exp(-6.9 * t / len) * Math.min(1, t / 0.004); }
  }
  return b;
}
const curve = fn => { const n = 2049, c = new Float32Array(n); for (let i = 0; i < n; i++) c[i] = fn(i / (n - 1) * 2 - 1); return c; };
const SOFT = curve(x => { const a = Math.abs(x) * 2, s = Math.sign(x); return s * (a < 0.72 ? a : 0.72 + 0.27 * Math.tanh((a - 0.72) / 0.27)); });

class Chan {                                               // one part on the mixing desk
  constructor(E, id) {
    const c = E.ctx; this.E = E; this.id = id; this.ctl = { ...CTL }; this.voices = new Set(); this.bend = 0; this.mod = 0;
    this.in = c.createGain(); this.pre = c.createGain(); this.shape = c.createWaveShaper(); this.post = c.createGain();
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lo = c.createBiquadFilter(); this.lo.type = 'lowshelf'; this.lo.frequency.value = 130;
    this.hi = c.createBiquadFilter(); this.hi.type = 'highshelf'; this.hi.frequency.value = 5200;
    this.pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); this.vol = c.createGain(); this.gate = c.createGain();
    this.toSpace = c.createGain(); this.toEcho = c.createGain(); this.meter = c.createAnalyser(); this.meter.fftSize = 512; this.meter.smoothingTimeConstant = 0;
    this.in.connect(this.pre).connect(this.shape).connect(this.post).connect(this.lp).connect(this.lo).connect(this.hi).connect(this.pan).connect(this.vol).connect(this.gate);
    this.gate.connect(E.bus); this.gate.connect(this.toSpace).connect(E.space); this.gate.connect(this.toEcho).connect(E.echo); this.gate.connect(this.meter);
    this.data = new Float32Array(512); this.set(CTL, true);
  }
  set(ctl, now = false) {
    Object.assign(this.ctl, ctl); const k = this.ctl, t = this.E.ctx.currentTime, go = (p, v) => now ? p.setValueAtTime(v, t) : p.setTargetAtTime(v, t, 0.02);
    go(this.vol.gain, Math.pow(k.volume / 75, 2)); go(this.lp.frequency, Math.min(this.E.ctx.sampleRate * 0.45, 90 * Math.pow(2, k.tone / 100 * 7.8))); go(this.lp.Q, k.tone > 97 ? 0 : 0.8 + 3.2 * (1 - k.tone / 100));
    go(this.lo.gain, (k.bass - 50) * 0.28); go(this.hi.gain, (k.treble - 50) * 0.28);
    if (this.pan.pan) go(this.pan.pan, clamp((k.side - 50) / 50, -1, 1));
    go(this.toSpace.gain, Math.pow(k.space / 100, 1.5) * 1.25); go(this.toEcho.gain, Math.pow(k.echo / 100, 1.3) * 0.8);
    const d = k.drive / 100;
    if (d > 0.005 !== !!this.hot || now) { this.hot = d > 0.005; this.shape.curve = this.hot ? curve(x => Math.tanh(1.6 * x)) : null; }
    go(this.pre.gain, this.hot ? 1 + 22 * d * d : 1); go(this.post.gain, this.hot ? 1 / (1 + 2.6 * d) : 1);
    if ((k.squash > 0) !== !!this.comp) this.squash(k.squash > 0);
    if (this.comp) { go(this.comp.threshold, -8 - 0.3 * k.squash); go(this.comp.ratio, 2 + k.squash * 0.07); go(this.make.gain, 1 + k.squash * 0.013); }
    this.wob();
  }
  squash(on) {
    const c = this.E.ctx; this.hi.disconnect();
    if (on) { this.comp = c.createDynamicsCompressor(); this.comp.attack.value = 0.006; this.comp.release.value = 0.14; this.comp.knee.value = 8; this.make = c.createGain(); this.hi.connect(this.comp).connect(this.make).connect(this.pan); }
    else { this.comp.disconnect(); this.make.disconnect(); this.comp = this.make = null; this.hi.connect(this.pan); }
  }
  wob() {                                                  // vibrato: knob and joystick together
    const cents = this.ctl.wobble * 0.45 + this.mod * 42;
    if (cents > 0.5 && !this.lfo) { const c = this.E.ctx; this.lfo = c.createOscillator(); this.lfo.frequency.value = 5.3; this.depth = c.createGain(); this.depth.gain.value = 0; this.lfo.connect(this.depth); this.lfo.start(); for (const v of this.voices) this.link(v); }
    if (this.depth) this.depth.gain.setTargetAtTime(cents * 0.000578, this.E.ctx.currentTime, 0.04);
  }
  link(v) { if (!this.depth || v.linked) return; v.linked = v.srcs.map(s => { const g = this.E.ctx.createGain(); if (s.playbackRate) { g.gain.value = s.base; this.depth.connect(g).connect(s.playbackRate); } else { g.gain.value = 1730; this.depth.connect(g).connect(s.detune); } return g; }); }
  bendTo(x) { this.bend = x; const t = this.E.ctx.currentTime; for (const v of this.voices) for (const s of v.srcs) { if (s.playbackRate) s.playbackRate.setTargetAtTime(s.base * Math.pow(2, x / 6), t, 0.008); else s.detune.setTargetAtTime((s.cents || 0) + x * 200, t, 0.008); } }
  modTo(x) { this.mod = x; this.wob(); }
  open(on) { this.gate.gain.setTargetAtTime(on ? 1 : 0, this.E.ctx.currentTime, 0.03); }
  level() { this.meter.getFloatTimeDomainData(this.data); let s = 0; for (let i = 0; i < 512; i++) s += this.data[i] * this.data[i]; return Math.sqrt(s / 512); }
  quiet(t = 0.03) { for (const v of [...this.voices]) v.cut ? v.cut(t) : v.off(0, t); }
  close() { this.quiet(0.05); setTimeout(() => { for (const n of [this.gate, this.toSpace, this.toEcho, this.meter]) n.disconnect(); try { this.lfo?.stop(); } catch { /* not running */ } }, 400); }
}

export class Engine {
  constructor(ctx, offline = false) {
    this.ctx = ctx; this.offline = offline; this.chans = new Map(); this.count = 0;
    this.bus = ctx.createGain(); this.duck = ctx.createGain(); this.pre = ctx.createGain(); this.pre.gain.value = 0.5;
    const clip = ctx.createWaveShaper(); clip.curve = SOFT; this.out = ctx.createGain();
    this.bus.connect(this.duck); this.duck.connect(this.pre).connect(clip).connect(this.out).connect(ctx.destination);
    // room
    this.space = ctx.createGain(); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 170; const pd = ctx.createDelay(0.1); pd.delayTime.value = 0.012;
    this.conv = ctx.createConvolver(); this.conv.buffer = noiseRoom(ctx); this.space.connect(hp).connect(pd).connect(this.conv).connect(this.bus);
    // echo, left and right in turn
    this.echo = ctx.createGain(); this.dl = ctx.createDelay(2); this.dr = ctx.createDelay(2); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800; const h2 = ctx.createBiquadFilter(); h2.type = 'highpass'; h2.frequency.value = 240;
    this.fb = ctx.createGain(); this.fb.gain.value = 0.36; const mg = ctx.createGain(); mg.gain.value = 0.9;
    const merge = ctx.createChannelMerger(2); this.echo.connect(h2).connect(lp).connect(this.dl); this.dl.connect(merge, 0, 0); this.dl.connect(this.dr); this.dr.connect(merge, 0, 1); this.dr.connect(this.fb).connect(lp); merge.connect(mg).connect(this.bus);
    this.tempo(90);
  }
  tempo(bpm) { const t = clamp(60 / bpm * 0.75, 0.05, 1.9); this.dl.delayTime.setTargetAtTime(t, this.ctx.currentTime, 0.03); this.dr.delayTime.setTargetAtTime(t, this.ctx.currentTime, 0.03); }
  async room(id) {
    const r = list.rooms.find(x => x.id === id); if (!r) return;
    const f = await loadFile(r.f), sr = f.buf.sampleRate, a = Math.floor((f.t0 + r.start) * sr), n = Math.min(Math.floor(r.length * sr), f.buf.length - a), b = this.ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) b.copyToChannel(f.buf.getChannelData(Math.min(c, f.buf.numberOfChannels - 1)).subarray(a, a + n), c);
    this.conv.buffer = b;
  }
  chan(id) { let c = this.chans.get(id); if (!c) this.chans.set(id, c = new Chan(this, id)); return c; }
  drop(id) { this.chans.get(id)?.close(); this.chans.delete(id); }
  say(down) { this.duck.gain.setTargetAtTime(down ? 0.32 : 1, this.ctx.currentTime, down ? 0.06 : 0.25); }

  voice(ch, srcs, amp, x, when, att) {                     // the common end of every voice
    const c = this.ctx, g = c.createGain(), t = Math.max(when || 0, c.currentTime); g.connect(ch.in);
    if (!x.synth) for (const s of srcs) s.connect(g);
    const rise = Math.max(0.0008, att || 0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + rise);
    const v = { srcs, g, on: t, rise, amp, x, ch, dead: false, off: (at = 0, rel = null) => {
      if (v.dead) return; v.dead = true; const now = Math.max(at || 0, c.currentTime), k = Math.pow(6.5, (ch.ctl.release - 50) / 50), r = Math.max(0.012, rel ?? (x.release ?? 0.2) * k);
      if (now < t + rise) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp * clamp((now - t) / rise, 0.0001, 1), now + 0.0005); g.gain.setTargetAtTime(0, now + 0.0006, r / 6.9); }
      else { g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(v.level ? v.level(now) : amp, now); g.gain.setTargetAtTime(0, now, r / 6.9); }
      for (const s of srcs) try { s.stop(now + r * 1.15 + 0.03); } catch { /* ended by itself */ }
    }, cut: (f = 0.03) => {                                 // silence now, whatever was planned: also for notes that lie in the future or already have an end
      v.dead = true; const now = c.currentTime, p = g.gain, at = now < t ? 0 : p.value; p.cancelScheduledValues(0); p.setValueAtTime(at, now); p.setTargetAtTime(0, now, f / 3); for (const s of srcs) try { s.stop(now < t ? now : now + f * 2); } catch { /* ended by itself */ }
    } };
    let left = srcs.length; for (const s of srcs) s.onended = () => { if (--left <= 0) { ch.voices.delete(v); this.count--; g.disconnect(); v.linked?.forEach(n => n.disconnect()); v.f?.disconnect(); v.ended = true; } };
    ch.voices.add(v); this.count++; if (ch.depth) ch.link(v);
    if (!this.offline && this.count > 64) { const old = [...this.chans.values()].flatMap(q => [...q.voices]).sort((a, b) => (b.dead - a.dead) || a.on - b.on)[0]; if (old && old !== v) { old.dead = false; old.off(0, 0.02); } }
    return v;
  }
  note(ch, x, n, vel = 100, when = 0) {                    // one tone of an instrument; -> voice (voice.off() lets it go)
    if (!x) return null;
    const c = this.ctx, t = Math.max(when || 0, c.currentTime), att = Math.pow(ch.ctl.attack / 100, 2) * 1.5;
    if (x.mono) for (const v of ch.voices) if (!v.dead && v.x === x) v.off(t, 0.03);
    if (x.synth) return this.osc(ch, x, n, vel, t, att);
    if (x.own) return this.piece(ch, x, n, vel, t, att);
    let L = x.layers.findIndex(l => vel <= l.to); if (L < 0) L = x.layers.length - 1;
    let best = null, cost = 1e9;
    for (let i = 0; i < x.layers.length && !(best && cost < 1000 * Math.max(1, i)); i++) for (const j of i ? [L - i, L + i] : [L]) for (const z of x.layers[j]?.zones || []) {
      const f = files.get(x.files[z[0]]); if (!f?.buf) continue;
      const q = i * 1000 + (n < z[4] ? z[4] - n : n > z[5] ? n - z[5] : 0) + Math.abs(n - z[3]) * 0.01; if (q < cost) { cost = q; best = [z, f]; }
    }
    if (!best) { loadSound(x); return null; }
    const [z, f] = best; f.at = Date.now(); if (cost % 1000 > 2 && x.files.length > 1) loadSound(x, true);
    const s = c.createBufferSource(); s.buffer = f.buf; s.base = TUNE.a4 / 440 * Math.pow(2, (n - z[3]) / 12 + (z[8] || 0) / 1200); s.playbackRate.value = s.base * Math.pow(2, ch.bend / 6);
    const off = f.t0 + z[1];
    if (z[7] > z[6]) { s.loop = true; s.loopStart = f.t0 + z[6]; s.loopEnd = f.t0 + z[7]; s.start(t, off); } else s.start(t, off, z[2]);
    return this.voice(ch, [s], db((x.gain || 0) + (z[9] || 0)) * Math.pow(vel / 100, 1.5 * (x.vel ?? 0.9)), x, t, att);
  }
  osc(ch, x, n, vel, t, att) {
    const c = this.ctx, f = c.createBiquadFilter(), hz = TUNE.a4 * Math.pow(2, (n - 69) / 12), last = x.glide && ch.lastNote != null && t - (ch.lastAt || 0) < 0.4 ? ch.lastNote : n; f.type = 'lowpass'; f.Q.value = x.q;
    const srcs = x.osc.map(([type, cents, semi, lev]) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = hz * Math.pow(2, semi / 12); o.cents = cents; o.detune.value = cents + ch.bend * 200; if (last !== n) { o.frequency.setValueAtTime(o.frequency.value * Math.pow(2, (last - n) / 12), t); o.frequency.exponentialRampToValueAtTime(hz * Math.pow(2, semi / 12), t + x.glide); } g.gain.value = lev; o.connect(g).connect(f); o.start(t); return o; });
    ch.lastNote = n; ch.lastAt = t;
    const [f0, f1, fa, fd, fs] = x.f, br = 0.45 + 0.75 * vel / 100, tr = Math.pow(2, (n - 60) / 24), hi = Math.min(18000, (f0 + (f1 - f0) * br) * tr), lo = Math.min(16000, f0 * tr); f.frequency.setValueAtTime(lo, t); f.frequency.linearRampToValueAtTime(hi, t + fa); f.frequency.setTargetAtTime(lo + (hi - lo) * fs, t + fa, fd / 2.2);
    const amp = db(x.gain) * Math.pow(vel / 100, 1.1), v = this.voice(ch, srcs, amp, x, t, Math.max(x.att || 0, att));
    f.connect(v.g); v.f = f;
    if (x.amp) { const a = t + v.rise; v.g.gain.setTargetAtTime(0, a, x.amp / 2.3); v.level = now => amp * Math.exp(-Math.max(0, now - a) / (x.amp / 2.3)); for (const s of srcs) s.stop(t + x.amp * 4); }
    return v;
  }
  piece(ch, x, n, vel, t, att) {                           // an own sound: as it is (n == null) or as an instrument on the keys
    if (!x.buf) return null; const s = this.ctx.createBufferSource(), a = x.from || 0, b = x.to || x.buf.duration; s.buffer = x.buf; s.base = n == null ? 1 : TUNE.a4 / 440 * Math.pow(2, (n - (x.root ?? 60)) / 12 + (x.tune || 0) / 1200); s.playbackRate.value = s.base * Math.pow(2, ch.bend / 6);
    if (n != null && x.loop) { s.loop = true; s.loopStart = x.loop[0]; s.loopEnd = x.loop[1]; s.start(t, a); } else s.start(t, a, Math.max(0.01, b - a));
    return this.voice(ch, [s], db(x.gain || 0) * Math.pow(vel / 100, 1.2), x, t, Math.max(0.002, att));
  }
  hit(ch, kit, pad, vel = 100, when = 0, semi = 0) {       // pad 1..16 of a kit
    const p = kit?.pads?.[pad - 1]; if (!p) return null;
    const h = p.hits.find(q => vel <= q.to) || p.hits[p.hits.length - 1]; if (!h) return null;
    ch.turn ||= {}; const k = kit.id + pad, z = h.z[(ch.turn[k] = (ch.turn[k] ?? -1) + 1) % h.z.length], f = files.get(kit.files[z[0]]);
    if (!f?.buf) { loadSound(kit, true); return null; }
    const t = Math.max(when || 0, this.ctx.currentTime); f.at = Date.now();
    if (p.choke) for (const v of ch.voices) if (v.choke === kit.id + p.choke && !v.dead) v.off(t, 0.06);
    const s = this.ctx.createBufferSource(); s.buffer = f.buf; s.base = Math.pow(2, semi / 12); s.playbackRate.value = s.base * Math.pow(2, ch.bend / 6); s.start(t, f.t0 + z[1], z[2]);
    const v = this.voice(ch, [s], db((kit.gain || 0) + (z[3] || 0)) * Math.pow(vel / 100, 1.5), p, t, 0); if (p.choke) v.choke = kit.id + p.choke; return v;
  }
  tick(when, strong) {                                     // the click
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = Math.max(when, c.currentTime); o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(strong ? 0.34 : 0.2, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.045); o.connect(g).connect(this.duck); o.start(t); o.stop(t + 0.06);
  }
}

// ---------- the live engine ----------
export const TUNE = { a4: 432 };                            // the pitch of the A above middle C: 432 or 440
export let live = null;
export async function start() {
  if (!live) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older system */ }
    const C = window.AudioContext || window.webkitAudioContext; live = new Engine(new C({ latencyHint: 'interactive' }));
    const wake = () => { if (live.ctx.state !== 'running') live.ctx.resume().catch(() => {}); };
    for (const e of ['pointerdown', 'touchend', 'keydown']) addEventListener(e, wake, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); }); live.ctx.addEventListener('statechange', () => { if (live.ctx.state === 'suspended' && !document.hidden) setTimeout(wake, 60); });   // after a call or a pulled plug
  }
  if (live.ctx.state !== 'running') await Promise.race([live.ctx.resume(), new Promise(r => setTimeout(r, 700))]).catch(() => {});
  return live;
}
export const now = () => live ? live.ctx.currentTime : 0;
export const lag = () => { const c = live?.ctx; return clamp(c?.outputLatency || (c?.baseLatency || 0.006) + 0.008, 0, 0.2); };   // how much later the ear hears it
