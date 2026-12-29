// The address of the coach's helper, locked with the key from the private link. Without the key nobody can use the helper.
const BOX = 'RjE3vNP6IcqIwOpQ9sEWlJBJy4zy45g1U5YJEJmw56Xn7WuLCfstd0mqXzWYL9nDr/SFD8Ec2Ivjac+Wi8Q0jxwHS//TrQskQMaOO+1Wjg==';
const un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function open(k) {
  if (!BOX || !k) return null; const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('live-room ' + k)), key = await crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['decrypt']), b = un(BOX);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12)));
}
