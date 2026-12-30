// The coach: talks, listens, and can do everything in the studio that a hand can do.
import { clamp, noteOf, rootOf, letter, nameOf, chordName, keyOf, SCALES } from './theory.js';
import * as A from './audio.js';
import * as G from './song.js';
import * as Own from './own.js';
import { on, emit, once } from './bus.js';
import { get, put } from './store.js';
import * as V from './speak.js';
import * as Guide from './guide.js';

const S = G.S;
export const C = { voice: false, said: [], who: 'michael', busy: false, server: null, key: null, hist: [], text: '', trying: null, age: 'child' };
let talk = 0;

// ---------- speaking ----------
export function say(text, o = {}) {                        // shows it, and speaks it when the voice is on
  C.text = text; if (text && C.said.at(-1) !== text) { C.said.push(text); if (C.said.length > 60) C.said.shift(); } emit('say', { text, ...o }); if (!C.voice || o.quiet || !text) return S.lesson && text && !o.quiet ? new Promise(r => setTimeout(r, Math.min(4000, 400 + text.length * 35))) : Promise.resolve();   // quiet lesson: time to read
  return aloud(text);
}
export const TALK = false;                               // his wish: nobody talks for now, everything is written. true brings the voice and its buttons back
export function aloud(text) { if (!TALK) return Promise.resolve();                              // only when the voice is on, or when he taps a sentence to hear it
  const me = ++talk; V.stop(); if (V.has(text)) return V.speak(text, C.who, () => A.live?.say(true)).then(() => { if (me === talk) { A.live?.say(false); emit('spoken'); } }, () => { if (me === talk) return device(text, me); });
  return device(text, me);
}
async function device(text, me) {                          // a sentence nobody recorded: the helper speaks it; the iPad's own voice stays out of it
  if (!C.server) return; try { const b = await V.fetched(C.server, C.key, C.who, text); if (me === talk) await V.play([b], () => A.live?.say(true)); } catch { /* the words are on the screen */ }
  if (me === talk) { A.live?.say(false); emit('spoken'); }
}
export const hush = () => { talk++; V.stop(); A.live?.say(false); };

// ---------- what the coach knows about this moment ----------
export function state() {
  const p = G.current(), s = S.song, last = S.log.filter(r => r.kind === 'keys').slice(-6), t = G.timing(p), l = last.length ? S.log.filter(r => r.kind === 'keys' && Math.abs(r.at - last[last.length - 1].at) < 0.09).map(r => r.n) : [];
  return { instrument: S.keys?.inst, kit: S.pads?.kit, focus: S.focus, tempo: s.bpm, bars: s.bars, key: `${letter(s.root)} ${s.scale}`, safe: s.safe, chords: s.chords, playing: S.playing, recording: S.recording, knobs: s.knobs, controls: p ? Object.fromEntries(s.knobs.map(k => [k, Math.round(G.getCtl(p, k))])) : {},
    parts: s.parts.map(q => ({ name: G.soundName(q), kind: q.kind, instrument: q.kind === 'pads' ? q.kit : q.inst, on: q.on, bars: q.bars, notes: q.notes.length })), last: last.map(r => nameOf(r.n)), chord: chordName(l)?.long || null, timing: t && { late: t.late, spread: t.spread },
    instruments: A.list.instruments.map(x => [x.id, x.name]), kits: A.list.kits.map(x => [x.id, x.name]), own: Own.items().map(x => x.name), lesson: emitLesson(), age: C.age, board: S.board || null };
}
const emitLesson = () => S.lesson || null;

// ---------- doing ----------
const kitIdx = (kit, name) => { const k = A.kitById(kit), n = String(name || '').toLowerCase(); if (!k) return 0; let i = k.pads.findIndex(p => p.n.toLowerCase() === n); if (i < 0) i = k.pads.findIndex(p => p.n.toLowerCase().includes(n) || n.includes(p.n.toLowerCase())); return i + 1; };
const partOf = name => { const n = String(name || '').toLowerCase(); if (!n) return null; const P = S.song.parts; return P.find(p => G.soundName(p).toLowerCase() === n) || P.find(p => (p.name || '').toLowerCase() === n) || P.find(p => (G.soundName(p) + ' ' + G.spotOf(p) + ' ' + (p.inst || p.kit)).toLowerCase().includes(n)) || (/drum|beat/.test(n) ? P.find(p => p.kind === 'pads') : null) || (/piano|key/.test(n) ? P.find(p => G.spotOf(p) === 'piano') : null); };
const steps = { Kick: 1, Snare: 2 };
export async function act(list, o = {}) {
  let n = 0; const done = []; for (const a of (list || []).slice(0, 14)) try { const b = Guide.before(a, partOf); if (await one(a, o) !== false) { n++; const d = Guide.did(a, b); if (d) done.push({ ...d, a: a.a }); } } catch (e) { console.warn('act', a?.a, e); }
  if (done.length && !S.lesson && !o.quiet) { const beat = done.some(d => d.a === 'beat'), part = done.some(d => d.a === 'part'); done.splice(0, 99, ...done.filter(d => !(d.a === 'kit' && beat) && !(d.a === 'instrument' && part)).sort((x, y) => /beat|part/.test(y.a) - /beat|part/.test(x.a))); C.said.push(...done.map(d => `${d.t}. ${d.w}`.trim())); emit('did', done); Guide.showDid(done); } return n;
}
async function one(a, o) {
  const point = (...p) => emit('point', { at: p, ms: 2600 }), p = G.current();
  switch (a?.a) {
    case 'instrument': if (!A.instById(a.id)) return false; G.choose('keys', a.id); emit('point', { at: ['key:0', 'key:4', 'key:7', 'key:12'], ms: 1600 }); return;
    case 'kit': if (!A.kitById(a.id)) return false; G.choose('pads', a.id); emit('point', { at: ['pad:1', 'pad:2', 'pad:3', 'pad:4', 'pad:5', 'pad:6', 'pad:7', 'pad:8'], ms: 1600 }); return;
    case 'pad': { const i = clamp(Math.round(a.pad), 1, 16), q = S.pads; if (a.own) { const x = Own.items().find(y => y.name.toLowerCase() === String(a.own).toLowerCase()); if (!x) return false; q.map[i] = { own: x.id }; } else { const k = a.kit && A.kitById(a.kit) ? a.kit : q.kit, h = kitIdx(k, a.hit); if (!h) return false; q.map[i] = { kit: k, pad: h }; A.loadSound(A.kitById(k)); } emit('part', q); G.changed(); point('pad:' + ((i - 1) % 8 + 1)); return; }
    case 'knob': { const i = clamp(Math.round(a.knob), 1, 8); if (!(a.to in A.CTL_NAMES)) return false; const j = S.song.knobs.indexOf(a.to); if (j >= 0) S.song.knobs[j] = S.song.knobs[i - 1]; S.song.knobs[i - 1] = a.to; emit('knobs'); G.changed(); point('knob:' + i); return; }
    case 'set': { if (!(a.what in A.CTL_NAMES)) return false; const q = a.part ? partOf(a.part) || p : p; G.setCtl(q, a.what, +a.to); const i = S.song.knobs.indexOf(a.what); if (i >= 0) point('knob:' + (i + 1)); return; }
    case 'tempo': G.setTempo(+a.bpm); return; case 'click': S.song.click = !!a.on; emit('transport'); return;
    case 'key': { const r = rootOf(a.root); if (r == null) return false; G.setKey(r, SCALES[a.scale] ? a.scale : 'major'); return; } case 'safe': S.song.safe = !!a.on; emit('key'); G.changed(); return; case 'chords': S.song.chords = !!a.on; emit('key'); G.changed(); return;
    case 'beat': { const kit = A.kitById(a.kit) ? a.kit : S.pads.kit, bars = clamp(Math.round(a.bars || 1), 1, 8), notes = []; for (const [h, l] of Object.entries(a.hits || {})) { const i = kitIdx(kit, h); if (!i || !Array.isArray(l)) continue; for (const s of l) { const [t, v] = Array.isArray(s) ? s : [s, 100]; if (t >= 0 && t < bars * 16) notes.push([t / 4, 0.2, i, clamp(Math.round(v), 1, 127)]); } } if (!notes.length) return false; if (a.swing != null) S.song.swing = clamp(a.swing, 0, 100); if (a.bpm) G.setTempo(+a.bpm); G.addPart('pads', kit, notes.sort((x, y) => x[0] - y[0]), { bars }); if (!S.playing) await G.play(); return; }
    case 'part': { const inst = A.instById(a.instrument) ? a.instrument : S.keys.inst, bars = clamp(Math.round(a.bars || 2), 1, 8), notes = (a.notes || []).map(q => [+q[0], +q[2] || 0.5, noteOf(q[1]), clamp(Math.round(q[3] || 96), 1, 127)]).filter(q => q[0] >= 0 && q[0] < bars * 4 && q[2] != null); if (!notes.length) return false; G.addPart('keys', inst, notes, { bars, name: a.name }); if (!S.playing) await G.play(); return; }
    case 'play': if (!S.playing) await G.play(a.what === 'song' ? 'song' : 'loop'); return; case 'stop': G.stop(); return; case 'record': if (!S.recording) await G.record(); return; case 'undo': G.back(); return; case 'keep': G.keep(); return;
    case 'bars': G.setBars(+a.n); return; case 'light': { const q = partOf(a.part); if (!q) return false; G.light(q, a.on !== false); return; } case 'remove': { const q = partOf(a.part); if (!q) return false; emit('ask', { text: `Take the ${G.soundName(q)} out?`, yes: () => G.remove(q) }); return; }
    case 'tighten': if (p) G.tighten(p, +a.to); return; case 'point': emit('point', { at: (a.at || []).map(place).filter(Boolean), ms: 5200, names: true }); return;
    case 'show': await show(a.chord ? a.chord.map(n => [n, 0, 1.6]) : a.notes); return; case 'try': attempt(a.notes, { together: !!a.together }); return;
    case 'guide': return Guide.start(a.id) ? undefined : false; case 'lesson': emit('lesson', a.id); return; case 'import': emit('import', a.from || 'video'); return; default: return false;
  }
}
export const place = s => { s = String(s); const m = /^key:(.+)$/.exec(s); if (!m) return /^(pad|knob):\d+$|^(octave_up|octave_down|joystick|arp|tap|full_level|note_repeat|prog_select|bank|cc|prog_change|screen)$/.test(s) ? s : null; const n = noteOf(m[1]); if (n == null) return null; return 'note:' + n; };

// ---------- show me / my turn ----------
export async function show(notes, o = {}) {                // plays it and lights the keys: [[note or 'pad:1', start, length]]
  if (!A.live || !notes?.length) return; const E = A.live, sec = 60 / Math.min(S.song.bpm, o.slow ? 74 : 100), t0 = A.now() + 0.15, ev = notes.map(([n, t = 0, d = 0.9]) => { const pad = /^pad:(\d+)$/.exec(String(n)); return pad ? { pad: +pad[1], t: +t, d: +d } : { n: noteOf(n), t: +t, d: +d }; }).filter(e => e.pad || e.n != null);
  if (!ev.length) return; const end = Math.max(...ev.map(e => e.t + e.d)) * sec; await Promise.race([Promise.all([G.loadPart(S.keys), G.loadPart(S.pads)]), new Promise(r => setTimeout(r, 4000))]);
  for (const e of ev) { const at = t0 + e.t * sec; if (e.pad) G.sound(E, S.pads, e.pad, 104, at); else G.sound(E, S.keys, e.n, 98, at)?.off(at + e.d * sec * 0.95); setTimeout(() => emit('demo', { ...e, on: true }), Math.max(0, (at - A.now() + A.lag()) * 1000)); setTimeout(() => emit('demo', { ...e, on: false }), Math.max(0, (at + e.d * sec * 0.9 - A.now() + A.lag()) * 1000)); }
  await new Promise(r => setTimeout(r, (end + 0.25) * 1000));
}
export function attempt(notes, { together = false, done = null } = {}) { // waits until he plays it; -> promise(true) or false when something else begins
  C.trying?.stop(); const goal = (notes || []).map(n => { const m = /^pad:(\d+)$/.exec(String(n)); return m ? { pad: +m[1] } : { n: noteOf(n) }; }).filter(g => g.pad || g.n != null); if (!goal.length) return Promise.resolve(false);
  return new Promise(ok => {
    let i = 0, miss = 0; const have = new Map(), t = { goal, together, i: 0 }, key = g => g.pad ? 'pad:' + g.pad : 'note:' + g.n, same = (g, d) => g.pad ? d.kind === 'pads' && d.n === g.pad : d.kind === 'keys' && (d.n === g.n || (Math.abs(d.n - g.n) % 12 === 0)), draw = () => emit('goal', { at: together ? goal.map(key) : [key(goal[i])], next: !together && goal[i + 1] ? key(goal[i + 1]) : null }), fin = r => { offs.forEach(f => f()); if (C.trying === t) C.trying = null; emit('goal', null); emit('tried', { ok: r, miss }); ok(r); done?.(r); };
    const offs = [on('down', d => { if (together) { have.set(d.kind + d.n, d); const hit = goal.every(g => [...have.values()].some(q => same(g, q))); if (!goal.some(g => same(g, d))) { miss++; emit('missed', d); } else emit('right', d); if (hit) fin(true); } else if (same(goal[i], d)) { emit('right', d); i++; t.i = i; if (i >= goal.length) fin(true); else draw(); } else { miss++; emit('missed', d); } }), on('up', d => have.delete(d.kind + d.n))];
    t.stop = () => fin(false); C.trying = t; draw();
  });
}

// ---------- asking ----------
let local = null; import('./coach_local.js').then(m => { local = m.local; }).catch(() => {});
export async function setup() {                            // the private link carries the key of the helper; without it the coach still knows the studio
  const h = new URLSearchParams(location.hash.slice(1)), k = h.get('k') || await get('misc', 'key'); if (!k) return; try { const m = await import('./coach_door.js'), a = await m.open(k); if (a) { C.server = a; C.key = k; await put('misc', 'key', k); } } catch { /* works without */ }
}
export async function ask(q) {
  q = String(q || '').trim().slice(0, 400); if (!q || C.busy) return; hush(); Guide.stop(true); emit('did', null);
  const how = Guide.find(q); if (how) { emit('asked', q); const t = Guide.start(how); emit('answered'); if (t) { say(t, { guide: true }); C.hist.push({ q, say: t, did: [], back: [] }); if (C.hist.length > 8) C.hist.shift(); return { say: t, do: [] }; } }
  C.busy = true; emit('asked', q); const st = state(); let r = null;
  try {
    r = local?.(q, st, { history: C.hist }) || null;
    if (!r && C.server) { const c = new AbortController(), t = setTimeout(() => c.abort(), 14000); try { const w = await fetch(C.server + '/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': C.key }, body: JSON.stringify({ q, state: st, history: C.hist.slice(-4) }), signal: c.signal }); r = await w.json(); } catch { r = null; } clearTimeout(t); }
  } finally { C.busy = false; emit('answered'); }
  if (!r) r = { say: C.server ? 'I could not reach my brain just now. The lessons and the buttons still work.' : 'I can do that when you use the words on the buttons, or pick a lesson.', do: [] };
  C.hist.push({ q, say: r.say, did: r.did || [], back: r.back || [], next: r.next }); if (C.hist.length > 8) C.hist.shift(); const spoken = say(r.say || ''); if (r.next) emit('ideas', r.next); if (r.do?.some(a => a.a === 'show' || a.a === 'try' || a.a === 'record')) await spoken; await act(r.do); return r;
}
export async function hear(blob) {                         // his voice -> text (the recording is thrown away afterwards)
  if (!C.server || !blob || blob.size < 900) return null; C.busy = true; emit('asked', '…'); try { const w = await fetch(C.server + '/hear', { method: 'POST', headers: { 'content-type': blob.type || 'audio/mp4', 'x-key': C.key }, body: blob }); const j = await w.json(); return (j.text || '').trim() || null; } catch { return null; } finally { C.busy = false; emit('answered'); }
}
export const heard = () => { const k = keyOf(S.song.parts.filter(p => p.kind === 'keys').flatMap(p => p.notes.map(q => ({ n: q[2], d: q[1] })))); return k; };
export { once };
