// Learning = making one real track. Every session leaves something in the song.
// A step: say (spoken), at (what lights up), show (what the coach plays), want (what he plays), do (the coach does it for him).
import * as G from './song.js';
import * as A from './audio.js';
import { say, attempt, show, act, C, hush } from './coach.js';
import { on, emit, once } from './bus.js';
import { degree, chordOn, letter, nameOf } from './theory.js';
import { get, put } from './store.js';
const S = G.S, wait = ms => new Promise(r => setTimeout(r, ms));

const key = () => [S.song.root, S.song.scale];
const deg = (i, near) => degree(key()[0], key()[1], i, near);
const home = () => A.instById(S.keys?.inst)?.home ?? 48;
const low = () => { const h = home(), r = key()[0]; return h + ((r - h) % 12 + 12) % 12; };          // the song's first note on the keys

export const LESSONS = [
  { id: 'board', name: 'Your board', what: 'What every pad, key and knob does', steps: [
    { say: 'These eight pads are your drums. The one that glows is the kick. Hit it.', at: ['pad:1'], show: [['pad:1', 0], ['pad:1', 1]], want: ['pad:1'] },
    { say: 'Next to it is the snare. Hit it soft, then hard. The pads feel how strong you hit.', at: ['pad:2'], show: [['pad:2', 0], ['pad:2', 1]], want: ['pad:2', 'pad:2'] },
    { say: 'Now kick, snare, kick, snare. Follow the light.', show: [['pad:1', 0], ['pad:2', 1], ['pad:1', 2], ['pad:2', 3]], want: ['pad:1', 'pad:2', 'pad:1', 'pad:2'] },
    { say: 'Now the keys. This one is C. It is always left of the two black keys.', before: () => G.choose('keys', 'grand'), show: [['C4', 0, 1.4]], want: ['C4'] },
    { say: 'Play these three at the same time. That is a chord.', show: [['C4', 0, 2], ['E4', 0, 2], ['G4', 0, 2]], want: ['C4', 'E4', 'G4'], together: true },
    { say: 'Hold a key and turn the first knob. The sound gets darker and brighter.', at: ['knob:1'], knob: 1, do: () => sweep(1) },
    { say: 'Push the small stick to the side while you hold a key. The note bends.', at: ['joystick'], stick: true, skip: 'Next' },
    { say: 'These two buttons move the keys lower and higher. Low for bass, high for melodies.', at: ['octave_down', 'octave_up'], tags: { octave_down: 'Lower', octave_up: 'Higher' }, next: true },
    { say: 'Hold Note Repeat and press a pad. It plays by itself, in time. That is how fast hi-hats are made.', at: ['note_repeat', 'pad:3'], tags: { note_repeat: 'Note Repeat' }, next: true },
    { say: 'That is your board. Next we make a beat with it.', end: 'beat' } ] },
  { id: 'beat', name: 'Your first beat', what: 'Kick, snare and hi-hat, recorded in a loop', steps: [
    { say: 'Pick the drums you like. Tap one, then hit the pads.', pick: 'pads' },
    { say: 'Listen. The kick falls on one and three. Count with me: one, two, three, four.', show: [['pad:1', 0], ['pad:1', 2], ['pad:1', 4], ['pad:1', 6]], want: ['pad:1', 'pad:1'] },
    { say: 'Now we record it. After four clicks, hit the kick on one and three. Keep going until I say stop.', at: ['pad:1'], rec: { pads: [1], beats: [0, 2, 4, 6], name: 'kick' }, do: () => write([[0, 1], [2, 1], [4, 1], [6, 1]]) },
    { say: 'Good. It repeats by itself now. Put the snare on two and four.', at: ['pad:2'], rec: { pads: [2], beats: [1, 3, 5, 7], name: 'snare' }, do: () => write([[1, 2], [3, 2], [5, 2], [7, 2]]) },
    { say: 'Now the hi-hat, twice as fast, all the way through.', at: ['pad:3'], rec: { pads: [3], beats: [0, .5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5], name: 'hi-hat' }, do: () => write(Array.from({ length: 16 }, (_, i) => [i / 2, 3, i % 2 ? 72 : 100])) },
    { say: 'That is a beat, and you built it. The lamp over the drums is yours now.', end: 'bass' } ] },
  { id: 'bass', name: 'Bass', what: 'The low notes that make people move', steps: [
    { say: 'I start your beat, and give you a bass on the keys.', before: async () => { await needBeat(); G.choose('keys', A.instById('bass_e') ? 'bass_e' : 'syn_bass'); S.song.safe = true; emit('key'); if (!S.playing) await G.play(); }, next: true },
    { say: () => `This note is ${letter(low())}. It is the home of your song. A bass can live on it for a whole song.`, show: () => [[low(), 0, 1.6]], want: () => [low()] },
    { say: 'Play it together with the kick. Kick and bass are one team.', at: () => ['note:' + low()], show: () => [[low(), 0, .8], [low(), 2, .8]], want: () => [low(), low(), low()] },
    { say: 'Three more notes that always work. Follow the light.', show: () => [0, 2, 3, 4].map((d, i) => [deg(d, low()), i, .8]), want: () => [0, 2, 3, 4].map(d => deg(d, low())) },
    { say: 'Now make your own bass line with these notes. After the clicks, play. Leave some space.', rec: { free: true }, do: () => act([{ a: 'part', instrument: S.keys.inst, bars: 2, notes: [[0, 0], [1.5, 0], [2, 0], [3.5, 2], [4, 3], [5.5, 3], [6, 4], [7.5, 2]].map(([t, d]) => [t, nameOf(deg(d, low())), .45, 104]) }]) },
    { say: 'Kick and bass together. That is the floor everything else stands on.', end: 'chords' } ] },
  { id: 'chords', name: 'Chords', what: 'Four chords that carry a whole song', steps: [
    { say: 'Three keys at once, always one key free in between. That shape is a chord.', before: async () => { await needBeat(); G.choose('keys', A.instById('epiano') ? 'epiano' : 'grand'); S.song.safe = false; emit('key'); }, show: () => chordOn(low() + 12 > 71 ? low() : low() + 12, ...key()).map(n => [n, 0, 2]), want: () => chordOn(low() + 12 > 71 ? low() : low() + 12, ...key()), together: true },
    ...[[5, 'Keep the shape and move it. This one opens up.'], [2, 'Move again. Hear how the light changes?'], [6, 'The last one wants to go home again.']].map(([d, t]) => ({ say: t, show: () => chord(d).map(n => [n, 0, 2]), want: () => chord(d), together: true })),
    { say: 'Now all four, one after another, one for each bar. Press and hold. I record.', before: () => { G.setBars(4); }, rec: { free: true, bars: 4 }, guide: () => [0, 5, 2, 6].map(chord), do: () => act([{ a: 'part', instrument: S.keys.inst, bars: 4, notes: [0, 5, 2, 6].flatMap((d, i) => chord(d).map(n => [i * 4, nameOf(n), 3.7, 84])) }]) },
    { say: 'Half of all the songs on the radio are built like this. Yours too now.', end: 'melody' } ] },
  { id: 'melody', name: 'Melody', what: 'The line people sing afterwards', steps: [
    { say: 'I set your keys so that every key fits the song. You cannot play a wrong note.', before: async () => { S.song.safe = true; emit('key'); G.choose('keys', A.instById('guitar_a') ? 'guitar_a' : 'syn_pluck'); if (!S.playing && S.song.parts.length) await G.play(); }, next: true },
    { say: 'I play a question. You play the answer: the same notes.', show: () => [0, 2, 4].map((d, i) => [deg(d, low() + 12), i * .75, .6]), want: () => [0, 2, 4].map(d => deg(d, low() + 12)) },
    { say: 'A longer one. Listen first.', show: () => [4, 3, 2, 0].map((d, i) => [deg(d, low() + 12), i * .75, .6]), want: () => [4, 3, 2, 0].map(d => deg(d, low() + 12)) },
    { say: 'Good melodies repeat, and they breathe. Play something short, stop, play it again. I record.', rec: { free: true }, do: () => act([{ a: 'part', instrument: S.keys.inst, bars: 2, notes: [[0, 0], [.75, 2], [1.5, 4], [4, 4], [4.75, 3], [5.5, 2], [6.5, 0]].map(([t, d]) => [t, nameOf(deg(d, low() + 12)), .6, 92]) }]) },
    { say: 'If somebody hums it tomorrow, it worked.', end: 'knobs' } ] },
  { id: 'knobs', name: 'Knobs', what: 'Make it sound the way you hear it in your head', steps: [
    { say: 'Turn Tone all the way down, then slowly up. DJs do this before the beat drops.', at: ['knob:1'], knob: 1, before: async () => { if (!S.playing && S.song.parts.length) await G.play(); }, do: () => sweep(1) },
    { say: 'This is Space. It puts your sound in a small room, or in a big church.', at: ['knob:2'], knob: 2, do: () => sweep(2) },
    { say: 'And this is Echo. A little is enough.', at: ['knob:3'], knob: 3, do: () => sweep(3) },
    { say: 'Drive makes it hot and rough, like a loud amp.', at: ['knob:4'], knob: 4, do: () => sweep(4) },
    { say: 'You can put any effect on any knob. Tap its name on the right, or just tell me.', end: 'chop' } ] },
  { id: 'chop', name: 'Your own sounds', what: 'Turn a video or your voice into an instrument', steps: [
    { say: 'Every sound can be an instrument. A door, a dog, your own voice. Choose where it comes from.', import: true },
    { say: 'Now it is on your pads. Hit them in any order and make a rhythm out of it.', at: ['pad:1', 'pad:2', 'pad:3', 'pad:4'], next: true },
    { say: 'Record it on top of your beat.', rec: { free: true, pads: true }, end: 'mix' } ] },
  { id: 'mix', name: 'Finish the song', what: 'Set the lights, then send it out', steps: [
    { say: 'Every lamp is one part of your song. Tap a lamp to switch the part off and on. Find out what the song sounds like without it.', before: async () => { if (!S.playing && S.song.parts.length) await G.play(); }, lamp: true, skip: 'Next' },
    { say: 'Songs grow. Start with one or two lamps, then press the plus below. That is your beginning.', cue: 1, skip: 'Next' },
    { say: 'Now more lamps, and press plus again. Then all of them for the big part.', cue: 2, skip: 'Next' },
    { say: 'Press Song. It plays your lights from the beginning to the end.', song: true, skip: 'Next' },
    { say: 'Send makes a sound file out of it, for family and friends. This one is yours.', end: 'board' } ] },
];
const chord = d => chordOn(degree(S.song.root, S.song.scale === 'minor' || S.song.scale === 'minor pentatonic' || S.song.scale === 'blues' ? 'minor' : 'major', d > 4 ? d - 7 : d, home() + 12 + 5), ...key());
async function needBeat() { if (!S.song.parts.some(p => p.kind === 'pads')) await act([{ a: 'beat', bars: 2, hits: { Kick: [0, 6, 8, 16, 22, 26], Snare: [4, 12, 20, 28], 'Closed hat': Array.from({ length: 16 }, (_, i) => [i * 2, i % 2 ? 66 : 92]) } }]); }
function write(l) { const p = S.pads, old = p.notes.map(n => [...n]); G.addPart('pads', p.kit, [...old, ...l.map(([t, n, v]) => [t, .2, n, v || 104])], { bars: 2 }); if (!S.playing) return G.play(); }
async function sweep(i) { const p = G.current(), n = S.song.knobs[i - 1], was = G.getCtl(p, n); if (!S.playing) { const x = low() + 12; for (const q of chordOn(x, ...key())) G.sound(A.live, S.keys, q, 90, A.now() + .05)?.off(A.now() + 4.4); } for (let k = 0; k <= 40; k++) { G.setCtl(p, n, 50 - 50 * Math.cos(k / 40 * Math.PI * 2) * (n === 'tone' ? -1 : 1)); await wait(100); } G.setCtl(p, n, was); }

// ---------- running a session ----------
export const L = { now: null, i: 0, done: new Set() };
let turn = 0; get('misc', 'done').then(d => { (d || []).forEach(x => L.done.add(x)); emit('lessons'); });
const val = x => typeof x === 'function' ? x() : x;
export function quit(quiet) { turn++; C.trying?.stop(); L.now = null; S.lesson = null; emit('step', null); emit('point', null); if (!quiet) hush(); }
export async function start(id, at = 0) { const l = LESSONS.find(x => x.id === id); if (!l) return; quit(true); emit('leave'); L.now = l; L.i = at; S.lesson = id; await A.start(); await step(); }
export async function go(d = 1) { if (!L.now) return; const i = L.i + d; if (i < 0) return; if (i >= L.now.steps.length) return finish(); L.i = i; await step(); }
function finish() { const l = L.now; if (!l) return; L.done.add(l.id); put('misc', 'done', [...L.done]); emit('lessons'); quit(true); }
async function step() {
  const me = ++turn, l = L.now, s = l.steps[L.i], here = () => me === turn; L.rest = false; C.trying?.stop(); emit('point', null); if (S.recording) G.stopRecord(); if (s.before) await s.before(); if (!here()) return;
  const at = val(s.at), text = val(s.say); emit('step', { l, i: L.i, n: l.steps.length, s }); if (at) emit('point', { at, stay: true, tags: s.tags }); if (s.end) { L.done.add(l.id); put('misc', 'done', [...L.done]); emit('lessons'); }
  await say(text); if (!here()) return; if (s.pick) emit('pick', s.pick); if (s.import) emit('import');
  if (s.want) return turnOf(me, s); if (s.rec && !s.recd) { return; }
  if (s.knob) { let got = 0; const off = on('ctl', d => { if (d.name === S.song.knobs[s.knob - 1]) got++; if (got > 14) { off(); if (here()) setTimeout(() => here() && go(), 1400); } }); onceOver(me, off); }
  if (s.stick) { const off = on('bend', v => { if (Math.abs(v) > .5) { off(); if (here()) setTimeout(() => here() && go(), 1200); } }); onceOver(me, off); }
  if (s.cue) { const off = on('cues', () => { off(); if (here()) go(); }); onceOver(me, off); }
}
const onceOver = (me, off) => { const o = on('step', () => { if (me !== turn) { off(); o(); } }); };
export async function showMe() { const s = L.now?.steps[L.i]; if (!s) return; const me = turn; C.trying?.stop(); hush(); emit('point', null); if (s.show) await show(val(s.show), { slow: true }); else if (s.guide) { const g = s.guide(); for (const c of g) { if (me !== turn) return; await show(c.map(n => [n, 0, 1.6]), { slow: true }); } } else if (s.knob) await sweep(s.knob); else if (s.rec && !s.rec.free) await show(s.rec.beats.slice(0, 8).map(b => ['pad:' + s.rec.pads[0], b])); else if (s.do) return doIt(); if (me !== turn) return; if (s.at) emit('point', { at: val(s.at), stay: true, tags: s.tags }); if (s.want) turnOf(me, s); }
export async function doIt() { const s = L.now?.steps[L.i]; if (!s) return; const me = turn; C.trying?.stop(); hush(); if (s.do) await s.do(); else if (s.show) await show(val(s.show)); if (me === turn) { await wait(500); if (me === turn) go(); } }
export async function myTurn() { const s = L.now?.steps[L.i]; if (!s || L.rest) return; hush(); if (s.rec) return takeIt(turn, s); if (s.want) turnOf(turn, s); else go(); }
async function turnOf(me, s) { const ok = await attempt(val(s.want), { together: s.together }); if (!ok || me !== turn) return; L.rest = true; emit('good'); await wait(650); if (me === turn) go(); }
async function takeIt(me, s) {
  if (s.rec.bars) G.setBars(s.rec.bars); if (s.guide) guide(me, s.guide(), s.rec.bars || 2); else if (!s.rec.free) beats(me, s); if (S.recording) return; if (S.playing) G.stop(); await G.record(); const need = s.rec.free ? 3 : Math.ceil(s.rec.beats.length * .7);
  const off = on('pass', d => { if (me !== turn) return off(); if (d.taken >= need) { off(); L.rest = true; G.stopRecord(); emit('good'); setTimeout(async () => { if (me !== turn) return; const p = G.current(), t = G.timing(p); if (t && !s.rec.free) await say(remark(t)); if (me === turn) go(); }, 500); } }); onceOver(me, off);
}
export const remark = t => Math.abs(t.late) < 14 && t.spread < 26 ? 'Right on the beat.' : t.spread > 62 ? 'I pulled the hits onto the beat for you. Try to feel the click in your foot.' : t.late > 13 ? 'A little late. I pulled it into place.' : t.late < -13 ? 'A little early. I pulled it into place.' : 'Good. I pulled it onto the beat a bit.';
function beats(me, s) {                                    // the pad lights up exactly when it has to be hit
  let last = -1; const t = setInterval(() => { if (me !== turn || (!S.recording && !S.counting)) { if (me !== turn || last >= 0) { clearInterval(t); } return; } const L8 = S.song.bars * 4, b = G.beat() + .05; if (b < 0) return; const x = ((b % L8) + L8) % L8, k = s.rec.beats.findIndex(q => x >= q && x < q + .16); if (k >= 0 && k !== last) { last = k; emit('flash', { at: 'pad:' + s.rec.pads[0], ms: 170 }); } }, 16);
}
function guide(me, chords, bars) { let last = -1; const t = setInterval(() => { if (me !== turn || (!S.recording && last >= 0)) { clearInterval(t); emit('goal', null); return; } if (!S.recording && !S.counting) return; const i = Math.max(0, Math.floor((G.beat() + .5) / 4)) % chords.length; if (i !== last) { last = i; emit('goal', { at: chords[i].map(n => 'note:' + n) }); } }, 40); }
export { once };
