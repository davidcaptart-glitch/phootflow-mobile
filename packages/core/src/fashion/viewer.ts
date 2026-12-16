// Visor WebGL2 de prendas de FASHION: el mismo sombreado que el escritorio (fashion_gl.py) sin sombras proyectadas
// ni gobos (en el móvil no compensa): punto de la tela, surco de costura, pespunte doble del bajo, oclusión guardada
// en el archivo, lavado, forro y el arte de cada pieza impreso en la tela. Fondo: lo pone la página (CSS).
import { pieceColor, positions, vertexNormals, type Garment, type Piece } from "./garment";

const VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aEx;
uniform mat4 uVP;
out vec3 vPos; out vec3 vNrm; out vec2 vUV; out vec4 vEx;
void main() { vPos = aPos; vNrm = aNrm; vUV = aUV; vEx = aEx; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNrm; in vec2 vUV; in vec4 vEx;
out vec4 frag;
uniform vec3 uEye, uColor, uInside, uL0, uL1, uL2, uI;
uniform float uAmb, uRough, uSheen, uRelief, uKnitMM, uHeather, uWashAmt, uSel;
uniform int uKnit, uWash, uInsideOn, uArtOn;
uniform sampler2D uArt;
uniform vec4 uArtRect;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.27 * vnoise(p * 2.03) + 0.14 * vnoise(p * 4.1) + 0.09 * vnoise(p * 8.3); }
float knitH(vec2 uv) {
  vec2 q = uv / max(uKnitMM, 0.05);
  if (uKnit == 1) { float r = q.y * 1.3; float v = abs(fract(r) - 0.5); float col = fract(q.x + (fract(r) < 0.5 ? v : -v) * 0.55); return 1.0 - pow(abs(col - 0.5) * 2.0, 1.6); }
  if (uKnit == 2) return 0.5 + 0.5 * cos(6.2832 * q.x) * cos(6.2832 * q.y * 0.85);
  if (uKnit == 3) return vnoise(q * 2.0) * 0.6 + vnoise(q * 5.3) * 0.4;
  if (uKnit == 4) return 0.5 + 0.5 * cos(6.2832 * q.x);
  if (uKnit == 5) return 0.5 + 0.25 * cos(6.2832 * q.x) + 0.25 * cos(6.2832 * q.y * 1.2);
  if (uKnit == 6) { vec2 f = fract(q * vec2(1.0, 0.87)) - 0.5; return smoothstep(0.17, 0.33, length(f)); }
  if (uKnit == 7) { vec2 g = fract(q); float grid = max(step(0.94, g.x), step(0.94, g.y)); return 0.45 + 0.25 * cos(6.2832 * uv.x / 0.45) * cos(6.2832 * uv.y / 0.45) + grid * 0.5; }
  return 0.0;
}
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 washed(vec3 c) {
  if (uWash == 0 || uWashAmt <= 0.0) return c;
  vec3 lw = vec3(0.2126, 0.7152, 0.0722);
  float lum = dot(c, lw);
  float edgeW = 1.0 - smoothstep(0.0, 28.0, min(vEx.x, vEx.y));
  float m; vec3 b;
  if (uWash == 1) { m = 0.35 + 0.55 * fbm(vUV / 90.0) + 0.5 * edgeW; b = mix(c, vec3(lum), 0.5) * 0.74 + vec3(0.06, 0.055, 0.04); }
  else if (uWash == 2) { m = 0.6 + 0.25 * fbm(vUV / 220.0) + 0.3 * edgeW; b = 1.0 - (1.0 - c) * 0.62; b = mix(b, vec3(dot(b, lw)), 0.25); }
  else if (uWash == 3) {
    vec2 q = vUV / 85.0; q += 1.7 * vec2(fbm(q * 1.3 + 3.1), fbm(q * 1.3 + 7.7));
    float vein = 1.0 - smoothstep(0.0, 0.11, abs(fbm(q * 1.8) - 0.5));
    float spot = smoothstep(0.58, 0.78, fbm(vUV / 32.0 + 11.0));
    m = vein * 0.95 + spot * 0.45 + edgeW * 0.3;
    b = mix(vec3(lum * 0.35 + 0.38, lum * 0.35 + 0.37, lum * 0.35 + 0.35), c, 0.12);
  } else { m = smoothstep(0.38, 0.72, fbm(vUV / 55.0 + 5.0)) * 0.85 + edgeW * 0.25; b = 1.0 - (1.0 - mix(c, vec3(lum), 0.45)) * 0.5; }
  return mix(c, b, clamp(m, 0.0, 1.0) * uWashAmt);
}
void main() {
  vec3 V = normalize(uEye - vPos);
  vec3 N = normalize(vNrm);
  bool back = !gl_FrontFacing;
  if (back) N = -N;
  vec3 base = toLin((back && uInsideOn == 1) ? uInside : uColor);
  float rough = uRough, sheen = uSheen;
  float fw = length(fwidth(vUV)) / max(uKnitMM, 0.05);
  float fade = 1.0 - smoothstep(0.25, 0.85, fw);
  float h = knitH(vUV) * uRelief * 0.4 * uKnitMM * fade;
  float sd = vEx.x;
  h += -0.55 * (1.0 - smoothstep(0.0, 1.3, sd)) + 0.45 * smoothstep(1.0, 2.6, sd) * (1.0 - smoothstep(4.0, 8.0, sd));
  float td = vEx.y, st = 0.0;
  for (int k = 1; k <= 2; k++) st = max(st, 1.0 - smoothstep(0.18, 0.55, abs(td - 6.0 * float(k))));
  float dash = smoothstep(0.15, 0.3, abs(fract((vUV.x * 0.92 + vUV.y * 0.39) / 3.2) - 0.5));
  h += -0.35 * st * (0.6 + 0.4 * dash) + 0.25 * (1.0 - smoothstep(0.0, 1.0, td));
  float stitch = st * dash;
  vec3 dpx = dFdx(vPos), dpy = dFdy(vPos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  if (abs(det) > 1e-9) N = normalize(abs(det) * N - sign(det) * (dhx * r1 + dhy * r2));
  float hc = vnoise(vUV * vec2(0.21, 0.06));
  base *= mix(1.0, 0.55 + 0.9 * mix(mix(0.5, vnoise(vUV * vec2(2.2, 0.55)), fade), hc, 0.45), uHeather);
  base *= 0.97 + 0.06 * vnoise(vUV / 30.0);
  base *= mix(1.0, 0.85 + 0.15 * knitH(vUV), uRelief * 0.5 * fade);
  if (uArtOn == 1 && !back) {
    vec2 s = vec2((vUV.x - uArtRect.x) / (uArtRect.z - uArtRect.x), (uArtRect.w - vUV.y) / (uArtRect.w - uArtRect.y));
    vec4 art = texture(uArt, s);
    if (art.a > 0.002) {
      vec3 ink = toLin(art.rgb / art.a);
      ink *= mix(1.0, 0.9 + 0.1 * knitH(vUV), uRelief * fade);
      base = mix(base, ink, art.a);
      rough = mix(rough, max(rough, 0.7), art.a);
      sheen *= 1.0 - 0.5 * art.a;
    }
  }
  base = washed(base);
  float ao = back ? vEx.w : vEx.z;
  ao *= mix(0.72, 1.0, smoothstep(0.0, 2.2, vEx.x));
  if (back) base *= 0.8;
  vec3 Ls[3] = vec3[3](normalize(uL0), normalize(uL1), normalize(uL2));
  vec3 diff = vec3(0.0), spec = vec3(0.0), shn = vec3(0.0);
  float shin = mix(90.0, 6.0, rough);
  for (int k = 0; k < 3; k++) {
    vec3 L = Ls[k]; float I = uI[k]; float nl = dot(N, L);
    diff += vec3(I * max((nl + 0.12) / 1.12, 0.0)) * (k == 0 ? 1.0 : mix(0.55, 1.0, ao));
    spec += vec3(I * pow(max(dot(N, normalize(L + V)), 0.0), shin) * (1.0 - rough) * 0.35 * step(0.0, nl));
    shn += vec3(I * pow(1.0 - max(dot(N, V), 0.0), 3.0) * max(nl + 0.6, 0.0));
  }
  vec3 amb = mix(vec3(0.20, 0.19, 0.18), vec3(0.46, 0.47, 0.50), smoothstep(-0.6, 0.9, N.y)) * uAmb * ao;
  vec3 col = base * (amb + diff * 0.9 * mix(0.8, 1.0, ao)) + spec * ao + shn * sheen * 0.35 * mix(base, vec3(0.9), 0.35) * ao;
  col = mix(col, col * 1.25 + 0.015, stitch * 0.55);
  if (uSel > 0.0) col = mix(col, vec3(0.92, 0.02, 0.25), uSel * (0.18 + 0.5 * pow(1.0 - abs(dot(N, V)), 2.0)));
  col *= 1.3;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
  frag = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}`;

export const KNIT_ID: Record<string, number> = { flat: 0, jersey: 1, pique: 2, fleece: 3, rib: 4, interlock: 5, mesh: 6, technical: 7 };
export const WASH_ID: Record<string, number> = { none: 0, vintage: 1, faded: 2, acid: 3, mineral: 4 };
// «Estudio» del escritorio: principal, relleno, contra; intensidades y ambiente
const LIGHT_DIRS: [number, number, number][] = [[-0.78, 0.62, 0.62], [0.85, 0.25, 0.55], [0.3, 0.6, -0.9]];
const LIGHT_I: [number, number, number] = [1.1, 0.3, 0.6];
const AMB = 0.45;

type M4 = Float32Array;

function perspective(fovDeg: number, aspect: number, near: number, far: number): M4 {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  // por columnas (WebGL)
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
}

function lookAt(e: number[], t: number[]): M4 {
  let fx = t[0] - e[0], fy = t[1] - e[1], fz = t[2] - e[2];
  const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
  let sx = fy * 0 - fz * 1, sy = fz * 0 - fx * 0, sz = fx * 1 - fy * 0;   // f × (0, 1, 0)
  const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
  const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
  return new Float32Array([
    sx, ux, -fx, 0, sy, uy, -fy, 0, sz, uz, -fz, 0,
    -(sx * e[0] + sy * e[1] + sz * e[2]), -(ux * e[0] + uy * e[1] + uz * e[2]), fx * e[0] + fy * e[1] + fz * e[2], 1,
  ]);
}

function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function rotY(v: [number, number, number], deg: number): [number, number, number] {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
}

function hex01(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

interface Item {
  piece: Piece; vao: WebGLVertexArrayObject; pos: WebGLBuffer; nrm: WebGLBuffer; count: number; indexType: number;
  art: WebGLTexture | null; artRect: [number, number, number, number] | null; level: string;
}

export class GarmentViewer {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private items: Item[] = [];
  private u: Record<string, WebGLUniformLocation | null> = {};
  private garment: Garment | null = null;
  yaw = 0; pitch = 4; dist = 2000; fov = 30;
  private target: [number, number, number] = [0, 0, 0];
  private radius = 600;
  selected: string | null = null;
  private raf = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("Este móvil no tiene WebGL2: no se puede ver la prenda en 3D.");
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Visor 3D: " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Visor 3D: " + gl.getProgramInfoLog(p));
    this.prog = p;
    for (const n of ["uVP", "uEye", "uColor", "uInside", "uL0", "uL1", "uL2", "uI", "uAmb", "uRough", "uSheen", "uRelief", "uKnitMM",
      "uHeather", "uWashAmt", "uSel", "uKnit", "uWash", "uInsideOn", "uArtOn", "uArt", "uArtRect"]) this.u[n] = gl.getUniformLocation(p, n);
  }

  load(g: Garment): void {
    this.dispose();
    this.garment = g;
    const gl = this.gl;
    const level = g.head.state.wrinkles;
    for (const piece of g.pieces) {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const pos = gl.createBuffer()!, nrm = gl.createBuffer()!;
      const p = positions(g, piece, level);
      gl.bindBuffer(gl.ARRAY_BUFFER, pos); gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, nrm); gl.bufferData(gl.ARRAY_BUFFER, vertexNormals(p, piece.tri), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      const uvb = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, uvb); gl.bufferData(gl.ARRAY_BUFFER, piece.uv, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
      const n = piece.head.count, ex = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        ex[i * 4] = piece.edge[i * 2] / 4; ex[i * 4 + 1] = piece.edge[i * 2 + 1] / 4;
        ex[i * 4 + 2] = piece.ao[i * 2] / 255; ex[i * 4 + 3] = piece.ao[i * 2 + 1] / 255;
      }
      const exb = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, exb); gl.bufferData(gl.ARRAY_BUFFER, ex, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, piece.tri, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      this.items.push({
        piece, vao, pos, nrm, count: piece.tri.length, indexType: piece.tri instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
        art: null, artRect: null, level,
      });
    }
    const [lo, hi] = g.head.bbox;
    this.target = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    this.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
    this.fit();
  }

  fit(): void {
    this.dist = (this.radius / Math.sin((this.fov * Math.PI) / 360)) * 0.92;
    this.request();
  }

  setView(yaw: number, pitch: number): void {
    this.yaw = yaw; this.pitch = pitch; this.request();
  }

  orbit(dx: number, dy: number): void {
    this.yaw = (this.yaw - dx * 0.4) % 360;
    this.pitch = Math.max(-60, Math.min(80, this.pitch + dy * 0.3));
    this.request();
  }

  zoom(f: number): void {
    const base = (this.radius / Math.sin((this.fov * Math.PI) / 360)) * 0.92;
    this.dist = Math.max(base * 0.25, Math.min(base * 2.5, this.dist / f));
    this.request();
  }

  /** Cambia el nivel de arrugas (posiciones y normales nuevas). */
  setWrinkles(level: string): void {
    const g = this.garment;
    if (!g) return;
    const gl = this.gl;
    for (const it of this.items) {
      if (it.level === level) continue;
      const p = positions(g, it.piece, level);
      gl.bindBuffer(gl.ARRAY_BUFFER, it.pos); gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, it.nrm); gl.bufferData(gl.ARRAY_BUFFER, vertexNormals(p, it.piece.tri), gl.DYNAMIC_DRAW);
      it.level = level;
    }
    this.request();
  }

  /** Arte de una pieza: imagen con la fila 0 arriba de `rect` (mm del patrón: x0, y0, x1, y1). */
  setArt(pieceId: string, img: TexImageSource | null, rect: [number, number, number, number] | null): void {
    const it = this.items.find((i) => i.piece.head.id === pieceId);
    if (!it) return;
    const gl = this.gl;
    if (!img || !rect) {
      if (it.art) gl.deleteTexture(it.art);
      it.art = null; it.artRect = null;
    } else {
      if (!it.art) it.art = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, it.art);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      it.artRect = rect;
    }
    this.request();
  }

  request(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }

  render(): void {
    const gl = this.gl, g = this.garment, c = this.canvas;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!g) return;
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    const y = (this.yaw * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    const eye = [this.target[0] + this.dist * Math.cos(p) * Math.sin(y), this.target[1] + this.dist * Math.sin(p), this.target[2] + this.dist * Math.cos(p) * Math.cos(y)];
    const near = Math.max(5, this.dist - this.radius * 3);
    const vp = mul(perspective(this.fov, w / h, near, this.dist + this.radius * 4), lookAt(eye, this.target));
    const u = this.u;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uEye, eye);
    LIGHT_DIRS.forEach((d, k) => gl.uniform3fv(u[`uL${k}`], rotY(d, this.yaw)));
    gl.uniform3fv(u.uI, LIGHT_I);
    gl.uniform1f(u.uAmb, AMB);
    const st = g.head.state;
    gl.uniform1i(u.uWash, WASH_ID[st.wash.id] ?? 0);
    gl.uniform1f(u.uWashAmt, st.wash.amount);
    gl.uniform1i(u.uArt, 0);
    for (const it of this.items) {
      const ph = it.piece.head, vis = ph.look.visual;
      const num = (k: string, d: number) => (typeof vis[k] === "number" ? (vis[k] as number) : d);
      gl.uniform3fv(u.uColor, hex01(pieceColor(g, it.piece)));
      gl.uniform1f(u.uRough, num("roughness", 0.85));
      gl.uniform1f(u.uSheen, num("sheen", 0.2));
      gl.uniform1f(u.uRelief, num("relief", 0.4));
      gl.uniform1f(u.uKnitMM, num("knit_mm", 1));
      gl.uniform1f(u.uHeather, num("heather", 0));
      gl.uniform1i(u.uKnit, KNIT_ID[String(vis.knit ?? "jersey")] ?? 1);
      const lining = ph.id.startsWith("hood") ? st.lining : null;
      gl.uniform1i(u.uInsideOn, lining ? 1 : 0);
      gl.uniform3fv(u.uInside, hex01(lining ?? "#000000"));
      gl.uniform1i(u.uWash, ph.id === "label_in" ? 0 : WASH_ID[st.wash.id] ?? 0);
      gl.uniform1f(u.uSel, this.selected === ph.id ? 0.35 : 0);
      gl.uniform1i(u.uArtOn, it.art ? 1 : 0);
      if (it.art && it.artRect) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, it.art);
        gl.uniform4fv(u.uArtRect, it.artRect);
      }
      gl.bindVertexArray(it.vao);
      gl.drawElements(gl.TRIANGLES, it.count, it.indexType, 0);
    }
    gl.bindVertexArray(null);
  }

  /** Imagen de la vista (PNG) a la resolución del lienzo. */
  snapshot(): Promise<Blob | null> {
    this.render();
    return new Promise((res) => this.canvas.toBlob((b) => res(b), "image/png"));
  }

  dispose(): void {
    const gl = this.gl;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    for (const it of this.items) {
      gl.deleteVertexArray(it.vao);
      if (it.art) gl.deleteTexture(it.art);
    }
    this.items = [];
    this.garment = null;
  }
}
