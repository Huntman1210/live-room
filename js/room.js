// The studio room: one picture per lamp, added up like real light. Every lamp breathes with the loudness of its part.
import { emit } from './bus.js';
export const SPOTS = ['guitar', 'bass', 'tape', 'drums', 'voice', 'strings', 'horns', 'piano', 'synth'];
export const SPOT_NAMES = { guitar: 'Guitars', bass: 'Bass', tape: 'My sounds', drums: 'Drums', voice: 'Voices', strings: 'Strings', horns: 'Horns', piano: 'Keys', synth: 'Synths' };

export class Room {
  constructor(canvas) { this.cv = canvas; this.lv = {}; this.to = {}; this.on = true; this.d = null; this.amb = 1; new ResizeObserver(() => { this.stale = true; }).observe(canvas); }
  async load(base = 'art/room/') {
    const d = await (await fetch(base + 'room.json', { cache: 'no-cache' })).json(), v = d.v ? '?' + d.v : '', g = this.cv.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); if (!g) throw new Error('no 3D');
    const im = await Promise.all(d.layers.map(l => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = base + l.f + v; }))), n = d.layers.length, sh = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x)); return x; }, p = g.createProgram();
    g.attachShader(p, sh(g.VERTEX_SHADER, 'attribute vec2 a;uniform vec4 c;varying vec2 v;void main(){vec2 q=a*.5+.5;v=vec2(c.x+q.x*c.z,c.y+(1.-q.y)*c.w);gl_Position=vec4(a,0.,1.);}'));
    g.attachShader(p, sh(g.FRAGMENT_SHADER, `precision highp float;varying vec2 v;${d.layers.map((_, i) => `uniform sampler2D t${i};uniform vec3 g${i};`).join('')}
vec3 L(vec3 c){return c*(c*(c*.305306+.682171)+.012523);}
void main(){vec3 s=vec3(0.);${d.layers.map((_, i) => `if(g${i}.r>.0005)s+=L(texture2D(t${i},v).rgb)*g${i};`).join('')}
s=s*(1.+s*.08)/(1.+s*.62);vec3 o=mix(s*12.92,1.055*pow(max(s,vec3(1e-5)),vec3(.41667))-.055,step(.0031308,s));
float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);gl_FragColor=vec4(o+(n-.5)/255.,1.);}`)); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p)); g.useProgram(p);
    const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW); const a = g.getAttribLocation(p, 'a'); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
    im.forEach((i, k) => { g.activeTexture(g.TEXTURE0 + k); g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, i); for (const [q, w] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, q, w); g.uniform1i(g.getUniformLocation(p, 't' + k), k); });
    this.u = d.layers.map((_, i) => g.getUniformLocation(p, 'g' + i)); this.c = g.getUniformLocation(p, 'c'); this.g = g; this.d = d; this.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.g = null; this.cv.addEventListener('webglcontextrestored', () => this.load(base).catch(() => {}), { once: true }); }, { once: true });
    this.stale = true; if (!this.run) { this.run = true; requestAnimationFrame(t => this.frame(t)); } emit('room');
  }
  crop() {                                                 // which part of the wide picture is seen (a phone held upright sees a piece)
    const r = this.cv.getBoundingClientRect(), a = r.width / Math.max(1, r.height), p = this.d ? this.d.w / this.d.h : 2.4; let w = 1, h = 1, x = 0, y = 0; if (a < p) { w = a / p; x = (1 - w) * (this.lookAt ?? 0.5); } else { h = p / a; y = (1 - h) * 0.62; } return { x, y, w, h };
  }
  place(px, py) { const c = this.crop(); return [(px / this.d.w - c.x) / c.w * 100, (py / this.d.h - c.y) / c.h * 100]; }
  set(spot, v) { this.to[spot] = v; }
  frame(t) {
    requestAnimationFrame(q => this.frame(q)); if (!this.on || !this.g || document.hidden) return; const dt = Math.min(0.06, (t - (this.last || t)) / 1000); this.last = t; let move = this.stale;
    for (const l of this.d.layers) { const to = l.id === 'ambient' ? this.amb : this.to[l.id] || 0, was = this.lv[l.id] || 0, up = to > was, n = was + (to - was) * Math.min(1, dt * (up ? 22 : 5)); if (Math.abs(n - was) > 0.002) { this.lv[l.id] = n; move = true; } }
    if (!move) return; const r = this.cv.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2), w = Math.round(r.width * k), h = Math.round(r.height * k); if (!w || !h) return; if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; } this.stale = false; this.draw(w, h);
  }
  draw(w, h) { const g = this.g, c = this.crop(); g.viewport(0, 0, w, h); g.uniform4f(this.c, c.x, c.y, c.w, c.h); this.d.layers.forEach((l, i) => { const v = Math.max(0, this.lv[l.id] || 0) * (l.gain ?? 1), q = Math.min(1, this.lv[l.id] || 0); l.id === 'ambient' ? g.uniform3f(this.u[i], v, v, v) : g.uniform3f(this.u[i], v * (1.06 - 0.06 * q), v * (0.8 + 0.2 * q), v * (0.52 + 0.48 * q)); }); g.drawArrays(g.TRIANGLE_STRIP, 0, 4); }
}
