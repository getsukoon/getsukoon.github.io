/* Sukoon, page d'attente : un iPhone en 3D qui montre l'app au fil du défilement,
   et des rubans de couleur granuleux qui se calment peu à peu.
   WebGL 2 sans bibliothèque. Sans WebGL, la page reste lisible (classe « live » absente). */
(() => {
  'use strict';
  const root = document.documentElement;
  const canvas = document.getElementById('scene');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return;

  // ------------------------------------------------------------------ outils
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
  const span = (v, a, b) => clamp((v - a) / (b - a));
  const back = (v) => { const t = clamp(v) - 1; return 1 + 2.2 * t * t * t + 1.2 * t * t; };
  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------------ programmes
  const QUAD = `#version 300 es
  in vec2 aP; out vec2 vUv;
  void main(){ vUv = aP * .5 + .5; gl_Position = vec4(aP, 0., 1.); }`;

  // Le champ de couleur : cinq formes qui se fondent l'une dans l'autre.
  const FIELD = `#version 300 es
  precision highp float;
  in vec2 vUv; out vec4 o;
  uniform vec2 uRes, uC; uniform float uU, uT, uEdge, uSide, uFade, uW[5];
  float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  vec3 ramp(float u){
    const vec3 a = vec3(.94, .95, .56), b = vec3(.73, .85, .02), c = vec3(.18, .62, .40), d = vec3(0., .36, .39), e = vec3(0., .175, .205);
    u = clamp(u, 0., 1.);
    vec3 k = mix(a, b, smoothstep(0., .28, u)); k = mix(k, c, smoothstep(.26, .50, u));
    k = mix(k, d, smoothstep(.46, .72, u)); return mix(k, e, smoothstep(.70, 1., u)); }
  vec4 pm(float u, float a){ return vec4(ramp(u) * a, a); }
  // bord net d'un côté, fondu de l'autre
  float band(float d){ return d > 0. ? exp(-d * d * 3.2) : exp(-d * d * 1.1); }
  void main(){
    vec2 px = vUv * uRes, p = (px - uC) / uU;
    float t = uT;
    vec2 q = p + .22 * (vec2(n(p * 1.25 + t * .11), n(p * 1.25 + 7.3 - t * .09)) - .5);
    vec4 s = vec4(0.);
    if (uW[0] > .003) {                       // la vague, horizontale
      float y = .27 * sin(q.x * 1.45 + .5 + t * .28) + .10 * sin(q.x * 2.9 - t * .2);
      float d = (q.y - y + .05) / (.40 + .16 * sin(q.x * .9 + 1.));
      s += uW[0] * pm(.46 - .34 * d + .26 * sin(q.x * 1.05 + 1.9 + t * .1), band(d) * .96);
    }
    if (uW[1] > .003) {                       // le ruban en S, vertical
      float x = .54 * sin(q.y * 2.0 + .9 + t * .25);
      float w = .30 + .10 * sin(q.y * 1.3 + 2.), d = (q.x - x) / w;
      s += uW[1] * pm(.50 - .46 * q.y + .20 * d, band(-d) * smoothstep(1.75, .9, abs(q.y)));
    }
    if (uW[2] > .003) {                       // la spirale de la pause
      float r = length(q), a = atan(q.y, q.x);
      float k = .5 + .5 * cos(a + 3.0 * log(r + .12) - t * .22);
      s += uW[2] * pm(.18 + .62 * k * smoothstep(1.35, .35, r) + .22 * sin(a + 1.), pow(k, 1.35) * smoothstep(1.55, .55, r) * smoothstep(.02, .3, r));
    }
    if (uW[3] > .003) {                       // l'orbe : tout est calme
      float r = length(p * vec2(1., .98) + .05 * (q - p));
      s += uW[3] * pm(.50 + .52 * dot(p, vec2(.62, -.55)) - .10 * r, 1. - smoothstep(.62, 1.16, r));
    }
    if (uW[4] > .003) {                       // la lune
      vec2 m = p + .12 * (q - p);
      float r = length(m), c = length(m - vec2(.36, .27)) / .86;
      s += uW[4] * pm(.46 + .5 * dot(m, vec2(-.25, -.72)), (1. - smoothstep(.80, 1.06, r)) * smoothstep(.78, 1.12, c));
    }
    // la couleur s'efface derrière le texte : à côté sur grand écran, en dessous sur téléphone
    float keep = uSide == 0. ? smoothstep(uEdge + 50., uEdge - 90., uRes.y - px.y) : max(.2, smoothstep(-150., 130., (px.x - uEdge) * uSide));
    o = s * mix(1., keep, uFade);
  }`;

  // Le papier, le grain et l'ombre du téléphone.
  const PAPER = `#version 300 es
  precision highp float;
  in vec2 vUv; out vec4 o;
  uniform sampler2D uField; uniform vec2 uRes; uniform float uDpr, uRoll, uShade; uniform vec4 uPh;
  float h(uvec2 q){ q = 1103515245u * ((q >> 1u) ^ q.yx); uint n = 1103515245u * (q.x ^ (q.y >> 3u)); return float(n >> 8u) / 16777215.; }
  void main(){
    vec4 f = texture(uField, vUv);
    uvec2 g = uvec2(gl_FragCoord.xy / max(1., floor(uDpr * .75 + .5)));
    float n = h(g), m = h(g + 4099u);
    float a = f.a; vec3 c = f.rgb / max(a, .002);
    a = clamp(a + (n - .5) * .34 * smoothstep(0., .30, a) * (1.15 - .75 * a), 0., 1.);
    vec3 paper = vec3(.957, .965, .905) + (m - .5) * .016;
    vec3 k = mix(paper, c + (m - .5) * .13, a);
    vec2 d = vUv * uRes - uPh.xy; float cr = cos(uRoll), sr = sin(uRoll);
    d = vec2(cr * d.x + sr * d.y, -sr * d.x + cr * d.y);
    vec2 b = abs(d) - uPh.zw * .86; float e = length(max(b, 0.)) + min(max(b.x, b.y), 0.);
    k *= 1. - uShade * .34 * pow(smoothstep(uPh.w * .34, -uPh.w * .20, e), 1.6);
    o = vec4(k, 1.);
  }`;

  const SOLID_V = `#version 300 es
  precision highp float;
  in vec3 aP, aN; out vec3 vP, vL, vN, vW;
  uniform mat4 uProj; uniform mat3 uR; uniform vec3 uT; uniform float uS; uniform highp vec4 uRect; uniform float uZ; uniform highp int uMat;
  void main(){
    vec3 p = aP;
    if (uMat == 3 || uMat == 4) p = vec3(uRect.xy + aP.xy * uRect.zw, uZ);
    vP = uMat == 3 || uMat == 4 ? aP : p; vL = aN; vN = uR * aN; vW = uT + uS * (uR * p);
    gl_Position = uProj * vec4(vW, 1.);
  }`;
  const SOLID_F = `#version 300 es
  precision highp float;
  in vec3 vP, vL, vN, vW; out vec4 o;
  uniform highp int uMat; uniform sampler2D uScreen, uApps; uniform vec3 uEye; uniform highp vec4 uRect; uniform vec4 uTex; uniform float uA, uIcon, uRad;
  uniform sampler2D uWall; uniform float uDark, uHole, uHoleR[4]; uniform vec4 uHoles[4];
  float rr(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
  vec3 env(vec3 d){                           // un studio : dôme clair, deux tubes, sol sombre
    float w = min(1.2, 1.5 * length(fwidth(d)));   // reflet plus fin qu'un pixel : on l'étale
    float up = smoothstep(-.75, 1., d.y);
    vec3 c = mix(vec3(.015, .085, .095), vec3(.74, .80, .68), up * up);
    c += vec3(1., 1., .95) * 1.35 * .2 / (.2 + w) * smoothstep(.26 + w, .02, abs(d.x + .60));
    c += vec3(.80, .98, .42) * .85 * .15 / (.15 + w) * smoothstep(.20 + w, .0, abs(d.x - .82));
    return c + vec3(.9) * .25 / (.25 + w) * smoothstep(.72 - w, .97 + w, d.y);
  }
  void main(){
    vec3 v = normalize(uEye - vW), n = normalize(vN), r = reflect(-v, n);
    float fr = pow(1. - max(dot(n, v), 0.), 4.);
    if (uMat == 3) {                          // une carte de l'app, décollée du verre
      vec2 q = vP.xy * uRect.zw; float d = rr(q, uRect.zw * .5, uRad), w = fwidth(d);
      vec2 uv = vec2(uTex.x + (vP.x + .5) * uTex.z, uTex.y + (.5 - vP.y) * uTex.w);
      vec3 c = texture(uScreen, uv, -.6).rgb;
      c += .05 * uA + .30 * uA * smoothstep(-2.2, -.4, d) * (.5 + vP.y);
      o = vec4(c, smoothstep(w, -w, d) * uA); return;
    }
    if (uMat == 4) {                          // son ombre sur le verre
      float d = rr(vP.xy * uRect.zw, uRect.zw * .5 - 26., uRad);
      o = vec4(0., .05, .06, uA * smoothstep(24., -14., d)); return;
    }
    vec3 metal = env(r) * vec3(.80, .83, .76) + fr * .25;
    if (uMat == 1) {                          // une appli de musique
      vec3 c = vec3(.01, .16, .18) + env(r) * .22;
      if (vL.z > .9) {
        vec2 uv = clamp(vec2(vP.x, -vP.y) / 92. + .5, .01, .99);
        c = texture(uApps, vec2((uIcon + uv.x) / 6., uv.y)).rgb + env(r) * (.05 + .4 * fr);
      }
      o = vec4(c, 1.); return;
    }
    if (uMat == 2) {                          // objectif
      float l = length(vP.xy); vec3 c = vec3(.01, .05, .06) + env(r) * .16;
      if (vL.z < -.9) c = mix(c, vec3(.02, .22, .24) + env(r) * .35, smoothstep(12., 8., l) * smoothstep(3., 6., l));
      else c = metal * .7;
      o = vec4(c, 1.); return;
    }
    if (uMat == 5) { o = vec4(metal, 1.); return; }
    if (uMat == 6) { o = vec4(vec3(0., .19, .215) + env(r) * .20, 1.); return; }
    vec3 c = metal;
    if (vL.z > .9) {
      float edge = rr(vP.xy, vec2(198.9, 425.9), 57.9), scr = rr(vP.xy, vec2(195., 422.), 54.), w = fwidth(scr);
      vec3 s = texture(uScreen, vec2(vP.x / 390. + .5, .5 - vP.y / 844.), -.6).rgb;
      if (uHole > .01) {                      // la place vide des cartes décollées
        vec3 g = texture(uWall, vec2((clamp(vP.x / 390. + .5, .005, .995) + uDark) * .5, .5 - vP.y / 844.)).rgb;
        for (int i = 0; i < 4; i++) if (uHoles[i].z > 0.) s = mix(s, g, uHole * smoothstep(1., -1., rr(vP.xy - uHoles[i].xy, uHoles[i].zw * .5 + 1., uHoleR[i])));
      }
      s *= smoothstep(-w, w, rr(vP.xy - vec2(0., 393.), vec2(62., 18.), 18.));
      s = mix(s, vec3(.012, .016, .018), smoothstep(-w, w, scr));
      s += env(r) * (.030 + .45 * fr);
      c = mix(s, metal, smoothstep(-w, w, edge));
    } else if (vL.z < -.9) {                  // dos : verre sombre et croissant
      vec2 p = vec2(-vP.x, vP.y);
      float m = max(length(p) - 54., 50. - length(p - vec2(20., 11.))), w = fwidth(m);
      c = vec3(0., .165, .19) + env(r) * .17 + .3 * fr;
      c = mix(vec3(.72, .85, .02) * (.75 + .35 * env(r)), c, smoothstep(-w, w, m));
    }
    o = vec4(c, 1.);
  }`;

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'aP'); gl.bindAttribLocation(p, 1, 'aN');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i).name;
      u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  // ------------------------------------------------------------------ volumes
  function mesh(data, size) {
    const vao = gl.createVertexArray(), b = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, size, gl.FLOAT, false, size === 3 ? 24 : 0, 0);
    if (size === 3) { gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12); }
    gl.bindVertexArray(null);
    return { vao, count: data.length / (size === 3 ? 6 : size) };
  }
  // Un rectangle arrondi épais, aux arêtes adoucies : téléphone, touches, icônes, objectifs.
  function slab(hw, hh, r, ht, bevel, seg = 14) {
    const line = [];
    [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sy, q]) => {
      for (let i = 0; i <= seg; i++) {
        const a = (q + i / seg) * Math.PI / 2;
        line.push([sx * (hw - r), sy * (hh - r), Math.cos(a), Math.sin(a)]);
      }
    });
    const rings = [];
    for (const [side, from, to] of [[-1, -90, 0], [1, 0, 90]]) {
      for (let k = 0; k <= 4; k++) {
        const f = mix(from, to, k / 4) * Math.PI / 180;
        rings.push([bevel * (1 - Math.cos(f)), side * (ht - bevel) + bevel * Math.sin(f), Math.cos(f), Math.sin(f)]);
      }
    }
    const at = ([cx, cy, nx, ny], [inset, z, c, s]) => [cx + nx * (r - inset), cy + ny * (r - inset), z, nx * c, ny * c, s];
    const out = [], N = line.length;
    for (let i = 0; i < N; i++) {
      const a = line[i], b = line[(i + 1) % N];
      for (let k = 0; k < rings.length - 1; k++) {
        const p = at(a, rings[k]), q = at(b, rings[k]), s = at(b, rings[k + 1]), t = at(a, rings[k + 1]);
        out.push(...p, ...q, ...s, ...p, ...s, ...t);
      }
      for (const [ring, nz] of [[rings[0], -1], [rings[rings.length - 1], 1]]) {
        const p = at(a, ring), q = at(b, ring); p.splice(3, 3, 0, 0, nz); q.splice(3, 3, 0, 0, nz);
        const mid = [0, 0, ring[1], 0, 0, nz];
        out.push(...mid, ...(nz > 0 ? p : q), ...(nz > 0 ? q : p));
      }
    }
    return mesh(out, 3);
  }

  let field, paper, solid;
  try { field = program(QUAD, FIELD); paper = program(QUAD, PAPER); solid = program(SOLID_V, SOLID_F); }
  catch (error) { console.error(error); return; }

  const TH = 21.5;                                    // demi-épaisseur, en points d'écran
  const full = mesh([-1, -1, 3, -1, -1, 3], 2);
  const flat = mesh([-.5, -.5, 0, 0, 0, 1, .5, -.5, 0, 0, 0, 1, .5, .5, 0, 0, 0, 1, -.5, -.5, 0, 0, 0, 1, .5, .5, 0, 0, 0, 1, -.5, .5, 0, 0, 0, 1], 3);
  const body = slab(204, 431, 63, TH, 6, 20);
  const tile = slab(46, 46, 22, 10, 5, 10);
  const plate = slab(64, 64, 32, 5, 4, 12);
  const lens = slab(24, 24, 24, 6, 3, 12);
  const keys = [[-205.4, 246, 16], [-205.4, 175, 30], [-205.4, 102, 30], [205.4, 141, 49]].map(([x, y, h]) => [slab(3, h, 2.9, 6, 1.5, 4), x, y]);

  // ------------------------------------------------------------------ textures
  function texture(unit, filter) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const ani = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ani && filter !== gl.LINEAR) gl.texParameterf(gl.TEXTURE_2D, ani.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  const fieldTex = texture(0, gl.LINEAR);
  texture(1, gl.LINEAR_MIPMAP_LINEAR);                // écran
  texture(2, gl.LINEAR_MIPMAP_LINEAR);                // applis
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 60, 68, 255]));
  texture(3, gl.LINEAR);                              // fonds clair et sombre, côte à côte
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 60, 68, 255]));
  const fbo = gl.createFramebuffer();

  const NAMES = ['clair', 'sombre', 'accueil', 'bloque', 'barre', 'applis', 'pause', 'raison', 'attente', 'choix', 'niveaux', 'quiz', 'badges', 'stats', 'silence', 'lune'];
  const TRANSLATED = ['accueil', 'bloque', 'pause', 'raison', 'attente', 'choix', 'quiz', 'badges', 'stats', 'silence'];
  const img = {};
  let loaded = 0, ready = false;
  const load = (name) => new Promise((done) => {
    const i = new Image(), lang = root.lang;
    i.onload = () => { if (lang === root.lang) { img[name] = i; loaded++; } done(); };
    i.onerror = done;
    i.src = (lang === 'en' && TRANSLATED.includes(name) ? 'ecrans/en/' : 'ecrans/') + name + '.webp';
  });
  Promise.all(NAMES.slice(0, 6).map(load)).then(() => {
    if (img.applis) {
      gl.activeTexture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img.applis); gl.generateMipmap(gl.TEXTURE_2D);
    }
    const walls = document.createElement('canvas'), w = walls.getContext('2d'); walls.width = 780; walls.height = 844;
    if (img.clair) w.drawImage(img.clair, 0, 0, 390, 844);
    if (img.sombre) w.drawImage(img.sombre, 390, 0, 390, 844);
    gl.activeTexture(gl.TEXTURE3); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, walls);
    ready = true; root.classList.add('ready'); wake();
    NAMES.slice(6).reduce((p, n) => p.then(() => load(n)).then(wake), Promise.resolve());
  });

  // ------------------------------------------------------------------ l'écran du téléphone (points iPhone : 390 x 844)
  const SW = 390, SH = 844, K = 2;
  const sheet = document.createElement('canvas'); sheet.width = SW * K; sheet.height = SH * K;
  const c = sheet.getContext('2d', { alpha: false });
  const FONT = '-apple-system, "SF Pro Display", system-ui, "Segoe UI", Roboto, sans-serif', SERIF = 'ui-serif, "New York", Georgia, serif';
  const MINUTES = ['2h', '1h 30m', '1h 10m', '1h', '50m', '35m', '25m', '10m', '0m'];
  const PART = [1, .75, .6, .5, .4, .3, .2, .1, .02];
  const english = () => root.lang === 'en';
  const TITLES_EN = ['First Step', 'Seeker', 'Committed', 'Steadfast', 'Disciplined', 'Resilient', 'Almost There', 'Final Stretch', 'Music-Free'];
  const TITLES = ['Premier Pas', 'Chercheur', 'Engagé', 'Constant', 'Discipliné', 'Résilient', 'Presque Arrivé', 'Dernière Ligne', 'Libéré'];

  function type(text, x, y, font, color, alpha = 1) {
    c.globalAlpha = alpha; c.font = font; c.fillStyle = color; c.textAlign = 'center'; c.fillText(text, x, y); c.globalAlpha = 1;
  }
  function box(x, y, w, h, r, color, alpha = 1) {
    c.globalAlpha = alpha; c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); c.globalAlpha = 1;
  }
  const put = (name, alpha = 1) => { if (img[name]) { c.globalAlpha = alpha; c.drawImage(img[name], 0, 0, SW, SH); c.globalAlpha = 1; } };

  const left = (g) => Math.ceil(120 * (1 - span(g, 2.72, 3.34)));
  const level = (g) => Math.min(8, Math.floor(9 * span(g, 4.62, 5.08)));
  const scrolled = (g) => 538 * ease(span(g, .52, .84));
  const locked = (g) => span(g, 1.15, 1.20);

  const VIEWS = {
    1: { key: (g) => scrolled(g).toFixed(1) + locked(g).toFixed(2), draw(g) {
      put('clair');
      const y = -scrolled(g), l = locked(g);
      if (img.accueil && l < 1) { c.globalAlpha = 1 - l; c.drawImage(img.accueil, 0, y, SW, 1200); }
      if (img.bloque && l) { c.globalAlpha = l; c.drawImage(img.bloque, 0, y, SW, 1200); }
      c.globalAlpha = 1;
      put('barre');
    } },
    2: { key: (g) => span(g, 2.0, 2.05).toFixed(2), draw(g) { put('pause'); const s = span(g, 2.0, 2.05); if (s) put('raison', s); } },
    3: { key: (g) => left(g), draw(g) {
      put('attente');
      const s = left(g);
      c.lineWidth = 9; c.lineCap = 'round';
      c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.arc(195, 318, 104, 0, 7); c.stroke();
      c.strokeStyle = '#b6d600'; c.beginPath(); c.arc(195, 318, 104, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s / 120); if (s) c.stroke();
      type(Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'), 195, 336, '600 54px ' + FONT, '#d9eda0');
    } },
    4: { key: () => 0, draw() { put('choix'); } },
    5: { key: (g) => level(g), draw(g) {
      const n = level(g);
      put('niveaux');
      type((english() ? 'Level ' : 'Niveau ') + (n + 1), 195, 112, '600 17px ' + FONT, '#00343b', .7);
      type((english() ? TITLES_EN : TITLES)[n], 195, 148, '700 28px ' + SERIF, '#00343b');
      box(16, 184, 358, 560, 24, '#ffffff', .55);
      type(MINUTES[n], 195, 342, `${[800, 700, 700, 600, 600, 500, 400, 300, 200][n]} 100px ${FONT}`, '#00343b');
      type(english() ? 'maximum per day' : 'maximum par jour', 195, 380, '500 18px ' + FONT, '#00343b', .7);
      PART.forEach((p, i) => box(41 + 34.8 * i, 704 - 250 * p, 29, 250 * p, Math.min(9, 125 * p), '#00343b', i === n ? 1 : .15));
    } },
    6: { key: () => 0, draw() { put('quiz'); } },
    7: { key: () => 0, draw() { put('badges'); } },
    8: { key: () => 0, draw() { put('stats'); } },
    9: { key: () => 0, draw() { put('silence'); } },
    10: { key: () => 0, draw() { put('lune'); } }
  };

  let shown = '', sized = false;
  function screen(g) {
    const j = clamp(Math.floor(g - .41), 0, 9), q = j >= 1 ? ease(span(g, j + .41, j + .59)) : 1;
    const to = Math.max(1, j + 1), from = to - 1;
    const key = [root.lang, to, q.toFixed(3), VIEWS[to].key(g), q < 1 ? VIEWS[from].key(g) : '', loaded].join('|');
    if (key === shown) return;
    shown = key;
    c.setTransform(K, 0, 0, K, 0, 0);
    if (q < 1) { c.save(); c.translate(-SW * .3 * q, 0); VIEWS[from].draw(g); c.restore(); c.fillStyle = `rgba(0,20,24,${.35 * q})`; c.fillRect(0, 0, SW, SH); }
    c.save(); c.translate(SW * (1 - q), 0); VIEWS[to].draw(g); c.restore();
    gl.activeTexture(gl.TEXTURE1);
    if (sized) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet); sized = true; }
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  // Les cartes qui se décollent du verre : x, y, largeur, hauteur, rayon, hauteur de vol.
  const LIFT = {
    1: [[16, 64, 173, 138, 24, 70], [16, 218, 358, 84, 20, 38]],
    2: [0, 1, 2, 3].map((k) => [16, 300 + 67 * k, 358, 53, 14, k === 2 ? 120 : 46 + 14 * k]),
    3: [0, 1, 2, 3].map((k) => [32 + 167 * (k % 2), 548 + 62 * (k >> 1), 159, 52, 14, 40 + 18 * k]),
    4: [[24, 516, 342, 80, 22, 92]],
    6: [0, 1, 2, 3].map((k) => [16, 300 + 67 * k, 358, 53, 14, k === 0 ? 116 : 34 + 10 * k]),
    7: [[16, 140, 111, 142, 16, 56], [139.5, 294, 111, 142, 16, 84], [16, 602, 111, 142, 16, 66], [263, 602, 111, 142, 16, 130]],
    8: [[16, 262, 173, 110, 16, 128], [201, 140, 173, 110, 16, 62], [201, 384, 173, 110, 16, 46]],
    9: [[16, 118, 358, 138, 20, 116], [16, 294, 358, 138, 20, 78], [16, 470, 358, 138, 20, 44]]
  };
  const SPOTS = [[-262, -285, 150], [252, -335, 95], [-285, -30, 80], [272, 0, 165], [-250, 255, 130], [250, 300, 70]];

  // ------------------------------------------------------------------ mise en scène
  //            lacet, tangage, roulis | vague, ruban, spirale, orbe, lune
  const SHOTS = [
    [-27, 12, -13, 1, 0, 0, 0, 0],
    [25, 7, 3, 0, 1, 0, 0, 0],
    [-33, 10, -4, .25, .8, 0, 0, 0],
    [15, 6, 1, 0, 0, 1, 0, 0],
    [-24, 9, -3, 0, .15, .85, 0, 0],
    [19, 5, 2, 0, 0, 0, 1, 0],
    [390, 9, 4, 0, 1, 0, 0, 0],
    [330, 9, -4, .9, 0, .2, 0, 0],
    [386, 8, 3, 0, .2, .8, 0, 0],
    [332, 9, -3, 1, 0, 0, 0, 0],
    [380, 4, 5, 0, 0, 0, 0, 1]
  ];
  const steps = [...document.querySelectorAll('#tour li')], words = [...document.querySelectorAll('#plus span')];
  const copies = [...document.querySelectorAll('.copy')], card = $('inscription'), heroStage = $('hero-stage'), formStage = $('form-stage');
  let W = 1, H = 1, dpr = 1, wide = false, S = [], M = {};
  let top = scrollY, smooth = scrollY, px = 0, py = 0, mx = 0, my = 0, turn = -1, enter = 0, drawn = false;
  const asking = () => root.classList.contains('asking');   // la question de langue : les couleurs seules, le téléphone attend
  const far = asking() ? 1.15 : .5;

  function rect(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, top: r.top }; }
  function measure() {
    W = canvas.clientWidth; H = canvas.clientHeight; wide = W >= 900;
    const y = scrollY, tour = rect($('tour')), plus = rect($('plus')), pin1 = rect($('tour').firstElementChild), pin2 = rect($('plus').firstElementChild);
    const a = rect($('tour-stage')), b = rect($('plus-stage')), h = rect(heroStage), f = rect(formStage), k = rect(card);
    M = {
      hero: { x: h.x, y: h.y + y, h: Math.min(h.h, h.w * 2.1) },
      tour: { x: a.x, y: a.y - pin1.top, h: Math.min(a.h, a.w * 1.75) },
      plus: { x: b.x, y: b.y - pin2.top, h: Math.min(b.h, b.w * 1.75) },
      form: f.w ? { x: f.x, y: innerHeight * .53, h: Math.min(f.h, f.w * 1.75) } : null,
      card: { x: k.x, top: k.top + y, y: k.y + y },
      zone: [[copies[0], a, pin1], [copies[1], b, pin2]].map(([el, stage, pin]) => {
        const t = rect(el), side = getComputedStyle(el.parentNode).flexDirection === 'row' ? Math.sign(stage.x - t.x) : 0;
        return { side, edge: side ? t.x - t.w / 2 + (side > 0 ? t.w * .96 : 0) : t.top - pin.top };
      })
    };
    const s1 = (tour.h - pin1.h) / 5, s2 = (plus.h - pin2.h) / 4, end = root.scrollHeight - innerHeight;
    S = [0, ...[0, 1, 2, 3, 4].map((i) => tour.top + y + (i + .5) * s1), ...[0, 1, 2, 3].map((i) => plus.top + y + (i + .5) * s2)];
    S.push(Math.max(S[9] + s2, Math.min(end, wide ? k.y + y - innerHeight / 2 : k.top + y - innerHeight * .3)));
    if (canvas.width !== Math.round(W * quality) || canvas.height !== Math.round(H * quality)) size();
  }
  let quality = Math.min(2, devicePixelRatio || 1);
  const fw = () => Math.max(2, Math.round(W * .4)), fh = () => Math.max(2, Math.round(H * .4));
  function size() {
    dpr = quality; drawn = false;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fieldTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, fw(), fh(), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // Où se place le téléphone pour le plan i quand la page est défilée de y.
  function spot(i, y) {
    if (i === 0) return { x: M.hero.x, y: M.hero.y - y, h: M.hero.h };
    if (i <= 5) return M.tour;
    if (i <= 9) return M.plus;
    return M.form ? M.form : { x: W * .5, y: -M.plus.h * .75, h: M.plus.h * .9 };
  }
  function rotation(yaw, pitch, roll) {
    const [a, b, g] = [yaw, pitch, roll].map((v) => v * Math.PI / 180);
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    // roulis · tangage · lacet, en colonnes
    return [cg * ca - sg * sb * sa, sg * ca + cg * sb * sa, -cb * sa, -sg * cb, cg * cb, sb, cg * sa + sg * sb * ca, sg * sa - cg * sb * ca, cb * ca];
  }
  const apply = (m, x, y, z) => [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];

  let last = 0, clock = 0, frame = 0, slow = 0, asleep = true;
  function wake() { if (asleep) { asleep = false; last = 0; requestAnimationFrame(tick); } }

  function tick(now) {
    const dt = last ? Math.min(.05, (now - last) / 1000) : .016;
    if (last && !calm) {                              // appareil lent : on réduit la finesse
      slow = now - last > 26 ? slow + 1 : Math.max(0, slow - .5);
      if (slow > 40 && quality > 1) { quality = Math.max(1, quality - .5); slow = 0; size(); }
    }
    last = now;
    if (!calm) clock += dt;
    if (ready && !asking()) enter = calm ? 1 : Math.min(1, enter + dt / 1.5);
    top = scrollY;
    smooth = calm ? top : top + (smooth - top) * Math.exp(-dt * 10);
    if (Math.abs(smooth - top) < .2) smooth = top;
    px += (mx - px) * (1 - Math.exp(-dt * 5)); py += (my - py) * (1 - Math.exp(-dt * 5));
    if (ready) draw();
    frame++;
    if (calm && smooth === top) { asleep = true; return; }
    requestAnimationFrame(tick);
  }

  function draw() {
    let i = 0;
    while (i < 9 && smooth >= S[i + 1]) i++;
    const u = span(smooth, S[i], S[i + 1]), g = i + u, k = ease(span(u, .18, .82)), A = SHOTS[i], B = SHOTS[i + 1];
    const v = A.map((a, n) => mix(a, B[n], k)), p = spot(i, smooth), q = spot(i + 1, smooth);
    const bob = calm ? 0 : 1, still = wide ? 1 : .82;
    let yaw = i === 5 ? v[0] : (v[0] > 180 ? 360 + (v[0] - 360) * still : v[0] * still);
    if (turn >= 0) { const s = clamp((clock - turn) / 1.8); yaw += 360 * (1 - Math.pow(1 - s, 4)); if (s >= 1) turn = -1; }
    yaw += bob * (2.6 * Math.sin(clock * .62) + px * 9);
    const pitch = v[1] + bob * (1.8 * Math.sin(clock * .47 + 1) + py * 6), roll = v[2] + bob * .8 * Math.sin(clock * .39 + 2);
    const ph = mix(p.h, q.h, k), s = ph / 880, late0 = Math.pow(1 - enter, 4);   // l'arrivée : il monte en tournant
    const X = mix(p.x, q.x, k), Y = mix(p.y, q.y, k) + bob * 5 * Math.sin(clock * .8) + late0 * ph * far;
    yaw -= late0 * 70;

    texts(g);
    screen(g);

    // ---- le champ de couleur, en petite taille
    const m = i === 9 ? k : 0, fx = mix(X, M.card.x, wide ? m * .4 : m);
    const fy = mix(Y - (far > 1 ? late0 * ph * far : 0) - (i === 0 ? (1 - k) * ph * .2 : 0), wide ? Y : M.card.top + 30 - smooth, m);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    if (calm || frame % 2 === 0 || !drawn) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, fw(), fh());
      gl.useProgram(field.p); gl.bindVertexArray(full.vao);
      gl.uniform2f(field.u.uRes, W, H); gl.uniform2f(field.u.uC, fx, H - fy);
      gl.uniform1f(field.u.uU, mix(ph * .54, wide ? H * .56 : W * .56, m)); gl.uniform1f(field.u.uT, clock);
      const zone = M.zone[g < 5.5 ? 0 : 1];
      gl.uniform1f(field.u.uEdge, zone.edge); gl.uniform1f(field.u.uSide, zone.side);
      gl.uniform1f(field.u.uFade, ease(span(g, .5, .9)) * ease(Math.abs(g - 5.5) / .4) * (1 - ease(span(g, 9.3, 9.7))));
      gl.uniform1fv(field.u.uW, v.slice(3));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); drawn = true;
    }

    // ---- papier, grain, ombre
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(paper.p); gl.bindVertexArray(full.vao);
    gl.uniform1i(paper.u.uField, 0); gl.uniform2f(paper.u.uRes, W, H); gl.uniform1f(paper.u.uDpr, dpr);
    gl.uniform4f(paper.u.uPh, X, H - Y - ph * .07, s * (204 * Math.abs(Math.cos(yaw * Math.PI / 180)) + 30), s * 431);
    gl.uniform1f(paper.u.uRoll, roll * Math.PI / 180); gl.uniform1f(paper.u.uShade, asking() ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- le téléphone
    if (asking() || Y < -ph || Y > H + ph) return;
    const D = Math.max(1300, H * 1.8), n = D * .3, f = D * 2, z0 = (f + n) / (f - n);
    const R = rotation(yaw, pitch, roll), T = [X - W / 2, H / 2 - Y, 0], U = solid.u;
    gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(solid.p);
    gl.uniformMatrix4fv(U.uProj, false, [2 * D / W, 0, 0, 0, 0, 2 * D / H, 0, 0, 0, 0, -z0, -1, 0, 0, z0 * D - 2 * f * n / (f - n), D]);
    gl.uniform3f(U.uEye, 0, 0, D); gl.uniform1i(U.uScreen, 1); gl.uniform1i(U.uApps, 2); gl.uniform1f(U.uA, 1);
    const part = (mat, shape, x, y, z, rot = R, scale = 1) => {
      const o = apply(R, x, y, z);
      gl.uniform1i(U.uMat, mat); gl.uniformMatrix3fv(U.uR, false, rot);
      gl.uniform3f(U.uT, T[0] + s * o[0], T[1] + s * o[1], T[2] + s * o[2]); gl.uniform1f(U.uS, s * scale);
      gl.bindVertexArray(shape.vao); gl.drawArrays(gl.TRIANGLES, 0, shape.count);
    };
    const at = Math.round(g), up = ease(span(g, at - .30, at - .06)) * (1 - ease(span(g, at + .16, at + .36))), late = at === 1 ? ease(span(g, 1.17, 1.27)) * (1 - ease(span(g, 1.33, 1.42))) : up;
    const dark = at === 2 || at === 3 || at === 4 || at === 6, holes = new Float32Array(16), radii = new Float32Array(4);
    (LIFT[at] || []).forEach((r, n) => { holes.set([r[0] + r[2] / 2 - 195, 422 - r[1] - r[3] / 2, r[2], r[3]], n * 4); radii[n] = r[4]; });
    gl.uniform1i(U.uWall, 3); gl.uniform1f(U.uDark, dark ? 1 : 0); gl.uniform1f(U.uHole, LIFT[at] ? clamp(late * 3) : 0);
    gl.uniform4fv(U.uHoles, holes); gl.uniform1fv(U.uHoleR, radii);
    part(0, body, 0, 0, 0);
    for (const [shape, x, y] of keys) part(5, shape, x, y, 0);
    if (R[8] < .3) {                                  // le dos, visible pendant le tour complet
      part(6, plate, 116, 343, -TH - 3);
      for (const [x, y] of [[88, 370], [88, 316], [142, 343]]) part(2, lens, x, y, -TH - 11);
    }

    // ---- les applis de musique sortent, flottent, puis se font bloquer
    if (g > .28 && g < 1.3) {
      for (let a = 0; a < 6; a++) {
        const out = back(span(g, .30 + .035 * a, .60 + .035 * a)), t = span(g, .84 + .035 * a, 1.03 + .035 * a);
        if (out <= 0 || t >= 1) continue;
        const fly = t * t * (3 - 2 * t), arc = Math.sin(Math.PI * fly), [x0, y, z] = SPOTS[a], x = x0 * (wide ? 1 : .87), w = bob * 9 * Math.sin(clock * 1.5 + a * 1.9);
        const spin = rotation(yaw * .6 + 14 * Math.sin(clock * .7 + a) * bob + 160 * (1 - out), pitch + 8 * Math.sin(clock * .9 + a * 2) * bob, roll - 12 * arc);
        gl.uniform1f(U.uIcon, a);
        part(1, tile, mix(x * out, -93, fly), mix(-(y + w) * out, 289, fly) + 60 * arc, mix(mix(-60, z, out), TH + 6, fly) + 80 * arc, spin, mix(1, .28, fly) * clamp(out * 1.4));
      }
    }

    // ---- les cartes de l'app se décollent
    if (LIFT[at] && late > .01 && R[8] > .2) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      const cards = LIFT[at].slice().sort((a, b) => a[5] - b[5]);
      const sheetAt = (mat, r, z, grow, alpha) => {
        gl.uniform4f(U.uRect, r[0] + r[2] / 2 - 195, 422 - r[1] - r[3] / 2, r[2] * grow + (mat === 4 ? 52 : 0), r[3] * grow + (mat === 4 ? 52 : 0));
        gl.uniform4f(U.uTex, r[0] / SW, r[1] / SH, r[2] / SW, r[3] / SH);
        gl.uniform1f(U.uRad, r[4] * grow); gl.uniform1f(U.uZ, z); gl.uniform1f(U.uA, alpha);
        part(mat, flat, 0, 0, 0);
      };
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -2);
      for (const r of cards) sheetAt(4, r, TH + .4, 1, (dark ? .5 : .26) * late);
      for (const r of cards) sheetAt(3, r, TH + .6 + r[5] * late, 1 + .05 * late, clamp(late * 5));
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true); gl.disable(gl.BLEND);
    }
  }

  // ------------------------------------------------------------------ les textes suivent la scène
  const state = new Map();
  function set(el, name, value) {
    const seen = state.get(el) || {};
    if (seen[name] === value) return;
    seen[name] = value; state.set(el, seen); el.style.setProperty(name, value);
  }
  function texts(g) {
    steps.forEach((li, n) => {
      const d = n + 1 - g, o = n === 0 && d > 0 ? 1 : n === 4 && d < 0 ? 1 : 1 - ease(span(Math.abs(d), .30, .47));
      set(li, 'opacity', o.toFixed(3)); set(li, 'transform', `translateY(${(calm ? 0 : clamp(d, -.5, .5) * (1 - o) * 90).toFixed(1)}px)`);
    });
    set(copies[0], 'opacity', (1 - ease(span(g, 5.2, 5.38))).toFixed(3));
    set(copies[1], 'opacity', (ease(span(g, 5.6, 5.8)) * (wide ? 1 : 1 - ease(span(g, 9.14, 9.34)))).toFixed(3));
    words.forEach((w, n) => w.classList.toggle('on', n === 0 || g >= 5.55 + n));
    root.classList.toggle('at-form', g > 9.6);
  }

  // ------------------------------------------------------------------ événements
  root.classList.add('live');
  measure();
  let wait;
  addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { measure(); wake(); }, 80); });
  addEventListener('load', measure);
  addEventListener('scroll', wake, { passive: true });
  if (matchMedia('(hover: hover)').matches && !calm) addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; }, { passive: true });
  addEventListener('sukoon:inscrit', () => { turn = calm ? -1 : clock; setTimeout(() => { measure(); wake(); }, 30); });
  let spoken = root.lang;
  addEventListener('sukoon:langue', () => {
    if (spoken !== root.lang) { spoken = root.lang; Promise.all(TRANSLATED.map(load)).then(wake); }
    measure(); wake();
  });
  canvas.addEventListener('webglcontextlost', () => { ready = false; root.classList.remove('live', 'ready'); });
  wake();
})();
