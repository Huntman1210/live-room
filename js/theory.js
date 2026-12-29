// Notes, scales and chords. 60 = C4 everywhere.
export const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = { Db: 1, Eb: 3, Gb: 6, Ab: 8, Bb: 10, Cb: 11, Fb: 4 };
export const mod = (a, b) => ((a % b) + b) % b;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const nameOf = n => NAMES[mod(n, 12)] + (Math.floor(n / 12) - 1);
export const letter = n => NAMES[mod(n, 12)];
export const isBlack = n => [1, 3, 6, 8, 10].includes(mod(n, 12));

export function rootOf(s) {                              // 'F#', 'Bb', 'c' -> 0..11
  const m = /^\s*([A-Ga-g])\s*([#b♯♭]?)/.exec(String(s ?? ''));
  if (!m) return null;
  const L = m[1].toUpperCase(), acc = m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2];
  if (acc === 'b' && FLATS[L + 'b'] != null) return FLATS[L + 'b'];
  return mod(NAMES.indexOf(L) + (acc === '#' ? 1 : acc === 'b' ? -1 : 0), 12);
}
export function noteOf(s) {                              // 'C4' or 60 -> 60
  if (typeof s === 'number') return Number.isFinite(s) ? clamp(Math.round(s), 0, 127) : null;
  const m = /^\s*([A-Ga-g][#b♯♭]?)\s*(-?\d)\s*$/.exec(String(s ?? ''));
  if (!m) return null;
  const n = rootOf(m[1]) + 12 * (Number(m[2]) + 1);
  return n >= 0 && n <= 127 ? n : null;
}

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10],
};
export const scaleOf = name => SCALES[name] || SCALES.major;
export const inScale = (n, root, scale) => scaleOf(scale).includes(mod(n - root, 12));
export function fit(n, root, scale) {                    // the nearest tone that belongs to the song (down first)
  for (let d = 0; d < 7; d++) { if (inScale(n - d, root, scale)) return n - d; if (inScale(n + d, root, scale)) return n + d; }
  return n;
}
export function degree(root, scale, step, near = 60) {   // step 0 = root; may be negative or above an octave
  const s = scaleOf(scale), o = Math.floor(step / s.length);
  return near - mod(near - root, 12) + 12 * o + s[mod(step, s.length)];
}
// a chord that fits the song, built on the played tone: every second tone of the scale
export function chordOn(n, root, scale, size = 3) {
  const base = scale === 'minor' || scale === 'minor pentatonic' || scale === 'blues' ? 'minor' : 'major';
  const s = SCALES[base], b = fit(n, root, base), i = s.indexOf(mod(b - root, 12));
  return Array.from({ length: size }, (_, k) => { const j = i + 2 * k; return b - s[i] + 12 * Math.floor(j / 7) + s[j % 7]; });
}

const KINDS = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['dim', [0, 3, 6]],
  ['aug', [0, 4, 8]], ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['add9', [0, 2, 4, 7]],
  ['m9', [0, 2, 3, 7, 10]], ['maj9', [0, 2, 4, 7, 11]], ['9', [0, 2, 4, 7, 10]], ['m7b5', [0, 3, 6, 10]], ['5', [0, 7]],
];
const WORDS = { '': 'major', m: 'minor', 7: 'seven', maj7: 'major seven', m7: 'minor seven', dim: 'diminished', aug: 'augmented', sus4: 'suspended', sus2: 'suspended two', 5: 'power chord' };
export function chordName(notes) {                       // -> { short: 'Am', long: 'A minor', root } or null
  const s = [...new Set(notes.map(n => mod(n, 12)))].sort((a, b) => a - b);
  if (s.length < 2) return null;
  const low = mod(Math.min(...notes), 12);
  let best = null;
  for (const r of s) {
    const rel = s.map(x => mod(x - r, 12)).sort((a, b) => a - b).join();
    KINDS.forEach(([k, t], i) => {
      if (t.join() !== rel) return;
      const cost = i + (r === low ? 0 : 20);
      if (!best || cost < best.cost) best = { cost, short: NAMES[r] + k, long: `${NAMES[r]} ${WORDS[k] || k}`, root: r, kind: k };
    });
  }
  return best;
}
export const chordNotes = (r, kind, near = 60) => ((KINDS.find(k => k[0] === kind) || KINDS[0])[1]).map(x => near - mod(near - r, 12) + x);

// which key a played line belongs to (Krumhansl weights)
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export function keyOf(notes) {                           // [{ n, d }] -> { root, scale, sure 0..1 }
  const h = Array(12).fill(0);
  for (const x of notes) h[mod(x.n, 12)] += Math.min(2, x.d || 0.25);
  if (h.filter(Boolean).length < 3) return null;
  const corr = (p, r) => {
    const a = h, b = p.map((_, i) => p[mod(i - r, 12)]), ma = a.reduce((x, y) => x + y) / 12, mb = b.reduce((x, y) => x + y) / 12;
    let n = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return n / Math.sqrt(da * db || 1);
  };
  const all = [];
  for (let r = 0; r < 12; r++) { all.push({ root: r, scale: 'major', c: corr(MAJ, r) }); all.push({ root: r, scale: 'minor', c: corr(MIN, r) }); }
  all.sort((a, b) => b.c - a.c);
  return { root: all[0].root, scale: all[0].scale, sure: clamp((all[0].c - all[1].c) * 8, 0, 1) };
}
