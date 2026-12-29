// Everything he made in one file: all songs and all sounds of his own. Bringing it back never replaces anything newer.
import { all, get, put } from './store.js';
const MARK = 'LIVEROOM1';
export async function pack() {                             // -> File: mark, length of the list, list, then the raw sounds one after another
  const songs = (await all('songs')).map(([, s]) => s).filter(s => s.parts?.length), own = (await all('own')).map(([, o]) => o), raw = [], list = own.map(o => { const { wav, buf, p, peaks, ...k } = o; raw.push(wav); return { ...k, bytes: wav?.byteLength || 0 }; });
  const head = new TextEncoder().encode(JSON.stringify({ made: Date.now(), songs, own: list })), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, head.length);
  const d = new Date(), f = new File([MARK, n, head, ...raw.filter(Boolean)], `My music ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.studio`, { type: 'application/octet-stream' }); f.songs = songs.length; f.sounds = own.length; return f;
}
export async function unpack(file) {                       // -> { songs, sounds } that were added
  const ab = await file.arrayBuffer(), m = MARK.length, bad = () => new Error('This is not a backup from the studio.'); if (ab.byteLength < m + 4 || new TextDecoder().decode(ab.slice(0, m)) !== MARK) throw bad();
  const len = new DataView(ab).getUint32(m); let j; try { j = JSON.parse(new TextDecoder().decode(ab.slice(m + 4, m + 4 + len))); } catch { throw bad(); } let at = m + 4 + len, songs = 0, sounds = 0;
  if (at + j.own.reduce((a, o) => a + o.bytes, 0) > ab.byteLength) throw new Error('This backup is not complete. Nothing was changed.');
  for (const { bytes, ...o } of j.own) { const wav = ab.slice(at, at + bytes); at += bytes; if (await get('own', o.id)) continue; if (!await put('own', o.id, { ...o, wav })) throw new Error('There is not enough space on this device.'); sounds++; }
  for (const s of j.songs) { const have = await get('songs', s.id); if (have && JSON.stringify(have.parts) === JSON.stringify(s.parts)) continue; const id = have ? s.id + '-' + j.made.toString(36) : s.id; if (have && await get('songs', id)) continue; if (!await put('songs', id, { ...s, id, name: have ? `${s.name || 'My song'} (backup)`.slice(0, 40) : s.name })) throw new Error('There is not enough space on this device.'); songs++; }
  return { songs, sounds };
}
