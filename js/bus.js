// Messages between the parts of the studio.
const m = new Map();
export const on = (name, fn) => { for (const n of name.split(' ')) { if (!m.has(n)) m.set(n, new Set()); m.get(n).add(fn); } return () => { for (const n of name.split(' ')) m.get(n)?.delete(fn); }; };
export const emit = (name, data) => { for (const f of m.get(name) || []) try { f(data); } catch (e) { console.error(name, e); } };
export const once = (name, test = () => true, ms = 0) => new Promise(ok => { let t = 0; const off = on(name, d => { if (test(d)) { off(); clearTimeout(t); ok(d); } }); if (ms) t = setTimeout(() => { off(); ok(null); }, ms); });
