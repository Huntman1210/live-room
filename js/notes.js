// Fix one note of a part while the loop keeps playing.
// A note is [beat, length, pitch or pad, loudness]. One gesture, one undo step.
import { clamp, mod, nameOf, isBlack } from './theory.js';
import * as A from './audio.js';

const GRID = 0.25;                                         // a sixteenth
const q = x => Math.round(Math.round(x / GRID) * GRID * 1000) / 1000;

function keyRows(notes) {                                 // the pitches he used, plus one row above and one below
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) if (n[2] >= 0 && n[2] <= 127) { lo = Math.min(lo, n[2]); hi = Math.max(hi, n[2]); }
  if (hi < lo) { lo = 59; hi = 61; }                      // nothing yet: C4, with a row on each side
  else { lo = Math.max(0, Math.floor(lo) - 1); hi = Math.min(127, Math.ceil(hi) + 1); }
  const rows = [];
  for (let v = hi; v >= lo; v--) rows.push(v);
  return rows;
}
function padRows(notes) {                                 // higher pad toward the top, same as the loop strip
  const u = [];
  for (const n of notes) if (Number.isFinite(n[2]) && !u.includes(n[2])) u.push(n[2]);
  if (!u.length) return [1];                              // nothing yet: the first pad, so a hit has a home
  u.sort((a, b) => b - a);
  return u;
}
function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function notesView(part, { G, S, padName }) {
  const id = part.id;
  const live = () => S.song?.parts?.find(p => p.id === id) || part;
  const box = document.createElement('div');
  const cv = document.createElement('canvas');
  const acts = document.createElement('div');
  cv.setAttribute('aria-label', 'Notes');
  cv.style.cssText = 'width:100%;height:260px;display:block;background:var(--bg);touch-action:none;border-radius:10px';
  acts.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:16px';
  box.append(cv, acts);

  const btn = text => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.style.cssText = 'flex:1 1 auto;min-width:76px;min-height:44px;padding:0 12px;border-radius:10px;background:var(--panel);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line);font-weight:600;font-size:17px';
    return b;
  };
  const del = btn('Delete'), soft = btn('Softer'), loud = btn('Louder'), undo = btn('Undo');
  acts.append(del, soft, loud, undo);

  let sel = null, gesture = null, pin = null, voice = null, tries = 0;
  const colors = () => ({ bg: cssColor('--bg'), panel: cssColor('--panel'), line: cssColor('--line'), ink: cssColor('--ink'), dim: cssColor('--dim'), faint: cssColor('--faint'), lamp: cssColor('--lamp'), rec: cssColor('--rec') });

  function rowsOf(p) {
    if (pin && pin.drums === (p.kind === 'pads')) return pin.rows;
    return p.kind === 'pads' ? padRows(p.notes || []) : keyRows(p.notes || []);
  }
  function metrics(p) {
    const cssW = cv.clientWidth, cssH = cv.clientHeight, drums = p.kind === 'pads';
    const rows = rowsOf(p), L = (p.bars || 1) * 4, label = drums ? 96 : 52, top = 4;
    const gridH = Math.max(1, cssH - top * 2), rowH = gridH / rows.length, gridW = Math.max(1, cssW - label);
    return { drums, rows, L, label, top, gridH, rowH, gridW, cssW, cssH };
  }
  function rowIndex(rows, pitch) {
    const i = rows.indexOf(pitch);
    if (i >= 0) return i;
    return rows.indexOf(Math.round(pitch));
  }
  function geom(m, n) {
    const i = rowIndex(m.rows, n[2]);
    if (i < 0) return null;
    const w = Math.max(6, n[1] / m.L * m.gridW), x = m.label + n[0] / m.L * m.gridW, y = m.top + i * m.rowH;
    return { i, x, y, w, h: m.rowH, end: x + w };
  }
  // Wide notes: the right 40px is the length. Short notes: 40px just past the end, so the note itself stays a move target.
  function zones(g) {
    const end = g.end;
    let lenL = end + 8 - 40, lenR = end + 8, moveL, moveR;
    if (lenL < g.x + 12) { lenL = end; lenR = end + 40; moveR = end; moveL = end - Math.max(40, g.w); }
    else { moveR = lenL; moveL = Math.min(g.x, moveR - 40); }
    return { lenL, lenR, moveL, moveR };
  }
  function pick(m, x, y) {
    const cands = [];
    for (const n of m.notes) {
      const g = geom(m, n);
      if (!g) continue;
      const cy = g.y + g.h / 2;
      if (Math.abs(y - cy) > Math.max(g.h / 2, 20)) continue;
      const z = zones(g);
      let mode = null;
      if (x >= z.lenL && x <= z.lenR) mode = 'len';
      else if (x >= z.moveL && x < z.moveR) mode = 'move';
      if (mode) cands.push({ n, mode, d: Math.abs(x - (mode === 'len' ? g.end : g.x + g.w / 2)) + Math.abs(y - cy) });
    }
    if (!cands.length) return null;
    cands.sort((a, b) => a.d - b.d);
    const mine = sel && cands.find(c => c.n === sel);
    if (mine && mine.d <= cands[0].d + 8) return mine;
    return cands[0];
  }
  function rowAt(m, y) {
    const i = Math.round((y - m.top) / m.rowH - 0.5);
    if (i < 0 || i >= m.rows.length) return -1;
    const cy = m.top + (i + 0.5) * m.rowH;
    return Math.abs(y - cy) <= Math.max(m.rowH / 2, 20) ? i : -1;
  }
  function hush() {
    if (!voice) return;
    try { (voice.cut || voice.off).call(voice, 0.03); } catch { /* already silent */ }
    voice = null;
  }
  function hear(p, n) {
    if (!A.live || !n) return;
    hush();
    const t = A.now() + 0.02;
    voice = G.sound(A.live, p, n[2], n[3] || 100, t) || null;
    if (voice && p.kind !== 'pads') voice.off(t + Math.max(0.08, Math.min(n[1] || 1, 2) * 60 / (S.song.bpm || 88)));
  }
  function commit(p, n, b, len, pitch) {
    b = Math.round(b * 1000) / 1000; len = Math.round(len * 1000) / 1000;
    if (n[0] === b && n[1] === len && n[2] === pitch) return;
    if (!gesture.marked) { G.mark(); gesture.marked = true; }   // the snapshot is the part before this gesture
    const prev = n[2];
    n[0] = b; n[1] = len; n[2] = pitch; delete n.born;
    G.compile(p); G.changed();
    if (pitch !== prev) hear(p, n);
  }
  function follow(pitch) {                               // keep the grabbed key under the finger; row count stays put
    const n = gesture.nRows, steps = Math.round(pitch - gesture.n0);
    let index = gesture.i0 - steps, top = gesture.top0;
    if (index < 0) { top += -index; index = 0; }
    else if (index > n - 1) { top -= index - (n - 1); index = n - 1; }
    if (top > 127) top = 127;
    if (top - n + 1 < 0) top = n - 1;
    const rows = [];
    for (let i = 0; i < n; i++) rows.push(top - i);
    if (!rows.includes(pitch)) {
      let t = clamp(pitch, n - 1, 127);
      rows.length = 0;
      for (let i = 0; i < n; i++) rows.push(t - i);
    }
    pin = { drums: false, rows };
  }
  function at(e) {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e) {
    if (gesture || e.button !== 0) return;
    const p = live(); if (!p || cv.clientWidth < 2 || cv.clientHeight < 2) return;
    const pt = at(e), m = metrics(p);
    m.notes = p.notes || [];
    const hit = pt.x >= m.label ? pick(m, pt.x, pt.y) : null;
    pin = { drums: m.drums, rows: m.rows.slice() };
    if (hit) {
      sel = hit.n;
      hear(p, sel);
      gesture = { id: e.pointerId, mode: hit.mode, note: hit.n, marked: false, time: false, x: pt.x, y: pt.y, b0: hit.n[0], len0: hit.n[1], n0: hit.n[2], rowH: m.rowH, gridW: m.gridW, L: m.L, i0: Math.max(0, rowIndex(m.rows, hit.n[2])), nRows: m.rows.length, top0: m.rows[0], rows: m.rows.slice(), drums: m.drums };
    } else if (pt.x >= m.label) {
      sel = null;
      const i = rowAt(m, pt.y);
      gesture = { id: e.pointerId, mode: 'empty', marked: false, moved: false, x: pt.x, y: pt.y, beat: i < 0 ? null : q(clamp((pt.x - m.label) / m.gridW * m.L, 0, m.L - GRID)), pitch: i < 0 ? null : m.rows[i] };
    } else gesture = { id: e.pointerId, mode: 'label' };
    try { cv.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  }
  function move(e) {
    if (!gesture || e.pointerId !== gesture.id || gesture.mode === 'label') return;
    const p = live(); if (!p || (gesture.note && !(p.notes || []).includes(gesture.note))) { gesture = null; pin = null; return; }
    const pt = at(e), dx = pt.x - gesture.x, dy = pt.y - gesture.y;
    if (gesture.mode === 'empty') { if (Math.hypot(dx, dy) > 8) gesture.moved = true; return; }
    if (Math.hypot(dx, dy) < 4) return;
    e.preventDefault?.();
    const steps = Math.round(-dy / gesture.rowH);
    let b = gesture.b0, len = gesture.len0, pitch = gesture.n0;
    if (gesture.mode === 'len') {
      if (Math.abs(dx) < 4) return;
      len = q(clamp(gesture.len0 + dx / gesture.gridW * gesture.L, GRID, gesture.L));
    } else {
      if (!gesture.time && Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy)) gesture.time = true;
      if (gesture.time) b = q(clamp(gesture.b0 + dx / gesture.gridW * gesture.L, 0, Math.max(GRID, gesture.L - GRID)));
      if (gesture.drums) { if (steps) pitch = gesture.rows[clamp(gesture.i0 - steps, 0, gesture.rows.length - 1)]; }
      else if (steps) { pitch = clamp(Math.round(gesture.n0) + steps, 0, 127); follow(pitch); }
    }
    commit(p, gesture.note, b, len, pitch);
  }
  function up(e, cancel) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture; gesture = null; pin = null;
    if (cancel || g.mode !== 'empty' || g.moved || g.pitch == null) return;
    const p = live(); if (!p) return;
    if (!p.notes) p.notes = [];
    const n = [g.beat, p.kind === 'pads' ? 0.2 : 1, g.pitch, 100];
    G.mark();
    p.notes.push(n);
    G.compile(p); G.changed();
    sel = n; hear(p, n);
  }

  cv.onpointerdown = down;
  cv.onpointermove = move;
  cv.onpointerup = e => up(e, false);
  cv.onpointercancel = e => up(e, true);
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

  function take(fn) {
    if (gesture) return;
    const p = live(); if (!p || !sel || !(p.notes || []).includes(sel)) return;
    fn(p);
  }
  const vel = d => take(p => { const v = clamp(Math.round((sel[3] || 100) + d), 1, 127); if (v === sel[3]) return; G.mark(); sel[3] = v; delete sel.born; G.compile(p); G.changed(); hear(p, sel); });
  del.onclick = () => take(p => { const i = p.notes.indexOf(sel); if (i < 0) return; G.mark(); p.notes.splice(i, 1); sel = null; G.compile(p); G.changed(); });
  soft.onclick = () => vel(-16);
  loud.onclick = () => vel(16);
  undo.onclick = () => { if (!G.canUndo()) return; gesture = null; pin = null; sel = null; G.back(); };

  function draw() {
    const p = live(); if (!p) return;
    const notes = p.notes || [];
    if (sel && !notes.includes(sel)) sel = null;
    if (cv.clientWidth < 2 || cv.clientHeight < 2) return;
    const m = metrics(p);
    const dpr = Math.min(Math.max(1, window.devicePixelRatio || 1), 3);
    const bw = Math.round(m.cssW * dpr), bh = Math.round(m.cssH * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    const g = cv.getContext('2d'), col = colors();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, m.cssW, m.cssH);
    for (let i = 0; i < m.rows.length; i++) {
      const y = m.top + i * m.rowH;
      g.fillStyle = (!m.drums && isBlack(m.rows[i])) || (m.drums && i % 2) ? col.panel : col.bg;
      g.fillRect(0, y, m.cssW, m.rowH + 0.4);
      if (sel && sel[2] === m.rows[i]) { g.globalAlpha = 0.16; g.fillStyle = col.lamp; g.fillRect(m.label, y, m.gridW, m.rowH + 0.4); g.globalAlpha = 1; }
    }
    const six = Math.round(m.L / GRID);
    for (let i = 0; i <= six; i++) {
      const x = Math.round(m.label + i / six * m.gridW), bar = i % 16 === 0, beat = i % 4 === 0;
      g.globalAlpha = bar ? 0.34 : beat ? 0.55 : 0.16;
      g.fillStyle = bar ? col.ink : col.faint;
      g.fillRect(x, m.top, 1, m.gridH);
    }
    g.globalAlpha = 1;
    g.fillStyle = col.line;
    g.fillRect(m.label, m.top, 1, m.gridH);
    const size = Math.max(9, Math.min(15, m.rowH * 0.62));
    g.font = `600 ${size}px "Barlow Condensed", Barlow, sans-serif`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    for (let i = 0; i < m.rows.length; i++) {
      const y = m.top + i * m.rowH;
      let name = m.drums && padName ? padName(m.rows[i]) : '';
      name = name ? String(name) : (m.drums ? 'Pad ' + m.rows[i] : nameOf(m.rows[i]));
      g.save();
      g.beginPath(); g.rect(0, y, m.label - 6, m.rowH); g.clip();
      g.fillStyle = sel && sel[2] === m.rows[i] ? col.lamp : col.dim;
      g.fillText(name, 8, y + m.rowH / 2);
      g.restore();
    }
    const right = m.label + m.gridW;
    const paint = (n, on) => {
      const o = geom(m, n); if (!o) return;
      const vel = clamp(n[3] || 100, 1, 127), thick = 0.42 + vel / 127 * 0.58;
      const nh = Math.max(4, (o.h - 3) * thick), y = o.y + (o.h - nh) / 2;
      const x0 = Math.max(o.x, m.label), x1 = Math.min(o.end, right);
      g.globalAlpha = on ? 1 : 0.5 + vel / 127 * 0.5;
      g.fillStyle = col.lamp;
      if (x1 > x0) { g.beginPath(); g.roundRect ? g.roundRect(x0 + 0.5, y, Math.max(3, x1 - x0 - 1.5), nh, 4) : g.rect(x0, y, x1 - x0, nh); g.fill(); }
      g.fillStyle = col.ink;
      const cap = Math.min(o.end, right) - (on ? 9 : 5);
      if (cap < right && cap + 4 > m.label) { g.globalAlpha *= on ? 1 : 0.55; g.fillRect(Math.max(cap, m.label), y + 3, on ? 4 : 2, Math.max(2, nh - 6)); }
      g.globalAlpha = 1;
    };
    for (const n of notes) if (n !== sel) paint(n, false);
    if (sel) paint(sel, true);
    if (S.playing) {
      const x = Math.round(m.label + mod(G.beat(), m.L) / m.L * m.gridW);
      g.fillStyle = S.recording ? col.rec : col.ink;
      g.fillRect(x, m.top, 2, m.gridH);
    }
    const on = !!(sel && notes.includes(sel));
    del.disabled = soft.disabled = loud.disabled = !on;
    undo.disabled = !G.canUndo();
    for (const b of [del, soft, loud, undo]) b.style.opacity = b.disabled ? '.32' : '1';
  }
  requestAnimationFrame(function loop() {
    if (!box.isConnected) { if (tries++ < 30) requestAnimationFrame(loop); else hush(); return; }
    tries = 0; draw(); requestAnimationFrame(loop);
  });
  return box;
}
