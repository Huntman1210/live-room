// His own sounds: from a video, a sound file or the microphone. Cut into pieces for the pads or played on the keys.
import * as A from './audio.js';
import { clamp } from './theory.js';
import { decodeAny } from './audio.js';
import { put, del, all as every, get } from './store.js';
import { emit } from './bus.js';

const lib = new Map(); let read = null;
const uid = () => Math.random().toString(36).slice(2, 9);
export const byId = id => lib.get(id) || null;
export const items = () => [...lib.values()].sort((a, b) => b.made - a.made);
export const all = () => read ||= every('own').then(l => { for (const [, o] of l) if (!lib.has(o.id)) lib.set(o.id, o); emit('own'); return items(); });
export const fresh = () => { read = null; return all(); };   // after a backup came back
export const usedBy = p => [...new Set([...(p.inst?.startsWith('own:') ? [p.inst.slice(4)] : []), ...Object.values(p.map || {}).filter(m => m.own).map(m => m.own)])];
export function rest(used) { for (const o of lib.values()) if (o.buf && o.wav && !used.has(o.id) && Date.now() - (o.at || o.made || 0) > 240000) { o.buf = null; o.p = null; } }   // the sound itself stays, only the unpacked copy goes
export async function ready(id) { await all(); const o = lib.get(id); if (o) o.at = Date.now(); if (!o || o.buf) return o; if (!o.p) o.p = decodeAny(o.wav.slice(0)).then(b => { o.buf = b; emit('sound', null); return o; }, e => { o.p = null; throw e; }); return o.p; }
export const piece = (id, cut) => { const o = lib.get(id); if (!o) return { own: true }; if (!o.buf) ready(id); const c = cut == null ? [o.from ?? 0, o.to ?? o.len] : o.cuts?.[cut] || [0, o.len]; return { own: true, buf: o.buf, from: c[0], to: c[1], gain: o.gain || 0, release: 0.05 }; };
export const keysOf = id => { const o = lib.get(id); if (!o) return null; if (!o.buf) ready(id); return { own: true, id: 'own:' + id, name: o.name, buf: o.buf, from: o.from ?? 0, to: o.to ?? o.len, root: o.root ?? 60, tune: o.tune || 0, loop: o.loop || null, gain: o.gain || 0, release: 0.25, sustain: 1 }; };
const strip = o => { const { buf, p, peaks, ...k } = o; return k; };
export const keep = o => { lib.set(o.id, o); emit('own'); return put('own', o.id, strip(o)); };
export async function erase(id) { lib.delete(id); await del('own', id); emit('own'); }

// ---------- a file ----------
export const MAX = 180;                                     // seconds that are taken from one file
export async function fromFile(file, tell = () => {}) {
  const video = /^video\//.test(file.type) || /\.(mov|mp4|m4v|webm|3gp)$/i.test(file.name || ''); tell(video ? 'Taking the sound out of the video' : 'Opening the sound'); let buf = null;
  if (video || /\.(m4a|mp4)$/i.test(file.name || '')) try { const a = await aacOf(file); if (a) buf = await decodeAny(a); } catch (e) { console.warn('mp4', e?.message); }
  if (!buf && file.size < 220e6) try { buf = await decodeAny(await file.arrayBuffer()); } catch (e) { console.warn('decode', e?.message); }
  if (!buf && video) { tell('Listening to the video once'); try { buf = await listen(file, tell); } catch (e) { unprime(); throw e; } }
  unprime(); if (!buf) throw new Error('This file has no sound I can read.');
  return make(buf, (file.name || '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ').slice(0, 24) || (video ? 'Video' : 'Sound'), video ? 'video' : 'sound');
}
let primed = null;
export function prime(file) {                             // called inside the tap: an iPad only lets a film play later when it was started by a finger once
  if (!/^video\//.test(file.type) && !/\.(mov|mp4|m4v|webm|3gp)$/i.test(file.name || '')) return; const v = document.createElement('video'); v.playsInline = true; v.setAttribute('playsinline', ''); v.src = URL.createObjectURL(file); v.style.cssText = 'position:fixed;width:2px;height:2px;left:0;bottom:0;opacity:.01;pointer-events:none'; document.body.append(v); v.volume = 0; primed?.v.remove(); primed = { file, v }; v.play().then(() => { if (!v.dataset.use) v.pause(); v.currentTime = 0; }).catch(() => {});
}
const unprime = () => { if (!primed) return; const { v } = primed; primed = null; v.pause(); URL.revokeObjectURL(v.src); v.remove(); };
async function listen(file, tell) {                         // last way: let the film run once, silently for us, and catch its sound
  const old = primed?.file === file ? primed.v : null, v = old || document.createElement('video'), C = window.AudioContext || window.webkitAudioContext, c = A.live?.ctx || new C(); if (!old) { v.src = URL.createObjectURL(file); v.playsInline = true; } v.dataset.use = '1'; v.volume = 1; v.currentTime = 0;
  if (c.state !== 'running') await c.resume().catch(() => {});
  if (v.readyState < 1) await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('This file has no sound I can read.')); setTimeout(() => no(new Error('This file does not open.')), 12000); });
  const s = c.createMediaElementSource(v), d = c.createMediaStreamDestination(); s.connect(d); const r = new MediaRecorder(d.stream), parts = []; r.ondataavailable = e => parts.push(e.data);
  const len = Math.min(MAX, v.duration || MAX); r.start(); await v.play(); await new Promise((ok, no) => { let was = -1; const w = setInterval(() => { if (v.currentTime === was) { clearInterval(w); no(new Error('This video does not want to play here. Try a sound file, or record it with the microphone.')); } was = v.currentTime; }, 4000), fin = ok; ok = () => { clearInterval(w); fin(); }; v.ontimeupdate = () => { tell(`Listening ${Math.round(v.currentTime / len * 100)}%`); if (v.currentTime >= len) ok(); }; v.onended = ok; });
  const done = new Promise(ok => { r.onstop = ok; }); r.stop(); v.pause(); await done; s.disconnect(); if (!old) URL.revokeObjectURL(v.src); if (c !== A.live?.ctx) c.close(); return decodeAny(await new Blob(parts, { type: r.mimeType }).arrayBuffer());
}
// Reads only the sound track of an mp4/mov, also when the film is huge.
async function aacOf(file) {
  const view = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer()), tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
  let at = 0, moov = null; for (let i = 0; at < file.size - 8 && i < 200; i++) { const h = await view(at, at + 16); let size = h.getUint32(0); const t = tag(h, 4); if (i === 0 && !/ftyp|moov|wide|mdat|free|skip/.test(t)) return null; if (size === 1) size = Number(h.getBigUint64(8)); if (size === 0) size = file.size - at; if (size < 8) return null; if (t === 'moov') { moov = await view(at, at + size); break; } at += size; }
  if (!moov) return null;
  const kids = (a, b) => { const o = []; while (a + 8 <= b) { let n = moov.getUint32(a), h = 8; const t = tag(moov, a + 4); if (n === 1) { n = Number(moov.getBigUint64(a + 8)); h = 16; } if (n < 8) break; o.push({ t, a: a + h, b: Math.min(b, a + n) }); a += n; } return o; }, find = (l, t) => l.find(x => x.t === t);
  for (const k of kids(8, moov.byteLength).filter(x => x.t === 'trak')) {
    const mdia = find(kids(k.a, k.b), 'mdia'); if (!mdia) continue; const m = kids(mdia.a, mdia.b), hd = find(m, 'hdlr'), minf = find(m, 'minf'); if (!hd || tag(moov, hd.a + 8) !== 'soun' || !minf) continue;
    const stbl = find(kids(minf.a, minf.b), 'stbl'); if (!stbl) continue; const s = kids(stbl.a, stbl.b), sd = find(s, 'stsd'), sz = find(s, 'stsz'), sc = find(s, 'stsc'), co = find(s, 'stco') || find(s, 'co64'); if (!sd || !sz || !sc || !co) continue;
    if (tag(moov, sd.a + 12) !== 'mp4a') continue; let e = -1; for (let i = sd.a; i < sd.b - 4; i++) if (tag(moov, i) === 'esds') { e = i + 8; break; } if (e < 0) continue;
    const len = () => { let n = 0, b; do { b = moov.getUint8(e++); n = n << 7 | b & 127; } while (b & 128); return n; }; let asc = null;
    while (e < sd.b) { const g = moov.getUint8(e++), n = len(); if (g === 3) { const f = moov.getUint8(e + 2); e += 3 + (f & 128 ? 2 : 0) + (f & 32 ? 2 : 0); } else if (g === 4) e += 13; else if (g === 5) { asc = [moov.getUint8(e), moov.getUint8(e + 1)]; break; } else e += n; }
    if (!asc) continue; let ot = asc[0] >> 3; const fi = (asc[0] & 7) << 1 | asc[1] >> 7, cc = asc[1] >> 3 & 15; if (ot > 4) ot = 2; if (fi > 12 || !cc) continue;
    const rate = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][fi], fix = moov.getUint32(sz.a + 4), n = Math.min(moov.getUint32(sz.a + 8), Math.ceil(MAX * rate / 1024)), size = i => fix || moov.getUint32(sz.a + 12 + i * 4);
    const nc = moov.getUint32(co.a + 4), off = i => co.t === 'co64' ? Number(moov.getBigUint64(co.a + 8 + i * 8)) : moov.getUint32(co.a + 8 + i * 4), ns = moov.getUint32(sc.a + 4), first = i => moov.getUint32(sc.a + 8 + i * 12), per = i => moov.getUint32(sc.a + 12 + i * 12);
    const out = []; let i = 0, r = 0; for (let c = 0; c < nc && i < n; c++) { while (r + 1 < ns && first(r + 1) <= c + 1) r++; const cnt = Math.min(per(r), n - i); let bytes = 0; for (let j = 0; j < cnt; j++) bytes += size(i + j); const d = new Uint8Array(await file.slice(off(c), off(c) + bytes).arrayBuffer()); let p = 0;
      for (let j = 0; j < cnt; j++, i++) { const z = size(i), L = z + 7; out.push(new Uint8Array([0xFF, 0xF1, (ot - 1) << 6 | fi << 2 | cc >> 2, (cc & 3) << 6 | L >> 11, L >> 3 & 255, (L & 7) << 5 | 31, 0xFC]), d.subarray(p, p + z)); p += z; } }
    if (out.length) return new Blob(out).arrayBuffer();
  }
  return null;
}

// ---------- the microphone ----------
let rec = null;
export async function micStart() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { /* older system */ }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), r = new MediaRecorder(stream), parts = []; r.ondataavailable = e => { if (e.data.size) parts.push(e.data); }; r.start(200);
  const C = window.AudioContext || window.webkitAudioContext, c = A.live?.ctx || new C(), a = c.createAnalyser(), d = new Float32Array(a.fftSize = 1024), src = c.createMediaStreamSource(stream), mute = c.createGain(), tap = c.createScriptProcessor(4096, 1, 1), pcm = []; mute.gain.value = 0; src.connect(a); src.connect(tap); a.connect(mute); tap.connect(mute); mute.connect(c.destination); tap.onaudioprocess = e => pcm.push(new Float32Array(e.inputBuffer.getChannelData(0))); if (c.state !== 'running') c.resume().catch(() => {});
  rec = { r, parts, stream, pcm, rate: c.sampleRate, off: () => { tap.onaudioprocess = null; for (const n of [src, a, tap, mute]) n.disconnect(); if (c !== A.live?.ctx) c.close(); }, at: performance.now(), level: () => { a.getFloatTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); return m; }, c }; return rec;
}
export async function micBlob() { const q = rec; if (!q) return null; rec = null; const done = new Promise(ok => { q.r.onstop = ok; }); if (q.r.state !== 'inactive') q.r.stop(); await Promise.race([done, new Promise(r => setTimeout(r, 8000))]); q.off(); q.stream.getTracks().forEach(t => t.stop()); try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older system */ } A.live?.ctx.resume().catch(() => {}); last = q; return new Blob(q.parts, { type: q.r.mimeType || 'audio/mp4' }); }
let last = null;
export async function micStop(name = 'My recording') {
  const b = await micBlob(), q = last, n = q ? q.pcm.reduce((a, x) => a + x.length, 0) : 0; last = null;
  if (n > q?.rate * 0.12) { const buf = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: q.rate }), d = buf.getChannelData(0); let i = 0; for (const x of q.pcm) { d.set(x, i); i += x.length; } if (d.some(x => Math.abs(x) > 0.0005)) return make(buf, name, 'mic'); }   // the raw sound: works for a clap too
  if (!b || b.size <= 400) throw new Error('That was too short to keep. Record it once more.'); return make(await decodeAny(await b.arrayBuffer()), name, 'mic'); }

// ---------- making it usable ----------
function make(buf, name, kind) {
  const sr = buf.sampleRate, n = Math.min(buf.length, MAX * sr), c = Math.min(2, buf.numberOfChannels), d = Array.from({ length: c }, (_, i) => buf.getChannelData(i)); let pk = 0; for (const q of d) for (let i = 0; i < n; i++) { const a = Math.abs(q[i]); if (a > pk) pk = a; }
  if (pk < 0.0015) throw new Error('This recording is silent.');
  const g = Math.min(30, 0.89 / pk), two = c === 2 && wide(d[0], d[1], n), k = two ? 2 : 1, o = new DataView(new ArrayBuffer(44 + n * k * 2)), w = (a, s) => { for (let i = 0; i < s.length; i++) o.setUint8(a + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); o.setUint32(4, 36 + n * k * 2, true); w(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, k, true); o.setUint32(24, sr, true); o.setUint32(28, sr * k * 2, true); o.setUint16(32, k * 2, true); o.setUint16(34, 16, true); w(36, 'data'); o.setUint32(40, n * k * 2, true);
  let a = 44; for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const v = two ? d[j][i] : c === 2 ? (d[0][i] + d[1][i]) / 2 : d[0][i]; o.setInt16(a, clamp(v * g, -1, 1) * 32767, true); a += 2; }
  const x = { id: uid(), name, kind, made: Date.now(), len: n / sr, wav: o.buffer, cuts: [], gain: -4 }; const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(k, n, sr); x.buf = ctx.createBuffer(k, n, sr); for (let j = 0; j < k; j++) { const t = x.buf.getChannelData(j); for (let i = 0; i < n; i++) t[i] = o.getInt16(44 + (i * k + j) * 2, true) / 32768; }
  const e = edges(x.buf); x.from = e[0]; x.to = e[1]; x.cuts = chop(x, 8); const p = pitch(x.buf, x.from, x.to); if (p) { x.root = p.note; x.tune = -p.cents; x.sure = p.sure; } return x;
}
const wide = (a, b, n) => { let s = 0, d = 0; for (let i = 0; i < n; i += 7) { s += a[i] * a[i] + b[i] * b[i]; d += (a[i] - b[i]) ** 2; } return d > s * 0.004; };
function energy(buf, hop = 0.005) { const d = buf.getChannelData(0), h = Math.floor(hop * buf.sampleRate), n = Math.floor(buf.length / h), e = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = i * h, z = j + h; j < z; j++) s += d[j] * d[j]; e[i] = Math.sqrt(s / h); } return e; }
function edges(buf) { const e = energy(buf), m = Math.max(...e), on = m * 0.03; let a = 0, b = e.length - 1; while (a < b && e[a] < on) a++; while (b > a && e[b] < on * 0.6) b--; return [Math.max(0, a * 0.005 - 0.004), Math.min(buf.duration, (b + 6) * 0.005)]; }
export function peaks(o, n = 1200) { if (o.peaks?.length === n) return o.peaks; const d = o.buf.getChannelData(0), h = d.length / n, p = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * h), z = Math.min(d.length, Math.floor((i + 1) * h)); j < z; j += 2) { const a = Math.abs(d[j]); if (a > m) m = a; } p[i] = m; } return o.peaks = p; }
export function chop(o, count = 8, a = o.from ?? 0, b = o.to ?? o.len) { // the strongest beginnings of sounds become the pieces
  const e = energy(o.buf), H = 0.005, i0 = Math.floor(a / H), i1 = Math.min(e.length - 1, Math.floor(b / H)), top = Math.max(...e.subarray(i0, i1 + 1), 1e-6), f = [];
  for (let i = i0 + 2; i < i1; i++) { const pre = (e[i - 1] + e[i - 2] + (e[i - 3] || 0) + (e[i - 4] || 0)) / 4, now = (e[i] + e[Math.min(i1, i + 1)] + e[Math.min(i1, i + 2)]) / 3, x = Math.log((now + top * 0.01) / (pre + top * 0.01)) * Math.sqrt(now / top); f.push([i, x]); }
  f.sort((p, q) => q[1] - p[1]); const gap = Math.min(0.12, (b - a) / count / 2) / H, pick = [i0]; for (const [i, x] of f) { if (pick.length >= count || x < 0.12) break; if (pick.every(q => Math.abs(q - i) > gap)) pick.push(i); }
  if (pick.length < Math.min(4, count) && b - a > 1.2) { pick.length = 0; for (let k = 0; k < count; k++) { let i = Math.floor(i0 + (i1 - i0) * k / count); if (k) { let best = i; for (let j = Math.max(i0, i - 16); j < Math.min(i1, i + 16); j++) if (e[j] < e[best]) best = j; i = best; } pick.push(i); } }
  pick.sort((p, q) => p - q); return pick.map((i, k) => { const s = Math.max(a, i * H - 0.004); let z = k + 1 < pick.length ? pick[k + 1] * H - 0.004 : b; return [s, Math.max(s + 0.05, z)]; });
}
export function pitch(buf, a = 0, b = buf.duration) {        // which note it is (YIN in the loudest steady place)
  const d = buf.getChannelData(0), sr = buf.sampleRate, W = Math.floor(sr * 0.046), T = Math.floor(sr / 55), t0 = Math.floor(sr / 1100), got = [];
  for (let k = 0; k < 24; k++) {
    const s = Math.floor((a + (b - a) * (k + 0.5) / 25) * sr); if (s + W + T >= d.length) continue; let en = 0; for (let i = 0; i < W; i += 4) en += d[s + i] ** 2; if (en < 1e-3) continue; let run = 0, best = 0, bv = 1; const D = new Float32Array(T + 1);
    for (let t = 1; t <= T; t++) { let q = 0; for (let i = 0; i < W; i += 3) { const x = d[s + i] - d[s + i + t]; q += x * x; } run += q; D[t] = run ? q * t / run : 1; }
    for (let t = t0; t < T; t++) if (D[t] < 0.14) { while (t + 1 < T && D[t + 1] < D[t]) t++; best = t; bv = D[t]; break; }
    if (best) { const y0 = D[best - 1], y1 = D[best], y2 = D[best + 1], sh = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1); got.push([69 + 12 * Math.log2(sr / (best + clamp(sh, -1, 1)) / 440), en * (1 - bv)]); }
  }
  if (got.length < 3) return null; got.sort((p, q) => p[0] - q[0]); const mid = got[got.length >> 1][0], near = got.filter(g => Math.abs(g[0] - mid) < 0.8); if (near.length < got.length * 0.4) return null; const v = near.reduce((s, g) => s + g[0] * g[1], 0) / near.reduce((s, g) => s + g[1], 0), note = Math.round(v); return { note, cents: Math.round((v - note) * 100), sure: near.length / 24 };
}
