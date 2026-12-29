// The song: parts, recording, loop, undo, light cues, saving, writing the finished song to a file.
import { clamp, mod, keyOf, fit, chordOn } from './theory.js';
import * as A from './audio.js';
import { on, emit } from './bus.js';
import { get, put, del, all } from './store.js';
import * as Own from './own.js';

const id = () => Math.random().toString(36).slice(2, 9);
export const KNOBS = ['tone', 'space', 'echo', 'drive', 'volume', 'attack', 'release', 'wobble'];
export const fresh = () => ({ v: 1, id: id(), name: '', bpm: 88, bars: 2, root: 9, scale: 'minor', safe: false, chords: false, swing: 0, click: 'auto', room: 'studio', knobs: [...KNOBS], parts: [], cues: [], made: Date.now(), at: Date.now() });
export const S = { song: fresh(), keys: null, pads: null, focus: 'pads', playing: false, recording: false, counting: 0, t0: 0, from: 0, mode: 'loop', live: new Map(), log: [], taken: 0 };
let timer = null, undo = [], redo = [], pedal = false, held = new Set(), saveT = 0, loading = false;

// ---------- parts ----------
export const spotOf = p => !p ? null : p.kind === 'pads' ? (Object.values(p.map || {}).some(m => m.own) && !p.kit ? 'tape' : 'drums') : p.inst?.startsWith('own:') ? 'tape' : A.instById(p.inst)?.spot || 'synth';
export const soundName = p => p.kind === 'pads' ? (p.kit ? A.kitById(p.kit)?.name || 'Drums' : 'My sounds') : p.inst?.startsWith('own:') ? Own.byId(p.inst.slice(4))?.name || 'My sound' : A.instById(p.inst)?.name || p.inst;
export function draft(kind, what) { return { id: id(), kind, [kind === 'pads' ? 'kit' : 'inst']: what, on: true, ctl: { ...A.CTL, ...(kind === 'pads' ? { space: 8 } : {}) }, notes: [], bars: S.song.bars, tight: 70, map: {}, draft: true }; }
export const isReal = p => S.song.parts.includes(p);
export const current = () => S[S.focus];
export const chan = p => A.live?.chan(p.id);
function wire(p) { const c = chan(p); if (c) { c.set(p.ctl, true); c.open(p.on || p === S.keys || p === S.pads); } }
export const need = p => p.kind === 'pads' ? [A.kitById(p.kit), ...Object.values(p.map || {}).filter(m => m.kit).map(m => A.kitById(m.kit))].filter(Boolean) : [p.inst?.startsWith('own:') ? null : A.instById(p.inst)].filter(Boolean);
export const loadPart = p => Promise.all([...need(p).map(x => A.loadSound(x)), ...Own.usedBy(p).map(Own.ready)]);
export const ready = p => need(p).every(A.isReady) && Own.usedBy(p).every(id => !Own.byId(id) || Own.byId(id).buf); // an imported sound is not ready while its file is still being decoded

export function choose(kind, what) {                       // the keys (or pads) play this from now on
  const old = S[kind]; let p = S.song.parts.find(q => q.kind === kind && (kind === 'pads' ? q.kit : q.inst) === what);
  if (!p) { if (old && old.draft) { old[kind === 'pads' ? 'kit' : 'inst'] = what; old.map = {}; p = old; } else p = draft(kind, what); }
  letGo(kind); S[kind] = p; S.focus = kind; wire(p); if (old && old !== p && isReal(old)) chan(old)?.open(old.on);
  loadPart(p).then(() => emit('sound', p)).catch(() => emit('offline', p)); emit('part', p); return p;
}
export function take(p) { if (!p) return; letGo(p.kind); const old = S[p.kind]; S[p.kind] = p; S.focus = p.kind; if (old && old !== p && isReal(old)) chan(old)?.open(old.on); wire(p); emit('part', p); }
export function swap(p, what) { mark(); p[p.kind === 'pads' ? 'kit' : 'inst'] = what; chan(p)?.quiet(); loadPart(p).then(() => emit('sound', p)); emit('part', p); changed(); }
export function another(kind) { const o = S[kind], p = draft(kind, kind === 'pads' ? o.kit : o.inst); p.ctl = { ...o.ctl }; p.map = { ...o.map }; letGo(kind); S[kind] = p; wire(p); emit('part', p); return p; }
export function light(p, onNow = !p.on) { p.on = onNow; chan(p)?.open(p.on); if (!p.on) chan(p)?.quiet(0.12); emit('light', p); changed(false); }
export function remove(p) { mark(); S.song.parts = S.song.parts.filter(q => q !== p); for (const c of S.song.cues) c.on = c.on.filter(x => x !== p.id); chan(p)?.quiet(); if (S[p.kind] === p) { S[p.kind] = { ...draft(p.kind, p.kind === 'pads' ? p.kit : p.inst), map: { ...p.map }, ctl: { ...p.ctl } }; wire(S[p.kind]); } else A.live?.drop(p.id); emit('part', S[p.kind]); changed(); }
export function setCtl(p, name, v) {
  v = clamp(Math.round(v * 10) / 10, 0, 100);
  if (name === 'tempo') return setTempo(50 + v * 1.5); if (name === 'swing') { S.song.swing = v; emit('ctl', { p: null, name, v }); return changed(false); }
  if (!p || !(name in A.CTL)) return; p.ctl[name] = v; chan(p)?.set({ [name]: v }); emit('ctl', { p, name, v }); if (isReal(p)) changed(false);
}
export const getCtl = (p, name) => name === 'tempo' ? (S.song.bpm - 50) / 1.5 : name === 'swing' ? S.song.swing : p?.ctl[name] ?? 50;

// ---------- sounding ----------
const tune = m => { if (m.root == null) return 0; const d = mod(S.song.root - m.root, 12); return d > 6 ? d - 12 : d; };
export function sound(E, p, n, vel, when = 0) {
  const c = E.chan(p.id);
  if (p.kind === 'pads') {
    const m = p.map?.[n];
    if (m?.own) return E.piece(c, Own.piece(m.own, m.cut), null, vel, when || E.ctx.currentTime, 0);
    const kit = A.kitById(m?.kit || p.kit), i = m?.pad || n, q = kit?.pads?.[i - 1]; return kit ? E.hit(c, kit, i, vel, when, q ? tune(q) : 0) : null;
  }
  const x = p.inst?.startsWith('own:') ? Own.keysOf(p.inst.slice(4)) : A.instById(p.inst); return E.note(c, x, n, vel, when);
}
const heardAt = perf => {                                  // which moment of the music the ear heard at this moment of the clock
  const c = A.live.ctx; let o = null; try { o = c.getOutputTimestamp?.(); } catch { /* older system */ }
  if (o && o.contextTime > 0 && o.performanceTime > 0 && Math.abs(o.contextTime - c.currentTime) < 0.4) return o.contextTime + (perf - o.performanceTime) / 1000;
  return c.currentTime - (performance.now() - perf) / 1000 - A.lag();
};
const bps = () => S.song.bpm / 60;
export const loopBeats = () => 4 * Math.max(S.song.bars, ...S.song.parts.filter(p => p.on).map(p => p.bars || 1));
export const beat = () => S.playing ? (A.now() - A.lag() - S.t0) * bps() : 0;

export function down(kind, n, vel, perf = performance.now(), key = kind + n) { // a finger goes down (board, screen or coach)
  if (!A.live) return; const p = S[kind]; if (!p) return; if (S.live.has(key)) up(key, perf, false); // same finger again: do not hand the note to an older key for one instant
  S.focus = kind; const s = S.song; let notes = [n];
  if (kind === 'keys') { if (s.chords) notes = chordOn(n, s.root, s.scale); else if (s.safe) notes = [fit(n, s.root, s.scale)]; }
  const v = clamp(vel, 1, 127), voices = notes.map(q => sound(A.live, p, q, v)), at = heardAt(perf), b = S.playing || S.counting ? (at - S.t0) * bps() : null;
  const recs = notes.map(q => ({ p, n: q, v, at, b, d: null, kind }));
  S.log.push(...recs); if (S.log.length > 600) S.log.splice(0, 200);
  S.live.set(key, { p, kind, n, notes, voices, recs, at }); emit('down', { kind, n, notes, v, p, b, at });
  if (S.recording && b != null && b > -0.3) for (const r of recs) write(r);
}
export function up(key, perf = performance.now(), back = true) {
  const l = S.live.get(key); if (!l) return;
  // S.live is in the order the fingers went down. On a one-note instrument the newest finger sounds; letting it go gives the note back to the previous finger, pedal or not.
  const mine = l.kind === 'keys' ? [...S.live.values()].filter(q => q.p === l.p && q.kind === 'keys') : null;
  const revive = back && mine?.at(-1) === l && !l.p.inst?.startsWith('own:') && A.instById(l.p.inst)?.mono ? mine.at(-2) : null;
  S.live.delete(key); const d = Math.max(0.05, (heardAt(perf) - l.at) * bps());
  for (const r of l.recs) { r.d = d; if (r.note) { r.note[1] = Math.round(Math.min(d, (l.p.bars || 1) * 4) * 1000) / 1000; compile(l.p); } }
  if (revive) revive.voices = revive.notes.map((q, i) => sound(A.live, revive.p, q, revive.recs[i].v)); // sound only: that finger's note is already recorded
  else if (l.kind === 'keys') { if (pedal) l.voices.forEach(v => v && held.add(v)); else l.voices.forEach(v => v?.off()); }
  emit('up', { kind: l.kind, n: l.n, notes: l.notes, p: l.p, d });
}
export function sustain(onNow) { pedal = onNow; if (!onNow) { held.forEach(v => v.off()); held.clear(); } }
function letGo(kind) { for (const [k, l] of [...S.live]) if (l.kind === kind) up(k); }

// ---------- recording ----------
function write(r) {
  const p = r.p; if (!isReal(p)) { p.draft = false; p.on = true; p.bars = S.song.bars; S.song.parts.push(p); chan(p)?.open(true); emit('new', p); }
  const L = (p.bars || 1) * 4, t = mod(r.b, L); r.note = [Math.round(t * 1000) / 1000, r.kind === 'pads' ? 0.2 : 0.4, r.n, r.v]; r.note.born = r.b; p.notes.push(r.note); S.taken++; compile(p); emit('note', { p, note: r.note, b: r.b }); changed(false);
}
export const mark = () => { undo.push(snap()); if (undo.length > 60) undo.shift(); redo = []; };
const snap = () => JSON.stringify({ parts: S.song.parts, cues: S.song.cues });
function restore(j) {
  const o = JSON.parse(j), keep = new Set(o.parts.map(p => p.id)); for (const p of S.song.parts) if (S.playing || !keep.has(p.id)) chan(p)?.quiet();
  S.song.parts = o.parts; S.song.cues = o.cues || []; S.song.parts.forEach(p => { compile(p); wire(p); });
  for (const k of ['keys', 'pads']) { const same = S.song.parts.find(p => p.id === S[k]?.id); if (same) S[k] = same; else if (S[k] && !S[k].draft) { S[k] = { ...S[k], notes: [], draft: true }; wire(S[k]); } }
  emit('part', current()); changed();
}
export const canUndo = () => undo.length > 0;
export function back() { if (!undo.length) return false; redo.push(snap()); restore(undo.pop()); emit('undo'); return true; }
export function forward() { if (!redo.length) return false; undo.push(snap()); restore(redo.pop()); emit('undo'); return true; }

export async function record(count = true) {
  if (!A.live) await A.start(); if (S.recording || S.counting) return stopRecord();
  mark(); S.taken = 0; S.pass = 0;
  if (S.playing) { S.recording = true; emit('transport'); return; }
  if (!count) { begin(0.06); S.recording = true; emit('transport'); return; }
  S.counting = 4; begin(4 / bps() + 0.12); S.recording = true; emit('transport');
}
export function stopRecord() { S.recording = false; if (S.counting) { S.counting = 0; stop(); } if (!S.taken) undo.pop(); emit('transport'); emit('taken', S.taken); learnKey(); changed(); }
function learnKey() {                                      // the first melody or bass decides the key, until somebody sets it
  if (S.song.keySet) return; const n = S.song.parts.filter(p => p.kind === 'keys').flatMap(p => p.notes.map(q => ({ n: q[2], d: q[1] }))), k = n.length > 5 && keyOf(n);
  if (k && k.sure > 0.12) { S.song.root = k.root; S.song.scale = k.scale; emit('key'); }
}
export function setKey(root, scale) { S.song.root = root; S.song.scale = scale; S.song.keySet = true; emit('key'); changed(); }

// "Keep that": what he just played, although nobody pressed the red button
export function keep() {
  const t = A.now() - A.lag(), L = S.song.bars * 4; let r = [];
  if (S.playing) { const b = beat(); r = S.log.filter(q => q.b != null && !q.note && q.b > b - L && q.b >= -0.3); if (!r.length) return 0; mark(); S.taken = 0; r.forEach(write); r.forEach(q => { if (q.d) q.note[1] = q.d; }); }
  else {
    const l = S.log.filter(q => !q.note && q.at > t - 45); if (!l.length) return 0;
    let i = l.length - 1; while (i > 0 && l[i].at - l[i - 1].at < 2.2) i--; r = l.slice(i); if (r.length < 2) return 0; mark(); S.taken = 0;
    if (!S.song.parts.length) { const q = findTempo(r.map(x => x.at)); if (q) setTempo(q); }
    const t0 = r[0].at, len = (r[r.length - 1].at - t0) * bps() + 0.5, bars = [1, 2, 4, 8].find(x => x * 4 >= len - 0.6) || 8; if (!S.song.parts.length) setBars(bars);
    for (const p of new Set(r.map(q => q.p))) if (!isReal(p)) p.bars = bars;
    const was = S.song.bars; S.song.bars = Math.max(was, bars); for (const q of r) { q.b = (q.at - t0) * bps(); if (q.b < bars * 4 - 0.1) { write(q); if (q.d) q.note[1] = q.d; delete q.note.born; } }
  }
  for (const p of new Set(r.map(q => q.p))) compile(p); learnKey(); emit('taken', S.taken); changed(); return S.taken;
}
export function findTempo(at) {                            // 66..150: the tempo in which the strokes fall best on a sixteenth grid
  if (at.length < 4) return null; let best = null;
  for (let bpm = 66; bpm <= 150; bpm += 0.5) { const g = 15 / bpm; let e = 0; for (const t of at) { const x = (t - at[0]) / g; e += Math.abs(x - Math.round(x)); } e /= at.length; e *= 1 + Math.abs(Math.log2(bpm / 95)) * 0.35; if (!best || e < best.e) best = { e, bpm }; }
  return best.e < 0.2 ? Math.round(best.bpm) : null;
}
export const tighten = (p, v) => { p.tight = clamp(v, 0, 100); compile(p); emit('ctl', { p, name: 'tight', v }); changed(false); };
export function timing(p, last = 32) {                     // how he plays: early or late in ms, and how even
  const n = p?.notes.slice(-last) || []; if (n.length < 3) return null; const g = 0.25, ms = n.map(q => (q[0] - Math.round(q[0] / g) * g) / bps() * 1000), m = ms.reduce((a, b) => a + b, 0) / ms.length;
  return { late: Math.round(m), spread: Math.round(Math.sqrt(ms.reduce((a, b) => a + (b - m) ** 2, 0) / ms.length)) };
}

// ---------- the clockwork ----------
const plan = new WeakMap();
export function compile(p) {
  const L = (p.bars || 1) * 4, g = p.grid || 0.25, k = (p.tight ?? 70) / 100;
  plan.set(p, p.notes.map(q => { const r = Math.round(q[0] / g), t = q[0] + (r * g - q[0]) * k; return { t: mod(t, L), odd: g === 0.25 && mod(r, 2) === 1, d: q[1], n: q[2], v: q[3], born: q.born }; }));
}
const events = p => plan.get(p) || (compile(p), plan.get(p));
export const cueAt = b => { const L = loopBeats(); let x = 0; for (let i = 0; i < S.song.cues.length; i++) { const len = L * (S.song.cues[i].reps || 1); if (b < x + len) return { i, at: x, len }; x += len; } return null; };
export const songBeats = () => S.song.cues.reduce((a, c) => a + loopBeats() * (c.reps || 1), 0);
function span(E, a, b, fire) {                             // every note between two moments (in beats since the start)
  const sw = S.song.swing / 100 * 0.11;
  for (const p of S.song.parts) {
    if (S.mode === 'loop' && !p.on) continue; const L = (p.bars || 1) * 4;
    for (const e of events(p)) { const t = e.t + (e.odd ? sw : 0); for (let k = Math.ceil((a - t) / L); k * L + t < b; k++) { const at = k * L + t; if (at < 0 || (e.born != null && at < e.born + L * 0.5)) continue; if (S.mode === 'song') { const c = cueAt(at); if (!c || !S.song.cues[c.i].on.includes(p.id)) continue; } fire(p, e, at); } }
  }
}
function begin(wait) {
  S.t0 = A.now() + wait; S.from = 0; S.playing = true; S.tickAt = S.counting ? -4 : 0; S.lastPass = 0; S.lastTaken = 0; clearInterval(timer); timer = setInterval(step, 25); step();
}
function step() {
  if (!S.playing) return; const E = A.live, now = A.now(), r = bps();
  if (now - S.t0 > (S.from / r) + 0.5) S.from = (now - S.t0) * r;                     // the tab slept: go on from here, do not catch up
  const to = (now + (document.hidden ? 1.2 : 0.13) - S.t0) * r;
  const wantTick = S.counting || S.song.click === true || (S.song.click === 'auto' && S.recording && !S.song.parts.some(p => p.kind === 'pads' && p.on && p.notes.length));
  while (S.tickAt < to) { if (S.tickAt < 0 || wantTick) E.tick(S.t0 + S.tickAt / r, mod(S.tickAt, 4) === 0); S.tickAt++; }
  if (S.counting) { const left = Math.ceil(-(now - A.lag() - S.t0) * r); if (left !== S.counting) { S.counting = Math.max(0, left); emit('count', S.counting); if (!S.counting) emit('transport'); } }
  if (to > S.from) {
    const end = S.mode === 'song' ? songBeats() : Infinity;
    span(E, S.from, Math.min(to, end), (p, e, at) => { const t = S.t0 + at / r, v = sound(E, p, e.n, e.v, t); if (p.kind === 'keys') v?.off(t + Math.max(0.04, e.d / r)); if (S.show) emit('ghost', { p, n: e.n, t }); });
    S.from = to; if (to >= end + 2) { stop(); return; }
  }
  if (S.recording && !S.counting) { const pass = Math.floor(beat() / (S.song.bars * 4)); if (pass > S.lastPass) { S.lastPass = pass; if (S.taken > S.lastTaken) { undo.push(snap()); S.lastTaken = S.taken; } emit('pass', { pass, taken: S.taken }); } }
}
export async function play(mode = 'loop') { if (!A.live) await A.start(); if (S.playing) stop(); S.mode = mode === 'song' && S.song.cues.length ? 'song' : 'loop'; S.song.parts.forEach(p => { wire(p); if (S.mode === 'song') chan(p)?.open(true); }); await Promise.race([Promise.all(S.song.parts.map(loadPart)), new Promise(r => setTimeout(r, 6000))]).catch(() => {}); begin(0.08); emit('transport'); }
export function hushAll() { for (const k of [...S.live.keys()]) up(k); sustain(false); }   // the board was unplugged or the page went away: nothing may keep sounding
export function stop() {
  for (const k of [...S.live.keys()]) up(k);                // fingers that are still down: their notes get their real length
  S.playing = false; clearInterval(timer); const was = S.recording; S.recording = false; S.counting = 0; S.mode = 'loop';
  for (const c of A.live?.chans.values() || []) c.quiet(0.08); S.live.clear(); held.clear(); S.song.parts.forEach(p => { delete p.born; chan(p)?.open(p.on); p.notes.forEach(q => { delete q.born; }); compile(p); });
  if (was) { if (!S.taken) undo.pop(); learnKey(); emit('taken', S.taken); changed(); } emit('transport');
}
export function setTune(hz) { S.song.a4 = A.TUNE.a4 = hz; changed(false); }
export function setTempo(bpm) { bpm = clamp(Math.round(bpm), 50, 200); if (bpm === S.song.bpm) return; if (S.playing) { const n = A.now(), b = (n - S.t0) * bps(); S.t0 = n - b / (bpm / 60); } S.song.bpm = bpm; A.live?.tempo(bpm); emit('tempo', bpm); changed(false); }
export function setBars(n) { S.song.bars = clamp(n, 1, 8); for (const k of ['keys', 'pads']) if (S[k]?.draft) S[k].bars = S.song.bars; emit('bars'); changed(false); }

// a part written by the coach (or a lesson): notes = [[start in beats, length, note or pad, loudness]]
export function addPart(kind, what, notes, { bars = 2, name, replace = true, tight = 100, ctl } = {}) {
  mark(); let p = replace && S.song.parts.find(q => q.kind === kind && (kind === 'pads' ? q.kit : q.inst) === what);
  if (!p) { const cur = S[kind]; p = cur?.draft && (kind === 'pads' ? cur.kit : cur.inst) === what ? cur : draft(kind, what); p.draft = false; p.on = true; S.song.parts.push(p); } else chan(p)?.quiet();
  p.notes = notes.map(q => [...q]); p.bars = bars; p.tight = tight; if (name) p.name = name; if (ctl) Object.assign(p.ctl, ctl); if (S.song.bars < bars) setBars(bars);
  compile(p); wire(p); chan(p)?.open(true); loadPart(p).then(() => emit('sound', p)).catch(() => {}); emit('new', p); changed(); return p;
}
export const addCue = () => { mark(); S.song.cues.push({ on: S.song.parts.filter(p => p.on).map(p => p.id), reps: 1 }); emit('cues'); changed(); };

// ---------- saving ----------
export function changed(now = true) { S.song.at = Date.now(); emit('changed'); clearTimeout(saveT); saveT = setTimeout(save, now ? 250 : 900); }
export async function save() { if (loading || (!S.song.parts.length && !S.song.kept)) return; S.song.kept = true; await put('songs', S.song.id, JSON.parse(JSON.stringify(S.song))); await put('misc', 'last', S.song.id); emit('saved'); }
export const songs = async () => (await all('songs')).map(([, s]) => s).sort((a, b) => b.at - a.at);
export async function open(songId) {
  const s = songId ? await get('songs', songId) : null; if (S.playing) stop(); await save(); loading = true;
  for (const c of [...(A.live?.chans.keys() || [])]) A.live.drop(c); undo = []; redo = []; S.log = []; S.song = s || fresh(); S.song.knobs ||= [...KNOBS]; S.song.cues ||= []; A.TUNE.a4 = S.song.a4 ||= 432;
  await Own.all(); S.song.parts.forEach(p => { compile(p); wire(p); loadPart(p).catch(() => {}); }); A.live?.tempo(S.song.bpm);
  const last = k => S.song.parts.filter(p => p.kind === k).pop(); S.pads = last('pads') || draft('pads', A.kitById('studio') ? 'studio' : A.list.kits[0]?.id || 'studio'); S.keys = last('keys') || draft('keys', A.instById('grand') ? 'grand' : A.list.instruments[0].id); S.focus = 'pads'; wire(S.pads); wire(S.keys); loadPart(S.pads).then(() => emit('sound', S.pads)).catch(() => {}); loadPart(S.keys).then(() => emit('sound', S.keys)).catch(() => {});
  loading = false; emit('song'); emit('part', S.pads); return S.song;
}
export const erase = async songId => { await del('songs', songId); if (songId === S.song.id) { S.song.kept = false; S.song.parts = []; await open(null); } };
addEventListener('pagehide', () => { save(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ---------- the finished song as a file ----------
export async function render(only = null) {                // -> AudioBuffer (the cues if there are some, otherwise the loop twice)
  const s = S.song, was = S.mode, r = s.bpm / 60; await Promise.all(s.parts.map(loadPart));
  const mode = s.cues.length ? 'song' : 'loop'; S.mode = mode; const beats = mode === 'song' ? songBeats() : loopBeats() * 2, len = beats / r + 3.5, C = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new C(2, Math.ceil(len * 48000), 48000), E = new A.Engine(ctx, true);
  try {
    if (A.live?.conv.buffer) E.conv.buffer = A.live.conv.buffer; E.dl.delayTime.value = E.dr.delayTime.value = clamp(45 / s.bpm, 0.05, 1.9); E.pre.disconnect(); const g = ctx.createDynamicsCompressor(); g.threshold.value = -14; g.ratio.value = 2.2; g.attack.value = 0.02; g.release.value = 0.2; const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08; const up = ctx.createGain(); up.gain.value = 1.5; E.pre.connect(g).connect(up).connect(lim).connect(E.out);
    for (const p of s.parts) E.chan(p.id).set(p.ctl, true);
    const ev = []; span(E, 0, beats, (p, e, at) => { if (!only || only === p) ev.push([p, e, at]); }); ev.sort((a, b) => a[2] - b[2]);
    for (const [p, e, at] of ev) { const t = 0.02 + at / r, v = sound(E, p, e.n, e.v, t); if (p.kind === 'keys') v?.off(t + Math.max(0.04, e.d / r)); }
  } finally { S.mode = was; }
  return ctx.startRendering();
}
export function wav(buf) {
  const n = buf.length, c = Math.min(2, buf.numberOfChannels), o = new DataView(new ArrayBuffer(44 + n * c * 2)), w = (a, s) => { for (let i = 0; i < s.length; i++) o.setUint8(a + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); o.setUint32(4, 36 + n * c * 2, true); w(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, c, true); o.setUint32(24, buf.sampleRate, true); o.setUint32(28, buf.sampleRate * c * 2, true); o.setUint16(32, c * 2, true); o.setUint16(34, 16, true); w(36, 'data'); o.setUint32(40, n * c * 2, true);
  const d = Array.from({ length: c }, (_, i) => buf.getChannelData(i)); let a = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { o.setInt16(a, clamp(d[k][i] + (Math.random() - Math.random()) / 32768, -1, 1) * 32767, true); a += 2; } return new Blob([o], { type: 'audio/wav' });
}
on('sound', () => {});
