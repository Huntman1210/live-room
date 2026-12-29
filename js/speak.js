// The coach's recorded voices: every sentence is its own small file, so sentences can be joined freely.
import * as A from './audio.js';
export const WHO = [['michael', 'Michael'], ['heart', 'Heart']];
let ids = null, now = null; const kept = new Map();
fetch('say/list.json').then(r => r.ok ? r.json() : null).then(j => { ids = j; }).catch(() => { /* then the device's own voice speaks */ });
export const cut = t => (t.replace(/\s+/g, ' ').trim().match(/[^.?!]+(?:\.\d[^.?!]*)*[.?!]*/g) || []).map(s => s.trim()).filter(s => /[a-z0-9]/i.test(s));
export const has = t => !!ids && !!A.live && cut(t).every(s => ids[s]);
const file = (who, id) => { const k = who + '/' + id; if (!kept.has(k)) { const p = fetch(`say/${k}.m4a`).then(r => { if (!r.ok) throw new Error('voice ' + r.status); return r.arrayBuffer(); }).then(b => new Promise((ok, no) => A.live.ctx.decodeAudioData(b, x => { const d = x.getChannelData(0); let m = 0; for (let i = 0; i < d.length; i += 16) m = Math.max(m, Math.abs(d[i])); m < 0.002 ? no(new Error('empty')) : ok(x); }, no))); p.catch(() => kept.delete(k)); kept.set(k, p); if (kept.size > 60) kept.delete(kept.keys().next().value); } return kept.get(k); };
export function stop() { const n = now; now = null; if (!n) return; for (const s of n.src) try { s.stop(); } catch { /* ended */ } n.done(false); }
export async function speak(text, who, started) {           // true when it was said to the end; throws when a file is missing
  stop(); const c = A.live.ctx, me = { src: [], done: () => {} }; now = me; const B = await Promise.all(cut(text).map(s => file(who, ids[s]))); if (now !== me) return false;
  let t = c.currentTime + 0.03; started?.(); return new Promise(ok => {
    me.done = ok; for (const b of B) { const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(t); t += b.duration + 0.16; me.src.push(s); }
    me.src.at(-1).onended = () => { if (now === me) { now = null; ok(true); } };
  });
}
