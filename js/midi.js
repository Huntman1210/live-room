// The board: listens to any MIDI keyboard, and with an MPK mini MK3 also reads its setup and sets it up for the studio.
// Only slot 0 is written: that is the board's working memory. The 8 saved presets stay as they are.
import { get, put } from './store.js';
import { clamp } from './theory.js';

export const M = { state: 'none', name: '', canTalk: false, prog: null, ours: false, inputs: [], out: null, learned: null, lastAt: 0 };
let emit = () => {}, tell = () => {}, access = null, waiting = null, wanted = null, wTimer = 0, asked = 0;
const HEAD = [0xF0, 0x47], ME = 'LIVE ROOM';
const PADS = [36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51], CCS = [70, 71, 72, 73, 74, 75, 76, 77];

export const supported = () => typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
export async function connect(onEvent, onState) {
  if (onEvent) emit = onEvent; if (onState) tell = onState;
  if (!supported()) { M.state = 'missing'; tell(M); return M; }
  if (!access) {
    M.state = 'asking'; tell(M);
    try { access = await navigator.requestMIDIAccess({ sysex: true }); M.canTalk = true; }
    catch { try { access = await navigator.requestMIDIAccess(); } catch { M.state = 'refused'; tell(M); return M; } }
    access.onstatechange = () => { clearTimeout(connect.t); connect.t = setTimeout(scan, 250); };
  }
  await scan(); return M;
}
const list = m => { const a = []; try { m.forEach(x => a.push(x)); } catch { for (const x of m.values()) a.push(x); } return a; };
async function scan() {
  const ins = list(access.inputs).filter(i => i.state !== 'disconnected' && !/through|midi mix|session|network/i.test(i.name || '')), outs = list(access.outputs).filter(o => o.state !== 'disconnected');
  const main = ins.find(i => /mpk\s*mini/i.test(i.name || '')) || ins[0], was = M.name;
  for (const i of ins) { i.onmidimessage = e => heard(e.data, e.timeStamp, i); try { i.open?.(); } catch { /* opens by itself */ } }
  M.gone = (M.inputs || []).some(i => !ins.some(j => j.id === i.id)); M.inputs = ins; M.name = main?.name || ''; M.state = main ? 'ready' : 'empty';
  M.out = main ? outs.find(o => o.name === main.name) || outs.find(o => /mpk\s*mini/i.test(o.name || '')) || null : null;
  if (main && main.name !== was) { M.prog = null; M.ours = false; M.learned = await get('misc', 'learn:' + main.name); tell(M); await read(); }
  if (!main) { M.prog = null; M.ours = false; }
  tell(M);
}

// ---------- the board's setup ----------
const txt = (d, a) => String.fromCharCode(...d.slice(a, a + 16)).replace(/[^\x20-\x7e]/g, ' ').trim();
export function parse(d) {
  if (d.length < 254 || d[0] !== 0xF0 || d[1] !== 0x47 || d[3] !== 0x49) return null;
  return {
    raw: Array.from(d.slice(0, 254)), num: d[7], name: txt(d, 8), padCh: d[24], touch: d[25], keyCh: d[26], octave: d[27], transpose: d[252],
    arp: { on: d[28] > 0, mode: d[29], div: d[30], latch: d[32] > 0, swing: d[33], oct: d[37] }, clock: d[31], bpm: d[35] * 128 + d[36],
    joy: { h: d[38], hNeg: d[39], hPos: d[40], v: d[41], vNeg: d[42], vPos: d[43] },
    pads: Array.from({ length: 16 }, (_, i) => ({ note: d[44 + i * 3], pc: d[45 + i * 3], cc: d[46 + i * 3] })),
    knobs: Array.from({ length: 8 }, (_, i) => ({ rel: d[92 + i * 20], cc: d[93 + i * 20], min: d[94 + i * 20], max: d[95 + i * 20], name: txt(d, 96 + i * 20) })),
  };
}
export async function read() {                             // asks the board how it is set up now
  if (!M.out || !M.canTalk) return null;
  asked = Date.now();
  const got = new Promise(ok => { waiting = ok; });
  try { M.out.send([...HEAD, 0x7F, 0x49, 0x66, 0, 1, 0, 0xF7]); } catch { return null; }
  const p = await Promise.race([got, new Promise(r => setTimeout(() => r(null), 900))]); waiting = null;
  if (p) { M.prog = p; M.ours = p.name === ME; tell(M); }
  return p;
}
const put16 = (raw, at, s) => { for (let i = 0; i < 16; i++) raw[at + i] = i < s.length ? s.charCodeAt(i) & 127 : 0; };
export async function setup(want = {}) {                   // { knobs: ['Tone', …8], bpm, arp: { on, mode, div, latch, oct } } -> true when the board says it took it
  wanted = { ...(wanted || {}), ...want };
  if (!M.prog && !(await read())) return false;
  const r = M.prog.raw.slice(); r[2] = 0x7F; r[4] = 0x64; r[5] = 1; r[6] = 118; r[7] = 0;
  put16(r, 8, ME); r[24] = 9; r[26] = 0;
  PADS.forEach((n, i) => { r[44 + i * 3] = n; });
  CCS.forEach((c, i) => { r[92 + i * 20] = 0; r[93 + i * 20] = c; r[94 + i * 20] = 0; r[95 + i * 20] = 127; const n = wanted.knobs?.[i]; if (n) put16(r, 96 + i * 20, n); });
  r[38] = 0; if (r[41] === 0) { r[41] = 1; r[42] = r[43] = 1; }
  if (wanted.bpm) { const b = clamp(Math.round(wanted.bpm), 60, 240); r[31] = 0; r[35] = b >> 7; r[36] = b & 127; }
  if (wanted.arp) { const a = wanted.arp; if (a.on != null) r[28] = a.on ? 0x7F : 0; if (a.mode != null) r[29] = clamp(a.mode, 0, 5); if (a.div != null) r[30] = clamp(a.div, 0, 7); if (a.latch != null) r[32] = a.latch ? 1 : 0; if (a.oct != null) r[37] = clamp(a.oct, 0, 3); }
  for (let i = 1; i < 253; i++) r[i] &= 127;
  try { M.out.send(r); } catch { return false; }
  await new Promise(ok => setTimeout(ok, 180));
  const p = await read(); return !!p && p.name === ME;
}
export function keepSetup(want) {                          // the same later, when the hands rest (names of the knobs, tempo)
  wanted = { ...(wanted || {}), ...want }; if (!M.ours) return;
  clearTimeout(wTimer); wTimer = setTimeout(function go() { if (Date.now() - M.lastAt < 700) { wTimer = setTimeout(go, 500); return; } setup(); }, 600);
}

// ---------- listening ----------
const held = new Map();                                    // knob -> last value
function heard(d, ts, port) {
  if (!d?.length) return;
  if (d[0] === 0xF0) { const p = d[4] === 0x67 && parse(d); if (p && waiting) waiting(p); return; }
  if (d[0] >= 0xF0) return;
  const st = d[0] & 0xF0, ch = d[0] & 15, t = ts && ts > 0 ? ts : performance.now(), p = M.prog;
  M.lastAt = Date.now();
  if (st === 0x90 || st === 0x80) {
    const n = d[1], on = st === 0x90 && d[2] > 0, pad = padOf(ch, n);
    if (pad) emit({ type: 'pad', pad, vel: d[2], on, t, port }); else emit({ type: 'key', note: n, vel: d[2], on, t, port });
  } else if (st === 0xB0) {
    const c = d[1], v = d[2];
    if (c === 64) return emit({ type: 'pedal', on: v > 63, t });
    let k = p ? p.knobs.findIndex(q => q.cc === c) : M.learned?.knobs?.indexOf(c) ?? -1;
    if (k < 0 && !p) k = CCS.indexOf(c);
    if (p && k < 0 && c === (p.joy.vPos ?? 1)) return emit({ type: 'mod', v: v / 127, t });
    if (k < 0 && c <= 2) return emit({ type: 'mod', v: v / 127, t });
    if (k < 0) { if (p && p.pads.some(q => q.cc === c) && ch === p.padCh) return emit({ type: 'wrongmode', mode: 'cc', t }); heal(); return emit({ type: 'cc', cc: c, v, t }); }
    const last = held.get(k) ?? null; held.set(k, v);
    const rel = p?.knobs[k]?.rel === 1;
    emit({ type: 'knob', knob: k + 1, v, last: rel ? null : last, step: rel ? (v < 64 ? v : v - 128) : last == null ? 0 : v - last, rel, t });
  } else if (st === 0xE0) emit({ type: 'bend', v: clamp((d[1] + d[2] * 128 - 8192) / 8191, -1, 1), t });
  else if (st === 0xC0) emit({ type: 'wrongmode', mode: 'pc', t });
}
function heal() { if (p0() && Date.now() - asked > 4000) read(); }   // another preset was chosen on the board: ask again
const p0 = () => M.prog && M.canTalk;
function padOf(ch, n) {
  const p = M.prog;
  if (p) { const i = p.pads.findIndex(q => q.note === n); if (i >= 0 && ch === p.padCh && (p.padCh !== p.keyCh || M.ours)) return i + 1; if (i < 0 && ch === p.padCh && p.padCh !== p.keyCh) heal(); return 0; }
  const L = M.learned?.pads; if (L) { const i = L.findIndex(q => q && q[0] === ch && q[1] === n); return i + 1; }
  if (ch !== 9) return 0; const i = PADS.indexOf(n); return i >= 0 ? i + 1 : (n % 8) + 1;
}
// without the setup message: he touches the pads 1 to 8 once, front row first
export async function learn(step, stop = () => false) {
  const old = emit, before = M.learned, out = []; let ok;
  const wait = () => new Promise(r => { ok = r; });
  M.learned = { pads: [], knobs: M.learned?.knobs };
  const raw = new Map(M.inputs.map(i => [i, i.onmidimessage]));
  for (const i of M.inputs) i.onmidimessage = e => { const d = e.data; if ((d[0] & 0xF0) === 0x90 && d[2] > 0) ok?.([d[0] & 15, d[1]]); };
  try {
    for (let k = 1; k <= 8 && !stop(); k++) { step(k); let g; do g = await Promise.race([wait(), new Promise(r => setTimeout(() => r(null), 20000))]); while (g && out.some(q => q[0] === g[0] && q[1] === g[1])); if (!g) break; out.push(g); }
  } finally { for (const [i, f] of raw) i.onmidimessage = f; emit = old; }
  if (out.length < 8) { M.learned = before; return false; }
  M.learned = { pads: out, knobs: CCS }; put('misc', 'learn:' + M.name, M.learned); return true;
}
