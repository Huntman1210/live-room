// Everything the studio keeps lives on this device (IndexedDB): songs, own sounds, downloaded instruments.
let dbp = null, told = 0;
const mem = { files: new Map(), songs: new Map(), own: new Map(), misc: new Map() };   // when the browser refuses storage
export let broken = false;

const again = e => { dbp = null; throw e; };               // the next call opens the store anew
function db() {
  return dbp ||= new Promise((ok, no) => {
    let r;
    try { r = indexedDB.open('liveroom', 1); } catch (e) { broken = true; return no(e); }
    r.onupgradeneeded = () => { for (const s of ['files', 'songs', 'own', 'misc']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; r.result.onclose = () => { dbp = null; }; broken = false; ok(r.result); };
    r.onerror = () => { broken = true; no(r.error); };
    r.onblocked = () => no(new Error('blocked'));
  }).catch(again);
}
const ask = (store, mode, fn) => db().then(d => new Promise((ok, no) => {
  let t; try { t = d.transaction(store, mode); } catch (e) { dbp = null; return no(e); } const q = fn(t.objectStore(store));
  let v; if (q) q.onsuccess = () => { v = q.result; };
  t.oncomplete = () => ok(v); t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('full'));
}));

export async function get(store, key) { if (mem[store].has(key)) return mem[store].get(key); try { return await ask(store, 'readonly', s => s.get(key)) ?? null; } catch { return mem[store].get(key) ?? null; } }
const write = (store, key, val) => ask(store, 'readwrite', s => s.put(val, key));
export async function put(store, key, val) {              // tried twice; what still does not fit stays in memory, he is told, and it is tried again
  try { try { await write(store, key, val); } catch { await write(store, key, val); } mem[store].delete(key); if (left()) flush(); return true; }
  catch { mem[store].set(key, val); if ((store === 'songs' || store === 'own') && typeof dispatchEvent === 'function' && Date.now() - told > 60000) { told = Date.now(); dispatchEvent(new Event('notsaved')); } return false; }
}
const left = () => mem.songs.size + mem.own.size;
let busy = false; async function flush() { if (busy) return; busy = true; try { for (const s of ['songs', 'own']) for (const [k, v] of [...mem[s]]) { await write(s, k, v); if (mem[s].get(k) === v) mem[s].delete(k); } } catch { /* next time */ } busy = false; }
setInterval(() => { if (left()) flush(); }, 15000);
export async function del(store, key) { mem[store].delete(key); try { await ask(store, 'readwrite', s => s.delete(key)); } catch { /* nothing kept there */ } }
export async function keys(store) { try { return [...new Set([...await ask(store, 'readonly', s => s.getAllKeys()), ...mem[store].keys()])]; } catch { return [...mem[store].keys()]; } }
export async function all(store) { const out = []; for (const k of await keys(store)) { const v = await get(store, k); if (v) out.push([k, v]); } return out; }
export const persist = () => { try { return navigator.storage?.persist?.(); } catch { return null; } };   // asks the device not to clear it
