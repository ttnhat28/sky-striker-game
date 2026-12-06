/* Sky Striker — Core Game Logic, Physics & Canvas Renderer */
(function(){
'use strict';

const I18n = window.SkyStriker.I18n;
const Audio = window.SkyStriker.Audio;
const PortalSDK = window.SkyStriker.PortalSDK;
const sfx = Audio.sfx;

/* ---------- core constants (physics untouched) ---------- */
let W = 400; /* logical width adapts to the window (320..1140); logical height is fixed */
const H = 640, GROUND = H - 64, PW = 66, SPIN = 0.75, PPM = 7, MPT = 7, GIFT_EVERY = 5, DASH_MAX = 7, DASH_INV = 3;
const $ = id => document.getElementById(id);
const app = $('app'), wrap = $('wrap'), cvs = $('game'), ctx = cvs.getContext('2d');
const reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const FONT_D = "Impact, 'Arial Narrow Bold', 'Franklin Gothic Heavy', sans-serif";
const FONT_U = "'Segoe UI', system-ui, -apple-system, sans-serif";

/* ---------- storage ---------- */
const store = {
  get(k, d){ try{ const v = localStorage.getItem('skystriker:' + k); return v === null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem('skystriker:' + k, JSON.stringify(v)); }catch(e){} }
};

/* ---------- small utils ---------- */
const pick = a => a[(Math.random() * a.length) | 0];
function shuffle(a){ a = a.slice(); for(let i = a.length - 1; i > 0; i--){ const j = (Math.random() * (i + 1)) | 0; const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function hex2rgb(h){ h = h.replace('#', ''); if(h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgb2hex(r, g, b){ return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join(''); }
function shade(h, k){ const [r, g, b] = hex2rgb(h); return k < 0 ? rgb2hex(r * (1 + k), g * (1 + k), b * (1 + k)) : rgb2hex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k); }
function mix(a, b, k){ const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k); }
function cdist(a, b){ const A = hex2rgb(a), B = hex2rgb(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); }
function lum(h){ const [r, g, b] = hex2rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
function pickFar(cands, avoid){ let best = cands[0], bd = -1; for(const c of cands){ const d = Math.min(...avoid.map(a => cdist(a, c))); if(d > bd){ bd = d; best = c; } } return best; }

/* ---------- sizing (PC, Mobile Portrait, Phone & iPad Landscape) ---------- */
let scale = 1, dpr = 1, booted = false;
let viewW = window.innerWidth || 800, viewH = window.innerHeight || 640;
let isCompactView = false, isLandscapePhone = false;

/* ================= LIGHTWEIGHT WEBGL FRAGMENT SHADER WARP OVERLAY (60 FPS) ================= */
const WebGLWarp = (() => {
  let el = null, gl = null, prog = null, tex = null, vbo = null;
  let uTex = null, uTime = null, uProg = null, uHole = null, uAspect = null, uMode = null;
  let inited = false, ok = false, visible = false;

  const VS = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      // Top-left origin UV matching Canvas 2D (0,0)=top-left, (1,1)=bottom-right (ZERO Y-flip!)
      vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    uniform sampler2D uTex;
    uniform float uTime;
    uniform float uProgress;
    uniform vec2 uHolePos;
    uniform float uAspect;
    uniform float uMode; // 0.0 = Blackhole Spacetime Collapse, 1.0 = Whitehole Refractive Burst
    varying vec2 vUv;

    void main() {
      vec2 delta = vUv - uHolePos;
      vec2 dAsp = vec2(delta.x * uAspect, delta.y);
      float dist = length(dAsp);
      vec2 dir = dist > 0.0001 ? (dAsp / dist) : vec2(1.0, 0.0);

      if (uMode < 0.5) {
        // ===== MODE 0: TRUE BLACK HOLE SPACETIME COLLAPSE (~0.85s) =====
        float p = clamp(uProgress, 0.0, 1.0);
        float c = clamp(p / 0.88, 0.0, 1.0); // 0..0.75s collapse, 0.75..0.85s flash
        float eventR = 0.042 + pow(c, 2.55) * 1.48;
        float infl = 0.34 + pow(c, 1.35) * 1.95;

        // Differential Swirl: outer edges stay anchored while core coils deeply into the singularity!
        float falloff = mix(4.6, 0.64, pow(c, 1.15));
        float angle = (1.55 + c * 9.8) * exp(-dist * falloff);
        float cs = cos(angle), sn = sin(angle);
        vec2 rotDir = vec2(dir.x * cs - dir.y * sn, dir.x * sn + dir.y * cs);

        // Non-linear Radial Pinch & Gravitational Lensing stretch toward the hole center
        float gField = exp(-dist / max(0.08, infl * 0.52));
        float pinch = (0.15 + c * 0.98) * pow(gField, 1.12);
        float sampleDist = dist + pinch * (0.28 + dist * 0.88);
        vec2 warpedUv = uHolePos + vec2(rotDir.x / uAspect, rotDir.y) * sampleDist;

        // Chromatic Aberration (RGB dispersion proportional to local curvature)
        float ab = (0.004 + 0.025 * c) * gField;
        vec2 abVec = vec2(rotDir.x / uAspect, rotDir.y) * ab;
        float rCh = texture2D(uTex, clamp(warpedUv + abVec, 0.001, 0.999)).r;
        float gCh = texture2D(uTex, clamp(warpedUv, 0.001, 0.999)).g;
        float bCh = texture2D(uTex, clamp(warpedUv - abVec, 0.001, 0.999)).b;
        vec3 col = vec3(rCh, gCh, bCh);

        // Absolute-Black Event Horizon swallowing the warped stadium
        float horizonMask = smoothstep(eventR - 0.012, eventR + 0.018, dist);
        col *= horizonMask;

        // Blazing Violet-Gold-White Photon Ring hugging the expanding Event Horizon
        float ringW = 0.016 + c * 0.022;
        float ring = exp(-pow((dist - eventR) / ringW, 2.0));
        float angRaw = atan(dAsp.y, dAsp.x);
        float shimmer = 0.82 + 0.18 * sin(angRaw * 5.0 - uTime * 15.0);
        vec3 pCol = mix(vec3(0.66, 0.22, 1.0), vec3(1.0, 0.88, 0.45), smoothstep(0.28, 0.92, ring));
        pCol = mix(pCol, vec3(1.0, 0.99, 0.94), smoothstep(0.75, 1.0, ring));
        float ringFade = 1.0 - smoothstep(1.22, 1.54, eventR);
        col += pCol * ring * shimmer * (1.28 + c * 0.65) * ringFade;

        // Soft electric-cyan lensing outer fringe
        float outerRing = exp(-pow((dist - (eventR + 0.055)) / (0.04 + c * 0.03), 2.0));
        col += vec3(0.22, 0.88, 1.0) * outerRing * 0.34 * ringFade;

        // Tightening dark cosmic vignette as collapse finishes
        float vig = smoothstep(1.45 - c * 0.72, 0.15, dist);
        col *= mix(1.0, 0.22 + 0.78 * vig, c * 0.85);

        // Final 0.10s purple-white singularity flash before opening Cosmic Dimension
        float fl = smoothstep(0.82, 0.94, p) * (1.0 - smoothstep(0.95, 1.0, p) * 0.35);
        col = mix(col, vec3(0.95, 0.84, 1.0), fl * 0.92);

        gl_FragColor = vec4(col, 1.0);
      } else {
        // ===== MODE 1: WHITE HOLE REFRACTIVE SHOCKWAVE BURST (~0.65s) =====
        float p = clamp(uProgress, 0.0, 1.0);
        float easeP = 1.0 - pow(1.0 - p, 2.2);
        float waveR = 0.025 + easeP * 1.48;
        float band = mix(0.115, 0.055, p);
        float dWave = dist - waveR;
        float env = exp(-(dWave * dWave) / (band * band));
        float ripple = sin(clamp(dWave / band, -1.5, 1.5) * 2.15) * env;
        float fade = 1.0 - p * p;

        // Convex bulging spacetime shockwave bending the live stadium behind the wave front
        vec2 disp = vec2(dir.x / uAspect, dir.y) * (-ripple * 0.072 * fade);
        float ab = 0.010 * env * fade;
        vec2 abVec = vec2(dir.x / uAspect, dir.y) * ab;
        float rCh = texture2D(uTex, clamp(vUv + disp + abVec, 0.001, 0.999)).r;
        float gCh = texture2D(uTex, clamp(vUv + disp, 0.001, 0.999)).g;
        float bCh = texture2D(uTex, clamp(vUv + disp - abVec, 0.001, 0.999)).b;
        vec3 col = vec3(rCh, gCh, bCh);

        // Luminous white-turquoise wave crest
        vec3 crestCol = mix(vec3(0.28, 0.96, 0.89), vec3(1.0, 0.98, 0.90), env * env);
        col += crestCol * env * 0.62 * fade;

        // Brief blinding White Hole core flare fading smoothly as the hole shrinks away
        float coreFade = max(0.0, 1.0 - p * 2.35);
        float coreGlow = exp(-(dist * dist) / max(0.002, 0.026 * coreFade + 0.002)) * coreFade;
        col += vec3(0.92, 1.0, 0.98) * coreGlow * 0.68;

        gl_FragColor = vec4(col, 1.0);
      }
    }
  `;

  function compile(type, src){
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if(!gl.getShaderParameter(sh, gl.COMPILE_STATUS)){
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function init(){
    if(inited) return ok;
    inited = true;
    el = $('warpCanvas');
    if(!el) return false;
    try {
      const opts = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
      gl = el.getContext('webgl', opts) || el.getContext('experimental-webgl', opts);
      if(!gl) return false;
      const vs = compile(gl.VERTEX_SHADER, VS);
      const fs = compile(gl.FRAGMENT_SHADER, FS);
      if(!vs || !fs) return false;
      prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if(!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;

      vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      uTex = gl.getUniformLocation(prog, 'uTex');
      uTime = gl.getUniformLocation(prog, 'uTime');
      uProg = gl.getUniformLocation(prog, 'uProgress');
      uHole = gl.getUniformLocation(prog, 'uHolePos');
      uAspect = gl.getUniformLocation(prog, 'uAspect');
      uMode = gl.getUniformLocation(prog, 'uMode');

      el.addEventListener('webglcontextlost', e => { e.preventDefault(); ok = false; hide(); });
      ok = true;
      syncSize();
    } catch(_e){
      ok = false;
    }
    return ok;
  }

  function syncSize(){
    try {
      if(!el) el = $('warpCanvas');
      if(!el) return;
      const capDpr = Math.min(Math.max(1, scale * dpr), 1.75);
      const nw = Math.max(64, Math.round(W * capDpr));
      const nh = Math.max(64, Math.round(H * capDpr));
      if(el.width !== nw || el.height !== nh){
        el.width = nw;
        el.height = nh;
      }
      if(gl && ok) gl.viewport(0, 0, el.width, el.height);
    } catch(_e){}
  }

  function hide(){
    try {
      if(!el) el = $('warpCanvas');
      if(el && visible){
        el.style.display = 'none';
        visible = false;
      }
    } catch(_e){}
  }

  function render(srcCanvas, mode, progress, holeXNorm, holeYNorm, timeSec){
    try {
      if(!inited) init();
      if(!ok || !gl || !el) return false;
      syncSize();
      if(!visible){
        el.style.display = 'block';
        visible = true;
      }
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
      gl.uniform1i(uTex, 0);
      gl.uniform1f(uTime, timeSec || 0);
      gl.uniform1f(uProg, clamp(progress, 0, 1));
      gl.uniform2f(uHole, clamp(holeXNorm, 0.02, 0.98), clamp(holeYNorm, 0.02, 0.98));
      gl.uniform1f(uAspect, Math.max(0.25, W / Math.max(1, H)));
      gl.uniform1f(uMode, mode ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return true;
    } catch(_e){
      ok = false;
      hide();
      return false;
    }
  }

  return {
    isAvailable(){ try { if(!inited) init(); return ok; } catch(_e){ return false; } },
    syncSize,
    render,
    hide
  };
})();

function resize(){
  const vv = window.visualViewport;
  const aw = Math.max(240, Math.round((vv && vv.width) || app.clientWidth || window.innerWidth || 400));
  const ah = Math.max(240, Math.round((vv && vv.height) || app.clientHeight || window.innerHeight || 640));
  viewW = aw; viewH = ah;
  isCompactView = aw < 640 || ah < 500;
  isLandscapePhone = ah < 500 && aw > ah;
  /* fill the window: wide/landscape screens see more of the pitch, tall phones keep the 400-ish column */
  W = clamp(Math.round(H * aw / ah), 320, 1140);
  scale = Math.min(aw / W, ah / H); if(!isFinite(scale) || scale <= 0) scale = 1;
  const uiScale = isLandscapePhone ? Math.max(scale, 0.72) : Math.max(scale, 0.62);
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  wrap.style.width = Math.round(W * scale) + 'px'; wrap.style.height = Math.round(H * scale) + 'px';
  wrap.style.setProperty('--u', uiScale + 'px');
  wrap.classList.toggle('compact-ui', isCompactView);
  wrap.classList.toggle('landscape-compact', isLandscapePhone);
  wrap.classList.toggle('is-landscape', aw > ah);
  cvs.width = Math.round(W * scale * dpr); cvs.height = Math.round(H * scale * dpr);
  try { if(WebGLWarp && WebGLWarp.syncSize) WebGLWarp.syncSize(); } catch(_e){}
  if(booted) relayout();
}
function relayout(){
  P.x = clamp(Math.round(W * 0.27), 112, 230);
  if(scene) weather = makeWeather(scene.fx);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => {
  resize();
  setTimeout(resize, 120);
  setTimeout(resize, 340);
});
if(window.visualViewport){
  window.visualViewport.addEventListener('resize', resize);
}
resize();

/* ================= FICTIONAL TEAMS, KITS, TOURNAMENTS ================= */
const T = (code, name, shirt, o) => Object.assign({ code, name, shirt, alt: '#ffffff', pat: null, num: '#ffffff', shorts: '#ffffff', socks: shirt, sleeve: null }, o || {});
const TEAMS = {
  // Player clubs & national squad
  SOL: T('SOL', 'Solaris FC', '#00843d', { pat: 'hoops', alt: '#ffffff', num: '#111111', shorts: '#111111', socks: '#111111' }),
  RED: T('RED', 'Redwood Utd', '#da291c', { num: '#ffffff', shorts: '#ffffff', socks: '#111111' }),
  ROY: T('ROY', 'Royal Crown', '#f5f5f0', { num: '#c9a23a', shorts: '#f5f5f0', socks: '#f5f5f0' }),
  ZEB: T('ZEB', 'Zebra Calcio', '#111111', { pat: 'vstripes', alt: '#f4f4f4', num: '#f6c33b', shorts: '#f4f4f4', socks: '#f4f4f4' }),
  SUN: T('SUN', 'Sunburst FC', '#f9d10f', { num: '#1b3b8c', shorts: '#1b3b8c', socks: '#f9d10f' }),
  STR: T('STR', 'Strikeria', '#c8102e', { num: '#f2c14e', shorts: '#1f7a3a', socks: '#c8102e' }),

  // Fictional opponents
  EAG: T('EAG', 'Eagle City', '#e30613', { shorts: '#ffffff', socks: '#e30613' }),
  DRG: T('DRG', 'Dragon Bay', '#0047ab', { pat: 'vstripes', alt: '#ffffff', shorts: '#0047ab', socks: '#0047ab' }),
  CRN: T('CRN', 'Crimson Fort', '#d0021b', { sleeve: '#ffffff', shorts: '#ffffff' }),
  WHT: T('WHT', 'Whitehaven', '#f4f4f4', { num: '#111111', shorts: '#111111', socks: '#f4f4f4' }),
  CHK: T('CHK', 'Checkers FC', '#111111', { pat: 'checker', alt: '#f4f4f4', shorts: '#111111', socks: '#111111' }),
  GVL: T('GVL', 'Gale Valley', '#d0021b', { pat: 'band', alt: '#1a2a6c', shorts: '#1a2a6c' }),

  BLU: T('BLU', 'Blue Crescent', '#1b4fd8', { shorts: '#ffffff', socks: '#1b4fd8' }),
  TGR: T('TGR', 'Tiger Dunes', '#f6d21a', { pat: 'vstripes', alt: '#111111', num: '#111111', shorts: '#111111', socks: '#111111' }),
  OAS: T('OAS', 'Oasis Green', '#0f8a3c', { shorts: '#ffffff', socks: '#0f8a3c' }),
  MIR: T('MIR', 'Mirage SC', '#f4f4f4', { sleeve: '#111111', num: '#111111', shorts: '#111111', socks: '#f4f4f4' }),
  SND: T('SND', 'Sandstorm FC', '#0a7a3b', { pat: 'band', alt: '#d0021b', shorts: '#0a7a3b' }),
  GLD: T('GLD', 'Goldspire', '#c8102e', { pat: 'band', alt: '#f6c33b', shorts: '#c8102e' }),

  FLM: T('FLM', 'Flamenca', '#c60b1e', { num: '#f6c33b', shorts: '#1a2a6c', socks: '#1a2a6c' }),
  AZR: T('AZR', 'Azuria', '#1e3a8a', { shorts: '#ffffff', socks: '#c8102e' }),
  IRN: T('IRN', 'Ironland', '#f4f4f4', { num: '#111111', shorts: '#111111', socks: '#f4f4f4' }),
  ORN: T('ORN', 'Oranjia', '#f36c21', { num: '#111111', shorts: '#f36c21', socks: '#f36c21' }),
  CRZ: T('CRZ', 'Crozaria', '#e2001a', { pat: 'checker', alt: '#ffffff', num: '#1a2a6c', shorts: '#ffffff', socks: '#1a2a6c' }),
  VLT: T('VLT', 'Valtoria', '#1f6fd1', { shorts: '#ffffff', socks: '#1f6fd1' }),
  BRV: T('BRV', 'Bravaria', '#d1001c', { num: '#f6c33b', shorts: '#d1001c', socks: '#d1001c' }),
  ALB: T('ALB', 'Albionia', '#f4f4f4', { num: '#1a2a6c', shorts: '#1a2a6c', socks: '#f4f4f4' }),

  NER: T('NER', 'Nero Blue', '#0c2fa0', { pat: 'vstripes', alt: '#111111', shorts: '#111111', socks: '#111111' }),
  ROS: T('ROS', 'Rosso Club', '#d0021b', { pat: 'vstripes', alt: '#111111', shorts: '#ffffff', socks: '#111111' }),
  SKY: T('SKY', 'Sky Coast', '#2b9ae6', { shorts: '#ffffff', socks: '#2b9ae6' }),
  WOL: T('WOL', 'Wolf Citadel', '#8e1f2f', { num: '#f6c33b', shorts: '#8e1f2f', socks: '#111111' }),
  EGC: T('EGC', 'Eagle Crest', '#87c5f0', { num: '#111111', shorts: '#ffffff', socks: '#87c5f0' }),
  ALP: T('ALP', 'Alpine Stars', '#1a4fb5', { pat: 'vstripes', alt: '#111111', shorts: '#111111', socks: '#111111' }),

  AMS: T('AMS', 'Amstel Red', '#f4f4f4', { pat: 'band', alt: '#d2122e', num: '#111111', shorts: '#f4f4f4', socks: '#f4f4f4' }),
  SVL: T('SVL', 'Solis Town', '#f4f4f4', { num: '#d0021b', shorts: '#f4f4f4', socks: '#f4f4f4' }),
  YLW: T('YLW', 'Yellow Sub', '#ffe11a', { num: '#1a2a6c', shorts: '#ffe11a', socks: '#ffe11a' }),
  PHX: T('PHX', 'Phoenix 04', '#111111', { sleeve: '#e32221', shorts: '#111111', socks: '#e32221' }),
  LYN: T('LYN', 'Lyonis', '#f4f4f4', { pat: 'band', alt: '#1a2a6c', num: '#d0021b', shorts: '#f4f4f4' }),
  SPR: T('SPR', 'Spire FC', '#f4f4f4', { num: '#132257', shorts: '#132257', socks: '#f4f4f4' }),

  MRN: T('MRN', 'Meridian Red', '#c8102e', { shorts: '#c8102e', socks: '#c8102e' }),
  CTY: T('CTY', 'Skyline City', '#6cabdd', { shorts: '#ffffff', socks: '#6cabdd' }),
  CNN: T('CNN', 'Cannon FC', '#ef0107', { sleeve: '#ffffff', shorts: '#ffffff', socks: '#ffffff' }),
  BRG: T('BRG', 'Bridge Blue', '#034694', { shorts: '#034694', socks: '#ffffff' }),
  MGP: T('MGP', 'Magpie Utd', '#111111', { pat: 'vstripes', alt: '#f4f4f4', shorts: '#111111', socks: '#111111' }),
  CLV: T('CLV', 'Claret Villa', '#670e36', { sleeve: '#95bfe5', shorts: '#ffffff', socks: '#95bfe5' }),

  CAT: T('CAT', 'Catalis FC', '#a50044', { pat: 'vstripes', alt: '#004d98', num: '#f6c33b', shorts: '#004d98', socks: '#004d98' }),
  MTR: T('MTR', 'Metro Strikers', '#cb3524', { pat: 'vstripes', alt: '#ffffff', shorts: '#1c2c5b', socks: '#cb3524' }),
  BAT: T('BAT', 'Bat City', '#f4f4f4', { num: '#111111', shorts: '#111111', socks: '#111111' }),
  BSQ: T('BSQ', 'Iron Lions', '#ee2523', { pat: 'vstripes', alt: '#ffffff', shorts: '#111111', socks: '#111111' }),
  BYR: T('BYR', 'Bay Royal', '#0067b1', { pat: 'vstripes', alt: '#ffffff', shorts: '#ffffff', socks: '#0067b1' }),

  KNG: T('KNG', 'Kingstar FC', '#dc052d', { shorts: '#dc052d', socks: '#dc052d' }),
  ETO: T('ETO', 'Etoile Metro', '#0a1f44', { pat: 'band', alt: '#da291c', shorts: '#0a1f44', socks: '#0a1f44' }),
  HNY: T('HNY', 'Honeybee FC', '#fde100', { num: '#111111', shorts: '#111111', socks: '#fde100' }),
  SLT: T('SLT', 'Solterra', '#75aadb', { pat: 'vstripes', alt: '#ffffff', num: '#111111', shorts: '#111111', socks: '#ffffff' }),
  VRS: T('VRS', 'Verdesia', '#ffdf00', { num: '#1d4fbf', shorts: '#1d4fbf', socks: '#ffffff' }),
  CLN: T('CLN', 'Celestia', '#5eb6e4', { num: '#111111', shorts: '#111111', socks: '#111111' })
};

/* 7 Progressive Championship Tiers from Prime Division up to Eternal World Cup */
const TOURS = [
  { id: 'PRM', name: 'Prime Division', short: 'Prime Division', tier: 0, fmt: 'league', teams: ['SOL'], opps: ['EAG', 'DRG', 'CRN', 'WHT', 'CHK', 'GVL', 'BLU', 'TGR'], skies: ['day', 'sunset', 'night', 'overcast'] },
  { id: 'RYL', name: 'Royal Premier', short: 'Royal Premier', tier: 1, fmt: 'league', teams: ['ROY'], opps: ['MRN', 'CTY', 'CNN', 'BRG', 'MGP', 'CLV', 'NER', 'ROS'], skies: ['overcast', 'rain', 'night', 'day', 'dusk'] },
  { id: 'CON', name: 'Continental Elite', short: 'Continental Elite', tier: 2, fmt: 'cup', teams: ['RED', 'SOL'], opps: ['CAT', 'MTR', 'AMS', 'SVL', 'PHX', 'LYN', 'BYR', 'KNG'], skies: ['night', 'sunset', 'dusk', 'rain'] },
  { id: 'NAT', name: 'Nations Cup', short: 'Nations Cup', tier: 3, fmt: 'cup', teams: ['STR'], opps: ['FLM', 'AZR', 'IRN', 'ORN', 'CRZ', 'VLT', 'BRV', 'ALB'], skies: ['night', 'day', 'dusk', 'rain'] },
  { id: 'CHC', name: 'Champions Crown', short: 'Champions Crown', tier: 4, fmt: 'cup', teams: ['ROY', 'RED', 'ZEB'], opps: ['CAT', 'KNG', 'ETO', 'MRN', 'CTY', 'NER', 'HNY', 'MTR', 'ROS'], skies: ['night', 'night', 'night', 'rain', 'snow'] },
  { id: 'WMT', name: 'World Masters', short: 'World Masters', tier: 5, fmt: 'cup', teams: ['ROY', 'RED'], opps: ['KNG', 'ETO', 'CAT', 'BYR', 'CTY', 'MRN', 'BSQ', 'HNY'], skies: ['night', 'sunset', 'haze', 'snow'] },
  { id: 'WTR', name: 'Eternal World Cup', short: 'Eternal World Cup', tier: 6, fmt: 'cup', teams: ['STR'], opps: ['SLT', 'VRS', 'AZR', 'IRN', 'ALB', 'FLM', 'ORN', 'CLN', 'CRZ'], skies: ['night', 'day', 'sunset', 'haze'] }
];
const tourName = def => def ? I18n.t('tour_' + def.id + '_name') : '';

const roundName = (def, mi) => def.fmt === 'cup' ? (I18n.list('roundsCup')[mi] || I18n.t('roundLeague', { n: mi + 1 })) : (mi < MPT - 1 ? I18n.t('roundLeague', { n: mi + 1 }) : I18n.t('roundDecider'));

const SKIES = {
  day: { sky: ['#3d8fd1', '#bfe6f5'], sun: 'day', fx: 'clouds' },
  sunset: { sky: ['#e9773f', '#ffd79b'], sun: 'sunset', fx: 'clouds' },
  dusk: { sky: ['#3f2463', '#d4607b'], sun: 'dusk', fx: null },
  night: { sky: ['#050c24', '#1b3263'], sun: 'night', fx: 'stars', night: true },
  overcast: { sky: ['#56636f', '#aeb9c2'], sun: 'overcast', fx: null },
  rain: { sky: ['#46515c', '#97a3ad'], sun: 'overcast', fx: 'rain' },
  haze: { sky: ['#d9a24f', '#fff0c7'], sun: 'haze', fx: 'heat' },
  snow: { sky: ['#7d8ea3', '#d9e2ec'], sun: 'overcast', fx: 'snow' }
};
const PITCHES = [['#2e8a47', '#257a3c'], ['#36924c', '#2d8241'], ['#2a7f45', '#237039'], ['#3a9550', '#318546'], ['#2f8e52', '#287d47']];
const HAIRS = ['#20140e', '#4b3326', '#111111', '#8a5a34', '#c9a36a', '#3a2a1e'];
const SKINS = ['#e9b48c', '#d9a07a', '#a8714f', '#7a4b32', '#f1c7a3'];
const AWAY = ['#f4f4f4', '#14213d', '#f6c33b', '#2bd46b', '#7b2cbf', '#ff7a1a', '#00a8e8', '#e6194b', '#111111', '#ffbe0b'];
let lastOppShirt = '';

/* Opponents wear vivid club or change kits with strong contrast against player & pitch */
function fitKit(base, me){
  const k = Object.assign({}, base);
  const playerKit = getPlayerKit ? getPlayerKit(me) : me;
  const mc = [me.shirt, playerKit.shirt].concat(me.pat ? [me.alt] : []).concat(playerKit.pat ? [playerKit.alt] : []);
  const near = c => Math.min(...mc.map(m => cdist(m, c)));
  const repeatPrev = lastOppShirt && cdist(k.shirt, lastOppShirt) < 75;
  if(near(k.shirt) < 130 || (k.pat && me.pat && k.pat === me.pat) || repeatPrev){
    const avoid = mc.concat([me.shorts, '#2e8a47']).concat(lastOppShirt ? [lastOppShirt] : []);
    const c = pickFar(shuffle(AWAY), avoid);
    const pats = [null, null, 'vstripes', 'hoops', 'band'];
    const pat = pick(pats);
    const alt = pat ? (lum(c) > 0.58 ? '#14213d' : '#f8f9fa') : '#ffffff';
    const shortsCol = lum(c) > 0.62 ? pick(['#14213d', '#111111', shade(c, -0.55)]) : pick(['#ffffff', c, '#111111']);
    Object.assign(k, {
      shirt: c,
      alt,
      pat,
      sleeve: Math.random() < 0.35 ? alt : null,
      shorts: shortsCol,
      socks: Math.random() < 0.65 ? c : shortsCol,
      num: lum(c) > 0.6 ? '#111111' : '#ffffff',
      away: true
    });
  }
  lastOppShirt = k.shirt;
  return k;
}

function kitCss(k){
  if(k.pat === 'vstripes') return `repeating-linear-gradient(90deg,${k.shirt} 0 2px,${k.alt} 2px 4px)`;
  if(k.pat === 'hoops') return `repeating-linear-gradient(0deg,${k.shirt} 0 2px,${k.alt} 2px 4px)`;
  if(k.pat === 'sash') return `linear-gradient(135deg,${k.shirt} 36%,${k.alt} 36% 64%,${k.shirt} 64%)`;
  if(k.pat === 'band') return `linear-gradient(90deg,${k.shirt} 35%,${k.alt} 35% 65%,${k.shirt} 65%)`;
  if(k.pat === 'checker') return `conic-gradient(${k.shirt} 25%,${k.alt} 0 50%,${k.shirt} 0 75%,${k.alt} 0) 0 0/4px 4px`;
  return k.shirt;
}

/* ================= PIXEL SPRITES ================= */
const BASE = { H: '#20140e', S: '#e9b48c', W: '#ffffff', K: '#121212', M: '#6b2328', O: '#121212' };
const PIX_DIGITS = [
  ['111', '101', '101', '101', '111'],
  ['010', '110', '010', '010', '111'],
  ['111', '001', '111', '100', '111'],
  ['111', '001', '111', '001', '111'],
  ['101', '101', '111', '001', '001'],
  ['111', '100', '111', '001', '111'],
  ['111', '100', '111', '101', '111'],
  ['111', '001', '010', '010', '010'],
  ['111', '101', '111', '101', '111'],
  ['111', '101', '111', '001', '111']
];
const HEAD = [
  '.HHHHHH..',
  'HHHHHhhH.',
  'HHHHHHHHH',
  'HHHHHHHHH',
  'HHSSSSSSS',
  'HSSKKSKKS',
  'sSSWKSWKS',
  'sSSSSSSsS',
  '.SSSSMMS.',
  '..SSSSS..',
  '...sss...'
];
const TORSO = [
  '..RRYsYRR..',
  'RRRRRYRRRRR',
  'RRRRRRRRRRR',
  'RRRRRRRRRRR',
  'rRRRRRRRRRr',
  'rRRRRRRRRRr',
  '.rRRRRRRRr.',
  '.rRRRRRRRr.',
  '.rRRRRRRRr.',
  '.rrRRRRRrr.',
  '.GGGGGGGGG.',
  '.GGgGGGgGG.',
  '.GGG...GGG.'
];
const BACK_HEAD = ['.HHHHHH..', 'HHHHHHHHH', 'HHHHHhHHH', 'HHHHHHHHH', 'HHHHHHHHH', 'sHHHHHHHs', 'sHHHHHHHs', '.HHHHHHH.', '.SHHHHHS.', '..SSSSS..', '...sss...'];
const BACK_TORSO = ['..RRsssRR..', 'RRRRRRRRRRR', 'RRRRRRRRRRR', 'RRRRRRRRRRR', 'rRRRRRRRRRr', 'rRRRRRRRRRr', '.rRRRRRRRr.', '.rRRRRRRRr.', '.rRRRRRRRr.', '.rrRRRRRrr.', '.GGGGGGGGG.', '.GGgGGGgGG.', '.GGG...GGG.'];
const SAMURAI_HEAD = [
  '..HHHH...',
  '.HHHHhh..',
  'HHHHHHHHH',
  'EEEECEEEE',
  'HHSSSSSSS',
  'HSSKKSKKS',
  'sSSWKSWKS',
  'sSSSSSSsS',
  '.SSSSMMS.',
  '..SSSSS..',
  '...sss...'
];
const SAMURAI_BACK_HEAD = ['..HHHH...', '.HHHHhh..', 'HHHHHHHHH', 'EECEEEEEE', 'HEHHHHHHH', 'sEHHHHHHs', 'sHHHHHHHs', '.HHHHHHH.', '.SHHHHHS.', '..SSSSS..', '...sss...'];
const GOAT_HEAD = [
  'C.CCECC.C',
  'CCCCCCCCC',
  'HHHHHhhHH',
  'HHHHHHHHH',
  'HHSSSSSSS',
  'HSSKKSKKS',
  'sSSWKSWKS',
  'sSSSSSSsS',
  '.SSSSMMS.',
  '..SSSSS..',
  '...sss...'
];
const GOAT_BACK_HEAD = ['C.CCCCC.C', 'CCCCCCCCC', 'HHHHHhHHH', 'HHHHHHHHH', 'HHHHHHHHH', 'sHHHHHHHs', 'sHHHHHHHs', '.HHHHHHH.', '.SHHHHHS.', '..SSSSS..', '...sss...'];
const VIKING_HEAD = [
  'C.......C',
  'CE.EEE.EC',
  '.EEEEEEE.',
  'EECECECEE',
  'HHSSSSSSS',
  'HSSKKSKKS',
  'sSSWKSWKS',
  'sSSSSSSsS',
  '.HSSMMSSH',
  '..HHSHH..',
  '...sss...'
];
const VIKING_BACK_HEAD = ['C.......C', 'CE.EEE.EC', '.EEEEEEE.', 'EEEEEEEEE', 'EHHHHHHHE', 'sHHHHHHHs', 'sHHHHHHHs', '.HHHHHHH.', '.SHHHHHS.', '..SSSSS..', '...sss...'];
const PRINCE_HEAD = [
  '..EEEEE..',
  '.ECCCCCE.',
  'EEEEEEEEE',
  'ECCCCCCCE',
  'ESSSSSSSE',
  'ESSKKSKKS',
  'sSSWKSWKS',
  'sSSSSSSsS',
  '.SSSSMMS.',
  '..SSSSS..',
  '...sss...'
];
const PRINCE_BACK_HEAD = ['..EEEEE..', '.ECCCCCE.', 'EEEEEEEEE', 'ECCCCCCCE', 'EEEEEEEEE', 'EEEEEEEE.', '.EEEEEEE.', '.EEEEEEE.', '.SEEEEES.', '..SSSSS..', '...sss...'];
const KNIGHT_HEAD = [
  '...CCC...',
  '..EECEE..',
  '.EEEEEEE.',
  'EECECECEE',
  'ECCCCCCCE',
  'ESSKKSKKS',
  'sSSWKSWKS',
  'sEESSSEEs',
  '.EESMMSE.',
  '..EEEEE..',
  '...sss...'
];
const KNIGHT_BACK_HEAD = ['...CCC...', '..EECEE..', '.EEEEEEE.', 'EEEEEEEEE', 'EEEEEEEEE', 'sEEEEEEEs', 'sEEEEEEEs', '.EEEEEEE.', '.SEEEEES.', '..SSSSS..', '...sss...'];
const HEADBAND_HEAD = [
  '..HHHHH..',
  '.HHHHhhh.',
  'HHHHHHHHH',
  'EEEEEEEEE',
  'HHSSSSSSS',
  'HSSKKSKKS',
  'sSSWKSWKS',
  'sSSSSSSsS',
  '.SSSSMMS.',
  '..SSSSS..',
  '...sss...'
];
const HEADBAND_BACK_HEAD = ['..HHHHH..', '.HHHHhhh.', 'HHHHHHHHH', 'EEEEEEEEE', 'HHHHHHHHH', 'sHHHHHHHs', 'sHHHHHHHs', '.HHHHHHH.', '.SHHHHHS.', '..SSSSS..', '...sss...'];
const CW = 34, CH = 43, OX = 12, OY = 2;
const POSES = {
  idle: { arms: [[0, 12, -1, 17, -1, 22], [10, 12, 11, 17, 12, 22]], legs: [[2, 24, 2, 29, 2, 35], [8, 24, 8, 29, 8, 35]] },
  kick: { arms: [[0, 12, -1, 17, 0, 21], [10, 12, 12, 16, 13, 20]], legs: [[2, 24, 0, 29, -2, 34], [8, 24, 10, 28, 12, 33]] },
  flap: { arms: [[0, 12, -2, 7, -2, 2], [10, 12, 12, 7, 12, 2]], legs: [[2, 24, 1, 29, -1, 34], [8, 24, 8, 29, 8, 35]] },
  dash: { arms: [[0, 12, -4, 15, -8, 19], [10, 12, 14, 15, 18, 19]], legs: [[2, 24, 0, 29, -2, 35], [8, 24, 10, 29, 12, 35]], mouth: true },
  ouch: { arms: [[0, 12, -3, 8, -5, 4], [10, 12, 13, 8, 15, 4]], legs: [[2, 24, 1, 29, 0, 35], [8, 24, 9, 29, 10, 35]], ouch: true },
  stepA: { arms: [[0, 12, -2, 16, -3, 20], [10, 12, 12, 16, 14, 20]], legs: [[2, 24, -1, 29, -3, 34], [8, 24, 10, 29, 7, 35]] },
  stepB: { arms: [[0, 12, -1, 17, 1, 21], [10, 12, 11, 17, 9, 21]], legs: [[2, 24, 6, 29, 9, 34], [8, 24, 4, 29, 1, 35]] },
  rabona: { arms: [[0, 12, -3, 14, -6, 17], [10, 12, 13, 14, 16, 17]], legs: [[2, 24, 4, 30, 5, 35], [8, 24, 3, 29, -2, 32]] },
  lowSlide: { arms: [[0, 12, -3, 9, -5, 6], [10, 12, 13, 15, 16, 17]], legs: [[2, 24, 7, 28, 14, 30], [8, 24, 12, 26, 18, 27]] },
  kneeSlide: { arms: [[0, 12, -4, 10, -8, 7], [10, 12, 14, 10, 18, 7]], legs: [[2, 24, 5, 31, -2, 32], [8, 24, 10, 31, 3, 32]], mouth: true },
  crossed: { arms: [[0, 12, 3, 16, 8, 16], [10, 12, 7, 16, 2, 16]], legs: [[2, 24, 1, 29, 1, 35], [8, 24, 9, 29, 9, 35]] },
  calma: { arms: [[0, 12, -2, 16, -2, 21], [10, 12, 14, 14, 17, 16]], legs: [[2, 24, 2, 29, 2, 35], [8, 24, 9, 29, 10, 35]], mouth: true },
  bow: { arms: [[0, 12, 3, 16, 6, 17], [10, 12, 13, 11, 15, 7]], legs: [[2, 24, 1, 29, 0, 35], [8, 24, 9, 30, 10, 35]] }
};
const HOLD_POSES = {
  idle: { arms: [[0, 12, -1, 17, -1, 22], [10, 12, 13, 16, 16, 15]], legs: POSES.idle.legs },
  kick: { arms: [[0, 12, -1, 17, 0, 21], [10, 12, 13, 15, 16, 14]], legs: POSES.kick.legs },
  flap: { arms: [[0, 12, -2, 7, -2, 2], [10, 12, 13, 15, 16, 14]], legs: POSES.flap.legs }
};
const SLIDE = { arms: [[0, 12, -3, 9, -5, 6], [10, 12, 12, 16, 14, 19]], legs: [[2, 24, 7, 27, 13, 29], [8, 24, 12, 26, 17, 27]] };
const WALL_POSES = {
  guard: { arms: [[0, 12, 2, 18, 4, 23], [10, 12, 8, 18, 6, 23]], legs: [[2, 24, 2, 29, 2, 35], [8, 24, 8, 29, 8, 35]] },
  hop: { arms: [[0, 12, 1, 16, 4, 21], [10, 12, 9, 16, 6, 21]], legs: [[2, 24, 1, 28, 2, 33], [8, 24, 9, 28, 8, 33]], mouth: true }
};
const BPOSE = {
  stand: { arms: [[0, 12, -1, 17, -1, 22], [10, 12, 11, 17, 11, 22]], legs: [[2, 24, 2, 29, 2, 35], [8, 24, 8, 29, 8, 35]] },
  runA: { arms: [[0, 12, -2, 16, -1, 20], [10, 12, 11, 17, 12, 21]], legs: [[2, 24, 1, 29, 1, 34], [8, 24, 9, 27, 9, 31]] },
  runB: { arms: [[0, 12, -1, 17, -2, 21], [10, 12, 12, 16, 11, 20]], legs: [[2, 24, 1, 27, 1, 31], [8, 24, 9, 29, 9, 34]] },
  kick: { arms: [[0, 12, -3, 15, -5, 18], [10, 12, 13, 15, 15, 18]], legs: [[2, 24, 2, 29, 2, 35], [8, 24, 10, 27, 12, 29]] }
};

function patCol(kit, x, y){
  const p = kit.pat; if(!p) return kit.shirt;
  const X = x + 40, Y = y + 40;
  if(p === 'hoops') return (Math.floor(Y / 2) % 2) ? kit.alt : kit.shirt;
  if(p === 'vstripes') return (Math.floor(X / 2) % 2) ? kit.alt : kit.shirt;
  if(p === 'sash') return Math.abs((x - 1.5) - y * 0.72) < 1.65 ? kit.alt : kit.shirt;
  if(p === 'checker') return ((Math.floor(X / 2) + Math.floor(Y / 2)) % 2) ? kit.alt : kit.shirt;
  if(p === 'band') return (x >= 4 && x <= 6) ? kit.alt : kit.shirt;
  if(p === 'chevron') return Math.abs((y - 3) - Math.abs(x - 5) * 0.85) < 1.35 ? kit.alt : kit.shirt;
  if(p === 'half') return x >= 5 ? kit.alt : kit.shirt;
  if(p === 'camo') return (((X * 3 + Y * 5) ^ (X * 7 - Y * 2)) & 3) === 0 ? kit.alt : kit.shirt;
  return kit.shirt;
}

function buildSprite(pose, opt){
  opt = opt || {};
  const kit = opt.kit || TEAMS.STR;
  const grid = []; for(let y = 0; y < CH; y++) grid.push(new Array(CW).fill(null));
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if(x >= 0 && y >= 0 && x < CW && y < CH) grid[y][x] = c; };
  const line = (x0, y0, x1, y1, c, th) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for(let i = 0; i <= n; i++){
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      for(let a = 0; a < th; a++) for(let b = 0; b < th; b++) put(x + a - Math.floor(th / 2) + OX, y + b - Math.floor(th / 2) + OY, c);
    }
  };
  for(const L of pose.legs){
    const [hx, hy, kx, ky, fx, fy] = L;
    line(hx, hy, kx, ky, 'S', 3); line(kx, ky, fx, fy, 'Q', 3);
    for(let a = -1; a < 3; a++){ put(fx + a + OX, fy + 1 + OY, 'w'); put(fx + a + OX, fy + 2 + OY, 'w'); }
  }
  let head = (opt.head || HEAD).slice();
  if(!opt.back && pose.mouth){ head[8] = '.SSSMMMS.'; head[9] = '..SSMMS..'; }
  if(!opt.back && pose.ouch){ head[5] = 'HSSSSSSSS'; head[6] = 'sSSKKSKKS'; head[8] = '.SSSSSMS.'; }
  head.forEach((row, y) => { for(let x = 0; x < row.length; x++){ const c = row[x]; if(c !== '.') put(x + 1 + OX, y + OY, c); } });
  (opt.torso || TORSO).forEach((row, y) => { for(let x = 0; x < row.length; x++){ const c = row[x]; if(c !== '.') put(x + OX, y + 11 + OY, c); } });
  // Stamp crisp 3x5 pixel jersey number (1..99) on front & back torso
  if(!opt.noNum){
    const sNum = clamp(Math.round(opt.shirtNum != null ? opt.shirtNum : getPlayerShirtNum()), 1, 99);
    const numStr = String(sNum);
    const startX = numStr.length === 1 ? 4 : 2;
    const startY = opt.back ? 4 : 3;
    if(opt.back && !opt.noNameBar){
      for(let nx = 3; nx <= 7; nx++) put(nx + OX, 2 + 11 + OY, 'Y');
    }
    for(let dIdx = 0; dIdx < numStr.length; dIdx++){
      const dg = PIX_DIGITS[numStr.charCodeAt(dIdx) - 48] || PIX_DIGITS[0];
      const oxD = startX + dIdx * 4;
      for(let ry = 0; ry < 5; ry++){
        for(let rx = 0; rx < 3; rx++){
          if(dg[ry][rx] === '1') put(oxD + rx + OX, startY + ry + 11 + OY, 'Y');
        }
      }
    }
  }
  pose.arms.forEach((Ar, i) => {
    const [sx, sy, ex, ey, hx, hy] = Ar, mx = ex + (hx - ex) * 0.6, my = ey + (hy - ey) * 0.6;
    line(sx, sy, ex, ey, 'A', 2); line(ex, ey, mx, my, 'A', 2); line(mx, my, hx, hy, 'S', 2);
    for(let a = 0; a < 2; a++) for(let b = 0; b < 2; b++) put(hx + a + OX - 1, hy + b + OY - 1, 'S');
    if(i === 1 && !opt.noBand){ const bx = (sx + ex) / 2, by = (sy + ey) / 2; for(let a = 0; a < 2; a++) for(let b = 0; b < 2; b++) put(bx + a + OX - 1, by + b + OY - 1, 'B'); }
  });
  const out = grid.map(r => r.slice());
  for(let y = 0; y < CH; y++) for(let x = 0; x < CW; x++){
    if(grid[y][x]) continue;
    if((x > 0 && grid[y][x - 1]) || (x < CW - 1 && grid[y][x + 1]) || (y > 0 && grid[y - 1][x]) || (y < CH - 1 && grid[y + 1][x])) out[y][x] = 'O';
  }
  const rimCol = opt.rim !== undefined ? opt.rim : 'rgba(255,253,238,.82)';
  if(rimCol){
    for(let y = 0; y < CH; y++) for(let x = 0; x < CW; x++){
      if(out[y][x]) continue;
      if((x > 0 && out[y][x - 1] === 'O') || (x < CW - 1 && out[y][x + 1] === 'O') || (y > 0 && out[y - 1][x] === 'O') || (y < CH - 1 && out[y + 1][x] === 'O')) out[y][x] = 'L';
    }
  }
  const hair = opt.hair || BASE.H, skinC = opt.skin || BASE.S;
  const band = cdist(kit.shirt, '#1d3fa0') < 140 || (kit.sleeve && cdist(kit.sleeve, '#1d3fa0') < 140) ? '#f6c33b' : '#1d3fa0';
  const col = (k, x, y) => {
    const lx = x - OX, ly = y - (OY + 11);
    switch(k){
      case 'L': return rimCol;
      case 'R': return patCol(kit, lx, ly);
      case 'r': return shade(patCol(kit, lx, ly), -0.22);
      case 'A': return kit.sleeve || patCol(kit, lx, ly);
      case 'Y': return opt.noNum ? patCol(kit, lx, ly) : kit.num;
      case 'G': return kit.shorts;
      case 'g': return shade(kit.shorts, -0.2);
      case 'Q': return kit.socks;
      case 'w': return opt.boots || '#f4f4f4';
      case 'B': return band;
      case 'H': return hair;
      case 'h': return shade(hair, 0.25);
      case 'S': return skinC;
      case 's': return shade(skinC, -0.16);
      case 'E': return opt.accent || '#e3202b';
      case 'C': return opt.crown || '#ffd426';
      default: return BASE[k] || '#ff00ff';
    }
  };
  const c = document.createElement('canvas'); c.width = CW; c.height = CH; const g = c.getContext('2d');
  for(let y = 0; y < CH; y++) for(let x = 0; x < CW; x++){ const k = out[y][x]; if(k){ g.fillStyle = col(k, x, y); g.fillRect(x, y, 1, 1); } }
  return c;
}

const CS = 1.75, ANX = OX + 5, ANY = OY + 17;
const HEADC = { x: (OX + 5 - ANX) * CS, y: (OY + 5 - ANY) * CS, r: 4.9 * CS };
const FEET = (37 - 17) * CS;
let SPR = {}, SPR_HOLD = {}, SPR_BACK = {}, SPR_OPP = {}, SPR_WALL = [], SPR_MATES = [], SPR_GK = {};

/* ================= SHOP CATALOG, COINS, DIAMONDS & UPGRADES ================= */
const MAX_PARTS = 160;

const SKINS_CATALOG = [
  // Common Coin Kits (0 - 450 Coins — crisp football designs, zero visual clutter)
  { id: 'classic', price: 0, currency: 'coin', rarity: 'common', vfx: false, kit: null },
  { id: 'street', price: 200, currency: 'coin', rarity: 'common', vfx: false, kit: { shirt: '#1f2933', alt: '#2ee6a6', pat: 'band', num: '#b8ff4d', shorts: '#11161c', socks: '#2ee6a6', sleeve: '#2b3947' }, opt: { boots: '#f4f4f4', hair: '#2a1c14' } },
  { id: 'samba_street', price: 260, currency: 'coin', rarity: 'common', vfx: false, kit: { shirt: '#ffdf00', alt: '#009c3b', pat: 'hoops', num: '#0047ab', shorts: '#0047ab', socks: '#ffdf00', sleeve: '#009c3b' }, opt: { boots: '#009c3b', hair: '#1d140e' } },
  { id: 'captain_mint', price: 320, currency: 'coin', rarity: 'common', vfx: false, kit: { shirt: '#12354a', alt: '#38f2c2', pat: 'sash', num: '#ffffff', shorts: '#0d2233', socks: '#38f2c2', sleeve: '#1a4c66' }, opt: { boots: '#38f2c2', hair: '#231b15', head: HEADBAND_HEAD, backHead: HEADBAND_BACK_HEAD, accent: '#38f2c2' } },
  { id: 'urban_camo', price: 380, currency: 'coin', rarity: 'common', vfx: false, kit: { shirt: '#3a4a35', alt: '#222b20', pat: 'camo', num: '#d8e8a8', shorts: '#1d241c', socks: '#4d6145', sleeve: '#2c3828' }, opt: { boots: '#a8b878', hair: '#1a1a18' } },
  { id: 'midnight_pro', price: 450, currency: 'coin', rarity: 'common', vfx: false, kit: { shirt: '#111936', alt: '#5478ff', pat: 'chevron', num: '#e4eeff', shorts: '#0b1024', socks: '#5478ff', sleeve: '#1a2852' }, opt: { boots: '#c8d8ff', hair: '#181822' } },

  // Rare Coin Kits (500 - 900 Coins — sharp themed kits & headgear)
  { id: 'neon', price: 500, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#0d1b2a', alt: '#00f5ff', pat: 'vstripes', num: '#00f5ff', shorts: '#0b1320', socks: '#00f5ff', sleeve: '#152a45' }, opt: { boots: '#00f5ff', hair: '#00c2ff' } },
  { id: 'samba_classic', price: 560, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#ffd60a', alt: '#008c45', pat: 'band', num: '#003566', shorts: '#003566', socks: '#ffffff', sleeve: '#ffd60a' }, opt: { boots: '#161616', hair: '#2e1d12' } },
  { id: 'samba_gold', price: 620, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#f4b400', alt: '#0b6e4f', pat: 'sash', num: '#fff8d6', shorts: '#0b6e4f', socks: '#ffd426', sleeve: '#ffcf33' }, opt: { boots: '#ffd426', hair: '#3b2412', head: HEADBAND_HEAD, backHead: HEADBAND_BACK_HEAD, accent: '#00c46a' } },
  { id: 'retro', price: 680, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#0c7c59', alt: '#f6c33b', pat: 'vstripes', num: '#ffffff', shorts: '#ffffff', socks: '#0c7c59', sleeve: '#0c7c59' }, opt: { boots: '#161616', hair: '#3b2416' } },
  { id: 'tokyo_neon', price: 740, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#12122e', alt: '#ff2e93', pat: 'chevron', num: '#00f5ff', shorts: '#0d0d22', socks: '#ff2e93', sleeve: '#1c1d4a' }, opt: { boots: '#00f5ff', hair: '#1d1633', head: HEADBAND_HEAD, backHead: HEADBAND_BACK_HEAD, accent: '#ff2e93' } },
  { id: 'viking_frost', price: 800, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#2b4a6f', alt: '#a9e2ff', pat: 'half', num: '#ffffff', shorts: '#1b2c44', socks: '#7cc6eb', sleeve: '#3c618c' }, opt: { boots: '#b8d8eb', hair: '#e8c474', head: VIKING_HEAD, backHead: VIKING_BACK_HEAD, accent: '#5a7394', crown: '#f2f7ff' } },
  { id: 'desert_prince', price: 850, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#f7f1de', alt: '#d9a426', pat: 'sash', num: '#0e6b74', shorts: '#0e6b74', socks: '#d9a426', sleeve: '#efe3c2' }, opt: { boots: '#d9a426', hair: '#241810', head: PRINCE_HEAD, backHead: PRINCE_BACK_HEAD, accent: '#f7f1de', crown: '#ffd426' } },
  { id: 'matador_red', price: 900, currency: 'coin', rarity: 'rare', vfx: false, kit: { shirt: '#b81024', alt: '#ffd426', pat: 'band', num: '#fff6c2', shorts: '#1c0b10', socks: '#b81024', sleeve: '#d91830' }, opt: { boots: '#ffd426', hair: '#161214' } },

  // Epic VFX Coin Kits (1,200 - 3,000 Coins — clean, readable signature VFX)
  { id: 'royal', price: 1200, currency: 'coin', rarity: 'epic', vfx: true, kit: { shirt: '#fffdf5', alt: '#f6c33b', pat: 'band', num: '#c99316', shorts: '#fffdf5', socks: '#f6c33b', sleeve: '#fff5d6' }, opt: { boots: '#f6c33b', hair: '#3a2a1e' } },
  { id: 'frost_paladin', price: 1600, currency: 'coin', rarity: 'epic', vfx: true, kit: { shirt: '#dff6ff', alt: '#38bdf8', pat: 'chevron', num: '#0c4a6e', shorts: '#1e3a5f', socks: '#7dd3fc', sleeve: '#bae6fd' }, opt: { boots: '#7dd3fc', hair: '#bae6fd', head: KNIGHT_HEAD, backHead: KNIGHT_BACK_HEAD, accent: '#7dd3fc', crown: '#ffffff' } },
  { id: 'emerald_viper', price: 2000, currency: 'coin', rarity: 'epic', vfx: true, kit: { shirt: '#0a2b1c', alt: '#22e584', pat: 'vstripes', num: '#b8ffcf', shorts: '#071c12', socks: '#22e584', sleeve: '#11472e' }, opt: { boots: '#22e584', hair: '#0d3622', head: HEADBAND_HEAD, backHead: HEADBAND_BACK_HEAD, accent: '#22e584' } },
  { id: 'shadow', price: 2200, currency: 'coin', rarity: 'epic', vfx: true, kit: { shirt: '#141418', alt: '#e3202b', pat: 'band', num: '#ff3b44', shorts: '#111114', socks: '#e3202b', sleeve: '#22222a' }, opt: { boots: '#ff3b44', hair: '#111111' } },
  { id: 'crimson_knight', price: 2600, currency: 'coin', rarity: 'epic', vfx: true, kit: { shirt: '#8f1222', alt: '#ffd426', pat: 'half', num: '#fff3b8', shorts: '#26080d', socks: '#ffd426', sleeve: '#b81d2e' }, opt: { boots: '#ffd426', hair: '#2a1216', head: KNIGHT_HEAD, backHead: KNIGHT_BACK_HEAD, accent: '#b81d2e', crown: '#ffd426' } },
  { id: 'inferno', price: 3000, currency: 'coin', rarity: 'epic', vfx: true, kit: { shirt: '#d9262f', alt: '#ff9f1c', pat: 'hoops', num: '#fff7df', shorts: '#ff9f1c', socks: '#d9262f', sleeve: '#ff6b1a' }, opt: { boots: '#ffd166', hair: '#ff7a1a' } },

  // Legendary VFX Coin & Diamond Kits (3,800 - 4,500 Coins or 18 - 32 Diamonds)
  { id: 'thunder', price: 3800, currency: 'coin', rarity: 'legendary', vfx: true, kit: { shirt: '#eef8ff', alt: '#2196ff', pat: 'vstripes', num: '#f6c33b', shorts: '#0b1d3a', socks: '#38c6ff', sleeve: '#f6c33b' }, opt: { boots: '#f6c33b', hair: '#7fe2ff' } },
  { id: 'solar_striker', price: 4500, currency: 'coin', rarity: 'legendary', vfx: true, kit: { shirt: '#fff9e6', alt: '#ff9500', pat: 'chevron', num: '#c45100', shorts: '#ff8800', socks: '#ffe047', sleeve: '#ffd426' }, opt: { boots: '#ff9500', hair: '#ffe047', head: GOAT_HEAD, backHead: GOAT_BACK_HEAD, accent: '#ff9500', crown: '#fff27a' } },
  { id: 'samurai', price: 18, currency: 'dia', rarity: 'legendary', vfx: true, kit: { shirt: '#1c1926', alt: '#e3202b', pat: 'band', num: '#ffd166', shorts: '#110f18', socks: '#e3202b', sleeve: '#2d253b' }, opt: { boots: '#ffd166', hair: '#141218', head: SAMURAI_HEAD, backHead: SAMURAI_BACK_HEAD, accent: '#e3202b', crown: '#ffd426' } },
  { id: 'galactic', price: 32, currency: 'dia', rarity: 'legendary', vfx: true, kit: { shirt: '#150b30', alt: '#48f5e2', pat: 'vstripes', num: '#ffd426', shorts: '#0d0720', socks: '#ffd426', sleeve: '#7b2cbf' }, opt: { boots: '#48f5e2', hair: '#ffe247', head: GOAT_HEAD, backHead: GOAT_BACK_HEAD, accent: '#48f5e2', crown: '#ffd426' } },

  // SUPER VIP Shard-Craftable Mythic Kits (6 Total)
  { id: 'cyber_phantom', price: 0, currency: 'shard', vip: true, shardsCost: 70, vfx: true, rarity: 'vip', kit: { shirt: '#130d26', alt: '#00f5ff', pat: 'vstripes', num: '#ff4dff', shorts: '#0d091c', socks: '#ff4dff', sleeve: '#7b2cbf' }, opt: { boots: '#00f5ff', hair: '#00f5ff', head: SAMURAI_HEAD, backHead: SAMURAI_BACK_HEAD, accent: '#00f5ff', crown: '#d878ff' } },
  { id: 'sovereign7', price: 0, currency: 'shard', vip: true, shardsCost: 80, vfx: true, rarity: 'vip', kit: { shirt: '#fffbf0', alt: '#ffd426', pat: 'sash', num: '#b87400', shorts: '#14111a', socks: '#ffd426', sleeve: '#ffe580' }, opt: { shirtNum: 7, boots: '#ffd426', hair: '#2a1d12', head: GOAT_HEAD, backHead: GOAT_BACK_HEAD, accent: '#ffcf33', crown: '#ffe44d' } },
  { id: 'inferno_overlord', price: 0, currency: 'shard', vip: true, shardsCost: 85, vfx: true, rarity: 'vip', kit: { shirt: '#1c0b0e', alt: '#ff5e14', pat: 'chevron', num: '#ffe047', shorts: '#140608', socks: '#ff5e14', sleeve: '#5e1214' }, opt: { boots: '#ff7b00', hair: '#ff5400', head: KNIGHT_HEAD, backHead: KNIGHT_BACK_HEAD, accent: '#2b0d10', crown: '#ff9500' } },
  { id: 'astral_monarch', price: 0, currency: 'shard', vip: true, shardsCost: 90, vfx: true, rarity: 'vip', kit: { shirt: '#210e4a', alt: '#c77dff', pat: 'sash', num: '#ffe44d', shorts: '#140830', socks: '#c77dff', sleeve: '#3c1678' }, opt: { boots: '#e0aaff', hair: '#f3d8ff', head: GOAT_HEAD, backHead: GOAT_BACK_HEAD, accent: '#9d4edd', crown: '#ffe44d' } },
  { id: 'chrono_ace', price: 0, currency: 'shard', vip: true, shardsCost: 95, vfx: true, rarity: 'vip', kit: { shirt: '#0b2545', alt: '#ffd426', pat: 'half', num: '#7fe8ff', shorts: '#081a33', socks: '#ffd426', sleeve: '#134074' }, opt: { boots: '#7fe8ff', hair: '#ffe47a', head: KNIGHT_HEAD, backHead: KNIGHT_BACK_HEAD, accent: '#134074', crown: '#ffd426' } },
  { id: 'celestial_emperor', price: 0, currency: 'shard', vip: true, shardsCost: 100, vfx: true, rarity: 'vip', kit: { shirt: '#1c0b3b', alt: '#ffd426', pat: 'band', num: '#fff5b8', shorts: '#110626', socks: '#ffd426', sleeve: '#5a189a' }, opt: { boots: '#ffe44d', hair: '#fff5c4', head: GOAT_HEAD, backHead: GOAT_BACK_HEAD, accent: '#d878ff', crown: '#ffe44d' } }
];

const BALLS_CATALOG = [
  // Common Balls (0 - 380 Coins)
  { id: 'classic', price: 0, currency: 'coin', rarity: 'common', trail: 'rgba(255,255,255,.65)', col: '#ffffff' },
  { id: 'retro_leather', price: 220, currency: 'coin', rarity: 'common', trail: '#d49a6a', col: '#9e5d32' },
  { id: 'pixel_8bit', price: 300, currency: 'coin', rarity: 'common', trail: '#5ce1ff', col: '#1f2937' },
  { id: 'emerald_leaf', price: 380, currency: 'coin', rarity: 'common', trail: '#34e865', col: '#149e48' },
  // Rare Balls (450 - 850 Coins)
  { id: 'fire', price: 450, currency: 'coin', rarity: 'rare', trail: '#ff6b1a', col: '#ff4500' },
  { id: 'neon_pulse', price: 550, currency: 'coin', rarity: 'rare', trail: '#ff2e93', col: '#00f5ff' },
  { id: 'ocean_wave', price: 650, currency: 'coin', rarity: 'rare', trail: '#38bdf8', col: '#0284c7' },
  { id: 'sakura_petal', price: 750, currency: 'coin', rarity: 'rare', trail: '#ff8fab', col: '#ffb3c6' },
  { id: 'volt', price: 850, currency: 'coin', rarity: 'rare', trail: '#38c6ff', col: '#00e5ff' },
  // Epic Balls (1,050 - 2,300 Coins)
  { id: 'toxic_acid', price: 1050, currency: 'coin', rarity: 'epic', trail: '#a3ff12', col: '#40c020' },
  { id: 'lava_magma', price: 1250, currency: 'coin', rarity: 'epic', trail: '#ff5400', col: '#3b1510' },
  { id: 'frost', price: 1400, currency: 'coin', rarity: 'epic', trail: '#8ff3ff', col: '#38d9f5' },
  { id: 'ghost_wisp', price: 1650, currency: 'coin', rarity: 'epic', trail: '#5ef2d6', col: '#2c5364' },
  { id: 'meteor_rock', price: 1850, currency: 'coin', rarity: 'epic', trail: '#ff8c24', col: '#5c463c' },
  { id: 'gold', price: 2000, currency: 'coin', rarity: 'epic', trail: '#f6c33b', col: '#ffd700' },
  { id: 'crystal_ice', price: 2300, currency: 'coin', rarity: 'epic', trail: '#7fe8ff', col: '#0ea5e9' },
  // Legendary Balls (2,700 - 4,400 Coins or 18 - 28 Diamonds)
  { id: 'plasma', price: 2700, currency: 'coin', rarity: 'legendary', trail: '#c74bff', col: '#b026ff' },
  { id: 'royal_ruby', price: 3200, currency: 'coin', rarity: 'legendary', trail: '#ff3366', col: '#b80f3a' },
  { id: 'galaxy', price: 3800, currency: 'coin', rarity: 'legendary', trail: '#a864ff', col: '#5c24b8' },
  { id: 'solar_flare', price: 4400, currency: 'coin', rarity: 'legendary', trail: '#ffd426', col: '#ff7b00' },
  { id: 'diamond', price: 18, currency: 'dia', rarity: 'legendary', trail: '#48f5e2', col: '#00e5ff' },
  { id: 'dragon', price: 28, currency: 'dia', rarity: 'legendary', trail: '#ff7b00', col: '#ff3b1f' },
  // SUPER VIP Shard-Craftable Mythic Balls (5 Total)
  { id: 'supernova_core', price: 0, currency: 'shard', vip: true, shardsCost: 60, rarity: 'vip', trail: '#ffd426', col: '#ff52d9' },
  { id: 'phoenix_heart', price: 0, currency: 'shard', vip: true, shardsCost: 65, rarity: 'vip', trail: '#ff9500', col: '#ff2e2e' },
  { id: 'blackhole_singularity', price: 0, currency: 'shard', vip: true, shardsCost: 70, rarity: 'vip', trail: '#c74bff', col: '#0b0518' },
  { id: 'void_lightning', price: 0, currency: 'shard', vip: true, shardsCost: 75, rarity: 'vip', trail: '#c74bff', col: '#ffd426' },
  { id: 'prism_infinity', price: 0, currency: 'shard', vip: true, shardsCost: 80, rarity: 'vip', trail: '#48f5e2', col: '#ffffff' }
];

/* 15 Regular + 4 Super VIP Luxury Metallic Handheld Trophies & Accessories (held in right hand during flight; hidden during celebrations & skill moves) */
const TROPHIES_CATALOG = [
  // Common Accessories & Trophies (500 - 800 Coins)
  { id: 'league_cup', price: 500, currency: 'coin', rarity: 'common', scoreBonus: 0, coinBonus: 0.05, glow: '#7fe8ff' },
  { id: 'golden_glove', price: 650, currency: 'coin', rarity: 'common', scoreBonus: 0, coinBonus: 0.06, glow: '#ffd426' },
  { id: 'captain_flag', price: 800, currency: 'coin', rarity: 'common', scoreBonus: 0.05, coinBonus: 0.04, glow: '#ff5c72' },
  // Rare Trophies (1,000 - 1,500 Coins)
  { id: 'silver_shield', price: 1000, currency: 'coin', rarity: 'rare', scoreBonus: 0.07, coinBonus: 0, glow: '#c8e4ff' },
  { id: 'continental_cup', price: 1250, currency: 'coin', rarity: 'rare', scoreBonus: 0.08, coinBonus: 0, glow: '#b8e8ff' },
  { id: 'olympian_torch', price: 1500, currency: 'coin', rarity: 'rare', scoreBonus: 0.06, coinBonus: 0.06, glow: '#ff9526' },
  // Epic Trophies (1,850 - 3,000 Coins)
  { id: 'puskas_star', price: 1850, currency: 'coin', rarity: 'epic', scoreBonus: 0.10, coinBonus: 0.05, glow: '#ffe047' },
  { id: 'golden_boot', price: 2100, currency: 'coin', rarity: 'epic', scoreBonus: 0.08, coinBonus: 0.06, glow: '#ffe252' },
  { id: 'emerald_chalice', price: 2500, currency: 'coin', rarity: 'epic', scoreBonus: 0.06, coinBonus: 0.10, glow: '#34e865' },
  { id: 'golden_orb', price: 3000, currency: 'coin', rarity: 'epic', scoreBonus: 0, coinBonus: 0.12, glow: '#ffd426' },
  // Legendary Trophies (3,600 - 4,200 Coins or 16 - 26 Diamonds)
  { id: 'champions_ring', price: 3600, currency: 'coin', rarity: 'legendary', scoreBonus: 0.10, coinBonus: 0.10, glow: '#ffe459' },
  { id: 'diamond_boot', price: 4200, currency: 'coin', rarity: 'legendary', scoreBonus: 0.12, coinBonus: 0.08, glow: '#48f5e2' },
  { id: 'global_crown', price: 16, currency: 'dia', rarity: 'legendary', scoreBonus: 0.12, coinBonus: 0.10, glow: '#ffcf48' },
  { id: 'legend_medallion', price: 22, currency: 'dia', rarity: 'legendary', scoreBonus: 0.14, coinBonus: 0.12, glow: '#ff5277' },
  { id: 'super_cup', price: 26, currency: 'dia', rarity: 'legendary', scoreBonus: 0.15, coinBonus: 0.15, glow: '#48f5e2' },
  // SUPER VIP Shard-Craftable Mythic Trophies (4 Total)
  { id: 'eternal_crown', price: 0, currency: 'shard', vip: true, shardsCost: 50, rarity: 'vip', scoreBonus: 0, coinBonus: 0.20, glow: '#d878ff' },
  { id: 'immortal_scepter', price: 0, currency: 'shard', vip: true, shardsCost: 60, rarity: 'vip', scoreBonus: 0.14, coinBonus: 0.14, glow: '#ffe44d' },
  { id: 'galactic_globe_cup', price: 0, currency: 'shard', vip: true, shardsCost: 75, rarity: 'vip', scoreBonus: 0.16, coinBonus: 0.18, glow: '#72efdd' },
  { id: 'mythic_wings_trophy', price: 0, currency: 'shard', vip: true, shardsCost: 85, rarity: 'vip', scoreBonus: 0.18, coinBonus: 0.20, glow: '#ff85f2' }
];

const VIP_DRAW_COST = 10;
const VIP_ITEMS = [
  // 6 Mythic Kits
  { id: 'cyber_phantom', kind: 'skin', shards: 70 },
  { id: 'sovereign7', kind: 'skin', shards: 80 },
  { id: 'inferno_overlord', kind: 'skin', shards: 85 },
  { id: 'astral_monarch', kind: 'skin', shards: 90 },
  { id: 'chrono_ace', kind: 'skin', shards: 95 },
  { id: 'celestial_emperor', kind: 'skin', shards: 100 },
  // 5 Mythic Balls
  { id: 'supernova_core', kind: 'ball', shards: 60 },
  { id: 'phoenix_heart', kind: 'ball', shards: 65 },
  { id: 'blackhole_singularity', kind: 'ball', shards: 70 },
  { id: 'void_lightning', kind: 'ball', shards: 75 },
  { id: 'prism_infinity', kind: 'ball', shards: 80 },
  // 4 Mythic Trophies
  { id: 'eternal_crown', kind: 'trophy', shards: 50 },
  { id: 'immortal_scepter', kind: 'trophy', shards: 60 },
  { id: 'galactic_globe_cup', kind: 'trophy', shards: 75 },
  { id: 'mythic_wings_trophy', kind: 'trophy', shards: 85 }
];

const UPGRADES = [
  { id: 'turbo', max: 5, costs: [250, 600, 1400, 2800, 5000], vals: [3.0, 3.5, 4.0, 4.5, 5.0, 5.5] },
  { id: 'magnet', max: 5, costs: [250, 600, 1400, 2800, 5000], vals: [0, 60, 95, 130, 165, 200] },
  { id: 'shield', max: 5, costs: [250, 600, 1400, 2800, 5000], vals: [0, 1, 1, 2, 2, 3] },
  { id: 'coins', max: 5, costs: [250, 600, 1400, 2800, 5000], vals: [1.0, 1.08, 1.16, 1.24, 1.32, 1.40] },
  { id: 'headstart', max: 5, costs: [250, 600, 1400, 2800, 5000], vals: [0, 1.4, 2.1, 2.8, 3.5, 4.4] },
  { id: 'shot', max: 5, costs: [250, 600, 1400, 2800, 5000], vals: [0, 1, 2, 3, 4, 5] }
];

const PRE_BOOSTS = [
  { id: 'shield', cost: 150, ic: '🛡️', nameKey: 'boostShieldName', descKey: 'boostShieldDesc' },
  { id: 'headstart', cost: 250, ic: '🚀', nameKey: 'boostHeadstartName', descKey: 'boostHeadstartDesc' },
  { id: 'magnet', cost: 200, ic: '🧲', nameKey: 'boostMagnetName', descKey: 'boostMagnetDesc' }
];
const LUCKY_PACK_COST = 600;
let lastLuckyResult = null;

const DEF_SHOP = { skins: ['classic'], balls: ['classic'], trophies: [], skin: 'classic', ball: 'classic', trophy: null, shards: {}, wishlist: null, boosts: { shield: false, headstart: false, magnet: false }, upg: { turbo: 0, magnet: 0, shield: 0, coins: 0, headstart: 0, shot: 0 } };
let SHOP = store.get('shop', null);
if(!SHOP || !Array.isArray(SHOP.skins) || !Array.isArray(SHOP.balls) || !SHOP.upg) SHOP = JSON.parse(JSON.stringify(DEF_SHOP));
if(!SHOP.skins.includes('classic')) SHOP.skins.push('classic');
if(!SHOP.balls.includes('classic')) SHOP.balls.push('classic');
if(!Array.isArray(SHOP.trophies)) SHOP.trophies = [];
if(SHOP.trophy && !SHOP.trophies.includes(SHOP.trophy)) SHOP.trophy = null;
if(!SHOP.shards || typeof SHOP.shards !== 'object') SHOP.shards = {};
if(SHOP.wishlist && !VIP_ITEMS.some(v => v.id === SHOP.wishlist)) SHOP.wishlist = null;
if(!SHOP.boosts || typeof SHOP.boosts !== 'object') SHOP.boosts = { shield: false, headstart: false, magnet: false };
VIP_ITEMS.forEach(v => { if(typeof SHOP.shards[v.id] !== 'number' || !isFinite(SHOP.shards[v.id])) SHOP.shards[v.id] = 0; });
['turbo', 'magnet', 'shield', 'coins', 'headstart', 'shot'].forEach(k => { if(typeof SHOP.upg[k] !== 'number') SHOP.upg[k] = 0; });
function saveShop(){ store.set('shop', SHOP); }

function getVipDef(id){ return VIP_ITEMS.find(v => v.id === id) || null; }
function getVipShards(id){ return Math.max(0, Math.floor((SHOP.shards && SHOP.shards[id]) || 0)); }
function toggleVipWishlist(id){
  if(!getVipDef(id)) return;
  SHOP.wishlist = (SHOP.wishlist === id) ? null : id;
  saveShop();
  sfx.click();
  if(SHOP.wishlist) spawnShopBurst(162, 152, '#ffe44d', 16);
  renderModal();
}
function pickVipShardsWeighted(count){
  const n = Math.max(1, Math.min(VIP_ITEMS.length, count || 1));
  const pool = VIP_ITEMS.slice();
  const out = [];
  const wishId = SHOP && SHOP.wishlist;
  for(let i = 0; i < n && pool.length > 0; i++){
    const wishIdx = wishId ? pool.findIndex(x => x.id === wishId) : -1;
    if(wishIdx !== -1 && Math.random() < 0.35){
      out.push(pool.splice(wishIdx, 1)[0]);
    } else if(wishIdx !== -1 && pool.length > 1){
      const others = pool.filter((_, idx) => idx !== wishIdx);
      const chosen = pick(others);
      pool.splice(pool.indexOf(chosen), 1);
      out.push(chosen);
    } else {
      const idx = Math.floor(Math.random() * pool.length);
      out.push(pool.splice(idx, 1)[0]);
    }
  }
  return out;
}
function addVipShards(id, n, skipRunTrack){
  if(!id || !n) return 0;
  const amt = Math.round(n);
  SHOP.shards[id] = Math.max(0, getVipShards(id) + amt);
  if(amt > 0 && run && !skipRunTrack){
    run.shards = run.shards || {};
    run.shards[id] = (run.shards[id] || 0) + amt;
  }
  saveShop();
  return SHOP.shards[id];
}
function isVipOwned(v){
  if(!v) return false;
  if(v.kind === 'skin') return SHOP.skins.includes(v.id);
  if(v.kind === 'ball') return SHOP.balls.includes(v.id);
  return SHOP.trophies.includes(v.id);
}
function isVipEquipped(v){
  if(!v) return false;
  if(v.kind === 'skin') return SHOP.skin === v.id;
  if(v.kind === 'ball') return SHOP.ball === v.id;
  return SHOP.trophy === v.id;
}
function getVipName(v){
  if(!v) return '';
  return I18n.t((v.kind === 'skin' ? 'skin_' : v.kind === 'ball' ? 'ball_' : 'trophy_') + v.id + '_name');
}
function getVipPerk(v){
  if(!v) return '';
  return I18n.t((v.kind === 'skin' ? 'skin_' : v.kind === 'ball' ? 'ball_' : 'trophy_') + v.id + '_perk');
}

function getSkinDef(id){ return SKINS_CATALOG.find(s => s.id === (id || SHOP.skin)) || SKINS_CATALOG[0]; }
function getBallDef(id){ return BALLS_CATALOG.find(b => b.id === (id || SHOP.ball)) || BALLS_CATALOG[0]; }
function getTrophyDef(id){ const key = id !== undefined ? id : SHOP.trophy; return key ? (TROPHIES_CATALOG.find(tr => tr.id === key) || null) : null; }
function getDashDur(){
  const s = SHOP.skin;
  const skinExt = s === 'celestial_emperor' ? 1.5 : s === 'inferno_overlord' ? 1.2 : s === 'inferno' ? 1.0 : s === 'solar_striker' ? 0.8 : 0;
  return UPGRADES[0].vals[clamp(SHOP.upg.turbo || 0, 0, 5)] + skinExt;
}
function getPassiveMagnet(){ return UPGRADES[1].vals[clamp(SHOP.upg.magnet || 0, 0, 5)]; }
function getBoltMagnetRange(){
  const base = getPassiveMagnet();
  const buffR = buffs.magnet > 0 ? 160 + base * 0.5 : 0;
  let r = Math.max(base, buffR);
  const s = SHOP.skin;
  const mul = (s === 'neon' || s === 'astral_monarch') ? 1.25 : s === 'emerald_viper' ? 1.20 : s === 'tokyo_neon' ? 1.15 : 1;
  if(mul > 1){
    const bonusBase = base > 0 ? base * mul : Math.round(60 * mul);
    r = Math.max(bonusBase, buffR * mul);
  }
  return r;
}
function getStartShields(){
  const s = SHOP.skin;
  const extra = (s === 'royal' || s === 'frost_paladin' || s === 'crimson_knight' || s === 'cyber_phantom' || s === 'chrono_ace') ? 1 : 0;
  return UPGRADES[2].vals[clamp(SHOP.upg.shield || 0, 0, 5)] + extra;
}
function getMaxShields(){ return Math.max(3, getStartShields(), SHOP.skin === 'samurai' ? 4 : 3); }
function getShieldInv(){
  const lv = SHOP.upg.shield || 0;
  const base = lv >= 4 ? 1.8 : lv >= 2 ? 1.4 : 1.1;
  const s = SHOP.skin;
  return base + (s === 'viking_frost' ? 0.35 : s === 'frost_paladin' ? 0.25 : 0);
}
function getSkinCoinBonus(){
  const map = {
    samba_street: 0.06, samba_classic: 0.10, desert_prince: 0.12, matador_red: 0.05,
    solar_striker: 0.18, galactic: 0.25, sovereign7: 0.20, inferno_overlord: 0.15,
    astral_monarch: 0.22, celestial_emperor: 0.25
  };
  return map[SHOP.skin] || 0;
}
function getSkinGoalCoinBonus(){
  const map = { midnight_pro: 0.08, samba_gold: 0.12, retro: 0.15 };
  return map[SHOP.skin] || 0;
}
function getSkinSiuuuMult(){
  const map = { captain_mint: 1.08, tokyo_neon: 1.08, street: 1.10, emerald_viper: 1.12, matador_red: 1.14, sovereign7: 1.15 };
  return map[SHOP.skin] || 1;
}
function getSkinPenaltyScale(){
  const s = SHOP.skin;
  if(s === 'shadow' || s === 'cyber_phantom') return 0.50;
  if(s === 'crimson_knight') return 0.75;
  if(s === 'urban_camo') return 0.80;
  return 1.0;
}
function getBallGkSlowMult(){
  const map = { frost: 0.75, crystal_ice: 0.78, blackhole_singularity: 0.78, toxic_acid: 0.82, ocean_wave: 0.88 };
  return map[SHOP.ball] || 1.0;
}
function getBallShootCdScale(){
  const bMap = { void_lightning: 0.65, volt: 0.70, neon_pulse: 0.85, ghost_wisp: 0.85, emerald_leaf: 0.90 };
  let sc = bMap[SHOP.ball] || 1.0;
  if(SHOP.skin === 'chrono_ace') sc *= 0.80;
  return Math.max(0.58, sc);
}
function getBallGoalCoins(){
  const map = { retro_leather: 1, toxic_acid: 1, gold: 2, meteor_rock: 2, royal_ruby: 3, phoenix_heart: 3 };
  return map[SHOP.ball] || 0;
}
function getBallPierce(){ return SHOP.ball === 'galaxy' || SHOP.ball === 'blackhole_singularity'; }
function getBallLongShotPts(){
  const map = { fire: 2, lava_magma: 2, solar_flare: 2, void_lightning: 3 };
  return map[SHOP.ball] || 0;
}
function getCoinMult(extraBonus){
  const upgBonus = UPGRADES[3].vals[clamp(SHOP.upg.coins || 0, 0, 5)] - 1;
  const tr = getTrophyDef();
  const totalBonus = upgBonus + getSkinCoinBonus() + (tr ? tr.coinBonus : 0) + (extraBonus || 0);
  // Hard cap total Coin bonus at +60% (no exponential multiplicative stacking)
  return 1 + Math.min(0.60, Math.max(0, totalBonus));
}
function getScoreGearMult(){
  const tr = getTrophyDef();
  const bMap = { crystal_ice: 0.10, royal_ruby: 0.12, diamond: 0.20, prism_infinity: 0.22 };
  return 1 + (bMap[SHOP.ball] || 0) + (tr ? tr.scoreBonus : 0);
}
function getDiamondSpawnBoost(){
  return (SHOP.skin === 'galactic' ? 0.30 : 0) + (SHOP.ball === 'diamond' ? 0.25 : 0);
}
function getHeadstartDur(){ return UPGRADES[4].vals[clamp(SHOP.upg.headstart || 0, 0, 5)]; }
function getPowerShot(){
  const lv = clamp(SHOP.upg.shot || 0, 0, 5);
  const spdMap = { pixel_8bit: 1.08, fire: 1.20, lava_magma: 1.22, meteor_rock: 1.24, phoenix_heart: 1.24, solar_flare: 1.25, supernova_core: 1.25 };
  const homMap = { sakura_petal: 0.22, ghost_wisp: 0.40, plasma: 0.65, prism_infinity: 0.68, supernova_core: 0.72 };
  const ballSpd = spdMap[SHOP.ball] || 1;
  const homingBonus = homMap[SHOP.ball] || 0;
  return { lv, speed: (1 + lv * 0.15) * ballSpd, homing: Math.min(0.96, lv * 0.2 + homingBonus), bonus: lv };
}
function getPlayerKit(baseKit){ const s = getSkinDef(); return s.kit ? Object.assign({}, baseKit, s.kit) : baseKit; }

/* ================= PLAYER & CLUB / NATIONAL CUSTOMIZATION ================= */
const CLUB_PRESETS = [
  { id: 'royal', labelKey: 'pre_c_royal', shirt: '#f7f7f2', alt: '#d4af37', shorts: '#f7f7f2', pat: null },
  { id: 'crimson', labelKey: 'pre_c_crimson', shirt: '#d91e2a', alt: '#ffffff', shorts: '#ffffff', pat: null },
  { id: 'bluered', labelKey: 'pre_c_bluered', shirt: '#004d98', alt: '#a50044', shorts: '#004d98', pat: 'vstripes' },
  { id: 'skyblue', labelKey: 'pre_c_skyblue', shirt: '#6cabdd', alt: '#ffffff', shorts: '#ffffff', pat: null },
  { id: 'blackred', labelKey: 'pre_c_blackred', shirt: '#d0021b', alt: '#141418', shorts: '#141418', pat: 'vstripes' },
  { id: 'yelblk', labelKey: 'pre_c_yelblk', shirt: '#fde100', alt: '#141418', shorts: '#141418', pat: 'hoops' }
];
const NAT_PRESETS = [
  { id: 'vietnam', labelKey: 'pre_n_vietnam', shirt: '#da251d', alt: '#ffcd00', shorts: '#da251d', pat: null, code: 'VNM', name: 'VIETNAM' },
  { id: 'brazil', labelKey: 'pre_n_brazil', shirt: '#ffdf00', alt: '#009c3b', shorts: '#1b4fd8', pat: null, code: 'BRA', name: 'SAMBA GOLD' },
  { id: 'argentina', labelKey: 'pre_n_argentina', shirt: '#75aadb', alt: '#ffffff', shorts: '#141418', pat: 'vstripes', code: 'ARG', name: 'ARGENTINA' },
  { id: 'portugal', labelKey: 'pre_n_portugal', shirt: '#b81428', alt: '#146b3a', shorts: '#146b3a', pat: 'sash', code: 'PRT', name: 'LUSITANIA' },
  { id: 'france', labelKey: 'pre_n_france', shirt: '#142864', alt: '#e3202b', shorts: '#ffffff', pat: null, code: 'FRA', name: 'FRANCE BLU' },
  { id: 'japan', labelKey: 'pre_n_japan', shirt: '#0c3c8c', alt: '#62d8ff', shorts: '#0a1f44', pat: 'sash', code: 'JPN', name: 'SAMURAI BLU' }
];
const KIT_SWATCHES = ['#da251d', '#004d98', '#f7f7f2', '#fde100', '#141418', '#009c3b', '#6cabdd', '#7b2cbf', '#ff6b1a'];

const DEF_CUSTOM = {
  playerName: 'STRIKER',
  shirtNum: 10,
  clubName: 'SOLARIS FC',
  clubCode: 'SOL',
  natName: 'VIETNAM',
  natCode: 'VNM',
  clubKit: { shirt: '#d91e2a', alt: '#ffffff', shorts: '#ffffff', pat: null },
  natKit: { shirt: '#da251d', alt: '#ffcd00', shorts: '#da251d', pat: null }
};
let CUSTOM = store.get('club', null);
if(!CUSTOM || typeof CUSTOM !== 'object') CUSTOM = JSON.parse(JSON.stringify(DEF_CUSTOM));
CUSTOM.playerName = String(CUSTOM.playerName || 'STRIKER').toUpperCase().slice(0, 10) || 'STRIKER';
CUSTOM.shirtNum = clamp(parseInt(CUSTOM.shirtNum, 10) || 10, 1, 99);
CUSTOM.clubName = String(CUSTOM.clubName || 'SOLARIS FC').toUpperCase().slice(0, 12) || 'SOLARIS FC';
CUSTOM.clubCode = String(CUSTOM.clubCode || 'SOL').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'SOL';
CUSTOM.natName = String(CUSTOM.natName || 'VIETNAM').toUpperCase().slice(0, 12) || 'VIETNAM';
CUSTOM.natCode = String(CUSTOM.natCode || 'VNM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'VNM';
if(!CUSTOM.clubKit || typeof CUSTOM.clubKit !== 'object') CUSTOM.clubKit = Object.assign({}, DEF_CUSTOM.clubKit);
if(!CUSTOM.natKit || typeof CUSTOM.natKit !== 'object') CUSTOM.natKit = Object.assign({}, DEF_CUSTOM.natKit);
function saveCustom(){ store.set('club', CUSTOM); }
function getPlayerShirtNum(){ return CUSTOM ? clamp(CUSTOM.shirtNum || 10, 1, 99) : 10; }
function getPlayerBackName(){ return (CUSTOM && CUSTOM.playerName) ? CUSTOM.playerName : 'STRIKER'; }

function calcKitNumCol(shirt, alt, pat){
  if(!pat && alt && cdist(shirt, alt) >= 115) return alt;
  const avgLum = pat ? (lum(shirt) + lum(alt || '#ffffff')) * 0.5 : lum(shirt);
  if(avgLum > 0.58) return '#111111';
  return cdist(shirt, '#ffd426') > 130 && cdist(alt || shirt, '#ffd426') > 110 ? '#ffd426' : '#ffffff';
}

function makeTeamFromCustom(isNat){
  const src = isNat ? CUSTOM.natKit : CUSTOM.clubKit;
  const code = (isNat ? CUSTOM.natCode : CUSTOM.clubCode) || (isNat ? 'VNM' : 'SOL');
  const name = (isNat ? CUSTOM.natName : CUSTOM.clubName) || (isNat ? 'VIETNAM' : 'SOLARIS FC');
  const shirt = src.shirt || '#d91e2a';
  const alt = src.alt || '#ffffff';
  const shorts = src.shorts || '#ffffff';
  const pat = src.pat || null;
  return {
    code, name, shirt, alt, pat,
    num: calcKitNumCol(shirt, alt, pat),
    shorts,
    socks: shirt,
    sleeve: (!pat && cdist(shirt, alt) > 95 && Math.abs(lum(shirt) - lum(alt)) > 0.25) ? null : null
  };
}
function isNationalTour(def){ return !!(def && (def.id === 'NAT' || def.id === 'WTR')); }

const OPP_CLUB_POOL = [
  ['TIT', 'Titan Utd'], ['VPR', 'Viper City'], ['FAL', 'Falcon SC'], ['KNG', 'Kingsport'],
  ['BLZ', 'Blaze Athletic'], ['STG', 'Stormguard'], ['RVR', 'Riveria FC'], ['VAL', 'Valiant 09'],
  ['DYN', 'Dynamo Crest'], ['Onyx', 'ONY'], ['COB', 'Cobra Metro'], ['AUR', 'Aurora Stars'],
  ['ZEN', 'Zenith Club'], ['LRD', 'Lordsbridge'], ['iron', 'IRF'], ['PHO', 'Phoenix Rovers']
];
const OPP_NAT_POOL = [
  ['AZR', 'Azuria'], ['ORN', 'Oranjia'], ['VLT', 'Valtoria'], ['CRZ', 'Crozaria'],
  ['ALB', 'Albionia'], ['BRV', 'Bravaria'], ['CLN', 'Celestia'], ['VRS', 'Verdesia'],
  ['SLT', 'Solterra'], ['NRD', 'Nordica'], ['KMR', 'Khemara'], ['iber', 'IBR']
];
const OPP_COLORS = ['#f4f4f4', '#14213d', '#f6c33b', '#7b2cbf', '#ff7a1a', '#00a8e8', '#e6194b', '#111111', '#ffbe0b', '#00509d', '#9d0208', '#38b000', '#ff4d6d', '#3a0ca3'];
let lastOppCode = '';

function generateRandomOpponent(me, isNat){
  const playerKit = getPlayerKit(me);
  const avoid = [me.shirt, playerKit.shirt, '#2e8a47'];
  if(me.pat && me.alt) avoid.push(me.alt);
  if(playerKit.pat && playerKit.alt) avoid.push(playerKit.alt);
  if(lastOppShirt) avoid.push(lastOppShirt);

  const cands = shuffle(OPP_COLORS);
  const shirt = pickFar(cands, avoid);
  const pats = [null, null, 'vstripes', 'hoops', 'sash', 'band', 'checker'];
  const pat = pick(pats);
  const altCands = shuffle(['#ffffff', '#111111', '#ffd426', '#00e5ff', '#ff3b44', '#1b4fd8']).filter(c => cdist(c, shirt) >= 120 && cdist(c, playerKit.shirt) >= 90);
  const alt = pat ? (altCands[0] || (lum(shirt) > 0.56 ? '#111111' : '#ffffff')) : '#ffffff';
  const shorts = lum(shirt) > 0.62 ? pick(['#14213d', '#111111', shade(shirt, -0.55)]) : pick(['#ffffff', shirt, '#111111']);
  const socks = Math.random() < 0.65 ? shirt : shorts;

  // Random unique 3-letter opponent code & name
  const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '', name = '';
  if(Math.random() < 0.65){
    const pool = shuffle(isNat ? OPP_NAT_POOL : OPP_CLUB_POOL);
    for(const item of pool){
      const cd = (item[0].length === 3 ? item[0] : item[1]).toUpperCase().slice(0, 3);
      const nm = item[0].length === 3 ? item[1] : (item[0].charAt(0).toUpperCase() + item[0].slice(1) + ' FC');
      if(cd !== me.code && cd !== lastOppCode){ code = cd; name = nm; break; }
    }
  }
  if(!code){
    do {
      code = alpha[(Math.random() * alpha.length) | 0] + alpha[(Math.random() * alpha.length) | 0] + alpha[(Math.random() * alpha.length) | 0];
    } while(code === me.code || code === lastOppCode);
    const suffixes = isNat ? ['United', 'Republic', 'Stars', 'XI'] : ['FC', 'Utd', 'City', 'SC', 'Athletic'];
    name = code + ' ' + pick(suffixes);
  }
  lastOppShirt = shirt;
  lastOppCode = code;
  return {
    code, name, shirt, alt, pat, shorts, socks,
    sleeve: (!pat && Math.random() < 0.35) ? (lum(shirt) > 0.58 ? '#14213d' : '#ffffff') : null,
    num: calcKitNumCol(shirt, alt, pat)
  };
}

function buildKits(me, opp){
  const s = getSkinDef(), pk = getPlayerKit(me), po = Object.assign({ kit: pk, shirtNum: getPlayerShirtNum() }, s.opt || {});
  SPR = {}; for(const k in POSES) SPR[k] = buildSprite(POSES[k], po);
  SPR_HOLD = {}; for(const k in HOLD_POSES) SPR_HOLD[k] = buildSprite(HOLD_POSES[k], po);
  SPR_BACK = {}; for(const k in BPOSE) SPR_BACK[k] = buildSprite(BPOSE[k], Object.assign({}, po, { head: (s.opt && s.opt.backHead) || BACK_HEAD, torso: BACK_TORSO, back: true }));
  const oo = { kit: opp, noNum: true, noBand: true, boots: '#151515', hair: pick(HAIRS), skin: pick(SKINS), rim: 'rgba(255,236,216,.66)' };
  SPR_OPP = { idle: buildSprite(POSES.idle, oo), flap: buildSprite(POSES.flap, oo), slide: buildSprite(SLIDE, oo) };
  const wallHairs = shuffle(HAIRS), wallSkins = shuffle(SKINS);
  SPR_WALL = [0, 1, 2].map(idx => {
    const wo = {
      kit: opp,
      noNum: true,
      noBand: true,
      boots: idx === 1 ? '#f4f4f4' : '#151515',
      hair: wallHairs[idx % wallHairs.length],
      skin: wallSkins[idx % wallSkins.length],
      rim: 'rgba(255,238,218,.68)'
    };
    return {
      guard: buildSprite(WALL_POSES.guard, wo),
      hop: buildSprite(WALL_POSES.hop, wo),
      header: buildSprite(POSES.flap, wo),
      ouch: buildSprite(POSES.ouch, wo)
    };
  });
  const gkCol = (scene && scene.gk) || '#2bd46b';
  const gkKit = { shirt: gkCol, alt: shade(gkCol, -0.35), pat: 'band', num: '#ffffff', shorts: '#111111', socks: '#111111', sleeve: gkCol };
  const gko = { kit: gkKit, noNum: true, noBand: true, boots: '#f6c33b', hair: '#20140e', skin: '#e9b48c', rim: 'rgba(215,252,255,.74)' };
  SPR_GK = { idle: buildSprite(POSES.idle, gko), dive: buildSprite(POSES.flap, gko) };
}

function buildMates(me){
  SPR_MATES = [0, 1, 2, 3].map(() => {
    const o = { kit: me, noBand: true, noNum: true, hair: pick(HAIRS), skin: pick(SKINS) };
    return { idle: buildSprite(POSES.idle, o), flap: buildSprite(POSES.flap, o), dash: buildSprite(POSES.dash, o) };
  });
}

/* ---------- scenes: every match gets its own multi-tier parallax stadium, crowd, kits ---------- */
function buildUpperBowl(S){
  const c = document.createElement('canvas'); c.width = 400; c.height = 110; const g = c.getContext('2d');
  const darkBase = mix(S.stand, '#080e1a', 0.62);
  const rimCol = mix(S.roof, '#8fa6c4', 0.45);
  // Sweeping stadium roof canopy & upper bowl silhouette
  g.fillStyle = darkBase;
  g.beginPath();
  g.moveTo(0, 110);
  for(let x = 0; x <= 400; x += 20){
    const arch = 24 + Math.sin(x / 400 * Math.PI * 2) * 8;
    g.lineTo(x, arch);
  }
  g.lineTo(400, 110);
  g.closePath();
  g.fill();
  // Steel roof arch ribs & catwalk truss
  g.strokeStyle = rimCol; g.lineWidth = 3;
  g.beginPath();
  for(let x = 0; x <= 400; x += 20){
    const arch = 24 + Math.sin(x / 400 * Math.PI * 2) * 8;
    x === 0 ? g.moveTo(x, arch) : g.lineTo(x, arch);
  }
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1.2;
  for(let x = 10; x < 400; x += 25){
    const arch = 24 + Math.sin(x / 400 * Math.PI * 2) * 8;
    g.beginPath(); g.moveTo(x, arch); g.lineTo(x + 8, 56); g.moveTo(x + 12, arch + 1); g.lineTo(x + 2, 56); g.stroke();
  }
  // Distant upper-deck micro-spectators & catwalk rim lights
  for(let y = 60; y < 106; y += 8){
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, y + 3, 400, 2);
    for(let x = 3; x < 400; x += 6){
      if(Math.random() < 0.16) continue;
      g.fillStyle = pick(S.crowd);
      g.globalAlpha = 0.48;
      g.fillRect(x, y, 3.2, 3.5);
    }
  }
  g.globalAlpha = 1;
  for(let x = 18; x < 400; x += 40){
    const arch = 26 + Math.sin(x / 400 * Math.PI * 2) * 8;
    g.fillStyle = S.night ? '#fffbe6' : 'rgba(255,255,255,.65)';
    g.beginPath(); g.arc(x, arch + 5, 2.2, 0, 6.283); g.fill();
  }
  if(S.dim){ g.fillStyle = 'rgba(4,8,20,' + (S.dim * 0.85) + ')'; g.fillRect(0, 0, 400, 110); }
  return c;
}

function buildMidStands(S){
  const c = document.createElement('canvas'); c.width = 400; c.height = 92; const g = c.getContext('2d');
  const midBg = mix(S.stand, '#0e1729', 0.35);
  g.fillStyle = midBg; g.fillRect(0, 8, 400, 84);
  // Concrete tier overhang & VIP skybox glass ribbon
  g.fillStyle = mix(S.roof, '#9fb2c9', 0.35); g.fillRect(0, 0, 400, 8);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 8, 400, 4);
  for(let x = 8; x < 400; x += 50){
    g.fillStyle = S.night ? 'rgba(255,236,170,.52)' : 'rgba(150,215,255,.35)';
    g.fillRect(x, 14, 38, 11);
    g.fillStyle = 'rgba(255,255,255,.22)';
    g.fillRect(x + 2, 15, 14, 3);
  }
  // Club accent fascia strip between tiers
  g.fillStyle = S.home.shirt; g.fillRect(0, 28, 400, 4);
  g.fillStyle = S.led; g.fillRect(0, 32, 400, 1.5);
  for(let y = 40; y < 88; y += 9){
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, y + 3, 400, 2);
    for(let x = 3; x < 400; x += 6){
      if((x % 100) < 10){ g.fillStyle = 'rgba(180,192,208,.22)'; g.fillRect(x, y - 2, 6, 6); continue; }
      if(Math.random() < 0.12) continue;
      g.fillStyle = pick(S.crowd); g.globalAlpha = 0.72;
      g.fillRect(x, y - 2, 4, 4.5);
      g.fillStyle = pick(SKINS); g.fillRect(x + 0.8, y - 4.2, 2.4, 2.2);
    }
  }
  g.globalAlpha = 1;
  if(S.dim){ g.fillStyle = 'rgba(4,8,20,' + (S.dim * 0.9) + ')'; g.fillRect(0, 0, 400, 92); }
  return c;
}

function buildStands(S){
  const c = document.createElement('canvas'); c.width = 400; c.height = 170; const g = c.getContext('2d');
  g.fillStyle = S.stand; g.fillRect(0, 12, 400, 158); g.fillStyle = S.roof; g.fillRect(0, 0, 400, 12);
  g.fillStyle = S.home.shirt; g.fillRect(0, 9, 400, 3);
  g.fillStyle = 'rgba(0,0,0,.32)'; g.fillRect(0, 12, 400, 5);
  const tf = S.tifo;
  for(let y = 28; y < 168; y += 11){
    g.fillStyle = 'rgba(0,0,0,.24)'; g.fillRect(0, y + 4, 400, 2.5);
    for(let x = 2; x < 400; x += 7){
      // Concrete stadium stairway aisles with safety yellow step nosing
      if((x % 133) >= 122){
        g.fillStyle = 'rgba(155,168,184,.28)'; g.fillRect(x - 1, y - 4, 8, 9);
        g.fillStyle = 'rgba(255,212,38,.45)'; g.fillRect(x, y + 3, 6, 1.5);
        continue;
      }
      if(Math.random() < 0.08) continue;
      const jx = x + (Math.random() - 0.5) * 2; let cc = pick(S.crowd);
      if(tf && y >= tf.y0 && y <= tf.y1) cc = tf.kind === 'stripes' ? (Math.floor(x / tf.w) % 2 ? tf.a : tf.b) : ((Math.floor(x / 14) + Math.floor(y / 11)) % 2 ? tf.a : tf.b);
      else if(S.awayX != null && x > S.awayX && x < S.awayX + 70) cc = Math.random() < 0.7 ? S.opp.shirt : (S.opp.pat ? S.opp.alt : '#ffffff');
      g.fillStyle = cc; g.fillRect(jx - 2, y - 3, 5, 6); g.fillStyle = pick(SKINS); g.beginPath(); g.arc(jx + 0.5, y - 5.5, 2.2, 0, 6.283); g.fill();
      if(Math.random() < 0.06){ g.fillStyle = pick(S.crowd); g.fillRect(jx - 1, y - 14, 2, 7); g.fillRect(jx - 4, y - 16, 8.5, 4.5); }
    }
  }
  if(S.dim){ g.fillStyle = 'rgba(4,8,20,' + S.dim + ')'; g.fillRect(0, 0, 400, 170); }
  return c;
}

function updateSceneLabels(S){
  if(!S || !S.def) return;
  S.round = roundName(S.def, S.mi);
  S.board = I18n.t('ledBoard', { tour: tourName(S.def).toUpperCase(), me: S.me.code, opp: S.opp.code, round: S.round.toUpperCase() });
}

function makeScene(def, me, opp, mi){
  const final = mi === MPT - 1;
  const key = final && def.fmt === 'cup' ? 'night' : pick(def.skies);
  const S = Object.assign({ key, def, mi }, SKIES[key]);
  const home = Math.random() < 0.6 ? me : opp; Object.assign(S, { home, me, opp });
  S.stand = mix(shade(home.shirt, -0.6), '#141a26', 0.45); S.roof = mix(home.shirt, '#dfe6ec', 0.72);
  S.dim = S.night ? 0.28 : key === 'dusk' ? 0.14 : (key === 'rain' || key === 'overcast' || key === 'snow') ? 0.08 : 0.02;
  S.pitch = pick(PITCHES); S.stripe = pick([60, 80, 100]);
  const second = home.pat ? home.alt : (lum(home.shorts) > 0.85 && lum(home.shirt) > 0.85 ? home.num : home.shorts);
  S.crowd = [home.shirt, home.shirt, home.shirt, second, '#ffffff', '#111827', shade(home.shirt, 0.3)];
  S.awayX = Math.random() < 0.7 ? 40 + Math.random() * 290 : null;
  if(Math.random() < 0.45){
    const y0 = 52 + 11 * ((Math.random() * 3) | 0);
    S.tifo = { y0, y1: y0 + 33, kind: Math.random() < 0.5 ? 'stripes' : 'check', w: 20 + ((Math.random() * 3) | 0) * 10, a: home.shirt, b: home.pat ? home.alt : (lum(home.shirt) > 0.75 ? home.num : '#ffffff') };
  }
  let led = home.shirt; if(lum(led) < 0.45) led = shade(led, 0.5); if(lum(led) > 0.9) led = '#ffd166'; S.led = led;
  updateSceneLabels(S);
  S.fireworks = final || ((def.id === 'WTR' || def.id === 'CHC') && !!S.night);
  if(def.id === 'WTR' && final) S.fx = 'confetti';
  S.gk = pickFar(['#2bd46b', '#f6c33b', '#ff7ab6', '#9b5de5', '#111111', '#ff8a1f', '#00c2c7'], [me.shirt, opp.shirt]);
  S.upperBowl = buildUpperBowl(S);
  S.midStands = buildMidStands(S);
  S.stands = buildStands(S);
  return S;
}

/* ---------- state & currency ---------- */
const DIAMOND_VALUE = 100;
const REVIVE_COSTS = [1, 2, 4, 6, 8, 10, 12, 14, 16, 18];
const MAX_REVIVES = 10;

let state = 'menu', t = 0, score = 0, scoreFrac = 0, best = store.get('best', 0), posts = 0, dashMeter = 0, shields = 0, streak = 0, trophyRevealK = 1;
let mods = { gap: 0 }, buffs = { magnet: 0, x2: 0, slow: 0 };
let pipes = [], items = [], cards = [], parts = [], texts = [], weather = [], opps = [], tackle = null, looseBall = null;
let cardT = 3, fwT = 1, spawnDelay = 0, needNearFirstPipe = true, scroll = 0, standScroll = 0, deathT = 0, inputLock = 0, flash = 0, flashCol = '#fff', dashTextT = 0, shakeT = 0, shakeMag = 0, newBest = false, toastT = 0, switchT = 0, buffTick = 0;
let party = 0, partySpin = 0, foulT = 0, foulKind = 'pen', nextSpAt = 4, foulCD = 0, SP = null, spawned = 0, nextGoalAt = 7, nextBlueBoltAt = 2, nextOrangeBoltAt = 10, nextDiamondAt = 18, nextVipBoxAt = 26, vipBoxesSpawnedRun = 0, matchInfoT = 0, readyMode = 'first', ribbon = null, trophyT = 0, TR = null, popT = 0;
let blackhole = null, bhCooldown = 0, BH = null, bhExitInvT = 0, bhLaunchT = 0, whiteHoleFx = null;
let hitSlowT = 0, spLockT = 0, dashCombo = 0, adPaused = false, headstartT = 0, vfxT = 0, shopAd2xCooldown = 0;
let skillMove = null, skillTimer = 26, skillCooldown = 0, skillBag = [];
let celebStyle = 'siuuu', celebBag = [], dashBannerTxt = '';

const SKILL_MOVES = ['roulette', 'rainbow', 'stepover', 'rabona', 'juggle_volley', 'slide_dribble'];
const CELEB_STYLES = ['siuuu', 'knee_slide', 'arms_crossed', 'backflip', 'crown_bow'];

function nextSkillId(){
  if(!skillBag.length) skillBag = shuffle(SKILL_MOVES);
  return skillBag.pop();
}
function nextCelebStyle(){
  if(!celebBag.length) celebBag = shuffle(CELEB_STYLES);
  return celebBag.pop();
}
let path = [], tourIdx = 0, season = 1, TOUR = null, MATCH = null, scene = null, prevScene = null, run = null;
const tut = { jumpDone: store.get('tutJump', false), fade: 1, dashDone: store.get('tutDash', false), dashOn: false };
let CAREER = store.get('career', { goals: 0, posts: 0, coins: 0, diamonds: 0, ach: [], cups: {}, claimedAch: [] });
if(!CAREER || typeof CAREER.goals !== 'number') CAREER = { goals: 0, posts: 0, coins: 0, diamonds: 0, ach: [], cups: {}, claimedAch: [] };
if(typeof CAREER.coins !== 'number') CAREER.coins = 0;
if(typeof CAREER.posts !== 'number') CAREER.posts = 0;
if(!Array.isArray(CAREER.ach)) CAREER.ach = [];
if(!CAREER.cups || typeof CAREER.cups !== 'object') CAREER.cups = {};
if(!Array.isArray(CAREER.claimedAch)) CAREER.claimedAch = [];
if(typeof CAREER.bhClears !== 'number') CAREER.bhClears = 0;
// Migrate legacy tournament IDs seamlessly into the 7 new Championship IDs
{
  const legMap = { CST: 'PRM', DPL: 'PRM', PXS: 'RYL', SLV: 'RYL', PRA: 'RYL', CRW: 'RYL', NSH: 'NAT', STC: 'CHC' };
  let migrated = false;
  for(const oldId in legMap){
    if(CAREER.cups[oldId] > 0){
      const nid = legMap[oldId];
      CAREER.cups[nid] = (CAREER.cups[nid] || 0) + CAREER.cups[oldId];
      delete CAREER.cups[oldId];
      migrated = true;
    }
  }
  if(migrated) store.set('career', CAREER);
}
let unopenedVipBoxes = Math.max(0, Math.floor(store.get('unopenedVipBoxes', 0) || 0));
function saveUnopenedVipBoxes(){
  unopenedVipBoxes = Math.max(0, Math.floor(unopenedVipBoxes || 0));
  store.set('unopenedVipBoxes', unopenedVipBoxes);
}
function addUnopenedVipBoxes(n){
  if(!n) return;
  unopenedVipBoxes = Math.max(0, Math.floor(unopenedVipBoxes + n));
  saveUnopenedVipBoxes();
  if(run && n > 0) run.runBoxesEarned = (run.runBoxesEarned || 0) + n;
  hud();
  refreshMenuStats();
  if(state === 'over') renderGameOverUI();
}
let activeRunBoosts = { shield: false, headstart: false, magnet: false };
{
  const savedDia = store.get('diamonds', null);
  if(typeof CAREER.diamonds !== 'number'){
    CAREER.diamonds = typeof savedDia === 'number' ? Math.max(0, Math.floor(savedDia)) : 0;
  } else if(typeof savedDia === 'number' && savedDia > CAREER.diamonds){
    CAREER.diamonds = Math.floor(savedDia);
  }
  store.set('diamonds', CAREER.diamonds);
  store.set('career', CAREER);
}
function syncAllWallets(){
  const c = Math.max(0, Math.floor(CAREER.coins || 0));
  const d = Math.max(0, Math.floor(CAREER.diamonds || 0));
  if($('hudCoins')) $('hudCoins').textContent = I18n.t('coinsBadge', { n: c });
  if($('hudDiamonds')) $('hudDiamonds').textContent = I18n.t('diamondsBadge', { n: d });
  if($('menuCoins')) $('menuCoins').textContent = c;
  if($('menuDiamonds')) $('menuDiamonds').textContent = d;
  if($('ovWalletCoins')) $('ovWalletCoins').textContent = c;
  if($('ovWalletDiamonds')) $('ovWalletDiamonds').textContent = d;
  if($('rvWalletCoins')) $('rvWalletCoins').textContent = c;
  if($('rvWalletDiamonds')) $('rvWalletDiamonds').textContent = d;
  if($('shopCoins')) $('shopCoins').textContent = c;
  if($('shopDiamonds')) $('shopDiamonds').textContent = d;
  if($('trCoins')) $('trCoins').textContent = c;
  if($('trDiamonds')) $('trDiamonds').textContent = d;
}
function saveCurrencies(){
  CAREER.coins = Math.max(0, Math.floor(CAREER.coins || 0));
  CAREER.diamonds = Math.max(0, Math.floor(CAREER.diamonds || 0));
  store.set('diamonds', CAREER.diamonds);
  store.set('career', CAREER);
  syncAllWallets();
}
const off = { y: 120, on: false, warn: 0, t: 10, flag: false };
const P = { x: 112, y: H * 0.42, vy: 0, r: 15, rot: 0, spinT: 0, poseT: 0, inv: 0, flapT: 0, kickT: 0, readyY: H * 0.42 };

function buildPath(){ return TOURS.slice(); }
function startTournament(){
  const def = path[tourIdx];
  const me = makeTeamFromCustom(isNationalTour(def));
  TOUR = { def, me, mi: 0 };
  setMatch(0, false);
}
function showMatchMeta(){
  matchInfoT = 0;
  const el = $('hudMatchMeta');
  if(el){ el.hidden = true; el.classList.remove('fading'); }
}
function flashScoreboard(){
  const card = $('hudMatchCard');
  if(!card) return;
  card.classList.remove('goal-flash');
  void card.offsetWidth;
  card.classList.add('goal-flash');
  clearTimeout(card._gfT);
  card._gfT = setTimeout(() => card.classList.remove('goal-flash'), 440);
}
function setMatch(mi, fade){
  const Tn = TOUR; Tn.mi = mi;
  Tn.me = makeTeamFromCustom(isNationalTour(Tn.def));
  const opp = generateRandomOpponent(Tn.me, isNationalTour(Tn.def));
  MATCH = { opp, goals: 0, posts: 0 };
  if(fade && scene){ prevScene = scene; switchT = 2.6; } else { prevScene = null; switchT = 0; }
  scene = makeScene(Tn.def, Tn.me, opp, mi);
  weather = makeWeather(scene.fx);
  buildKits(Tn.me, opp);
  showMatchMeta(3.2);
  hud();
}
function newRun(){
  run = {
    goals: 0, normal: 0, pen: 0, fk: 0, bolts: 0, dashes: 0,
    coins: 0, diamonds: 0, shards: {}, runBoxesEarned: 0, revives: 0, revived: false,
    coinsDoubled: false, diamondsDoubledAmt: 0,
    cups: [], newCups: [], matches: 0, bestMatch: 0, closeOut: false, ach: [], newAch: []
  };
}
function pulseWalletEl(el){
  if(!el) return;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
  clearTimeout(el._popT);
  el._popT = setTimeout(() => el.classList.remove('pop'), 180);
}
function addCoins(n, x, y, raw, extraPct){
  if(!n) return 0;
  const mult = raw ? 1 : getCoinMult(extraPct);
  const amt = raw ? n : Math.max(1, mult > 1.001 ? Math.ceil(n * mult - 1e-6) : Math.round(n * mult));
  CAREER.coins = Math.max(0, (CAREER.coins || 0) + amt);
  if(run && (!raw || raw === 'run') && amt > 0) run.coins += amt;
  saveCurrencies();
  if($('hudCoins') && amt > 0) pulseWalletEl($('hudCoins'));
  if(x != null && y != null && amt > 0) addText(x, y, '+' + amt + ' 🪙', '#ffd700', 15, 1.15);
  return amt;
}
function addDiamonds(n, x, y, trackInRun){
  if(!n) return;
  const amt = Math.round(n);
  CAREER.diamonds = Math.max(0, (CAREER.diamonds || 0) + amt);
  if(run && trackInRun && amt > 0) run.diamonds = (run.diamonds || 0) + amt;
  saveCurrencies();
  if($('hudDiamonds') && amt > 0) pulseWalletEl($('hudDiamonds'));
  if(x != null && y != null) addText(x, y, (amt > 0 ? '+' : '') + amt + ' 💎', '#62fff2', 17, 1.25);
}

/* ---------- 15 Football Honours (with 1-time CLAIM rewards & progress bars) ---------- */
const totalCareerCups = c => Object.values((c && c.cups) || {}).reduce((s, n) => s + (n || 0), 0);
const ACH = [
  { id: 'first', ic: '⚽', reward: { kind: 'coin', amt: 60 }, test: r => r.goals >= 1, prog: (r, c) => [Math.min(1, Math.max(c.goals || 0, r ? r.goals : 0)), 1] },
  { id: 'hat', ic: '🎩', reward: { kind: 'coin', amt: 100 }, test: r => r.bestMatch >= 3, prog: (r) => [Math.min(3, r ? r.bestMatch : 0), 3] },
  { id: 'dash', ic: '🔥', reward: { kind: 'dia', amt: 1 }, test: r => r.dashes >= 25, prog: (r) => [Math.min(25, r ? r.dashes : 0), 25] },
  { id: 'boot', ic: '👟', reward: { kind: 'dia', amt: 1 }, test: r => r.goals >= 15, prog: (r) => [Math.min(15, r ? r.goals : 0), 15] },
  { id: 'goat', ic: '🐐', reward: { kind: 'dia', amt: 3 }, test: (r, c) => r.cups.some(x => x.id === 'WTR') || ((c.cups && c.cups.WTR) || 0) > 0, prog: (r, c) => [Math.min(1, ((c.cups && c.cups.WTR) || 0) > 0 ? 1 : 0), 1] },
  { id: 'pen3', ic: '🧊', reward: { kind: 'coin', amt: 120 }, test: r => r.pen >= 3, prog: (r) => [Math.min(3, r ? r.pen : 0), 3] },
  { id: 'fk', ic: '🌀', reward: { kind: 'coin', amt: 80 }, test: r => r.fk >= 1, prog: (r) => [Math.min(1, r ? r.fk : 0), 1] },
  { id: 'qbv', ic: '🎯', reward: { kind: 'dia', amt: 2 }, test: r => r.cups.length >= 2 || r.goals >= 25, prog: (r) => [Math.min(25, r ? r.goals : 0), 25] },
  { id: 'bt', ic: '⚡', reward: { kind: 'dia', amt: 1 }, test: r => r.bolts >= 100, prog: (r) => [Math.min(100, r ? r.bolts : 0), 100] },
  { id: 'close', ic: '⏱️', reward: { kind: 'coin', amt: 100 }, test: r => r.closeOut || r.matches >= 3, prog: (r) => [Math.min(3, r ? (r.closeOut ? 3 : r.matches) : 0), 3] },
  { id: 'cup1', ic: '🏆', reward: { kind: 'dia', amt: 1 }, test: (r, c) => r.cups.length >= 1 || totalCareerCups(c) >= 1, prog: (r, c) => [Math.min(1, Math.max(totalCareerCups(c), r ? r.cups.length : 0)), 1] },
  { id: 'con', ic: '🌌', reward: { kind: 'dia', amt: 1 }, test: (r, c) => r.cups.some(x => x.id === 'CON') || ((c.cups && c.cups.CON) || 0) > 0 || (c.bhClears || 0) >= 1, prog: (r, c) => [Math.min(1, (((c.cups && c.cups.CON) || 0) > 0 || (c.bhClears || 0) >= 1) ? 1 : 0), 1] },
  { id: 'stc', ic: '🛡️', reward: { kind: 'dia', amt: 2 }, test: (r, c) => (c.goals || 0) >= 100 || r.cups.some(x => x.id === 'CHC') || ((c.cups && c.cups.CHC) || 0) > 0, prog: (r, c) => [Math.min(100, c.goals || 0), 100] },
  { id: 'dyn', ic: '👑', reward: { kind: 'dia', amt: 2 }, test: (r, c) => r.cups.length >= 5 || totalCareerCups(c) >= 5, prog: (r, c) => [Math.min(5, Math.max(totalCareerCups(c), r ? r.cups.length : 0)), 5] },
  { id: 'k1', ic: '🏅', reward: { kind: 'dia', amt: 5 }, test: (r, c) => (c.goals || 0) >= 1000, prog: (r, c) => [Math.min(1000, c.goals || 0), 1000] }
];
const achName = id => I18n.t('ach_' + id + '_name');
const achDesc = id => I18n.t('ach_' + id + '_desc');
const RANK_ORDER = ['goat', 'dyn', 'stc', 'k1', 'con', 'qbv', 'bt', 'dash', 'boot', 'cup1', 'hat', 'pen3', 'fk', 'close', 'first'];
function countClaimableAch(){
  return ACH.filter(a => CAREER.ach.includes(a.id) && !CAREER.claimedAch.includes(a.id)).length;
}
function fmtAchReward(rw){
  return rw.kind === 'dia' ? (`+${rw.amt} 💎`) : (`+${rw.amt} 🪙`);
}

/* Unified Slim Top-Edge Pill Toast (<= 34px, slides down 1.6s, never blocks gameplay) */
let slimQueue = [], slimToastT = 0;
function pushSlimToast(ic, title, desc, tone){
  slimQueue.push({ ic: ic || '★', title: title || '', desc: desc || '', tone: tone || 'ach' });
  if(slimQueue.length > 5) slimQueue.shift();
}
function hideSlimToast(){
  slimToastT = 0;
  if($('slimToast')) $('slimToast').hidden = true;
}
function achTick(dt){
  if(slimToastT > 0){
    slimToastT -= dt;
    if(slimToastT <= 0 && $('slimToast')) $('slimToast').hidden = true;
    return;
  }
  if(slimQueue.length && state !== 'over' && state !== 'menu'){
    const q = slimQueue.shift();
    const el = $('slimToast');
    if(!el) return;
    if($('slimToastIc')) $('slimToastIc').textContent = q.ic;
    if($('slimToastTitle')) $('slimToastTitle').textContent = q.title;
    if($('slimToastDesc')) $('slimToastDesc').textContent = q.desc;
    el.className = 'slim-toast tone-' + (q.tone || 'ach');
    el.hidden = true; void el.offsetWidth; el.hidden = false;
    slimToastT = 1.5;
    if(q.tone === 'ach') sfx.ach();
  }
}

function checkAch(silent){
  if(!run) return;
  for(const a of ACH){
    if(run.ach.includes(a.id)) continue;
    if(a.test(run, CAREER)){
      run.ach.push(a.id);
      const fresh = !CAREER.ach.includes(a.id);
      if(fresh){ CAREER.ach.push(a.id); run.newAch.push(a.id); store.set('career', CAREER); }
      if(!silent) pushSlimToast(a.ic || '🏆', I18n.t(fresh ? 'achNew' : 'achAgain'), achName(a.id), 'ach');
    }
  }
}

/* ---------- random milestone gifts (instant) ---------- */
const BOLT_SVG = '<path d="M13 2 4 14h7l-2 8 9-12h-7z"/>';
const ICONS = {
  armband: '<path d="M3 8h18v8H3z" opacity=".35"/><path d="M14.5 9.2A4 4 0 1 0 14.5 14.8l-1.2-1.3a2.2 2.2 0 1 1 0-3z"/>',
  fulldash: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4.5 2-7 2 1 3 3 3 5 1.5-2 1-6 1-10z"/>',
  magnet: '<path d="M4 3h5v9a3 3 0 0 0 6 0V3h5v9a8 8 0 0 1-16 0z"/>',
  x2: '<text x="12" y="17" text-anchor="middle" font-size="13" font-weight="700" font-family="sans-serif">x2</text>',
  slow: '<circle cx="12" cy="13" r="8" fill="none" stroke="#0b110d" stroke-width="2.4"/><path d="M11 8h2v5.5l3.5 2-1 1.7L11 14.6z"/><rect x="9" y="1.5" width="6" height="2.5" rx="1"/>',
  boot: '<path d="M5 3h7v9l9 3c2 .6 2 4 0 4H4c-1 0-1.5-.8-1.5-1.7L5 3z"/><rect x="3" y="20" width="19" height="2" rx="1"/>',
  boltrain: '<path d="M8 1 2 9h4l-1 5 6-8H7zM18 6l-5 7h4l-1 5 5-7h-4z"/>',
  orange: BOLT_SVG,
  bonus: '<text x="12" y="17" text-anchor="middle" font-size="12" font-weight="700" font-family="sans-serif">+5</text>'
};
const GIFTS = [
  { id: 'armband', w: 3, ok: () => shields < getMaxShields(), apply(){ shields++; } },
  { id: 'fulldash', w: 3, ok: () => dashMeter < DASH_MAX - 1e-4, apply(){ dashMeter = DASH_MAX; } },
  { id: 'magnet', w: 3, apply(){ buffs.magnet = 10; } },
  { id: 'x2', w: 2, apply(){ buffs.x2 = 10; } },
  { id: 'slow', w: 2, apply(){ buffs.slow = 6; } },
  { id: 'boot', w: 2, ok: () => mods.gap < 30, apply(){ mods.gap += 10; } },
  { id: 'boltrain', w: 2, apply(){
    for(let i = 0; i < 3; i++){
      const tx = W + 42 + i * 48;
      const ty = clamp(safeCorridorYAt(tx) - Math.sin(i / 2 * Math.PI) * 14, 82, GROUND - 70);
      if(isSafeItemSpot(tx, ty, 26)) items.push({ x: tx, y: ty, kind: 'b', bob: i * 0.9, got: false });
    }
  } },
  { id: 'orange', w: 1, apply(){
    const tx = W + 64;
    const ty = clamp(safeCorridorYAt(tx), 84, GROUND - 72);
    if(isSafeItemSpot(tx, ty, 26)) items.push({ x: tx, y: ty, kind: 'o', bob: 1.5, got: false });
  } },
  { id: 'bonus', w: 2, apply(){ addScore(5); } }
];
const BUFFMAX = { magnet: 10, x2: 10, slow: 6 };
let lastGift = '';

function giveGift(){
  const pool = GIFTS.filter(g => g.id !== lastGift && (!g.ok || g.ok()));
  let r = Math.random() * pool.reduce((a, g) => a + g.w, 0), pk = pool[0];
  for(const g of pool){ r -= g.w; if(r <= 0){ pk = g; break; } }
  lastGift = pk.id; pk.apply(); sfx.gift();
  burst(P.x, P.y, '#f6c33b', 20, 180); parts.push({ type: 'ring', x: P.x, y: P.y, life: 0.45, max: 0.45 });
  pushSlimToast('🎁', I18n.t('gift_' + pk.id + '_name'), I18n.t('gift_' + pk.id + '_desc'), 'gift');
  hud();
}

/* ---------- HUD ---------- */
function show(id){ ['scrMenu', 'scrRevive', 'scrOver', 'scrPause'].forEach(s => { if($(s)) $(s).hidden = (s !== id); }); }
const cellsEl = $('cells'); for(let i = 0; i < PPM; i++) cellsEl.appendChild(document.createElement('i'));

function hud(){
  $('score').textContent = score; $('score').classList.toggle('x2', buffs.x2 > 0);
  if(TOUR && MATCH && scene){
    $('tourName').textContent = tourName(TOUR.def) + (season > 1 ? I18n.t('seasonSuffix', { season }) : '');
    $('matchLine').textContent = I18n.t('matchLine', { m: TOUR.mi + 1, total: MPT, round: scene.round });
    [...cellsEl.children].forEach((c, i) => c.classList.toggle('on', i < MATCH.posts));
    $('sbMeC').textContent = TOUR.me.code;
    if($('sbMeP')) $('sbMeP').textContent = '#' + getPlayerShirtNum() + ' ' + getPlayerBackName().slice(0, 7);
    $('sbOpC').textContent = MATCH.opp.code; $('sbG').textContent = MATCH.goals + ' – 0';
    $('sbMe').style.background = kitCss(getPlayerKit(TOUR.me)); $('sbOp').style.background = kitCss(MATCH.opp);
  }
  $('shields').innerHTML = shields ? ('<span class="band">C</span> ×' + shields) : '';
  if($('hudVipBox')){
    const vb = unopenedVipBoxes || 0;
    $('hudVipBox').hidden = vb <= 0;
    $('hudVipBox').textContent = vb > 0 ? ('🎁 ×' + vb) : '';
  }
  syncAllWallets();
  const full = dashMeter >= DASH_MAX - 1e-4;
  const pct = Math.min(100, Math.round(dashMeter / DASH_MAX * 100));
  const dispDash = Math.min(DASH_MAX, Math.floor(dashMeter + 1e-4));
  if(full && !tut.dashDone) tut.dashOn = true;
  $('btnDash').style.setProperty('--p', pct);
  $('btnDash').classList.toggle('ready', full);
  $('dashHint').textContent = full ? I18n.t('dashPress') : dispDash + '/' + DASH_MAX;
  $('hudSiuBar').classList.toggle('ready', full);
  $('hudSiuFill').style.width = pct + '%';
  $('hudSiuNum').textContent = full ? I18n.t('dashPress') : dispDash + '/' + DASH_MAX;
  const hasGoalTarget = !!findShootTarget();
  $('btnShoot').classList.toggle('target', hasGoalTarget && !ballFx);
  $('btnShoot').classList.toggle('cooldown', !!ballFx);
  renderBuffs();
}

function renderBuffs(){
  let h = '';
  for(const k in buffs) if(buffs[k] > 0) h += '<div class="buff">' + I18n.t('buff_' + k) + ' ' + Math.ceil(buffs[k]) + 's<i style="width:' + (buffs[k] / BUFFMAX[k] * 100) + '%"></i></div>';
  $('buffs').innerHTML = h;
}
function bump(){ const s = $('score'); s.classList.add('bump'); setTimeout(() => s.classList.remove('bump'), 110); }
function addScore(n){
  if(!n) return 0;
  const mult = (buffs.x2 > 0 ? 2 : 1) * getScoreGearMult();
  const exact = n * mult + scoreFrac;
  const whole = Math.max(1, Math.floor(exact + 1e-6));
  scoreFrac = Math.max(0, exact - whole);
  score += whole;
  bump();
  return whole;
}
function shake(d, m){ if(reduced) return; shakeT = d; shakeMag = m; }
function addText(x, y, text, col, size, life){
  const baseSz = size || 18;
  const effSz = isCompactView ? Math.max(11, Math.round(baseSz * 0.8)) : baseSz;
  const effY = isCompactView ? clamp(y, 74, GROUND - 72) : y;
  texts.push({ x, y: effY, text, col: col || '#fff7df', size: effSz, life: life || 0.9, max: life || 0.9 });
}
function pushPart(p, prio){
  const limit = isCompactView ? Math.round(MAX_PARTS * 0.5) : MAX_PARTS;
  if(parts.length >= limit){
    if(!prio) return;
    parts.shift();
  }
  parts.push(p);
}
function burst(x, y, col, n, sp){
  const cap = Math.max(4, Math.round(Math.min(n, 24) * (isCompactView ? 0.5 : 1)));
  for(let i = 0; i < cap; i++){
    const a = Math.random() * 6.283, v = (sp || 160) * (0.4 + Math.random());
    pushPart({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.48, max: 0.48, col, s: 3 }, true);
  }
}

/* Continuous ball trail & burst VFX (10 distinct geometric styles, strictly budgeted for 60 FPS) */
function emitBallTrail(x, y, power, ballId){
  const id = ballId || SHOP.ball || 'classic';
  const k = power || 1;
  const sMul = Math.min(1.55, k);
  if(id === 'classic'){
    pushPart({ x, y, vx: -85 * k, vy: (Math.random() - 0.5) * 18, life: 0.18, max: 0.18, col: 'rgba(255,255,255,.52)', s: 2.2 * sMul, g: 0 });
    return;
  }
  if(id === 'fire'){
    // Teardrop curling flame tongues + swirling embers
    pushPart({ type: 'flame', x: x + (Math.random() - 0.5) * 4, y: y + (Math.random() - 0.5) * 4, vx: -72 - Math.random() * 58 * k, vy: -22 - Math.random() * 44, rot: (Math.random() - 0.5) * 0.5, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#ff5500' : '#ffb703', s: 6.5 * sMul, g: -85 });
    if(Math.random() < 0.45 * k) pushPart({ type: 'star', x: x - 3, y, vx: -55, vy: -32 + Math.sin(t * 22) * 35, life: 0.32, max: 0.32, col: '#ffe875', s: 2.8, g: -35 });
    return;
  }
  if(id === 'volt'){
    // Multi-bend zigzag lightning arcs
    pushPart({ type: 'zigzag', x, y, vx: -55 - Math.random() * 48, vy: (Math.random() - 0.5) * 68, rot: (Math.random() - 0.5) * 0.9, life: 0.21, max: 0.21, col: Math.random() < 0.4 ? '#ffffff' : '#38c6ff', s: 12 * sMul, g: 0 });
    return;
  }
  if(id === 'frost'){
    // Slowly rotating 6-point snowflakes + sharp angular ice shards
    if(Math.random() < 0.55){
      pushPart({ type: 'snowflake', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -48 - Math.random() * 28, vy: 12 + Math.random() * 24, rot: Math.random() * 6.28, life: 0.52, max: 0.52, col: '#e6ffff', s: 4.8 * sMul, g: 24 });
    } else {
      pushPart({ type: 'iceShard', x, y, vx: -74 - Math.random() * 42, vy: (Math.random() - 0.5) * 30, rot: Math.atan2((Math.random() - 0.5) * 30, -80), life: 0.36, max: 0.36, col: '#5ce6ff', s: 6.5 * sMul, g: 12 });
    }
    return;
  }
  if(id === 'gold'){
    // 4-point sparkling stars + flowing metallic gold ribbon segments
    pushPart({ type: 'ribbon', x, y, vx: -84 * k, vy: Math.sin(t * 14) * 18, life: 0.32, max: 0.32, col: '#ffd426', s: 10 * sMul, g: 0 });
    if(Math.random() < 0.55 * k) pushPart({ type: 'star', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: -55 - Math.random() * 35, vy: (Math.random() - 0.5) * 40, life: 0.42, max: 0.42, col: Math.random() < 0.45 ? '#fff8cc' : '#f6c33b', s: 4.6 * sMul, g: 14 });
    return;
  }
  if(id === 'plasma'){
    // Dissolving neon pixel grid squares + digital pulse wave
    pushPart({ type: 'pixelGrid', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: -68 * k, vy: (Math.random() - 0.5) * 36, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#00f5ff' : '#d24dff', s: 5.5 * sMul, g: 0 });
    if(Math.random() < 0.4 * k) pushPart({ type: 'holo', x, y, vx: -72 * k, vy: 0, life: 0.28, max: 0.28, col: Math.random() < 0.5 ? '#c74bff' : '#00f5ff', s: 7.5 * sMul, g: 0 });
    return;
  }
  if(id === 'galaxy'){
    // Multicolored cosmic nebula clouds + sparkling orbit stars
    pushPart({ type: 'star', x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, vx: -52 - Math.random() * 38, vy: (Math.random() - 0.5) * 34, life: 0.46, max: 0.46, col: pick(['#ffffff', '#c77dff', '#72efdd', '#ffd166']), s: 4.2 * sMul, g: 0 });
    if(Math.random() < 0.42 * k) pushPart({ type: 'smoke', x: x - 3, y, vx: -42, vy: (Math.random() - 0.5) * 18, life: 0.4, max: 0.4, col: Math.random() < 0.5 ? 'rgba(138,56,232,.38)' : 'rgba(56,214,226,.3)', s: 6.5, g: 0 });
    return;
  }
  if(id === 'diamond'){
    // Refracting white-cyan diamond prism shards
    pushPart({ type: 'prism', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: -58 - Math.random() * 44, vy: (Math.random() - 0.5) * 34, rot: Math.random() * 6.28, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#ffffff' : '#48f5e2', s: 5.2 * sMul, g: 10 });
    return;
  }
  if(id === 'dragon'){
    // Undulating red-gold dragon energy ribbon segments
    pushPart({ type: 'dragonSeg', x, y, vx: -86 * k, vy: Math.sin(t * 18) * 36, life: 0.36, max: 0.36, col: Math.random() < 0.5 ? '#ff3b1f' : '#ffd426', s: 8 * sMul, g: -15 });
    return;
  }
  if(id === 'supernova_core'){
    // Solar flare tongues + blazing supernova stardust
    pushPart({ type: 'flame', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: -72 * k, vy: (Math.random() - 0.5) * 44, rot: (Math.random() - 0.5) * 0.8, life: 0.36, max: 0.36, col: Math.random() < 0.5 ? '#ffe44d' : '#ff52d9', s: 7.2 * sMul, g: 0 });
    if(Math.random() < 0.5 * k) pushPart({ type: 'star', x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, vx: -58, vy: (Math.random() - 0.5) * 40, life: 0.46, max: 0.46, col: pick(['#ffffff', '#ffe44d', '#ff52d9']), s: 5 * sMul, g: 0 });
    return;
  }
  if(id === 'void_lightning'){
    // Crisscrossing gold-violet void lightning + dark spatial rift tears on shots!
    pushPart({ type: 'zigzag', x: x + (Math.random() - 0.5) * 7, y: y + (Math.random() - 0.5) * 7, vx: -60 - Math.random() * 44 * k, vy: (Math.random() - 0.5) * 65, rot: (Math.random() - 0.5) * 1.1, life: 0.24, max: 0.24, col: Math.random() < 0.48 ? '#ffe44d' : '#c74bff', s: 13 * sMul, g: 0 });
    if(k >= 1.3 && Math.random() < 0.62){
      pushPart({ type: 'rift', x, y, vx: -28, vy: 0, rot: (Math.random() - 0.5) * 0.7, life: 0.42, max: 0.42, col: '#c74bff', s: 13 * sMul, g: 0 }, true);
    }
    return;
  }
  if(id === 'retro_leather'){
    pushPart({ type: 'smoke', x, y, vx: -68 * k, vy: (Math.random() - 0.5) * 20, life: 0.24, max: 0.24, col: 'rgba(212,154,106,.45)', s: 3.4 * sMul, g: 14 });
    return;
  }
  if(id === 'pixel_8bit'){
    pushPart({ type: 'pixelGrid', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -72 * k, vy: (Math.random() - 0.5) * 22, life: 0.26, max: 0.26, col: Math.random() < 0.5 ? '#5ce1ff' : '#ffffff', s: 4.5 * sMul, g: 0 });
    return;
  }
  if(id === 'emerald_leaf'){
    pushPart({ type: 'petal', x, y, vx: -58 * k, vy: -8 + Math.random() * 28, rot: Math.random() * 6.28, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#34e865' : '#8affb3', s: 4.8 * sMul, g: 24 });
    return;
  }
  if(id === 'neon_pulse'){
    pushPart({ type: 'holo', x, y, vx: -74 * k, vy: 0, life: 0.26, max: 0.26, col: Math.random() < 0.5 ? '#00f5ff' : '#ff2e93', s: 6.5 * sMul, g: 0 });
    return;
  }
  if(id === 'ocean_wave'){
    pushPart({ type: 'ribbon', x, y, vx: -78 * k, vy: Math.sin(t * 15) * 24, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#38bdf8' : '#a5f3fc', s: 9 * sMul, g: 10 });
    return;
  }
  if(id === 'sakura_petal'){
    pushPart({ type: 'petal', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -52 * k, vy: 10 + Math.random() * 22, rot: Math.random() * 6.28, life: 0.52, max: 0.52, col: Math.random() < 0.5 ? '#ff8fab' : '#ffe5ec', s: 5.2 * sMul, g: 18 });
    return;
  }
  if(id === 'toxic_acid'){
    pushPart({ type: 'smoke', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -62 * k, vy: -14 + Math.random() * 28, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? 'rgba(163,255,18,.52)' : 'rgba(64,192,32,.42)', s: 4.8 * sMul, g: -16 });
    return;
  }
  if(id === 'lava_magma'){
    pushPart({ type: 'flame', x, y, vx: -68 * k, vy: -18 - Math.random() * 34, rot: -0.35, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#ff5400' : '#ff9500', s: 6 * sMul, g: -65 });
    return;
  }
  if(id === 'ghost_wisp'){
    pushPart({ type: 'smoke', x, y, vx: -58 * k, vy: Math.sin(t * 14) * 20, life: 0.38, max: 0.38, col: Math.random() < 0.5 ? 'rgba(94,242,214,.42)' : 'rgba(155,120,255,.35)', s: 5.2 * sMul, g: -12 });
    return;
  }
  if(id === 'meteor_rock'){
    pushPart({ type: 'comet', x, y, vx: -105 * k, vy: (Math.random() - 0.5) * 24, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#ff8c24' : '#ffd166', s: 12 * sMul, g: 16 });
    return;
  }
  if(id === 'crystal_ice'){
    pushPart({ type: 'iceShard', x, y, vx: -72 * k, vy: (Math.random() - 0.5) * 26, rot: Math.random() * 6.28, life: 0.38, max: 0.38, col: Math.random() < 0.5 ? '#7fe8ff' : '#ffffff', s: 5.8 * sMul, g: 12 });
    return;
  }
  if(id === 'royal_ruby'){
    pushPart({ type: 'prism', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -62 * k, vy: (Math.random() - 0.5) * 28, rot: Math.random() * 6.28, life: 0.4, max: 0.4, col: Math.random() < 0.5 ? '#ff3366' : '#ffd426', s: 5 * sMul, g: 10 });
    return;
  }
  if(id === 'solar_flare'){
    pushPart({ type: 'comet', x, y, vx: -92 * k, vy: (Math.random() - 0.5) * 26, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#ffd426' : '#ff7b00', s: 13 * sMul, g: 0 });
    if(Math.random() < 0.42 * k) pushPart({ type: 'star', x, y, vx: -58, vy: (Math.random() - 0.5) * 32, life: 0.36, max: 0.36, col: '#fff7c2', s: 3.8 * sMul, g: 0 });
    return;
  }
  if(id === 'phoenix_heart'){
    pushPart({ type: 'feather', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -66 * k, vy: -16 + Math.random() * 28, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#ffd426' : '#ff4d1a', s: 6.8 * sMul, g: -20 });
    return;
  }
  if(id === 'blackhole_singularity'){
    pushPart({ type: 'rift', x, y, vx: -55 * k, vy: (Math.random() - 0.5) * 22, rot: t * 4, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#c74bff' : '#48f5e2', s: 9.5 * sMul, g: 0 });
    return;
  }
  if(id === 'prism_infinity'){
    const rc = pick(['#ff5c93', '#ffe44d', '#58fff0', '#c77dff', '#ffffff']);
    pushPart({ type: 'prism', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -70 * k, vy: (Math.random() - 0.5) * 30, rot: Math.random() * 6.28, life: 0.42, max: 0.42, col: rc, s: 5.5 * sMul, g: 0 });
    if(k >= 1.3) pushPart({ type: 'comet', x, y, vx: -115, vy: (Math.random() - 0.5) * 20, life: 0.26, max: 0.26, col: rc, s: 14 * sMul, g: 0 });
  }
}

const ghostTintCache = new WeakMap();
function getTintedSilhouette(spr, color){
  if(!spr) return null;
  let byCol = ghostTintCache.get(spr);
  if(!byCol){ byCol = {}; ghostTintCache.set(spr, byCol); }
  if(byCol[color]) return byCol[color];
  const c = document.createElement('canvas');
  c.width = spr.width; c.height = spr.height;
  const g2 = c.getContext('2d');
  g2.imageSmoothingEnabled = false;
  g2.drawImage(spr, 0, 0);
  g2.globalCompositeOperation = 'source-in';
  g2.fillStyle = color;
  g2.fillRect(0, 0, c.width, c.height);
  byCol[color] = c;
  return c;
}
function pushGhostPart(list, obj, isGame){
  let cnt = 0, oldestIdx = -1;
  for(let i = 0; i < list.length; i++){
    if(list[i].type === 'ghost'){
      if(oldestIdx === -1) oldestIdx = i;
      cnt++;
    }
  }
  while(cnt >= 2 && oldestIdx !== -1){
    list.splice(oldestIdx, 1);
    cnt--;
    oldestIdx = list.findIndex(p => p.type === 'ghost');
  }
  if(isGame) pushPart(obj, true);
  else pushShopPart(obj);
}

/* Premium & Super VIP skin VFX (distinct visual identity per Kit) */
function emitSkinFlap(){
  const id = SHOP.skin;
  if(id === 'royal'){
    // Small sparkling golden stars popping out on every jump
    for(let i = 0; i < 4; i++) pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 20, y: P.y + 8 + (Math.random() - 0.5) * 16, vx: -55 - Math.random() * 45, vy: 10 + Math.random() * 35, life: 0.46, max: 0.46, col: i % 2 ? '#fff8c4' : '#f6c33b', s: 4.8, g: 20 });
  } else if(id === 'shadow'){
    // Clean 2-layer spaced monochrome silhouette trail (Layer 1: 0.28, Layer 2: 0.12)
    const ang = Math.max(-0.35, Math.min(0.65, P.vy / 850));
    const pose = currentPose();
    pushGhostPart(parts, { type: 'ghost', x: P.x - 16, y: P.y + 2, pose, ang, life: 0.24, max: 0.24, alpha: 0.28, tint: '#e63946' }, true);
    pushGhostPart(parts, { type: 'ghost', x: P.x - 32, y: P.y + 5, pose, ang, life: 0.20, max: 0.20, alpha: 0.12, tint: '#4b5678' }, true);
  } else if(id === 'inferno'){
    // Stylized Phoenix Fire Wings burst + rising flame tongues on jump!
    for(let i = 0; i < 4; i++) pushPart({ type: 'flame', x: P.x - 6 + (Math.random() - 0.5) * 14, y: P.y + 4 + (Math.random() - 0.5) * 18, vx: -82 - Math.random() * 55, vy: -10 + Math.random() * 36, rot: -0.4, life: 0.38, max: 0.38, col: i % 2 ? '#ff5400' : '#ffd166', s: 7.5, g: -60 });
  } else if(id === 'thunder'){
    // Electric blue wave ring at feet + snapping mini-lightning sparks on jump
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.36, max: 0.36, col: '#38c6ff', s: 52 }, true);
    for(let i = 0; i < 4; i++) pushPart({ type: 'zigzag', x: P.x + (Math.random() - 0.5) * 20, y: P.y + FEET - 6 + (Math.random() - 0.5) * 14, vx: -65 - Math.random() * 40, vy: (Math.random() - 0.5) * 60, rot: (Math.random() - 0.5) * 1.2, life: 0.24, max: 0.24, col: i % 2 ? '#5ce1ff' : '#ffe44d', s: 11, g: 0 });
  } else if(id === 'samurai'){
    // Drifting sakura petals on jump (katana slash arc fires on SHOOT!)
    for(let i = 0; i < 5; i++) pushPart({ type: 'petal', x: P.x + (Math.random() - 0.5) * 24, y: P.y + 6 + (Math.random() - 0.5) * 18, vx: -65 - Math.random() * 50, vy: -10 + Math.random() * 42, rot: Math.random() * 6.28, life: 0.58, max: 0.58, col: i % 2 ? '#ff8fab' : '#ffe5ec', s: 5.8, g: 30 });
  } else if(id === 'galactic'){
    // Comet star streaks shooting out from galaxy halo
    for(let i = 0; i < 4; i++) pushPart({ type: 'comet', x: P.x - 6 + (Math.random() - 0.5) * 18, y: P.y + (Math.random() - 0.5) * 22, vx: -120 - Math.random() * 60, vy: (Math.random() - 0.5) * 24, life: 0.42, max: 0.42, col: i % 2 ? '#48f5e2' : '#d878ff', s: 16, g: 0 });
  } else if(id === 'sovereign7'){
    // Radiant golden light-wave ring under feet + royal sparkles
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 3, life: 0.4, max: 0.4, col: '#ffe44d', s: 58 }, true);
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 3, life: 0.28, max: 0.28, col: '#fff8c9', s: 36 }, true);
    for(let i = 0; i < 4; i++) pushPart({ type: 'star', x: P.x - 4 + (Math.random() - 0.5) * 18, y: P.y + 6 + (Math.random() - 0.5) * 20, vx: -95 - Math.random() * 55, vy: (Math.random() - 0.5) * 24, life: 0.44, max: 0.44, col: i % 2 ? '#fff8cc' : '#ffd426', s: 5.2, g: 0 });
  } else if(id === 'cyber_phantom'){
    // Clean 2-layer cyan/magenta monochrome glitch silhouettes spaced cleanly behind player
    const ang = Math.max(-0.35, Math.min(0.65, P.vy / 850));
    const pose = currentPose();
    pushGhostPart(parts, { type: 'ghost', x: P.x - 15, y: P.y - 2, pose, ang, life: 0.24, max: 0.24, alpha: 0.28, tint: '#00f5ff' }, true);
    pushGhostPart(parts, { type: 'ghost', x: P.x - 29, y: P.y + 3, pose, ang, life: 0.20, max: 0.20, alpha: 0.12, tint: '#ff2a9d' }, true);
    for(let i = 0; i < 3; i++) pushPart({ type: 'circuit', x: P.x - 10, y: P.y + 6 + (Math.random() - 0.5) * 20, vx: -85 - Math.random() * 45, vy: 0, life: 0.34, max: 0.34, col: i % 2 ? '#00f5ff' : '#ff4dff', s: 14, g: 0 });
  } else if(id === 'celestial_emperor'){
    // Radiant cosmic purple-gold stardust & nebula shockwave
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.4, max: 0.4, col: '#d878ff', s: 56 }, true);
    for(let i = 0; i < 5; i++) pushPart({ type: 'star', x: P.x - 6 + (Math.random() - 0.5) * 24, y: P.y + (Math.random() - 0.5) * 26, vx: -72 - Math.random() * 48, vy: (Math.random() - 0.5) * 44, life: 0.5, max: 0.5, col: pick(['#ffe44d', '#d878ff', '#ffffff', '#62fff2']), s: 5.4, g: 0 });
  } else if(id === 'frost_paladin'){
    for(let i = 0; i < 4; i++) pushPart({ type: 'snowflake', x: P.x + (Math.random() - 0.5) * 22, y: P.y + (Math.random() - 0.5) * 18, vx: -46 - Math.random() * 32, vy: 12 + Math.random() * 26, rot: Math.random() * 6.28, life: 0.56, max: 0.56, col: i % 2 ? '#e0f7ff' : '#7dd3fc', s: 4.8, g: 20 });
  } else if(id === 'emerald_viper'){
    for(let i = 0; i < 4; i++) pushPart({ type: 'petal', x: P.x - 4 + (Math.random() - 0.5) * 18, y: P.y + 6 + (Math.random() - 0.5) * 18, vx: -74 - Math.random() * 42, vy: (Math.random() - 0.5) * 32, rot: Math.random() * 6.28, life: 0.46, max: 0.46, col: i % 2 ? '#22e584' : '#a7f3d0', s: 5.2, g: 16 });
  } else if(id === 'crimson_knight'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.34, max: 0.34, col: '#ffd426', s: 44 }, true);
    for(let i = 0; i < 3; i++) pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 20, y: P.y + (Math.random() - 0.5) * 20, vx: -58 - Math.random() * 34, vy: (Math.random() - 0.5) * 28, life: 0.4, max: 0.4, col: i % 2 ? '#ffd426' : '#ff5268', s: 4.5, g: 0 });
  } else if(id === 'solar_striker'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.36, max: 0.36, col: '#ffb703', s: 50 }, true);
    for(let i = 0; i < 4; i++) pushPart({ type: 'star', x: P.x - 4 + (Math.random() - 0.5) * 20, y: P.y + (Math.random() - 0.5) * 22, vx: -76 - Math.random() * 42, vy: (Math.random() - 0.5) * 26, life: 0.42, max: 0.42, col: i % 2 ? '#fff4b8' : '#ff9500', s: 4.8, g: 0 });
  } else if(id === 'inferno_overlord'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.36, max: 0.36, col: '#ff5e14', s: 52 }, true);
    for(let i = 0; i < 4; i++) pushPart({ type: 'flame', x: P.x - 6 + (Math.random() - 0.5) * 16, y: P.y + 4 + (Math.random() - 0.5) * 18, vx: -86 - Math.random() * 45, vy: -16 - Math.random() * 26, rot: -0.35, life: 0.34, max: 0.34, col: i % 2 ? '#ff3b1f' : '#ffd426', s: 6.4, g: -55 });
  } else if(id === 'astral_monarch'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.38, max: 0.38, col: '#c77dff', s: 52 }, true);
    for(let i = 0; i < 4; i++) pushPart({ type: 'star', x: P.x - 4 + (Math.random() - 0.5) * 22, y: P.y + (Math.random() - 0.5) * 22, vx: -68 - Math.random() * 42, vy: (Math.random() - 0.5) * 30, life: 0.48, max: 0.48, col: i % 2 ? '#e0aaff' : '#ffe44d', s: 4.8, g: 0 });
  } else if(id === 'chrono_ace'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.36, max: 0.36, col: '#7fe8ff', s: 52 }, true);
    for(let i = 0; i < 3; i++) pushPart({ type: 'comet', x: P.x - 6, y: P.y + (Math.random() - 0.5) * 20, vx: -110 - Math.random() * 45, vy: (Math.random() - 0.5) * 18, life: 0.34, max: 0.34, col: i % 2 ? '#7fe8ff' : '#ffd426', s: 13, g: 0 });
  }
}

function emitSkinFlight(dt){
  const id = SHOP.skin;
  if(!getSkinDef(id).vfx) return;
  vfxT -= dt;
  if(vfxT > 0) return;
  if(id === 'royal'){
    // Soft metallic gold silk ribbon streaming gently behind back
    vfxT = 0.055;
    pushPart({ type: 'ribbon', x: P.x - 10, y: P.y + 2 + Math.sin(t * 10) * 4, vx: -72, vy: Math.cos(t * 10) * 14, life: 0.38, max: 0.38, col: '#ffd426', s: 12, g: 0 });
  } else if(id === 'shadow'){
    // Subtle spaced trailing silhouette (strictly capped to max 2 clean layers)
    vfxT = 0.14;
    pushGhostPart(parts, { type: 'ghost', x: P.x - 18, y: P.y + 2, pose: currentPose(), ang: Math.max(-0.35, Math.min(0.65, P.vy / 850)), life: 0.22, max: 0.22, alpha: 0.22, tint: '#e63946' }, true);
  } else if(id === 'inferno'){
    vfxT = 0.07;
    pushPart({ type: 'flame', x: P.x - 8 + (Math.random() - 0.5) * 10, y: P.y + 6 + (Math.random() - 0.5) * 16, vx: -68 - Math.random() * 36, vy: -14 - Math.random() * 20, rot: -0.35, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#ff5400' : '#ffbe0b', s: 5.8, g: -50 });
  } else if(id === 'thunder'){
    vfxT = 0.08;
    pushPart({ type: 'zigzag', x: P.x + (Math.random() - 0.5) * 22, y: P.y + FEET - 4 + (Math.random() - 0.5) * 12, vx: -48, vy: (Math.random() - 0.5) * 32, rot: (Math.random() - 0.5) * 1.1, life: 0.19, max: 0.19, col: Math.random() < 0.35 ? '#ffe44d' : '#5ce1ff', s: 10, g: 0 });
  } else if(id === 'samurai'){
    vfxT = 0.08;
    pushPart({ type: 'petal', x: P.x + (Math.random() - 0.5) * 24, y: P.y + (Math.random() - 0.5) * 30, vx: -52 - Math.random() * 28, vy: 8 + Math.random() * 24, rot: Math.random() * 6.28, life: 0.54, max: 0.54, col: Math.random() < 0.5 ? '#ff8fab' : '#ffd6e0', s: 5, g: 20 });
  } else if(id === 'galactic'){
    vfxT = 0.068;
    pushPart({ type: 'comet', x: P.x - 8 + (Math.random() - 0.5) * 16, y: P.y + (Math.random() - 0.5) * 28, vx: -98 - Math.random() * 44, vy: (Math.random() - 0.5) * 16, life: 0.38, max: 0.38, col: pick(['#48f5e2', '#ffd426', '#c77dff', '#ffffff']), s: 15, g: 0 });
  } else if(id === 'sovereign7'){
    vfxT = 0.07;
    pushPart({ type: 'ribbon', x: P.x - 8, y: P.y + (Math.random() - 0.5) * 18, vx: -78, vy: (Math.random() - 0.5) * 16, life: 0.36, max: 0.36, col: '#ffe44d', s: 11, g: 0 });
    pushPart({ type: 'star', x: P.x - 4 + (Math.random() - 0.5) * 20, y: P.y + (Math.random() - 0.5) * 30, vx: -64, vy: (Math.random() - 0.5) * 18, life: 0.4, max: 0.4, col: '#fff8cc', s: 4.2, g: 0 });
  } else if(id === 'cyber_phantom'){
    vfxT = 0.075;
    pushPart({ type: 'circuit', x: P.x - 8, y: P.y + (Math.random() - 0.5) * 28, vx: -84, vy: 0, life: 0.3, max: 0.3, col: Math.random() < 0.5 ? '#00f5ff' : '#ff4dff', s: 13, g: 0 });
    if(Math.random() < 0.5) pushPart({ type: 'pixelGrid', x: P.x - 6, y: P.y + (Math.random() - 0.5) * 24, vx: -58, vy: (Math.random() - 0.5) * 24, life: 0.28, max: 0.28, col: Math.random() < 0.5 ? '#00f5ff' : '#ff2a9d', s: 5, g: 0 });
  } else if(id === 'celestial_emperor'){
    vfxT = 0.06;
    pushPart({ type: 'star', x: P.x - 10 + (Math.random() - 0.5) * 26, y: P.y + (Math.random() - 0.5) * 34, vx: -62 - Math.random() * 34, vy: (Math.random() - 0.5) * 24, life: 0.48, max: 0.48, col: pick(['#ffe44d', '#d878ff', '#ffffff', '#62fff2']), s: 4.6, g: 0 });
  } else if(id === 'frost_paladin'){
    vfxT = 0.10;
    pushPart({ type: 'snowflake', x: P.x + (Math.random() - 0.5) * 22, y: P.y + (Math.random() - 0.5) * 26, vx: -42, vy: 14 + Math.random() * 18, rot: Math.random() * 6.28, life: 0.54, max: 0.54, col: '#e0f7ff', s: 4.2, g: 18 });
  } else if(id === 'emerald_viper'){
    vfxT = 0.09;
    pushPart({ type: 'petal', x: P.x - 8, y: P.y + (Math.random() - 0.5) * 22, vx: -68, vy: (Math.random() - 0.5) * 22, rot: Math.random() * 6.28, life: 0.42, max: 0.42, col: Math.random() < 0.5 ? '#22e584' : '#8affc1', s: 4.6, g: 12 });
  } else if(id === 'crimson_knight'){
    vfxT = 0.11;
    pushPart({ type: 'star', x: P.x - 6 + (Math.random() - 0.5) * 18, y: P.y + (Math.random() - 0.5) * 24, vx: -52, vy: (Math.random() - 0.5) * 18, life: 0.36, max: 0.36, col: Math.random() < 0.5 ? '#ffd426' : '#ff6b7a', s: 3.8, g: 0 });
  } else if(id === 'solar_striker'){
    vfxT = 0.085;
    pushPart({ type: 'ribbon', x: P.x - 8, y: P.y + Math.sin(t * 10) * 6, vx: -74, vy: (Math.random() - 0.5) * 14, life: 0.34, max: 0.34, col: '#ffb703', s: 10, g: 0 });
  } else if(id === 'inferno_overlord'){
    vfxT = 0.085;
    pushPart({ type: 'flame', x: P.x - 8, y: P.y + 4 + (Math.random() - 0.5) * 18, vx: -72, vy: -14 - Math.random() * 18, rot: -0.35, life: 0.3, max: 0.3, col: Math.random() < 0.5 ? '#ff3b1f' : '#ff9500', s: 5.2, g: -45 });
  } else if(id === 'astral_monarch'){
    vfxT = 0.08;
    pushPart({ type: 'star', x: P.x - 8 + (Math.random() - 0.5) * 22, y: P.y + (Math.random() - 0.5) * 26, vx: -58, vy: (Math.random() - 0.5) * 20, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#e0aaff' : '#ffe44d', s: 4.2, g: 0 });
  } else if(id === 'chrono_ace'){
    vfxT = 0.085;
    pushPart({ type: 'comet', x: P.x - 8, y: P.y + (Math.random() - 0.5) * 22, vx: -92, vy: 0, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#7fe8ff' : '#ffd426', s: 12, g: 0 });
  }
}
function diff(){
  const m = run ? run.matches : 0;
  return {
    speed: Math.min(165 + m * 3, 295),
    gap: Math.max(186 - m * 1.5, 128),
    spacing: Math.max(234 - m * 0.9, 196),
    amp: m >= 4 ? Math.min(14 + (m - 4) * 2.5, 60) : 0,
    cardEvery: m >= 2 ? Math.max(4.6 - (m - 2) * 0.12, 1.7) : 0
  };
}

/* ---------- flow ---------- */
function newGame(){
  // Consume armed Pre-Match Boosts for this run!
  activeRunBoosts = {
    shield: !!(SHOP.boosts && SHOP.boosts.shield),
    headstart: !!(SHOP.boosts && SHOP.boosts.headstart),
    magnet: !!(SHOP.boosts && SHOP.boosts.magnet)
  };
  if(activeRunBoosts.shield || activeRunBoosts.headstart || activeRunBoosts.magnet){
    SHOP.boosts = { shield: false, headstart: false, magnet: false };
    saveShop();
  }
  score = 0; scoreFrac = 0; posts = 0; dashMeter = 0;
  shields = getStartShields() + (activeRunBoosts.shield ? 1 : 0);
  streak = 0; trophyRevealK = 1; newBest = false; mods = { gap: 0 };
  buffs = { magnet: activeRunBoosts.magnet ? 30 : 0, x2: 0, slow: 0 };
  if(activeRunBoosts.magnet) BUFFMAX.magnet = 30; else BUFFMAX.magnet = 10;
  lastGift = '';
  skillMove = null; skillTimer = 25 + Math.random() * 5; skillCooldown = 0; dashBannerTxt = '';
  const diaBoost = getDiamondSpawnBoost();
  opps = []; tackle = null; party = 0; SP = null; nextSpAt = 4; foulCD = 0; spawned = 0;
  nextGoalAt = 5 + ((Math.random() * 3) | 0);
  nextBlueBoltAt = 2 + ((Math.random() * 2) | 0);
  nextOrangeBoltAt = 9 + ((Math.random() * 4) | 0);
  // Keep Diamonds genuinely rare: average 35-40 posts
  nextDiamondAt = Math.max(26, Math.round((35 + ((Math.random() * 6) | 0)) / (1 + diaBoost)));
  // VIP Box progressive rarity strictly by walls actually passed (`posts`): 1st box after 25-30 walls!
  nextVipBoxAt = 25 + ((Math.random() * 6) | 0);
  vipBoxesSpawnedRun = 0;
  slimQueue = []; hideSlimToast();
  hitSlowT = 0; spLockT = 0; dashCombo = 0; headstartT = 0; P.kickT = 0; shopAd2xCooldown = 0;
  blackhole = null; bhCooldown = 0; BH = null; bhExitInvT = 0; bhLaunchT = 0; whiteHoleFx = null;
  off.on = false; off.warn = 0; off.t = 10; off.flag = false; $('hud').classList.remove('sp', 'cere', 'bh');
  if($('hudBlackhole')) $('hudBlackhole').hidden = true;
  newRun(); path = buildPath(); tourIdx = 0; season = 1; startTournament();
  toReady('first'); $('hud').hidden = false; show(null); hud(); Audio.ambSet(0.75);
}

function seedInitialLayout(){
  const d = diff();
  const firstDist = Math.min(W * 0.42, 340);
  const firstX = Math.min(W - 44, Math.max(P.x + 215, P.x + firstDist));
  let curX = firstX;
  for(let i = 0; i < 3; i++){
    if(i === 2 && curX > W + 70) break;
    spawnPipe(d, curX, i === 0);
    curX += d.spacing;
  }
  spawnDelay = 0;
  needNearFirstPipe = false;
}

function toReady(mode){
  pipes = []; items = []; cards = []; texts = []; opps = []; tackle = null; looseBall = null; ballFx = null; skillMove = null;
  P.y = P.readyY = H * 0.42; P.vy = 0; P.spinT = 0; P.poseT = 0; P.inv = 0; P.rot = 0;
  cardT = 3.5; state = 'ready'; if(mode) readyMode = mode;
  seedInitialLayout();
}

function begin(){
  state = 'play';
  PortalSDK.gameplayStart();
  showMatchMeta(3.0);
  const hsDur = getHeadstartDur() + (activeRunBoosts.headstart ? 2.2 : 0);
  if(party > 0){ P.inv = party + 0.2; partySpin = 0; sfx.dash('short', 0, 0.22, 1); flash = 0.4; flashCol = '#f6c33b'; }
  else if(readyMode === 'revive'){
    P.inv = Math.max(P.inv, 2.5);
    flash = 0.35; flashCol = '#48f5e2';
    pushPart({ type: 'shock', x: P.x, y: P.y, life: 0.48, max: 0.48, col: '#48f5e2', s: 96 }, true);
  }
  else if(readyMode === 'first' && hsDur > 0){
    headstartT = hsDur;
    P.inv = Math.max(P.inv, headstartT + 0.65);
    P.spinT = SPIN;
    flash = 0.45; flashCol = '#38c6ff'; shake(0.28, 5);
    sfx.dash('short', 0, 0.25, 0.9);
    pushPart({ type: 'shock', x: P.x, y: P.y, life: 0.5, max: 0.5, col: '#38c6ff', s: 110 }, true);
  }
  else if(readyMode !== 'continue') Audio.say('kickoff', { a: TOUR.me.name, b: MATCH.opp.name }, true);
  sfx.whistle([[0, 0.35]]); flap();
}

function flap(){
  P.vy = -430; P.flapT = 0.2; sfx.flap();
  for(let i = 0; i < 4; i++) pushPart({ x: P.x - 6, y: P.y + FEET - 3, vx: -60 - Math.random() * 60, vy: 20 + Math.random() * 40, life: 0.35, max: 0.35, col: 'rgba(255,247,223,.7)', s: 3 });
  emitSkinFlap();
}

function dash(){
  if(state !== 'play' || dashMeter < DASH_MAX - 1e-4 || P.spinT > 0) return;
  if(!tut.dashDone){ tut.dashDone = true; tut.dashOn = false; store.set('tutDash', true); }
  skillMove = null;
  celebStyle = nextCelebStyle();
  dashMeter = 0; dashCombo = 0; P.vy = -500; P.spinT = SPIN; P.inv = getDashDur(); addScore(2); run.dashes++;
  flash = 0.55; flashCol = '#f6c33b'; shake(0.3, 5);
  sfx.dash(Math.random() < 0.2 ? 'high' : pick(['std', 'short', 'std']), 0, 0.5, 0.8);
  if(Math.random() < 0.3) Audio.sayLater(t, 1.3, 'dash');
  const pMul = isCompactView ? 0.5 : 1;
  parts.push({ type: 'ring', x: P.x, y: P.y, life: 0.6, max: 0.6 });
  for(let i = 0; i < Math.round(30 * pMul); i++) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.15 + Math.random() * 0.5, max: 0.6 });
  for(let i = 0; i < Math.round(26 * pMul); i++){ const a = Math.random() * 6.283, v = 120 + Math.random() * 220; pushPart({ x: P.x, y: P.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, max: 0.7, col: i % 2 ? '#3aa0ff' : '#fff7df', s: 4 }, true); }
  checkAch(); hud();
}

function smashBonus(x, y, col){
  dashCombo++;
  const pts = Math.min(10, dashCombo * 2);
  addScore(pts);
  addCoins(1);
  sfx.perfect();
  shake(0.16, 4);
  burst(x, y, col || '#f6c33b', 16, 230);
  addText(x, y - 28, I18n.t('smashCombo', { n: dashCombo, pts }), '#f6c33b', 17, 1.0);
  hud();
}

/* Safe parabolic flight-arc helpers so bolts & diamonds never spawn near collision edges or dead zones */
function safePipeWindow(p){
  const pad = 34;
  let lo = p.gy - p.gap / 2 + pad;
  let hi = p.gy + p.gap / 2 - pad;
  if(p.header){
    hi = Math.min(hi, (p.gy + p.gap / 2 - 16 - p.header.h) - 22);
  }
  if(off.on || off.warn > 0) lo = Math.max(lo, off.y + 34);
  lo = Math.max(76, lo);
  hi = Math.min(GROUND - 68, hi);
  if(hi < lo){
    const mid = clamp(p.gy - (p.header ? p.header.h * 0.35 : 0), 82, GROUND - 72);
    return { lo: mid - 4, hi: mid + 4, center: mid };
  }
  return { lo, hi, center: (lo + hi) * 0.5 };
}

function isSafeItemSpot(x, y, pad){
  pad = pad || 32;
  const minY = (off.on || off.warn > 0) ? Math.max(76, off.y + 34) : 76;
  if(y < minY || y > GROUND - 66) return false;
  for(const q of pipes){
    if(x > q.x - pad && x < q.x + PW + pad){
      if(q.goal){
        const G = q.goal;
        const inSafeGoal = y >= G.top + 28 && y <= G.bot - 28 && Math.abs(y - G.line) >= 26;
        const w = safePipeWindow(q);
        const inSafeGap = y >= w.lo && y <= w.hi;
        if(!inSafeGoal && !inSafeGap) return false;
      } else {
        const w = safePipeWindow(q);
        if(y < w.lo || y > w.hi) return false;
      }
    }
  }
  for(const it of items){
    if(!it.got && Math.hypot(it.x - x, it.y - y) < 25) return false;
  }
  return true;
}

function safeCorridorYAt(x){
  let leftP = null, rightP = null;
  for(const q of pipes){
    const cx = q.x + PW / 2;
    if(cx <= x) leftP = q;
    else if(!rightP) rightP = q;
  }
  if(leftP && rightP){
    const x0 = leftP.x + PW / 2, x1 = rightP.x + PW / 2;
    const u = clamp((x - x0) / Math.max(1, x1 - x0), 0, 1);
    const y0 = safePipeWindow(leftP).center, y1 = safePipeWindow(rightP).center;
    return clamp(y0 + (y1 - y0) * u - 22 * 4 * u * (1 - u), 80, GROUND - 70);
  }
  if(rightP) return safePipeWindow(rightP).center;
  if(leftP) return safePipeWindow(leftP).center;
  return clamp(P.y, 96, GROUND - 86);
}

function spawnPipe(d, xOverride, isFirstSeed){
  const prevP = pipes.length ? pipes[pipes.length - 1] : null;
  const gap = Math.max(118, d.gap + mods.gap), m = 64; spawned++;
  const tier = TOUR ? TOUR.def.tier : 0;
  const isGoal = !isFirstSeed && spawned >= nextGoalAt; let gy;
  if(isGoal){ const lo = 264 + gap / 2, hi = GROUND - m - gap / 2; gy = lo + Math.random() * Math.max(0, hi - lo); nextGoalAt = spawned + 5 + ((Math.random() * 6) | 0); }
  else if(isFirstSeed){ gy = clamp(H * 0.44 + (Math.random() - 0.5) * 54, m + gap / 2 + 12, GROUND - m - gap / 2 - 12); }
  else { gy = m + gap / 2 + Math.random() * (GROUND - 2 * m - gap); if(off.on || off.warn > 0) gy = Math.max(gy, Math.min(GROUND - m - gap / 2, off.y + 45)); }
  const amp = isGoal ? 0 : Math.max(0, Math.min(d.amp, gy - gap / 2 - 34, GROUND - 34 - (gy + gap / 2)));
  const wallCount = Math.random() < 0.58 ? 3 : 2;
  const startX = xOverride != null ? xOverride : (W + 10);
  const p = {
    x: startX, gy, base: gy, gap, ph: Math.random() * 6.283, amp,
    scored: false, fx: false,
    wallCount,
    wallIds: shuffle([0, 1, 2]).slice(0, wallCount),
    wallHop: false,
    smashT: 0
  };
  if(isGoal){
    const gb = gy - gap / 2 - 34, gt = gb - 190, up = Math.random() < 0.5, ly = up ? gt + 24 + Math.random() * 16 : gb - 24 - Math.random() * 16;
    p.goal = { top: gt, bot: gb, line: ly, in: false, void: false, done: false };
    // Diving goalkeeper guarding goal mouth (scales with tournament tier)
    const gkChance = tier >= 1 ? 0.95 : (posts >= 2 ? 0.65 : 0.4);
    if(Math.random() < gkChance){
      const initPh = Math.random() * 6.283;
      p.goal.gk = { y: (gt + gb) / 2, ph: initPh, animPh: initPh, chilled: false, speed: 2.0 + tier * 0.35, hit: 0, ox: 0, oy: 0, vx: 0, vy: 0 };
    }
    off.on = false; off.warn = 0; off.t = Math.max(off.t, 6);
  } else {
    // Pure football stadium obstacles (no lasers): jumping header defenders & hopping defensive walls
    const headerChance = tier >= 1 ? 0.42 : (posts >= 1 ? 0.30 : 0.16);
    if(Math.random() < headerChance){
      // Rhythmic jumping header defender on the bottom player wall
      p.header = { ph: Math.random() * 6.283, rate: 2.7 + tier * 0.25, h: Math.min(gap * 0.42, 50 + tier * 5), hit: 0, ox: 0, oy: 0, vx: 0, vy: 0 };
    } else {
      p.wallHop = Math.random() < 0.56;
    }
  }
  pipes.push(p);

  // Balanced Collectible Spawning:
  // - Diamond: ultra-rare (avg 18–25 pipes), placed on a thrilling risk-reward flight line
  // - Orange Bolt (+3): rare (avg 10–12 pipes)
  // - Blue Bolt (+1): sparse & paced (avg 2–3 pipes)
  let spawnedDia = false;
  let spawnedOrange = false;
  const diaBoost = getDiamondSpawnBoost();

  // 1) Rare Orange Bolt (+3) every 10–12 pipes (prefer aerial goal mouth when goal coincides)
  if(spawned >= nextOrangeBoltAt){
    if(isGoal){
      const G = p.goal;
      const z1Lo = G.top + 30, z1Hi = G.line - 28;
      const z2Lo = G.line + 28, z2Hi = G.bot - 30;
      const span1 = z1Hi - z1Lo, span2 = z2Hi - z2Lo;
      const gyGoal = span2 >= span1 ? (z2Lo + z2Hi) * 0.5 : (z1Lo + z1Hi) * 0.5;
      if(Math.max(span1, span2) >= 8){
        items.push({ x: p.x + PW / 2, y: gyGoal, pipe: p, dy: gyGoal - gy, kind: 'o', bob: 1, got: false });
        nextOrangeBoltAt = spawned + 10 + ((Math.random() * 3) | 0);
        spawnedOrange = true;
      }
    } else if(prevP){
      const xA = prevP.x + PW + 32, xB = p.x - 32, spanX = xB - xA;
      const ox = spanX >= 48 ? xA + spanX * 0.5 : p.x + PW / 2;
      const wP = safePipeWindow(p);
      const oy = spanX >= 48 ? clamp(safeCorridorYAt(ox) - 10, 82, GROUND - 72) : clamp(wP.center, wP.lo, wP.hi);
      if(isSafeItemSpot(ox, oy, 28)){
        items.push({ x: ox, y: oy, pipe: spanX < 48 ? p : null, dy: spanX < 48 ? oy - p.gy : 0, kind: 'o', bob: Math.random() * 6, got: false });
        nextOrangeBoltAt = spawned + 10 + ((Math.random() * 3) | 0);
        spawnedOrange = true;
      }
    }
  }

  // 2) Ultra-rare Diamond every 35–40 pipes on an exciting high/low risk-reward arc
  if(!spawnedOrange && prevP && spawned >= nextDiamondAt){
    const xA = prevP.x + PW + 30, xB = p.x - 30;
    const spanX = xB - xA;
    if(spanX >= 44){
      const wA = safePipeWindow(prevP), wB = safePipeWindow(p);
      const baseMid = (wA.center + wB.center) * 0.5;
      const riskDir = Math.random() < 0.55 ? -1 : 1; // Slightly daring high or low arc
      const riskShift = riskDir * clamp(gap * 0.24, 24, 42);
      const dx = xA + spanX * (0.45 + Math.random() * 0.14);
      const dy = clamp(baseMid + riskShift, 84, GROUND - 78);
      if(isSafeItemSpot(dx, dy, 28)){
        items.push({ x: dx, y: dy, kind: 'd', bob: Math.random() * 6.28, got: false });
        nextDiamondAt = spawned + Math.max(26, Math.round((35 + ((Math.random() * 6) | 0)) / (1 + diaBoost)));
        spawnedDia = true;
      }
    }
  }

  // 2.5) Mystery VIP Box (strictly counted by walls actually passed `posts`, progressive 25-30 -> +35-45 walls!)
  let spawnedVipBox = false;
  const hasActiveVipBox = items.some(it => it.kind === 'vipbox' && !it.got);
  if(!spawnedDia && !spawnedOrange && !hasActiveVipBox && prevP && posts >= nextVipBoxAt){
    const xA = prevP.x + PW + 34, xB = p.x - 34, spanX = xB - xA;
    if(spanX >= 48){
      const wA = safePipeWindow(prevP), wB = safePipeWindow(p);
      const vx = xA + spanX * 0.5;
      const vy = clamp((wA.center + wB.center) * 0.5 - 10, 86, GROUND - 82);
      if(isSafeItemSpot(vx, vy, 30)){
        items.push({ x: vx, y: vy, kind: 'vipbox', bob: Math.random() * 6.28, got: false });
        vipBoxesSpawnedRun++;
        const stepWalls = 35 + Math.min(10, (vipBoxesSpawnedRun - 1) * 3) + ((Math.random() * 11) | 0);
        nextVipBoxAt = posts + stepWalls;
        spawnedVipBox = true;
      }
    }
  }

  // 3) Sparse Blue Bolt (+1) every 2–3 pipes (never stacked with diamond, orange bolt, or VIP box)
  if(!spawnedDia && !spawnedOrange && !spawnedVipBox && spawned >= nextBlueBoltAt){
    let placed = false;
    if(prevP && Math.random() < 0.62){
      const xA = prevP.x + PW + 32, xB = p.x - 32, spanX = xB - xA;
      if(spanX >= 46){
        const wA = safePipeWindow(prevP), wB = safePipeWindow(p);
        const lift = clamp(24 - Math.abs(wB.center - wA.center) * 0.08, 10, 24);
        const u = 0.42 + Math.random() * 0.18;
        const bx = xA + spanX * u;
        const by = clamp(wA.center + (wB.center - wA.center) * u - lift * 4 * u * (1 - u), 82, GROUND - 72);
        if(isSafeItemSpot(bx, by, 28)){
          items.push({ x: bx, y: by, kind: 'b', bob: Math.random() * 6, got: false });
          placed = true;
        }
      }
    }
    if(!placed && !isGoal){
      const wP = safePipeWindow(p);
      const targetY = clamp(wP.center - (p.header ? 4 : 6), wP.lo, wP.hi);
      if(isSafeItemSpot(p.x + PW / 2, targetY, 26)){
        items.push({ x: p.x + PW / 2, y: targetY, pipe: p, dy: targetY - p.gy, kind: 'b', bob: Math.random() * 6, got: false });
        placed = true;
      }
    }
    if(placed) nextBlueBoltAt = spawned + 2 + ((Math.random() * 2) | 0);
  }

  if(posts >= 3 && !isGoal && !spawnedDia && Math.random() < 0.28){
    opps.push({ x: p.x + PW + (d.spacing - PW) / 2, base: 140 + Math.random() * (GROUND - 280), y: 0, ph: Math.random() * 6.28, amp: 18 + Math.random() * 28, hit: 0, vy: 0 });
  }

  // Blackhole Dimension Portal: only eligible when score > 40 & 60s cooldown expired
  if(score > 40 && bhCooldown <= 0 && !blackhole && !BH && !isGoal && prevP && party <= 0 && headstartT <= 0 && celebT <= 0 && !tackle && Math.random() < 0.26){
    const xA = prevP.x + PW + 36, xB = p.x - 36, spanX = xB - xA;
    if(spanX >= 56){
      const bx = xA + spanX * 0.5;
      const by = clamp(118 + Math.random() * (GROUND - 246), 118, GROUND - 128);
      if(isSafeItemSpot(bx, by, 26)){
        blackhole = makeBlackHolePortal(bx, by, 31, 118);
      }
    }
  }
}

function hitRect(cx, cy, r, x, y, w, h){ if(h <= 0) return false; const nx = Math.max(x, Math.min(cx, x + w)), ny = Math.max(y, Math.min(cy, y + h)), dx = cx - nx, dy = cy - ny; return dx * dx + dy * dy < r * r; }
function bodyHit(x, y, w, h){ return hitRect(P.x, P.y + 2, P.r, x, y, w, h) || hitRect(P.x, P.y + HEADC.y, 8, x, y, w, h); }

function hurt(){
  if(P.inv > 0) return 'pass';
  if(shields > 0){ shields--; P.inv = getShieldInv(); sfx.shield(); shake(0.25, 6); burst(P.x, P.y, '#5b8cff', 18); addText(P.x + 10, P.y - 44, I18n.t('shieldBlocked'), '#a8c8ff', 16, 1.2); hud(); return 'shield'; }
  die(); return 'dead';
}

function die(){
  state = 'dying'; deathT = 0; P.vy = -320; P.spinT = 0; sfx.hit(); sfx.whistle(); Audio.crowdOoh(0.2); Audio.say('death', null, true);
  PortalSDK.gameplayStop();
  flash = 0.8; flashCol = '#ffffff'; shake(0.4, 9); streak = 0; hideSlimToast();
  looseBall = ballFx ? { x: ballFx.x, y: ballFx.y, vx: 120, vy: -260, r: 0 } : { x: P.x + 14, y: P.y + FEET - 5, vx: 120, vy: -260, r: 0 };
  ballFx = null;
  if(MATCH && MATCH.posts === PPM - 1) run.closeOut = true;
  if(score > best){ best = score; newBest = true; store.set('best', best); }
}

function spawnGoalConfetti(cx, cy){
  const meCol = TOUR ? TOUR.me.shirt : '#e01e37';
  const altCol = TOUR ? (TOUR.me.pat ? TOUR.me.alt : TOUR.me.shorts) : '#ffffff';
  const cols = ['#ffd426', '#48f5e2', '#ffffff', '#ff4d6d', '#38c6ff', meCol, altCol];
  const nBurst = isCompactView ? 18 : 36;
  const nRain = isCompactView ? 17 : 34;
  for(let i = 0; i < nBurst; i++){
    const a = -Math.PI * 0.9 + Math.random() * Math.PI * 1.8;
    const v = 90 + Math.random() * 220;
    pushPart({
      type: 'confetti',
      x: cx + (Math.random() - 0.5) * 30,
      y: cy + (Math.random() - 0.5) * 30,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 80,
      rot: Math.random() * 6.28,
      vr: (Math.random() - 0.5) * 14,
      ph: Math.random() * 6.28,
      w: 6 + Math.random() * 4,
      h: 3 + Math.random() * 2.5,
      life: 2.2 + Math.random() * 1.0,
      max: 3.2,
      col: pick(cols),
      g: 135
    }, true);
  }
  for(let i = 0; i < nRain; i++){
    pushPart({
      type: 'confetti',
      x: Math.random() * W,
      y: -8 - Math.random() * 55,
      vx: (Math.random() - 0.5) * 65,
      vy: 55 + Math.random() * 85,
      rot: Math.random() * 6.28,
      vr: (Math.random() - 0.5) * 11,
      ph: Math.random() * 6.28,
      w: 6.5 + Math.random() * 3.5,
      h: 3.2 + Math.random() * 2,
      life: 2.8 + Math.random() * 1.2,
      max: 4.0,
      col: pick(cols),
      g: 32
    }, true);
  }
}

function countGoal(kind){
  run.goals++; run[kind]++; MATCH.goals++; run.bestMatch = Math.max(run.bestMatch, MATCH.goals);
  CAREER.goals++;
  // Rebalanced anti-inflation payouts: Open play +5 Coins, Penalty / Free Kick +8 Coins
  const baseGoalCoins = (kind === 'fk' || kind === 'pen' ? 8 : 5) + getBallGoalCoins();
  addCoins(baseGoalCoins, null, null, false, getSkinGoalCoinBonus());
  // Samurai Striker Shield Restore every 3 goals
  if(run.goals > 0 && run.goals % 3 === 0 && SHOP.skin === 'samurai' && shields < getMaxShields()){
    shields++;
    sfx.shield();
    pushPart({ type: 'slash', x: P.x + 10, y: P.y, vx: 40, vy: -10, life: 0.42, max: 0.42, col: '#ff4d6d', s: 52, g: 0 }, true);
    for(let i = 0; i < 8; i++) pushPart({ type: 'petal', x: P.x + (Math.random() - 0.5) * 34, y: P.y + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 140, vy: -40 - Math.random() * 70, rot: Math.random() * 6.28, life: 0.65, max: 0.65, col: i % 2 ? '#ff8fab' : '#ffffff', s: 6, g: 30 }, true);
    addText(P.x + 18, P.y - 118, I18n.t('samuraiShieldPop'), '#ff8fab', 17, 1.4);
  }
  saveCurrencies(); checkAch(); hud();
}

let bigPop = '', bigPopT = 0;
function scoreGoal(p, isLongShot){
  const ps = getPowerShot();
  const basePts = 5 + (isLongShot ? ps.bonus : 0);
  let totalPts = addScore(basePts);
  const lsBonus = getBallLongShotPts();
  if(lsBonus > 0 && (isLongShot || (p.goal && p.goal.shot))){
    totalPts += addScore(lsBonus);
  }
  countGoal('normal');
  flashScoreboard();
  if(isLongShot) PortalSDK.happyTime();
  flash = 0.28; flashCol = '#ffffff'; shake(isLongShot ? 0.26 : 0.18, isLongShot ? 5 : 3.5);
  sfx.goal(); Audio.goalCall('goal', t);
  const flashN = isCompactView ? 10 : 18;
  for(let i = 0; i < flashN; i++) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.2 + Math.random() * 0.4, max: 0.6 });
  const gx = p.x + PW / 2, gyMid = (p.goal.top + p.goal.bot) / 2;
  addText(gx, gyMid - 8, '+' + totalPts, '#ffe44d', 16, 0.5);
  burst(gx, gyMid, '#f6c33b', 20, 230);
  spawnGoalConfetti(gx, gyMid);
  celebStyle = nextCelebStyle();
  celebT = 3; skillMove = null;
  if(P.spinT <= 0 && (celebStyle === 'siuuu' || celebStyle === 'backflip')) P.spinT = SPIN;
  P.inv = Math.max(P.inv, 1.4); sfx.dash(pick(['long', 'std']), 0.25, 0.5, 1);
  const fwCount = isCompactView ? 2 : 3;
  for(let i = 0; i < fwCount; i++) setTimeout(spawnFirework, i * 240);
}

function varVoid(p){
  sfx.whistle([[0, 0.2], [0.26, 0.2]]); Audio.say('var', null, true);
  addText(p.x + PW / 2, p.goal.line - 14, I18n.t('varOffside'), '#ffe066', 18, 1.4);
  addText(p.x + PW / 2, p.goal.line + 22, I18n.t('varDisallowed'), '#fff7df', 14, 1.4);
  p.goal.flashT = 1;
}

function matchWon(){
  const g = Math.max(1, MATCH.goals), o = Math.min(g - 1, (Math.random() * 2) | 0);
  const winPts = 3 + (SHOP.ball === 'classic' ? 1 : 0);
  const winCoins = 15 + (SHOP.skin === 'classic' ? 3 : 0);
  run.matches++; addScore(winPts); addCoins(winCoins); sfx.fulltime(); Audio.say('win', { a: TOUR.me.name }, true);
  if(TOUR.mi + 1 >= MPT){ tournamentWon(); return; }
  setMatch(TOUR.mi + 1, true);
  ribbon = null;
  pushSlimToast(
    '⚽',
    I18n.t('winBanner', { g, o }),
    I18n.t('nextMatchBanner', { m: TOUR.mi + 1, total: MPT, me: TOUR.me.code, opp: MATCH.opp.code }),
    'match'
  );
  Audio.sayLater(t, 2.6, 'kickoff', { a: TOUR.me.name, b: MATCH.opp.name }, true);
}

function tournamentWon(){
  const def = TOUR.def;
  const firstTimeCup = !((CAREER.cups && CAREER.cups[def.id]) > 0);
  CAREER.cups = CAREER.cups || {};
  CAREER.cups[def.id] = (CAREER.cups[def.id] || 0) + 1;
  store.set('career', CAREER);
  const tName = tourName(def);
  run.cups.push({ id: def.id, name: tName });
  if(firstTimeCup && run.newCups) run.newCups.push(tName);
  addScore(20);
  // Tournament champion reward: +60 Coins & +1 Diamond
  addCoins(60);
  const cupDiamonds = 1;
  addDiamonds(cupDiamonds, null, null, true);
  if(sfx.diamond) sfx.diamond();
  PortalSDK.happyTime();
  state = 'trophy'; trophyT = 0; TR = { s1: false, s2: false, last: false, diaBonus: cupDiamonds, style: nextCelebStyle() }; buildMates(TOUR.me);
  pipes = []; items = []; cards = []; opps = []; tackle = null; texts = []; $('hud').classList.add('cere');
  pushSlimToast('🏆', I18n.t('championsTitle'), tName + (cupDiamonds ? ' · +' + cupDiamonds + ' 💎' : ''), 'ach');
  sfx.trophy(); Audio.sayLater(t, 0.9, 'trophy', { a: TOUR.me.name, t: tName }, true); Audio.ambSet(1); checkAch();
}

function finishTrophy(){
  tourIdx++; if(tourIdx >= path.length){ season++; path = buildPath(); tourIdx = 0; }
  startTournament(); $('hud').classList.remove('cere'); toReady('newtour'); Audio.ambSet(0.75); hud();
}

const REVIVE_DUR = 4.0;
const RV_RING_CIRC = 238.76;
let reviveTimer = 0, revivePaused = false;

function getReviveCost(){
  const used = run ? (run.revives || 0) : 0;
  return REVIVE_COSTS[clamp(used, 0, REVIVE_COSTS.length - 1)];
}

function updateReviveRingUI(){
  const k = clamp(reviveTimer / REVIVE_DUR, 0, 1);
  const ring = $('rvRingProg');
  if(ring){
    ring.style.strokeDashoffset = (RV_RING_CIRC * (1 - k)).toFixed(2);
    ring.style.stroke = reviveTimer <= 1.35 ? '#ff5268' : '#ffe44d';
  }
  const numEl = $('rvTimerNum');
  if(numEl) numEl.textContent = String(Math.max(1, Math.ceil(reviveTimer)));
}

function renderReviveOverlayUI(){
  if(!run) return;
  syncAllWallets();
  const usedRevives = run.revives || 0;
  const diaCost = getReviveCost();
  const affordDia = (CAREER.diamonds || 0) >= diaCost;
  if($('ovReviveCount')) $('ovReviveCount').textContent = `${usedRevives}/${MAX_REVIVES}`;
  if($('btnReviveDia')){
    $('btnReviveDia').disabled = !affordDia;
    $('btnReviveDia').classList.toggle('cant', !affordDia);
    if($('reviveDiaTxt')) $('reviveDiaTxt').textContent = String(diaCost);
  }
  if($('btnRevive')) $('btnRevive').disabled = false;
  if($('reviveAdTxt')) $('reviveAdTxt').textContent = I18n.t('reviveAdBtn');
  updateReviveRingUI();
}

function openReviveOverlay(){
  state = 'revive';
  reviveTimer = REVIVE_DUR;
  revivePaused = false;
  inputLock = 0.25;
  renderReviveOverlayUI();
  show('scrRevive');
}

function stepReviveTimer(dt){
  if(state !== 'revive' || revivePaused || adPaused || vipBoxModalOpen || trophyModalOpen || modalOpen) return;
  reviveTimer = Math.max(0, reviveTimer - dt);
  updateReviveRingUI();
  if(reviveTimer <= 0){
    enterRunSummary();
  }
}

function performRevive(){
  if(!run || (run.revives || 0) >= MAX_REVIVES) return;
  revivePaused = false;
  reviveTimer = 0;
  run.revives = (run.revives || 0) + 1;
  run.revived = run.revives >= MAX_REVIVES;
  if(sfx.revive) sfx.revive();
  $('hud').hidden = false;
  show(null);
  toReady('revive');
  Audio.ambSet(0.75);
  hud();
  refreshMenuStats();
}

function renderGameOverUI(pulseLoot){
  if(!run) return;
  syncAllWallets();
  if($('ovScore')) $('ovScore').textContent = score;
  if($('ovBest')) $('ovBest').textContent = best;
  if($('ovGoals')) $('ovGoals').textContent = run.goals || 0;
  if($('ovMatches')) $('ovMatches').textContent = run.matches || 0;
  if($('ovNew')) $('ovNew').hidden = !newBest;

  // Run Rewards Grid: Coins + Diamonds + All Super VIP Shards earned this run (Black Hole + VIP Boxes!)
  const rwGrid = $('ovRewardsGrid');
  if(rwGrid){
    const rc = run.coins || 0;
    const rd = run.diamonds || 0;
    const popCls = pulseLoot ? ' loot-pop' : '';
    let html = `<span class="ov-rw-pill rw-coin${popCls}" id="ovCoinsEarned">${I18n.t('coinsEarned', { n: rc })}</span>`;
    if(rd > 0){
      html += `<span class="ov-rw-pill rw-dia${popCls}" id="ovDiamondsEarned">${I18n.t('diamondsEarned', { n: rd })}</span>`;
    } else {
      html += `<span class="ov-rw-pill rw-dia" id="ovDiamondsEarned" hidden>+0 💎</span>`;
    }
    const rShards = run.shards || {};
    for(const sid of Object.keys(rShards)){
      const amt = rShards[sid] || 0;
      if(amt <= 0) continue;
      const v = getVipDef(sid);
      if(!v) continue;
      html += `<span class="ov-rw-pill rw-shard" title="${getVipName(v)}"><span class="rw-sh-ic">${vipShardIconSvg(v)}</span><span>+${amt}</span></span>`;
    }
    rwGrid.innerHTML = html;
  }

  // Voluntary Shimmer DOUBLE LOOT CTA (shown only when >= 15 Coins OR >= 1 Diamond, or already claimed)
  const canDoubleCoins = (run.coins || 0) > 0 && !run.coinsDoubled;
  const unclaimedDia = Math.max(0, (run.diamonds || 0) - (run.diamondsDoubledAmt || 0));
  const canAd2x = canDoubleCoins || unclaimedDia > 0;
  const meetsThreshold = (run.coins || 0) >= 15 || (run.diamonds || 0) >= 1;
  const alreadyClaimed = (run.coinsDoubled || (run.diamondsDoubledAmt || 0) > 0) && !canAd2x;
  const ad2xBtn = $('btnAd2x');
  if(ad2xBtn){
    ad2xBtn.hidden = !meetsThreshold && !alreadyClaimed;
    ad2xBtn.disabled = !canAd2x;
    ad2xBtn.classList.toggle('claimed', alreadyClaimed);
    if($('ad2xPlayIc')) $('ad2xPlayIc').hidden = !canAd2x;
    if($('ad2xTxt')){
      if(canAd2x){
        const parts2x = [];
        if(canDoubleCoins) parts2x.push(`+${run.coins} 🪙`);
        if(unclaimedDia > 0) parts2x.push(`+${unclaimedDia} 💎`);
        $('ad2xTxt').textContent = `${I18n.t('overDoubleLoot')} (${parts2x.join(' · ')})`;
      } else {
        $('ad2xTxt').textContent = I18n.t('overAd2xDone');
      }
    }
  }

  // Contextual radiant OPEN [X] VIP BOXES button inside Run Rewards whenever unopenedVipBoxes > 0
  const vipBtn = $('btnOverVipBoxes');
  if(vipBtn){
    vipBtn.hidden = unopenedVipBoxes <= 0;
    if(unopenedVipBoxes > 0 && $('ovVipBoxesTxt')){
      $('ovVipBoxesTxt').textContent = unopenedVipBoxes === 1
        ? I18n.t('overOpenVipBoxOne')
        : I18n.t('overOpenVipBoxes', { n: unopenedVipBoxes });
    }
  }

  // Single compact New Honour Unlocked chip (opens Hall of Fame on tap)
  const hasNewHonour = ((run.newCups && run.newCups.length > 0) || (run.newAch && run.newAch.length > 0));
  if($('btnNewHonourChip')) $('btnNewHonourChip').hidden = !hasNewHonour;
  const claimable = countClaimableAch();
  if($('overTrophyDot')) $('overTrophyDot').hidden = claimable <= 0;
}

function enterRunSummary(){
  state = 'over';
  revivePaused = false;
  reviveTimer = 0;
  inputLock = 0.35;
  renderGameOverUI();
  refreshMenuStats();
  show('scrOver');
  if(unopenedVipBoxes > 0){
    openVipBoxModal(unopenedVipBoxes);
  } else {
    setTimeout(() => { if($('btnRetry')) $('btnRetry').focus({ preventScroll: true }); }, 60);
  }
}

function gameOverScreen(){
  PortalSDK.gameplayStop();
  checkAch(true);
  $('hud').hidden = true;
  hideSlimToast();
  if(run && (run.revives || 0) < MAX_REVIVES){
    openReviveOverlay();
  } else {
    enterRunSummary();
  }
}

function rank(s){
  if(s >= 60) return I18n.t('rankStar');
  if(s >= 30) return I18n.t('rankStarter');
  if(s >= 12) return I18n.t('rankSub');
  return I18n.t('rankYouth');
}

function toMenu(){
  try { if(WebGLWarp) WebGLWarp.hide(); } catch(_e){}
  SP = null; BH = null; blackhole = null; whiteHoleFx = null; bhCooldown = 0; bhExitInvT = 0;
  opps = []; tackle = null; party = 0; $('hud').classList.remove('sp', 'cere', 'bh'); if($('hudBlackhole')) $('hudBlackhole').hidden = true;
  state = 'menu'; $('hud').hidden = true;
  PortalSDK.gameplayStop();
  refreshMenuStats(); show('scrMenu'); pipes = []; items = []; cards = []; P.y = P.readyY = H * 0.42;
  Audio.setPaused(false); Audio.ambSet(0.3); Audio.cancelSpeech();
}

let pausedFrom = 'play';
function pause(){
  if(!['play', 'ready', 'setpiece', 'fouled', 'trophy', 'blackhole'].includes(state)) return;
  pausedFrom = state; state = 'paused'; show('scrPause');
  PortalSDK.gameplayStop();
  Audio.setPaused(true);
  setTimeout(() => $('btnResume').focus({ preventScroll: true }), 50);
}
function resume(){
  if(state !== 'paused') return;
  state = pausedFrom; show(null); Audio.setPaused(false); Audio.ambSet(state === 'trophy' ? 1 : state === 'blackhole' ? 0.22 : 0.75);
  if(['play', 'ready', 'setpiece', 'fouled', 'trophy', 'blackhole'].includes(state)) PortalSDK.gameplayStart();
  if(document.activeElement) document.activeElement.blur();
}

/* ---------- weather ---------- */
function makeWeather(fx){
  const cfScale = (fx === 'confetti' && isCompactView) ? 0.5 : 1;
  const n = Math.round(({ rain: 90, stars: 26, heat: 40, confetti: 70, snow: 60 }[fx] || 0) * cfScale * Math.max(1, W / 400)), a = [];
  const cols = ['#f6c33b', '#d9262f', '#0f7a3a', '#ffffff', '#1d6fd6', '#ff7a1a'];
  for(let i = 0; i < n; i++){
    const o = { x: Math.random() * W, y: Math.random() * GROUND, v: 0.5 + Math.random(), r: Math.random() * 6.28, c: cols[i % cols.length] };
    if(fx === 'heat') o.y = GROUND - 120 + Math.random() * 110;
    if(fx === 'stars') o.y = Math.random() * (GROUND - 220);
    a.push(o);
  }
  return a;
}

function stepWeather(dt, sp){
  const fx = scene && scene.fx;
  for(const w of weather){
    if(fx === 'rain'){ w.x -= (90 + sp * 0.6) * dt; w.y += 650 * w.v * dt; if(w.y > GROUND){ w.y = -10; w.x = Math.random() * (W + 100); } }
    else if(fx === 'snow'){ w.y += (30 + 30 * w.v) * dt; w.x += Math.sin(t * 1.5 + w.r) * 20 * dt - sp * 0.2 * dt; if(w.y > GROUND){ w.y = -8; w.x = Math.random() * (W + 40); } }
    else if(fx === 'stars'){ w.x -= (20 + sp * 0.15) * w.v * dt; w.r += dt * 3; if(w.x < -10){ w.x = W + 10; w.y = Math.random() * (GROUND - 220); } }
    else if(fx === 'heat'){ w.x -= (80 + sp * 0.8) * w.v * dt; if(w.x < -10){ w.x = W + 10; w.y = GROUND - 120 + Math.random() * 110; } }
    else if(fx === 'confetti'){ w.y += 60 * w.v * dt; w.x += Math.sin(t * 2 + w.r) * 30 * dt - sp * 0.15 * dt; w.r += dt * 4 * w.v; if(w.y > GROUND){ w.y = -10; w.x = Math.random() * W; } }
    if(w.x < -20) w.x += W + 40;
  }
}

function drawWeatherBack(g){
  const fx = scene && scene.fx;
  if(fx === 'stars') for(const w of weather){
    const s = 1.6 + Math.sin(w.r) * 1.2; g.globalAlpha = 0.7; g.fillStyle = '#e8f0ff';
    g.beginPath(); g.moveTo(w.x, w.y - s * 2); g.lineTo(w.x + s * 0.5, w.y - s * 0.5); g.lineTo(w.x + s * 2, w.y); g.lineTo(w.x + s * 0.5, w.y + s * 0.5);
    g.lineTo(w.x, w.y + s * 2); g.lineTo(w.x - s * 0.5, w.y + s * 0.5); g.lineTo(w.x - s * 2, w.y); g.lineTo(w.x - s * 0.5, w.y - s * 0.5); g.closePath(); g.fill();
  }
  if(fx === 'heat'){
    g.globalAlpha = 0.5; g.fillStyle = '#e7c98a'; for(const w of weather) g.fillRect(w.x, w.y, 2, 1.4);
    g.globalAlpha = 0.12; g.strokeStyle = '#fff6d8'; g.lineWidth = 3;
    for(let k = 0; k < 3; k++){ g.beginPath(); for(let x = 0; x <= W; x += 10) g.lineTo(x, GROUND - 40 - k * 26 + Math.sin(x * 0.05 + t * 3 + k) * 3); g.stroke(); }
  }
  g.globalAlpha = 1;
}

function drawWeatherFront(g){
  const fx = scene && scene.fx;
  if(fx === 'rain'){ g.strokeStyle = 'rgba(210,225,240,.45)'; g.lineWidth = 1.2; g.beginPath(); for(const w of weather){ g.moveTo(w.x, w.y); g.lineTo(w.x - 4, w.y + 13); } g.stroke(); }
  if(fx === 'snow'){ g.fillStyle = 'rgba(255,255,255,.85)'; for(const w of weather){ g.beginPath(); g.arc(w.x, w.y, 1.2 + w.v, 0, 6.283); g.fill(); } }
  if(fx === 'confetti') for(const w of weather){ g.save(); g.translate(w.x, w.y); g.rotate(w.r); g.scale(1, Math.cos(w.r * 1.7)); g.fillStyle = w.c; g.fillRect(-3, -1.5, 6, 3); g.restore(); }
}

/* ---------- update ---------- */
let chantT = 5;
function spawnFirework(){
  const fx = 40 + Math.random() * (W - 80), fy = 50 + Math.random() * 170, cols = ['#f6c33b', '#ff5a5f', '#7fd3ff', '#ffffff', '#9cff8a'], c = pick(cols);
  const n = isCompactView ? 17 : 34;
  for(let i = 0; i < n; i++){ const a = i / n * 6.283, v = 70 + Math.random() * 50; parts.push({ x: fx, y: fy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.1, max: 1.1, col: c, s: 2.5, g: 60, back: true }); }
  if(popT <= 0){ popT = 0.25; sfx.pop(); }
}

function update(dt){
  if(state === 'paused') return;
  const realDt = dt;
  if(hitSlowT > 0){ hitSlowT -= realDt; dt *= 0.28; }
  if(spLockT > 0) spLockT -= realDt;
  t += dt;
  Audio.tick(t, state !== 'over' && state !== 'menu');
  Audio.ambTick(dt, state === 'play' || state === 'ready', party > 0);
  achTick(realDt); if(popT > 0) popT -= realDt;

  const d = diff(), slow = buffs.slow > 0 ? 0.6 : 1, hsMult = headstartT > 0 ? 2.15 : 1;
  const sp = state === 'menu' ? 110 : (['dying', 'revive', 'over', 'setpiece', 'fouled', 'trophy'].includes(state) ? (state === 'trophy' ? 20 : 0) : d.speed * slow * hsMult);
  scroll += sp * dt; standScroll += sp * 0.28 * dt;
  if(shakeT > 0) shakeT -= realDt; if(flash > 0) flash -= realDt * 1.6; if(dashTextT > 0) dashTextT -= realDt; if(inputLock > 0) inputLock -= realDt; if(switchT > 0) switchT -= realDt; if(bigPopT > 0) bigPopT -= realDt;
  if(shopAd2xCooldown > 0) shopAd2xCooldown = Math.max(0, shopAd2xCooldown - realDt);
  if(matchInfoT > 0 && state === 'play'){
    matchInfoT -= realDt;
    const mm = $('hudMatchMeta');
    if(mm){
      if(matchInfoT <= 0){ mm.hidden = true; mm.classList.remove('fading'); }
      else if(matchInfoT <= 0.45){ mm.classList.add('fading'); }
    }
  }
  for(const p of parts){
    p.life -= dt;
    if(p.vx !== undefined){ p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g !== undefined ? p.g : 300) * dt; }
    if(p.type === 'confetti'){
      p.rot = (p.rot || 0) + (p.vr || 6) * dt;
      p.x += Math.sin(t * 4.8 + (p.ph || 0)) * 28 * dt;
      p.vx *= (1 - dt * 1.4);
    } else if(p.type === 'petal'){
      p.rot = (p.rot || 0) + 4.5 * dt;
      p.x += Math.sin(t * 5.2 + (p.rot || 0)) * 20 * dt;
    }
  }
  parts = parts.filter(p => p.life > 0);
  const partCap = isCompactView ? Math.round(MAX_PARTS * 0.5) : MAX_PARTS;
  if(parts.length > partCap) parts.splice(0, parts.length - partCap);
  for(const x of texts){ x.life -= realDt; x.y -= 30 * realDt; }
  texts = texts.filter(x => x.life > 0);
  stepWeather(dt, sp);
  const fwFast = party > 0 || (SP && SP.phase === 'celebrate') || state === 'trophy';
  if(scene && (scene.fireworks || fwFast) && state !== 'over' && state !== 'menu'){ fwT -= dt; if(fwT <= 0){ fwT = fwFast ? 0.3 + Math.random() * 0.35 : 0.9 + Math.random() * 1.2; spawnFirework(); } }
  if(looseBall){ const b = looseBall; b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += dt * 12; if(b.y > GROUND + 2){ b.y = GROUND + 2; b.vy = -Math.abs(b.vy) * 0.5; b.vx *= 0.8; } }

  if(state === 'revive'){ stepReviveTimer(realDt); return; }
  if(state === 'blackhole'){ updateBlackhole(realDt); return; }
  if(state === 'setpiece'){ updateSetPiece(realDt); return; }
  if(state === 'trophy'){ updateTrophy(realDt); return; }
  if(state === 'fouled'){
    // 0.7s dramatic slow-motion transition with full input lock before set piece
    foulT += realDt;
    const sdt = realDt * 0.28;
    P.vy += 1200 * sdt; P.y += P.vy * sdt; P.rot += sdt * 7; if(P.y > GROUND - FEET){ P.y = GROUND - FEET; P.vy = 0; }
    if(tackle){ tackle.x -= 380 * sdt; tackle.y += (GROUND - 40 - tackle.y) * Math.min(1, sdt * 3); }
    if(foulT >= 0.7) startSetPiece(foulKind);
    return;
  }
  if(state === 'menu' || state === 'ready'){
    P.y = P.readyY + Math.sin(t * 4) * 7; P.vy = 0; if(P.flapT > 0) P.flapT -= dt;
    if(state === 'menu' && SHOP.ball !== 'classic' && Math.random() < dt * 16){
      const ph = Math.sin(t * 3.2), my = GROUND - FEET - 22 - Math.abs(ph) * 10;
      const bx = W / 2 + Math.sin(t * 1.7) * 26, by = my - 64 - Math.abs(Math.sin(t * 3.2 + 1)) * 44;
      emitBallTrail(bx, by, 0.8);
    }
    return;
  }
  if(state === 'dying'){
    deathT += dt; P.vy += 1500 * dt; P.y += P.vy * dt; P.rot += dt * 9;
    if(P.y > GROUND - FEET){ P.y = GROUND - FEET; P.vy = 0; P.rot *= 0.9; }
    if(deathT > 1.1) gameOverScreen();
    return;
  }
  if(state !== 'play') return;

  let changed = false; for(const k in buffs) if(buffs[k] > 0){ buffs[k] -= dt; if(buffs[k] <= 0){ buffs[k] = 0; changed = true; } }
  buffTick -= dt; if(buffTick <= 0 || changed){ buffTick = 0.25; renderBuffs(); $('score').classList.toggle('x2', buffs.x2 > 0); $('btnShoot').classList.toggle('target', !!findShootTarget() && !ballFx); $('btnShoot').classList.toggle('cooldown', !!ballFx); }
  if(foulCD > 0) foulCD -= dt;
  if(celebT > 0){
    celebT -= dt;
    if(celebStyle === 'knee_slide' && Math.random() < dt * 28){
      pushPart({ x: P.x - 10, y: P.y + FEET - 3, vx: -110 - Math.random() * 60, vy: -20 - Math.random() * 50, life: 0.36, max: 0.36, col: Math.random() < 0.7 ? '#34e865' : '#ffffff', s: 3.6, g: 180 });
    } else if(celebStyle === 'arms_crossed' && Math.random() < dt * 16){
      pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 38, y: P.y + (Math.random() - 0.5) * 42, vx: (Math.random() - 0.5) * 30, vy: -25, life: 0.42, max: 0.42, col: Math.random() < 0.5 ? '#8afff4' : '#ffe44d', s: 4.5, g: 0 });
    }
  }
  stepSkillMove(dt);
  stepBallFx(dt);
  if(party > 0){
    party -= dt; partySpin -= dt;
    if(partySpin <= 0 && P.spinT <= 0){
      partySpin = 0.9; P.spinT = SPIN;
      if(Math.random() < 0.5) Audio.dashVoice(pick(['short', 'high', 'short', 'std', 'long']), 0, 0.2); else Audio.crowdDash(0.1, 0.6);
    }
    if(Math.random() < dt * 14) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.2 + Math.random() * 0.4, max: 0.6 });
    if(party <= 0){ party = 0; }
  }

  // Global offside line (never while a goal-frame post is on screen)
  const goalOnScreen = pipes.some(p => p.goal && p.x > -PW);
  if(goalOnScreen && (off.on || off.warn > 0)){ off.on = false; off.warn = 0; off.t = 6; }
  if(!off.on && off.warn <= 0){
    off.t -= dt;
    if(off.t <= 0 && party <= 0 && !goalOnScreen && spawned + 2 < nextGoalAt){
      let y = 70 + Math.random() * 110; for(const p of pipes) y = Math.min(y, p.gy - 50);
      off.y = Math.max(46, y); off.warn = 1.3; off.flag = false; sfx.card();
    } else if(off.t <= 0) off.t = 2;
  } else if(off.warn > 0){
    off.warn -= dt; if(off.warn <= 0){ off.on = true; off.t = 7; }
  } else {
    off.t -= dt; if(off.t <= 0){ off.on = false; off.t = 10 + Math.random() * 8; }
    const head = P.y + HEADC.y - HEADC.r;
    if(head < off.y){
      if(!off.flag && P.inv <= 0){
        const penScale = getSkinPenaltyScale();
        const offPen = Math.max(1, Math.round(2 * penScale));
        off.flag = true; score = Math.max(0, score - offPen); bump(); hud(); sfx.whistle([[0, 0.25]]); Audio.say('offside');
        addText(P.x + 30, off.y - 12, offPen < 2 ? 'OFFSIDE! -1' : I18n.t('offsideHit'), '#ffe066', 18, 1.2);
        parts.push({ type: 'ycard', x: P.x + 92, y: off.y - 28, life: 1, max: 1, c: '#ffe066' });
      }
    } else if(head > off.y + 8) off.flag = false;
  }

  if(headstartT > 0){
    headstartT -= dt;
    const nextP = pipes.find(p => p.x + PW > P.x - 10);
    const targetY = nextP ? nextP.gy : H * 0.42;
    P.y += (targetY - P.y) * Math.min(1, dt * 8);
    P.vy = (targetY - P.y) * 2;
    if(Math.random() < dt * 28) pushPart({ x: P.x - 14, y: P.y + (Math.random() - 0.5) * 34, vx: -340, vy: 0, life: 0.18, max: 0.18, col: Math.random() < 0.5 ? '#38c6ff' : '#f6c33b', s: 3.5, g: 0 });
    if(headstartT <= 0){ headstartT = 0; P.vy = -260; }
  } else {
    P.vy += 1500 * dt; if(P.vy > 720) P.vy = 720; P.y += P.vy * dt;
  }
  if(P.flapT > 0) P.flapT -= dt;
  if(P.kickT > 0) P.kickT -= dt;
  if(P.spinT > 0){ P.spinT -= dt; if(P.spinT <= 0) P.poseT = 0.6; }
  if(P.poseT > 0) P.poseT -= dt;
  if(P.inv > 0){ P.inv -= dt; if(P.inv <= 0) dashCombo = 0; }
  if(bhExitInvT > 0) bhExitInvT = Math.max(0, bhExitInvT - realDt);
  if(bhLaunchT > 0) bhLaunchT = Math.max(0, bhLaunchT - realDt);
  if(bhCooldown > 0) bhCooldown = Math.max(0, bhCooldown - realDt);
  const vx = d.speed * slow * hsMult;
  if(whiteHoleFx){
    whiteHoleFx.t += realDt;
    whiteHoleFx.ph += realDt * 6.5;
    whiteHoleFx.x -= vx * 0.3 * dt;
    updateWhiteHoleOutflow(whiteHoleFx, realDt);
    if(whiteHoleFx.t >= whiteHoleFx.dur) whiteHoleFx = null;
  }
  if(blackhole){
    blackhole.x -= vx * dt;
    blackhole.ph += realDt * 5.2;
    // Start 3-stage 0.55s spacetime rift spawning animation once visible inside the pitch!
    if(blackhole.x <= W - 26){
      const prevSp = blackhole.spawnT || 0;
      blackhole.spawnT = prevSp + realDt;
      if(prevSp < 0.20 && blackhole.spawnT >= 0.20 && !blackhole.riftShook){
        blackhole.riftShook = true;
        shake(0.14, 2.4);
      }
    }
    updateBlackHoleInfall(blackhole, realDt);
    if((blackhole.spawnT || 0) >= 0.42){
      const bdx = blackhole.x - P.x, bdy = blackhole.y - P.y, bdist = Math.hypot(bdx, bdy);
      if(bdist < blackhole.pullR && bdist > 1){
        // Gentle controllable rim gravity pull
        const pull = (1 - bdist / blackhole.pullR);
        P.vy += (bdy / bdist) * 340 * pull * dt;
      }
      if(bdist < blackhole.r + P.r - 4){
        enterBlackhole(blackhole);
        return;
      }
    }
    if(blackhole.x < -90) blackhole = null;
  }
  trophyRevealK = isPlayerHoldingTrophy() ? Math.min(1, trophyRevealK + realDt * 6) : 0;
  // Continuous equipped ball trail VFX & premium player skin VFX
  if(!ballFx && Math.random() < dt * (SHOP.ball === 'classic' ? 14 : 30)){
    emitBallTrail(P.x + 14, P.y + FEET - 5, 1);
  }
  emitSkinFlight(dt);
  if(P.y < 32){ P.y = 32; P.vy = Math.max(P.vy, 0); }
  if(P.y + FEET > GROUND){
    if(P.inv > 0){ P.y = GROUND - FEET; P.vy = -460; burst(P.x, GROUND, '#9be38a', 8); }
    else { const r = hurt(); if(r === 'shield'){ P.y = GROUND - FEET; P.vy = -480; } else return; }
  }
  if(spawnDelay > 0) spawnDelay -= dt;
  else if(!pipes.length){
    if(needNearFirstPipe){
      needNearFirstPipe = false;
      const firstDist = Math.min(W * 0.42, 340);
      const firstX = Math.min(W + 10, Math.max(P.x + 210, P.x + firstDist));
      spawnPipe(d, firstX);
    } else {
      spawnPipe(d);
    }
  } else if(pipes[pipes.length - 1].x < W + 10 - d.spacing){
    spawnPipe(d, Math.min(W + 10, pipes[pipes.length - 1].x + d.spacing));
  }

  for(const p of pipes){
    p.x -= vx * dt;
    if(p.amp) p.gy = p.base + Math.sin(t * 1.7 + p.ph) * p.amp;
    const top = p.gy - p.gap / 2, bot = p.gy + p.gap / 2;
    if(p.goal && !p.goal.done){
      const G = p.goal;
      if(G.gk){
        const K = G.gk;
        if(K.hit > 0){ K.hit -= dt; K.vy += 900 * dt; K.ox += K.vx * dt; K.oy += K.vy * dt; }
        else {
          const gkSlow = getBallGkSlowMult();
          const frostNear = gkSlow < 1 && ((ballFx && ballFx.p === p) || (p.x - P.x < 300 && p.x > P.x - 36));
          K.chilled = frostNear;
          K.animPh = (K.animPh !== undefined ? K.animPh : K.ph) + dt * K.speed * (frostNear ? gkSlow : 1);
          const mid = (G.top + G.bot) / 2, span = Math.max(18, (G.bot - G.top) / 2 - 28);
          K.y = mid + Math.sin(K.animPh) * span;
          const kx = p.x + 2, ky = K.y;
          if(Math.hypot(P.x - kx, P.y - ky) < P.r + 16){
            if(P.inv > 0){ K.hit = 1.4; K.vx = 320; K.vy = -240; smashBonus(kx, ky, scene.gk); }
            else { const r = hurt(); if(r === 'dead') return; }
          }
        }
      }
      if(P.x + 12 > p.x && P.x - 12 < p.x + PW && P.y > G.top && P.y < G.bot){
        G.in = true; const ht = P.y + HEADC.y - 4, fb = P.y + 22; if(ht < G.line && fb > G.line && !G.void){ G.void = true; }
      }
      if(P.x - 12 > p.x + PW){ G.done = true; if(G.in){ if(G.void) varVoid(p); else scoreGoal(p, false); } }
    }
    if(p.goal && p.goal.flashT > 0) p.goal.flashT -= dt;
    if(p.goal && p.goal.rip) p.goal.rip.t += dt;
    if(p.goal && !p.goal.done && !p.goal.shot && !ballFx && P.x + 36 > p.x && P.x < p.x + 12 && P.y > p.goal.top + 12 && P.y < p.goal.bot - 12) shootNet(p);

    // Jumping header defender obstacle
    if(p.header){
      const Hx = p.header;
      if(Hx.hit > 0){ Hx.hit -= dt; Hx.vy += 950 * dt; Hx.ox += Hx.vx * dt; Hx.oy += Hx.vy * dt; }
      else {
        const jump = Math.max(0, Math.sin(t * Hx.rate + Hx.ph));
        const dx = p.x + PW / 2, dy = bot - 16 - jump * Hx.h;
        if(Math.hypot(P.x - dx, P.y - dy) < P.r + 14){
          if(P.inv > 0){ Hx.hit = 1.5; Hx.vx = 360; Hx.vy = -290; smashBonus(dx, dy, '#ff8a1f'); }
          else { const r = hurt(); if(r === 'dead') return; }
        }
      }
    }

    if(!p.scored && p.x + PW < P.x - 4){
      p.scored = true; posts++; MATCH.posts++; addScore(1); CAREER.posts = (CAREER.posts || 0) + 1; store.set('career', CAREER);
      const siuuuM = getSkinSiuuuMult();
      if(siuuuM > 1 && dashMeter < DASH_MAX) dashMeter = Math.min(DASH_MAX, dashMeter + (siuuuM - 1) * 1.05);
      checkAch();
      if(!p.goal && Math.abs(P.y - p.gy) < 15){
        streak++; addScore(1); sfx.perfect(); Audio.cheer(0, 0.5);
        addText(P.x + 6, P.y - 44, streak >= 3 ? I18n.t('perfectStreak', { n: streak }) : I18n.t('perfectOne'), '#9cff8a', 17);
        if(streak >= 4 && streak % 4 === 0 && skillCooldown <= 0) triggerSkillMove();
      }
      else { streak = 0; sfx.point(); if(Math.random() < 0.3) Audio.cheer(0, 0.3); }
      if(MATCH.posts >= PPM){ matchWon(); if(state !== 'play') return; }
      if(posts % GIFT_EVERY === 0) giveGift();
      if(!tackle && party <= 0 && posts >= nextSpAt && Math.random() < 1 / 20){ tackle = { x: W + 70, y: P.y, warn: 0.55 }; P.inv = Math.max(P.inv, 3); sfx.card(); addText(W - 80, P.y - 40, I18n.t('watchOut'), '#ff7a80', 15); }
      hud();
    }
    if(p.smashT > 0) p.smashT = Math.max(0, p.smashT - dt);
    const wallW = p.wallCount === 3 ? 60 : 46;
    const wallX = p.x + (PW - wallW) / 2;
    const hopOff = p.wallHop ? (1 - Math.abs(Math.sin(t * 3.8 + p.ph))) * 7 : 0;
    const hitTop = p.goal
      ? (bodyHit(p.x + 2, -50, PW - 4, p.goal.top + 50) || bodyHit(p.x + 2, p.goal.bot, PW - 4, top - p.goal.bot))
      : bodyHit(p.x + 2, -50, PW - 4, top + 50);
    const hitWall = !p.fx && bodyHit(wallX, bot + hopOff + 2, wallW, GROUND - (bot + hopOff + 2));
    if(hitTop || hitWall){
      if(P.inv > 0){ if(!p.fx){ p.fx = true; p.smashT = 0.85; smashBonus(p.x + PW / 2, P.y, '#f6c33b'); } }
      else { const r = hurt(); if(r === 'dead') return; }
    }
  }
  pipes = pipes.filter(p => p.x > -PW - 20);

  const magR = Math.max(getPassiveMagnet(), buffs.magnet > 0 ? 160 + getPassiveMagnet() * 0.5 : 0);
  const boltMagR = getBoltMagnetRange();
  for(const b of items){
    if(b.pipe){ b.x = b.pipe.x + PW / 2; b.y = b.pipe.gy + (b.dy || 0); } else b.x -= vx * dt;
    if(b.kind === 'd' && Math.random() < dt * 9){
      pushPart({ type: 'star', x: b.x + (Math.random() - 0.5) * 18, y: b.y + (Math.random() - 0.5) * 18, vx: -25 - Math.random() * 20, vy: (Math.random() - 0.5) * 24, life: 0.42, max: 0.42, col: Math.random() < 0.5 ? '#ffffff' : '#48f5e2', s: 4.2, g: 0 });
    } else if(b.kind === 'vipbox' && Math.random() < dt * 10){
      pushPart({ type: 'star', x: b.x + (Math.random() - 0.5) * 22, y: b.y + (Math.random() - 0.5) * 22, vx: -22 - Math.random() * 18, vy: -12 - Math.random() * 20, life: 0.48, max: 0.48, col: Math.random() < 0.5 ? '#ffe44d' : '#d878ff', s: 4.8, g: 0 });
    }
    const dx = P.x - b.x, dy = (P.y + 4) - b.y, dist = Math.hypot(dx, dy);
    const effMag = b.kind === 'vipbox' ? 0 : (b.kind === 'd' ? magR : boltMagR);
    if(effMag && dist < effMag && dist > 1){ b.pipe = null; b.x += dx / dist * 420 * dt; b.y += dy / dist * 420 * dt; }
    if(dist < P.r + 15 || Math.hypot(dx, (P.y + HEADC.y) - b.y) < 17){
      b.got = true;
      if(b.kind === 'vipbox'){
        addUnopenedVipBoxes(1);
        if(sfx.diamond) sfx.diamond(); else sfx.gift();
        burst(b.x, b.y, '#d878ff', 18, 210);
        burst(b.x, b.y, '#ffe44d', 12, 180);
        pushPart({ type: 'shock', x: b.x, y: b.y, life: 0.48, max: 0.48, col: '#ffe44d', s: 66 }, true);
      } else if(b.kind === 'd'){
        addDiamonds(1, b.x, b.y - 20, true);
        if(sfx.diamond) sfx.diamond(); else sfx.gift();
        burst(b.x, b.y, '#48f5e2', 20, 210);
        pushPart({ type: 'shock', x: b.x, y: b.y, life: 0.42, max: 0.42, col: '#62fff2', s: 58 }, true);
        for(let i = 0; i < 6; i++) pushPart({ type: 'star', x: b.x, y: b.y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160, life: 0.55, max: 0.55, col: i % 2 ? '#ffffff' : '#48f5e2', s: 5.5, g: 20 }, true);
        hud(); refreshMenuStats();
      } else {
        run.bolts++;
        const o = b.kind === 'o';
        let baseV = o ? 3 : 1;
        const doubled = SHOP.skin === 'thunder' && Math.random() < 0.15;
        if(doubled) baseV *= 2;
        const vGain = baseV * getSkinSiuuuMult();
        const was = dashMeter;
        dashMeter = Math.min(DASH_MAX, dashMeter + vGain);
        sfx.zap(o || doubled);
        burst(b.x, b.y, doubled ? '#ffd426' : (o ? '#ff8a1f' : '#3aa0ff'), doubled ? 22 : (o ? 18 : 9), doubled ? 230 : (o ? 200 : 130));
        if(doubled) pushPart({ type: 'shock', x: b.x, y: b.y, life: 0.34, max: 0.34, col: '#5ce1ff', s: 52 }, true);
        checkAch(); hud();
      }
    }
  }
  items = items.filter(b => !b.got && b.x > -30);

  if(d.cardEvery){ cardT -= dt; if(cardT <= 0){ cardT = d.cardEvery * (0.7 + Math.random() * 0.6) / slow; cards.push({ x: W + 30, y: 70 + Math.random() * (GROUND - 140), vx: -(d.speed + 140), rot: 0, warn: 0.75 }); } }
  for(const c of cards){
    if(c.warn > 0){ c.warn -= dt; if(c.warn <= 0) sfx.card(); continue; }
    c.x += c.vx * slow * dt; c.rot += dt * 10;
    if(!c.dead && Math.hypot(P.x - c.x, P.y + 2 - c.y) < P.r + 9){
      if(P.inv > 0){ c.dead = true; smashBonus(c.x, c.y, '#ff3b44'); }
      else { c.dead = true; const r = hurt(); if(r === 'dead') return; }
    }
  }
  cards = cards.filter(c => !c.dead && c.x > -40);

  for(const o of opps){
    o.x -= vx * dt; if(o.hit > 0){ o.hit -= dt; o.vy += 900 * dt; o.y += o.vy * dt; o.x += 60 * dt; continue; }
    o.y = o.base + Math.sin(t * 2.2 + o.ph) * o.amp;
    const dist = Math.hypot(P.x - o.x, P.y + 2 - o.y), hd = Math.hypot(P.x - o.x, P.y - o.y), reach = P.r + 13;
    if(dist < reach || hd < 16){
      if(P.inv > 0){ o.hit = 1.2; o.vy = -300; smashBonus(o.x, o.y, '#5b8cff'); }
      else if(foulCD <= 0){
        const depth = Math.max(0, 1 - Math.min(dist, hd * 1.5) / reach), sev = Math.min(1, depth * 0.65 + Math.min(1, Math.abs(P.vy) / 650) * 0.35);
        let pts = 3 + Math.round(sev * 7);
        const penScale = getSkinPenaltyScale();
        if(penScale < 1) pts = Math.max(1, Math.floor(pts * penScale));
        score = Math.max(0, score - pts); bump(); hud(); foulCD = 0.9; P.vy = -280; o.hit = 1.2; o.vy = -200; shake(0.2, 5);
        sfx.whistle([[0, 0.18], [0.22, 0.3]]); Audio.say('foul'); Audio.crowdOoh();
        addText(P.x + 24, P.y - 54, I18n.t('foulDeduct', { pts }), '#ffe066', 19, 1.3);
        parts.push({ type: 'ycard', x: P.x + 96, y: P.y - 72, life: 1.2, max: 1.2, c: '#ffe066' }); flash = 0.25; flashCol = '#ffe066';
      }
    }
  }
  opps = opps.filter(o => o.x > -40 && o.y < H + 60);

  if(tackle){
    if(tackle.warn > 0) tackle.warn -= dt;
    else {
      tackle.x -= 560 * dt; tackle.y += (P.y + 10 - tackle.y) * Math.min(1, dt * 8);
      if(tackle.x < P.x + 38){
        state = 'fouled'; foulT = 0; spLockT = 0.7; foulKind = Math.random() < 0.5 ? 'pen' : 'fk'; P.vy = -260; P.rot = 0; P.spinT = 0; P.poseT = 0;
        sfx.hit(); sfx.whistle(); Audio.crowdOoh(0.15); flash = 0.6; flashCol = '#ffffff'; shake(0.35, 8); hideSlimToast(); nextSpAt = posts + 8; $('hud').classList.add('sp'); return;
      }
    }
  }
  chantT -= dt;
  if(!tut.jumpDone && posts >= 3){ tut.fade -= dt; if(tut.fade <= 0){ tut.jumpDone = true; store.set('tutJump', true); } }
  if(chantT <= 0){ chantT = 5 + Math.random() * 5; addText(40 + Math.random() * (W - 80), GROUND - 150 + Math.random() * 80, pick(I18n.list('chants')), 'rgba(255,247,223,.85)', 13, 1.6); }
}

function updateTrophy(dt){
  trophyT += dt;
  const pMul = isCompactView ? 0.5 : 1;
  if(Math.random() < dt * 22 * pMul) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.2 + Math.random() * 0.4, max: 0.6 });
  if(Math.random() < dt * 50 * pMul) parts.push({ x: Math.random() * W, y: -5, vx: (Math.random() - 0.5) * 40, vy: 40 + Math.random() * 60, life: 4, max: 4, col: pick(['#f6c33b', '#d9262f', '#0f7a3a', '#ffffff', '#1d6fd6', TOUR.me.shirt]), s: 4, g: 20 });
  if(!TR.s1 && trophyT > 2.0){ TR.s1 = true; sfx.dash('long', 0, 0.62, 1.2); }
  if(!TR.s2 && trophyT > 2.8){ TR.s2 = true; flash = 0.5; flashCol = '#f6c33b'; shake(0.3, 6); }
  if(trophyT >= 7) finishTrophy();
}

function triggerSkillMove(forcedId){
  if(state !== 'play' || skillMove || ballFx || celebT > 0 || party > 0 || headstartT > 0 || P.spinT > 0) return;
  const id = forcedId || nextSkillId();
  skillMove = { id, t: 0, dur: 2.0, waveFired: false };
  skillTimer = 25 + Math.random() * 5;
  skillCooldown = 9;
  const earnedCoins = addCoins(5, P.x + 16, Math.max(62, P.y - 74));
  addScore(3);
  sfx.perfect();
  Audio.cheer(0, 0.38);
  if(Audio.skillCall) Audio.skillCall();
  const sName = I18n.t('skill_' + id);
  const popY = isCompactView ? 96 : Math.max(66, P.y - 54);
  const popX = isCompactView ? W * 0.5 : P.x + 28;
  addText(popX, popY, I18n.t('skillRewardPop', { name: sName, coins: earnedCoins }), '#ffe44d', isCompactView ? 15 : 18, 1.45);
  pushPart({ type: 'shock', x: P.x + 8, y: P.y + 8, life: 0.36, max: 0.36, col: '#48f5e2', s: 52 }, true);
  hud();
}

function stepSkillMove(dt){
  if(skillCooldown > 0) skillCooldown = Math.max(0, skillCooldown - dt);
  if(!skillMove){
    if(celebT <= 0 && party <= 0 && headstartT <= 0 && !ballFx){
      skillTimer -= dt;
      if(skillTimer <= 0) triggerSkillMove();
    }
    return;
  }
  if(ballFx || celebT > 0 || party > 0 || state !== 'play'){
    skillMove = null;
    return;
  }
  const S = skillMove;
  S.t += dt;
  const k = Math.min(1, S.t / S.dur);
  const pMul = isCompactView ? 0.5 : 1;
  // Per-skill live particle effects (zero impact on P.y / jump physics!)
  if(S.id === 'roulette' && Math.random() < dt * 26 * pMul){
    const a = k * Math.PI * 4;
    pushPart({ type: 'holo', x: P.x + Math.cos(a) * 18, y: P.y + FEET - 6 + Math.sin(a) * 6, vx: -50, vy: 0, life: 0.28, max: 0.28, col: Math.random() < 0.5 ? '#ffe44d' : '#48f5e2', s: 8, g: 0 });
  } else if(S.id === 'rainbow' && Math.random() < dt * 28 * pMul){
    const rx = P.x + (-14 + k * 32), ry = P.y + (FEET - 4) - Math.sin(k * Math.PI) * 56;
    pushPart({ type: 'star', x: rx, y: ry, vx: -35, vy: 8, life: 0.34, max: 0.34, col: pick(['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#b5179e']), s: 4.2, g: 0 });
  } else if(S.id === 'stepover' && Math.random() < dt * 30 * pMul){
    pushPart({ type: 'bolt', x: P.x + 12 + (Math.random() - 0.5) * 14, y: P.y + FEET - 5 + (Math.random() - 0.5) * 8, vx: -85, vy: (Math.random() - 0.5) * 30, life: 0.18, max: 0.18, col: '#c7fcff', s: 10, g: 0 });
  } else if(S.id === 'rabona' && Math.random() < dt * 26 * pMul){
    const bx = P.x + 14 + Math.sin(k * Math.PI) * 28, by = P.y + FEET - 8 - Math.sin(k * Math.PI * 2) * 14;
    pushPart({ type: 'star', x: bx, y: by, vx: -45, vy: 0, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#ff4d6d' : '#ffd426', s: 4.4, g: 0 });
  } else if(S.id === 'juggle_volley'){
    if(!S.waveFired && S.t >= 1.02){
      S.waveFired = true;
      sfx.kick();
      pushPart({ type: 'slash', x: P.x + 22, y: P.y + 8, vx: 380, vy: 0, life: 0.44, max: 0.44, col: '#48f5e2', s: 46, g: 0 }, true);
      pushPart({ type: 'shock', x: P.x + 18, y: P.y + 12, life: 0.35, max: 0.35, col: '#ffe44d', s: 64 }, true);
      // Gentle kinetic volley wave pushes back obstacles right in front!
      for(const o of opps){
        if(o.hit <= 0 && o.x > P.x - 8 && o.x < P.x + 235){
          o.hit = 1.25; o.vy = -270; addScore(2); burst(o.x, o.y, '#48f5e2', 12, 180);
        }
      }
      for(const c of cards){
        if(!c.dead && c.warn <= 0 && c.x > P.x - 8 && c.x < P.x + 235){
          c.dead = true; addScore(2); burst(c.x, c.y, '#ff4d6d', 10, 170);
        }
      }
      for(const p of pipes){
        if(p.x > P.x - 6 && p.x < P.x + 210){
          if(p.header && p.header.hit <= 0){ p.header.hit = 1.4; p.header.vx = 340; p.header.vy = -260; addScore(2); }
        }
      }
    }
  } else if(S.id === 'slide_dribble' && Math.random() < dt * 32 * pMul){
    pushPart({ x: P.x - 6 + (Math.random() - 0.5) * 14, y: P.y + FEET - 2, vx: -95 - Math.random() * 55, vy: -25 - Math.random() * 45, life: 0.35, max: 0.35, col: Math.random() < 0.65 ? '#42f578' : '#fff9e8', s: 3.4, g: 160 });
  }
  if(S.t >= S.dur) skillMove = null;
}
let ballFx = null, celebT = 0;

function findShootTarget(){
  let best = null, bd = Infinity;
  for(const p of pipes){
    if(p.goal && !p.goal.done && !p.goal.shot && p.x > P.x + 12 && p.x < W + 24){
      const d = p.x - P.x;
      if(d < bd){ bd = d; best = p; }
    }
  }
  return best;
}

function triggerDragonWave(x0, y0, maxX){
  pushPart({ type: 'dwave', x: x0 + 18, y: y0, vx: 520, vy: 0, life: 0.48, max: 0.48, col: '#ff6b1a', s: 58, g: 0 }, true);
  pushPart({ type: 'shock', x: x0 + 10, y: y0, life: 0.38, max: 0.38, col: '#ffd426', s: 76 }, true);
  let smashedAny = false;
  for(const p of pipes){
    if(p.x + PW < P.x - 16 || p.x > maxX) continue;
    if(!p.fx){
      p.fx = true; p.smashT = 0.85;
      addScore(2); burst(p.x + PW / 2, p.gy + p.gap / 2 + 24, '#ff7b00', 14, 210);
      smashedAny = true;
    }
    if(p.header && p.header.hit <= 0){
      p.header.hit = 1.5; p.header.vx = 380; p.header.vy = -300;
      addScore(2); smashedAny = true;
    }
  }
  for(const o of opps){
    if(o.hit <= 0 && o.x >= P.x - 10 && o.x <= maxX){
      o.hit = 1.3; o.vy = -300; addScore(2); burst(o.x, o.y, '#ff7b00', 12, 190);
      smashedAny = true;
    }
  }
  if(smashedAny){
    sfx.perfect(); shake(0.22, 5);
    addText(Math.min(W - 70, x0 + 95), Math.max(70, y0 - 38), I18n.t('dragonWavePop'), '#ff9500', 18, 1.05);
  }
}

function triggerActiveShot(){
  if(state !== 'play' || ballFx) return;
  P.kickT = 0.34;
  sfx.kick();
  Audio.hiss(0.12, 0.12, 'bandpass', 1800, 0, { q: 1 });
  const bd = getBallDef(), ps = getPowerShot();
  burst(P.x + 16, P.y + FEET - 5, bd.trail, 12, 160);
  for(let i = 0; i < 4; i++) emitBallTrail(P.x + 16, P.y + FEET - 5, 2.2);
  const target = findShootTarget();
  const x0 = P.x + 16, y0 = P.y + FEET - 5;
  if(SHOP.skin === 'samurai'){
    // Samurai Striker signature glowing Katana Slash Arc on every shot!
    pushPart({ type: 'slash', x: P.x + 18, y: P.y + 4, vx: 95, vy: -12, life: 0.34, max: 0.34, col: '#ff4d6d', s: 48, g: 0 }, true);
  }
  if(SHOP.ball === 'volt'){
    // Lightning Ball electric blue flash on shot!
    flash = Math.max(flash, 0.26); flashCol = '#5ce1ff';
    pushPart({ type: 'shock', x: x0 + 6, y: y0, life: 0.32, max: 0.32, col: '#38c6ff', s: 58 }, true);
  } else if(SHOP.ball === 'dragon'){
    triggerDragonWave(x0, y0, target ? target.x + PW + 190 : x0 + 280);
  } else if(SHOP.ball === 'supernova_core' || SHOP.ball === 'void_lightning' || SHOP.ball === 'prism_infinity' || SHOP.ball === 'blackhole_singularity' || SHOP.ball === 'phoenix_heart'){
    const scCol = SHOP.ball === 'supernova_core' ? '#ffe44d' : SHOP.ball === 'prism_infinity' ? '#66fff2' : SHOP.ball === 'phoenix_heart' ? '#ff9500' : '#c74bff';
    pushPart({ type: 'shock', x: x0 + 8, y: y0, life: 0.36, max: 0.36, col: scCol, s: 66 }, true);
    if(SHOP.ball === 'prism_infinity'){
      const cols = ['#ff5c93', '#ffe44d', '#58fff0', '#c77dff'];
      for(let i = 0; i < 4; i++) pushPart({ type: 'comet', x: x0 + 6, y: y0 + (i - 1.5) * 6, vx: 210, vy: (i - 1.5) * 28, life: 0.28, max: 0.28, col: cols[i], s: 18, g: 0 }, true);
    }
  }
  if(target){
    const G = target.goal; G.shot = true;
    const dist = Math.max(80, target.x - x0);
    const dur = clamp(dist / (680 * ps.speed), 0.14, 0.5);
    // Aim follows player height, enhanced by Power Shot, Cyber Plasma, Prism Infinity & Supernova Core corner homing
    let ty = clamp(P.y + P.vy * 0.06, G.top + 22, G.bot - 22);
    const isPlasma = SHOP.ball === 'plasma' || SHOP.ball === 'supernova_core' || SHOP.ball === 'prism_infinity';
    if(ps.homing > 0 && G.gk && !G.gk.hit){
      const mid = (G.top + G.bot) / 2, span = Math.max(18, (G.bot - G.top) / 2 - 28);
      const gkPh = G.gk.animPh !== undefined ? G.gk.animPh : (t * G.gk.speed + G.gk.ph);
      const gkSpd = G.gk.speed * getBallGkSlowMult();
      const gkPred = mid + Math.sin(gkPh + dur * 0.78 * gkSpd) * span;
      const topCorner = G.top + 20, botCorner = G.bot - 20;
      let openY = gkPred > mid ? topCorner : botCorner;
      if(Math.abs(openY - G.line) < 16){
        openY = Math.abs(topCorner - G.line) >= Math.abs(botCorner - G.line) ? topCorner : botCorner;
      }
      ty = ty + (openY - ty) * ps.homing;
    } else if(isPlasma){
      const topCorner = G.top + 20, botCorner = G.bot - 20;
      ty = Math.abs(topCorner - G.line) >= Math.abs(botCorner - G.line) ? topCorner : botCorner;
    }
    if(Math.abs(ty - G.line) < 16) ty = ty < G.line ? Math.max(G.top + 20, G.line - 18) : Math.min(G.bot - 20, G.line + 18);
    const curveAmp = 52 + ps.lv * 8 + (isPlasma ? 26 : 0);
    const cy = (y0 + ty) / 2 + (y0 > ty ? -curveAmp : curveAmp);
    ballFx = { ph: 'activeShot', t: 0, dur, x: x0, y: y0, x0, y0, p: target, txRel: PW + 14, ty, cy, rot: 0, vx: 0, vy: 0, checkedGk: false, pierced: false };
    addText(P.x + 30, P.y - 50, I18n.t('shootPop'), '#f6c33b', 19, 0.65);
  } else {
    ballFx = { ph: 'freeShot', t: 0, x: x0, y: y0, rot: 0, vx: 620 * ps.speed, vy: clamp(P.vy * 0.25, -140, 140), pierced: false };
    addText(P.x + 30, P.y - 46, I18n.t('shootPop'), '#fff7df', 16, 0.5);
  }
  hud();
}

function shootNet(p){
  const G = p.goal; G.shot = true;
  P.kickT = Math.max(P.kickT, 0.26);
  const x0 = P.x + 14, y0 = P.y + FEET - 5;
  if(SHOP.skin === 'samurai') pushPart({ type: 'slash', x: P.x + 16, y: P.y + 4, vx: 90, vy: -10, life: 0.34, max: 0.34, col: '#ff4d6d', s: 46, g: 0 }, true);
  if(SHOP.ball === 'volt'){ flash = Math.max(flash, 0.22); flashCol = '#5ce1ff'; }
  if(SHOP.ball === 'dragon') triggerDragonWave(x0, y0, p.x + PW + 180);
  const ty = clamp(P.y + 8, G.top + 26, G.bot - 26);
  ballFx = { ph: 'shot', t: 0, x: x0, y: y0, x0, y0, p, txRel: PW + 14, ty, rot: 0, vx: 0, vy: 0, pierced: false, hist: [] };
  sfx.kick(); Audio.hiss(0.12, 0.12, 'bandpass', 1800, 0, { q: 1 }); addText(P.x + 30, P.y - 50, I18n.t('shootPop'), '#fff7df', 18, 0.6);
}

function ripNet(B, big){
  const G = B.p.goal, cx = B.p.x + B.txRel; G.rip = { x: B.txRel, y: B.ty, t: 0 };
  const n = big ? 26 : 16, bd = getBallDef();
  for(let i = 0; i < n; i++){
    const a = (Math.random() - 0.5) * 2.1, v = 160 + Math.random() * (big ? 340 : 260);
    pushPart({ x: cx, y: B.ty, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.75, max: 0.75, col: i % 3 === 0 ? bd.col : 'rgba(255,255,255,.92)', s: big ? 3.2 : 2.2, g: 500 }, true);
  }
  for(let i = 0; i < (big ? 6 : 3); i++) emitBallTrail(cx, B.ty, 2.2);
  if(SHOP.ball === 'supernova_core'){
    // Supernova Core signature multi-layered shockwave explosion on net impact!
    pushPart({ type: 'shock', x: cx, y: B.ty, life: 0.56, max: 0.56, col: '#ffe44d', s: 130 }, true);
    pushPart({ type: 'shock', x: cx, y: B.ty, life: 0.44, max: 0.44, col: '#ff52d9', s: 96 }, true);
    pushPart({ type: 'shock', x: cx, y: B.ty, life: 0.32, max: 0.32, col: '#ffffff', s: 64 }, true);
  } else if(big){
    pushPart({ type: 'shock', x: cx, y: B.ty, life: 0.4, max: 0.4, col: bd.col, s: 90 }, true);
  }
  if(sfx.netRip) sfx.netRip(big); else { Audio.hiss(0.35, 0.32, 'highpass', 2200, 0, { rev: 0.25 }); Audio.tone(120, 0.18, 'sine', 0.25, 60); } shake(big ? 0.3 : 0.18, big ? 7 : 4); flash = Math.max(flash, big ? 0.45 : 0.25); flashCol = '#ffffff';
}

function stepBallFx(dt){
  const B = ballFx; if(!B) return; B.t += dt; B.rot += dt * 28;
  const cdScale = getBallShootCdScale();
  const canPierce = getBallPierce();
  if(B.ph === 'activeShot'){
    const k = Math.min(1, B.t / B.dur), u = 1 - k;
    const tx = B.p.x + B.txRel, mx = (B.x0 + tx) / 2;
    B.x = u * u * B.x0 + 2 * u * k * mx + k * k * tx;
    B.y = u * u * B.y0 + 2 * u * k * B.cy + k * k * B.ty;
    emitBallTrail(B.x, B.y, 1.85);
    // Galaxy Star can also pierce an airborne defender along its path toward goal
    if(canPierce && !B.pierced){
      for(const o of opps){
        if(o.hit <= 0 && Math.hypot(B.x - o.x, B.y - o.y) < 24){
          B.pierced = true; o.hit = 1.3; o.vy = -280; addScore(2); sfx.hit();
          burst(o.x, o.y, '#c77dff', 14, 210);
          addText(o.x, o.y - 34, I18n.t('piercePop') + ' +2', '#c77dff', 16, 0.95);
          break;
        }
      }
    }
    const G = B.p.goal;
    // Check diving goalie save right at goal mouth
    if(!B.checkedGk && k >= 0.78 && G && G.gk && !G.gk.hit){
      B.checkedGk = true;
      if(Math.abs(B.y - G.gk.y) < 22){
        if(canPierce && !B.pierced){
          B.pierced = true;
          G.gk.hit = 1.4; G.gk.vx = 320; G.gk.vy = -240;
          addScore(2); sfx.perfect();
          burst(B.x, B.y, '#c77dff', 18, 220);
          addText(B.p.x, G.gk.y - 30, I18n.t('piercePop'), '#c77dff', 18, 1.05);
        } else {
          G.shot = false;
          B.ph = 'bounce'; B.t = 0; B.vx = -260; B.vy = -200;
          sfx.save(); Audio.crowdOoh(); shake(0.2, 5);
          burst(B.x, B.y, '#ffffff', 14, 180);
          addText(B.p.x, G.gk.y - 26, I18n.t('keeperBlock'), '#ff7a80', 18, 1.0);
          return;
        }
      }
    }
    if(k >= 1){
      ripNet(B, true);
      if(G && !G.done){
        G.done = true; G.in = true;
        hitSlowT = 0.15;
        scoreGoal(B.p, true);
      }
      B.ph = 'out'; B.t = 0; B.vx = 480; B.vy = (Math.random() - 0.5) * 160;
    }
  } else if(B.ph === 'freeShot'){
    B.x += B.vx * dt; B.y += B.vy * dt;
    emitBallTrail(B.x, B.y, 1.5);
    for(const o of opps){
      if(o.hit <= 0 && Math.hypot(B.x - o.x, B.y - o.y) < 24){
        o.hit = 1.3; o.vy = -280; addScore(2); sfx.hit(); burst(o.x, o.y, canPierce && !B.pierced ? '#c77dff' : '#f6c33b', 14, 200);
        if(canPierce && !B.pierced){
          B.pierced = true;
          addText(o.x, o.y - 34, I18n.t('piercePop') + ' +2', '#c77dff', 16, 0.95);
          hud();
          break;
        }
        addText(o.x, o.y - 34, I18n.t('knockAside') + ' +2', '#f6c33b', 16, 0.9);
        B.ph = 'ret'; B.t = 0; B.rx = B.x; B.ry = B.y; hud(); return;
      }
    }
    for(const p of pipes){
      if(p.header && p.header.hit <= 0){
        const jump = Math.max(0, Math.sin(t * p.header.rate + p.header.ph));
        const dx = p.x + PW / 2, dy = (p.gy + p.gap / 2) - 16 - jump * p.header.h;
        if(Math.hypot(B.x - dx, B.y - dy) < 24){
          p.header.hit = 1.5; p.header.vx = 360; p.header.vy = -280; addScore(2); sfx.hit();
          burst(dx, dy, canPierce && !B.pierced ? '#c77dff' : '#f6c33b', 14, 200);
          if(canPierce && !B.pierced){
            B.pierced = true;
            addText(dx, dy - 30, I18n.t('piercePop') + ' +2', '#c77dff', 16, 0.95);
            hud();
            break;
          }
          addText(dx, dy - 30, I18n.t('knockAside') + ' +2', '#f6c33b', 16, 0.9);
          B.ph = 'ret'; B.t = 0; B.rx = B.x; B.ry = B.y; hud(); return;
        }
      }
    }
    for(const c of cards){
      if(!c.dead && c.warn <= 0 && Math.hypot(B.x - c.x, B.y - c.y) < 20){
        c.dead = true; addScore(2); sfx.hit(); burst(c.x, c.y, '#ff3b44', 12, 180);
        addText(c.x, c.y - 24, I18n.t('knockAside') + ' +2', '#ff7a80', 15, 0.9);
        if(canPierce && !B.pierced){ B.pierced = true; hud(); break; }
        B.ph = 'ret'; B.t = 0; B.rx = B.x; B.ry = B.y; hud(); return;
      }
    }
    if(B.t > 0.34 * cdScale || B.x > W + 10){ B.ph = 'ret'; B.t = 0; B.rx = B.x; B.ry = B.y; }
  } else if(B.ph === 'shot'){
    const shotDur = SHOP.ball === 'supernova_core' ? 0.13 : SHOP.ball === 'fire' ? 0.14 : 0.17;
    const k = Math.min(1, B.t / shotDur), tx = B.p.x + B.txRel; B.x = B.x0 + (tx - B.x0) * k; B.y = B.y0 + (B.ty - B.y0) * k;
    emitBallTrail(B.x, B.y, 1.4);
    if(k >= 1){ ripNet(B, false); B.ph = 'out'; B.t = 0; B.vx = 460; B.vy = (Math.random() - 0.5) * 160; }
  } else if(B.ph === 'out'){
    B.x += B.vx * dt; B.y += B.vy * dt; B.vx *= 1 - dt * 2.2; emitBallTrail(B.x, B.y, 1.1);
    if(B.t > 0.32 * cdScale){ B.ph = 'bounce'; B.t = 0; B.vx = -(240 + Math.random() * 160); B.vy = -(300 + Math.random() * 200); }
  } else if(B.ph === 'bounce'){
    B.vy += 950 * dt; B.x += B.vx * dt; B.y += B.vy * dt;
    const L = P.x - 60, R = Math.min(W - 10, P.x + 260), T = Math.max(28, P.y - 130), Bt = Math.min(GROUND - 6, P.y + 95);
    if(B.x < L){ B.x = L; B.vx = Math.abs(B.vx) * 0.9; Audio.tone(300, 0.04, 'sine', 0.06); }
    if(B.x > R){ B.x = R; B.vx = -Math.abs(B.vx) * 0.9; Audio.tone(300, 0.04, 'sine', 0.06); }
    if(B.y < T){ B.y = T; B.vy = Math.abs(B.vy); }
    if(B.y > Bt){ B.y = Bt; B.vy = -Math.abs(B.vy) * 0.8 - 160; Audio.tone(220, 0.05, 'sine', 0.08); }
    if(Math.random() < 0.5) emitBallTrail(B.x, B.y, 0.9);
    if(B.t > 0.55 * cdScale){ B.ph = 'ret'; B.t = 0; B.rx = B.x; B.ry = B.y; }
  } else {
    const retDur = 0.3 * cdScale;
    const k = Math.min(1, B.t / retDur), e = 1 - (1 - k) * (1 - k), fx = P.x + 13, fy = P.y + FEET - 5;
    B.x = B.rx + (fx - B.rx) * e; B.y = B.ry + (fy - B.ry) * e - Math.sin(k * Math.PI) * 45;
    if((SHOP.ball === 'volt' || SHOP.ball === 'void_lightning') && Math.random() < 0.65) emitBallTrail(B.x, B.y, 1.1);
    if(k >= 1){ ballFx = null; hud(); }
  }
}
function drawBallFx(g){
  const B = ballFx; if(!B) return;
  if(!B.hist) B.hist = [];
  B.hist.push({ x: B.x, y: B.y });
  if(B.hist.length > 10) B.hist.shift();
  // Dragon Sphere undulating red-gold energy dragon ribbon behind the flying shot!
  if(SHOP.ball === 'dragon' && B.hist.length > 2 && (B.ph === 'shot' || B.ph === 'activeShot' || B.ph === 'freeShot')){
    g.save();
    g.lineCap = 'round';
    g.beginPath();
    B.hist.forEach((pt, idx) => {
      const wave = Math.sin(t * 26 + idx * 1.1) * (6 - idx * 0.4);
      idx === 0 ? g.moveTo(pt.x, pt.y + wave) : g.lineTo(pt.x, pt.y + wave);
    });
    g.strokeStyle = 'rgba(255,59,31,.72)'; g.lineWidth = 10; g.stroke();
    g.strokeStyle = 'rgba(255,220,68,.92)'; g.lineWidth = 4.2; g.stroke();
    g.restore();
  }
  g.save(); g.translate(B.x, B.y); g.rotate(B.rot); ballPix(g, (B.ph === 'shot' || B.ph === 'activeShot') ? 6.5 : 5.4); g.restore();
}

/* ================= DRAWING ================= */
function rr(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function bigText(g, txt, x, y, size, col, lw){ g.font = size + 'px ' + FONT_D; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = lw || 8; g.strokeStyle = '#0b110d'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y); }
function smallText(g, txt, x, y, size, col){ g.font = '600 ' + size + 'px ' + FONT_U; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(6,19,12,.85)'; g.strokeText(txt, x, y); g.fillStyle = col || '#fff7df'; g.fillText(txt, x, y); }
function drawGeoParticle(g, p, isShop){
  const k = Math.max(0, p.life / p.max);
  const u = 1 - k;
  if(p.type === 'shock'){
    g.globalAlpha = k * 0.9; g.strokeStyle = p.col || '#38c6ff'; g.lineWidth = 3.5 * k + 1;
    g.beginPath();
    if(isShop) g.ellipse(p.x, p.y, 14 + u * p.s, (14 + u * p.s) * 0.28, 0, 0, 6.283);
    else g.arc(p.x, p.y, 8 + u * (p.s || 50), 0, 6.283);
    g.stroke(); return true;
  }
  if(p.type === 'flame'){
    g.save(); g.globalAlpha = k * 0.95; g.translate(p.x, p.y); g.rotate((p.rot || 0) + Math.sin(t * 18 + p.x) * 0.22);
    const s = p.s * (0.45 + k * 0.65);
    g.fillStyle = p.col || '#ff5500';
    g.beginPath(); g.moveTo(s, 0); g.quadraticCurveTo(0, -s * 0.65, -s * 0.75, 0); g.quadraticCurveTo(0, s * 0.65, s, 0); g.closePath(); g.fill();
    g.fillStyle = '#fff5b8';
    g.beginPath(); g.moveTo(s * 0.55, 0); g.quadraticCurveTo(0, -s * 0.3, -s * 0.35, 0); g.quadraticCurveTo(0, s * 0.3, s * 0.55, 0); g.closePath(); g.fill();
    g.restore(); return true;
  }
  if(p.type === 'zigzag' || p.type === 'bolt'){
    g.save(); g.globalAlpha = k; g.translate(p.x, p.y); g.rotate(p.rot || 0);
    const s = p.s || 11;
    g.strokeStyle = p.col || '#38c6ff'; g.lineWidth = 2.1 * k + 0.8;
    g.beginPath();
    g.moveTo(-s * 0.65, -2.5); g.lineTo(-s * 0.2, 3.2); g.lineTo(s * 0.18, -3.5); g.lineTo(s * 0.65, 2.2);
    g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.9 * k; g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'snowflake'){
    g.save(); g.globalAlpha = k * 0.92; g.translate(p.x, p.y); g.rotate((p.rot || 0) + u * 2.4);
    const s = p.s * (0.65 + k * 0.4);
    g.strokeStyle = p.col || '#e6ffff'; g.lineWidth = 1.25;
    for(let i = 0; i < 3; i++){
      const a = i * Math.PI / 3;
      const dx = Math.cos(a) * s, dy = Math.sin(a) * s;
      g.beginPath(); g.moveTo(-dx, -dy); g.lineTo(dx, dy); g.stroke();
    }
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, s * 0.24, 0, 6.283); g.fill();
    g.restore(); return true;
  }
  if(p.type === 'iceShard' || p.type === 'ice'){
    g.save(); g.globalAlpha = k * 0.92; g.translate(p.x, p.y); g.rotate(p.rot || (k * 3));
    const s = p.s * (0.6 + k * 0.45);
    g.fillStyle = p.col || '#5ce6ff'; g.strokeStyle = '#ffffff'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(s, 0); g.lineTo(0, -s * 0.42); g.lineTo(-s * 0.9, 0); g.lineTo(0, s * 0.42); g.closePath(); g.fill(); g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'ribbon'){
    g.save(); g.globalAlpha = k * 0.85; g.translate(p.x, p.y);
    const s = p.s || 11;
    g.strokeStyle = p.col || '#ffd426'; g.lineWidth = 3.2 * k + 0.8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-s * 0.6, Math.sin(u * 6) * 3); g.quadraticCurveTo(0, -Math.sin(u * 6) * 4, s * 0.6, 0); g.stroke();
    g.strokeStyle = 'rgba(255,252,220,.85)'; g.lineWidth = 1.2 * k; g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'pixelGrid'){
    g.save(); g.globalAlpha = k * 0.92; g.translate(p.x, p.y);
    const s = p.s * (0.6 + k * 0.45);
    g.strokeStyle = p.col || '#00f5ff'; g.lineWidth = 1.3;
    g.strokeRect(-s * 0.5, -s * 0.5, s, s);
    g.fillStyle = '#ffffff'; g.fillRect(-s * 0.2, -s * 0.2, s * 0.4, s * 0.4);
    g.restore(); return true;
  }
  if(p.type === 'prism'){
    g.save(); g.globalAlpha = k * 0.95; g.translate(p.x, p.y); g.rotate((p.rot || 0) + u * 3.5);
    const s = p.s * (0.55 + k * 0.5);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.68, 0); g.lineTo(0, s); g.closePath(); g.fill();
    g.fillStyle = '#48f5e2'; g.beginPath(); g.moveTo(0, -s); g.lineTo(-s * 0.68, 0); g.lineTo(0, s); g.closePath(); g.fill();
    g.strokeStyle = '#e8ffff'; g.lineWidth = 0.8; g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'dragonSeg'){
    g.save(); g.globalAlpha = k * 0.92; g.translate(p.x, p.y);
    const s = p.s * (0.6 + k * 0.5);
    g.strokeStyle = '#ff3b1f'; g.lineWidth = 4.2 * k + 1.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-s * 0.7, Math.sin(t * 22 + p.x * 0.08) * 4); g.lineTo(s * 0.7, -Math.sin(t * 22 + p.x * 0.08) * 4); g.stroke();
    g.strokeStyle = '#ffe44d'; g.lineWidth = 1.8 * k + 0.5; g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'rift'){
    g.save(); g.globalAlpha = k * 0.94; g.translate(p.x, p.y); g.rotate(p.rot || 0);
    const s = p.s || 14;
    g.strokeStyle = '#c74bff'; g.lineWidth = 5 * k + 1.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-s * 0.8, -2); g.lineTo(-s * 0.25, 3); g.lineTo(s * 0.22, -3.5); g.lineTo(s * 0.8, 2); g.stroke();
    g.strokeStyle = '#090214'; g.lineWidth = 2.4 * k + 0.6; g.stroke();
    g.strokeStyle = '#ffe44d'; g.lineWidth = 0.9 * k; g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'comet'){
    g.save(); g.globalAlpha = k * 0.92;
    const s = (p.s || 15) * (0.5 + k * 0.5);
    const cg = g.createLinearGradient(p.x, p.y, p.x - s, p.y);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.35, p.col || '#48f5e2'); cg.addColorStop(1, 'rgba(72,245,226,0)');
    g.strokeStyle = cg; g.lineWidth = 2.8 * k + 0.8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - s, p.y); g.stroke();
    drawStar4(g, p.x, p.y, 2.8 * k + 1.2, '#ffffff');
    g.restore(); return true;
  }
  if(p.type === 'circuit'){
    g.save(); g.globalAlpha = k * 0.9; g.translate(p.x, p.y);
    const s = p.s || 13;
    g.strokeStyle = p.col || '#00f5ff'; g.lineWidth = 1.8 * k + 0.6;
    g.beginPath(); g.moveTo(-s * 0.7, 0); g.lineTo(-s * 0.15, 0); g.lineTo(s * 0.1, -4.5); g.lineTo(s * 0.65, -4.5); g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(s * 0.65, -4.5, 1.8 * k + 0.6, 0, 6.283); g.fill();
    g.restore(); return true;
  }
  if(p.type === 'smoke'){ g.globalAlpha = k * 0.65; g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, p.s * (1.5 - k * 0.55), 0, 6.283); g.fill(); return true; }
  if(p.type === 'star'){ g.globalAlpha = k; drawStar4(g, p.x, p.y, p.s * (0.5 + k * 0.6), p.col); return true; }
  if(p.type === 'holo'){ g.globalAlpha = k * 0.85; g.strokeStyle = p.col; g.lineWidth = 1.7; g.beginPath(); g.ellipse(p.x, p.y, p.s * (0.6 + u), p.s * (0.28 + u * 0.4), 0.25, 0, 6.283); g.stroke(); return true; }
  if(p.type === 'feather'){ g.globalAlpha = k; g.save(); g.translate(p.x, p.y); g.rotate(-0.45); g.fillStyle = p.col; g.beginPath(); g.ellipse(0, 0, p.s * 0.7, p.s * 0.26, 0, 0, 6.283); g.fill(); g.restore(); return true; }
  if(p.type === 'petal'){ g.globalAlpha = k * 0.92; g.save(); g.translate(p.x, p.y); g.rotate(p.rot || 0); g.fillStyle = p.col; g.beginPath(); g.ellipse(0, 0, p.s * 0.72, p.s * 0.38, 0, 0, 6.283); g.fill(); g.restore(); return true; }
  if(p.type === 'slash'){
    g.save(); g.globalAlpha = k * 0.95; g.translate(p.x, p.y);
    g.strokeStyle = p.col || '#ff4d6d'; g.lineWidth = 4.4 * k + 1.2;
    g.beginPath(); g.arc(0, 0, (p.s || 40) * (0.55 + u * 0.55), -1.15, 1.15); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.6 * k;
    g.beginPath(); g.arc(2, 0, (p.s || 40) * (0.55 + u * 0.55), -0.9, 0.9); g.stroke();
    g.restore(); return true;
  }
  if(p.type === 'dwave'){
    g.save(); g.globalAlpha = k * 0.92; g.translate(p.x, p.y);
    g.strokeStyle = '#ff5400'; g.lineWidth = 7 * k + 2;
    g.beginPath(); g.arc(0, 0, (p.s || 56) * (0.5 + u * 0.9), -1.05, 1.05); g.stroke();
    g.strokeStyle = '#ffe247'; g.lineWidth = 3.2 * k + 1;
    g.beginPath(); g.arc(3, 0, (p.s || 56) * (0.5 + u * 0.9), -0.85, 0.85); g.stroke();
    g.restore(); return true;
  }
  return false;
}

function drawStar4(g, x, y, s, col){
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(x, y - s); g.lineTo(x + s * 0.28, y - s * 0.28);
  g.lineTo(x + s, y); g.lineTo(x + s * 0.28, y + s * 0.28);
  g.lineTo(x, y + s); g.lineTo(x - s * 0.28, y + s * 0.28);
  g.lineTo(x - s, y); g.lineTo(x - s * 0.28, y - s * 0.28);
  g.closePath(); g.fill();
}

function ballPix(g, r, ballId){
  const id = ballId || SHOP.ball || 'classic';
  if(id === 'fire'){
    const fl = 0.85 + Math.sin(t * 24) * 0.18;
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.1 * fl);
    gl.addColorStop(0, 'rgba(255,235,120,.95)'); gl.addColorStop(0.5, 'rgba(255,95,15,.72)'); gl.addColorStop(1, 'rgba(255,35,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.1 * fl, 0, 6.283); g.fill();
    // Flickering flame tongues
    g.fillStyle = 'rgba(255,140,20,.85)';
    for(let i = 0; i < 6; i++){
      const a = i / 6 * 6.283 + t * 4, fr = r * (1.2 + Math.sin(t * 22 + i * 2) * 0.28);
      g.beginPath(); g.arc(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, fr * 0.42, 0, 6.283); g.fill();
    }
    g.fillStyle = '#ff5400'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.lineWidth = 1; g.strokeStyle = '#6b1200'; g.stroke();
    g.fillStyle = '#fff0a0'; g.beginPath(); for(let i = 0; i < 5; i++){ const a = i / 5 * 6.283 - 1.57; g.lineTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5); } g.closePath(); g.fill();
    return;
  }
  if(id === 'volt'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.1);
    gl.addColorStop(0, 'rgba(220,250,255,.95)'); gl.addColorStop(0.55, 'rgba(0,180,255,.65)'); gl.addColorStop(1, 'rgba(0,100,255,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.1, 0, 6.283); g.fill();
    g.fillStyle = '#1488ff'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.lineWidth = 1.2; g.strokeStyle = '#d8f6ff'; g.stroke();
    // Crackling jagged electric arcs around ball
    g.strokeStyle = '#8ce8ff'; g.lineWidth = 1.2;
    for(let k = 0; k < 3; k++){
      const a = t * 8 + k * 2.1;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
      g.lineTo(Math.cos(a + 0.35) * r * 1.48, Math.sin(a + 0.35) * r * 1.48);
      g.lineTo(Math.cos(a + 0.7) * r * 1.05, Math.sin(a + 0.7) * r * 1.05);
      g.stroke();
    }
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(-r * 0.15, -r * 0.65); g.lineTo(r * 0.4, -r * 0.65); g.lineTo(0, -r * 0.05); g.lineTo(r * 0.35, -r * 0.05); g.lineTo(-r * 0.3, r * 0.7); g.lineTo(-r * 0.05, r * 0.1); g.lineTo(-r * 0.45, r * 0.1); g.closePath(); g.fill();
    return;
  }
  if(id === 'frost'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.0);
    gl.addColorStop(0, 'rgba(235,255,255,.95)'); gl.addColorStop(0.55, 'rgba(56,217,245,.55)'); gl.addColorStop(1, 'rgba(0,160,220,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.0, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#e8ffff'); gr.addColorStop(0.6, '#5ce6ff'); gr.addColorStop(1, '#0b7ea8');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.1; g.stroke();
    // 6-point crystal snowflake core
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1.1;
    for(let i = 0; i < 3; i++){
      const a = i * Math.PI / 3;
      g.beginPath(); g.moveTo(Math.cos(a) * -r * 0.7, Math.sin(a) * -r * 0.7); g.lineTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); g.stroke();
    }
    return;
  }
  if(id === 'gold'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.0);
    gl.addColorStop(0, 'rgba(255,250,190,.95)'); gl.addColorStop(0.55, 'rgba(246,195,59,.55)'); gl.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.0, 0, 6.283); g.fill();
    // Rotating golden shimmer rays
    g.save(); g.rotate(t * 2.5);
    g.strokeStyle = 'rgba(255,244,170,.75)'; g.lineWidth = 1.3;
    for(let i = 0; i < 4; i++){
      const a = i * Math.PI / 2;
      g.beginPath(); g.moveTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05); g.lineTo(Math.cos(a) * r * 1.65, Math.sin(a) * r * 1.65); g.stroke();
    }
    g.restore();
    const gr = g.createLinearGradient(-r, -r, r, r); gr.addColorStop(0, '#fff7c4'); gr.addColorStop(0.5, '#f6c33b'); gr.addColorStop(1, '#9c6b06');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.lineWidth = 1; g.strokeStyle = '#6e4a00'; g.stroke();
    drawStar4(g, 0, 0, r * 0.62, '#fffbe0');
    return;
  }
  if(id === 'plasma'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.1);
    gl.addColorStop(0, 'rgba(240,180,255,.95)'); gl.addColorStop(0.5, 'rgba(180,38,255,.65)'); gl.addColorStop(1, 'rgba(0,245,255,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.1, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#d24dff'); gr.addColorStop(1, '#3b0a75');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#00f5ff'; g.lineWidth = 1.2; g.stroke();
    // Cyber energy wave grid
    g.beginPath(); g.ellipse(0, 0, r * 1.35, r * 0.45, t * 2, 0, 6.283); g.stroke();
    return;
  }
  if(id === 'galaxy'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.2);
    gl.addColorStop(0, 'rgba(185,120,255,.85)'); gl.addColorStop(0.55, 'rgba(80,25,160,.55)'); gl.addColorStop(1, 'rgba(15,5,40,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.2, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#7209b7'); gr.addColorStop(0.55, '#240046'); gr.addColorStop(1, '#080314');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(199,125,255,.8)'; g.lineWidth = 1; g.stroke();
    // Spinning nebula ring & cosmic stars
    g.save(); g.rotate(-0.45);
    g.strokeStyle = 'rgba(114,239,221,.85)'; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, 0, r * 1.55, r * 0.48, 0, 0, 6.283); g.stroke();
    g.restore();
    drawStar4(g, -r * 0.25, -r * 0.15, r * 0.36, '#ffffff');
    drawStar4(g, r * 0.32, r * 0.22, r * 0.28, '#ffd166');
    return;
  }
  if(id === 'diamond'){
    const gl = g.createRadialGradient(0, 0, r * 0.18, 0, 0, r * 2.25);
    gl.addColorStop(0, 'rgba(210,255,255,.95)'); gl.addColorStop(0.5, 'rgba(72,245,226,.58)'); gl.addColorStop(1, 'rgba(0,180,216,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.25, 0, 6.283); g.fill();
    const gr = g.createLinearGradient(-r, -r, r, r);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.42, '#62fff2'); gr.addColorStop(1, '#0088ad');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#e8ffff'; g.lineWidth = 1.25; g.stroke();
    // Faceted crystal diamond cut inside orb
    g.strokeStyle = 'rgba(255,255,255,.88)'; g.lineWidth = 1.1;
    g.beginPath();
    for(let i = 0; i < 6; i++){
      const a = i * Math.PI / 3 + t * 1.5;
      const px = Math.cos(a) * r * 0.68, py = Math.sin(a) * r * 0.68;
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.stroke();
    drawStar4(g, -r * 0.28, -r * 0.28, r * 0.45, '#ffffff');
    return;
  }
  if(id === 'dragon'){
    const fl = 0.88 + Math.sin(t * 22) * 0.16;
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.35 * fl);
    gl.addColorStop(0, 'rgba(255,245,150,.95)'); gl.addColorStop(0.5, 'rgba(255,90,0,.72)'); gl.addColorStop(1, 'rgba(220,20,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.35 * fl, 0, 6.283); g.fill();
    // Swirling golden dragon fire ring
    g.save(); g.rotate(t * 4.2);
    g.strokeStyle = 'rgba(255,220,70,.85)'; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(0, 0, r * 1.48, r * 0.56, 0.4, 0, 6.283); g.stroke();
    g.restore();
    const gr = g.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#fff394'); gr.addColorStop(0.52, '#ff8800'); gr.addColorStop(1, '#b81d00');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#ffd426'; g.lineWidth = 1.2; g.stroke();
    // 4-star Dragon Sphere core
    const pts = [[-0.28, -0.22], [0.28, -0.22], [-0.22, 0.28], [0.24, 0.28]];
    for(const [dx, dy] of pts) drawStar4(g, dx * r, dy * r, r * 0.26, '#d90429');
    return;
  }
  if(id === 'supernova_core'){
    const pulse = 0.9 + Math.sin(t * 20) * 0.14;
    const gl = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.55 * pulse);
    gl.addColorStop(0, 'rgba(255,255,235,.98)'); gl.addColorStop(0.45, 'rgba(255,212,38,.76)'); gl.addColorStop(0.76, 'rgba(255,82,217,.38)'); gl.addColorStop(1, 'rgba(130,20,200,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.55 * pulse, 0, 6.283); g.fill();
    g.save(); g.rotate(t * 2.4);
    g.fillStyle = 'rgba(255,224,72,.86)';
    for(let i = 0; i < 8; i++){
      const a = (i / 8) * 6.283;
      const fl = r * (1.42 + Math.sin(t * 18 + i * 1.7) * 0.24);
      g.beginPath();
      g.moveTo(Math.cos(a - 0.18) * r * 0.88, Math.sin(a - 0.18) * r * 0.88);
      g.lineTo(Math.cos(a) * fl, Math.sin(a) * fl);
      g.lineTo(Math.cos(a + 0.18) * r * 0.88, Math.sin(a + 0.18) * r * 0.88);
      g.closePath(); g.fill();
    }
    g.restore();
    const gr = g.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.08, 0, 0, r);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.42, '#ffe44d'); gr.addColorStop(0.78, '#ff5c1a'); gr.addColorStop(1, '#9c1068');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.lineWidth = 1.4; g.strokeStyle = '#fff9d4'; g.stroke();
    drawStar4(g, 0, 0, r * 0.72, '#ffffff');
    return;
  }
  if(id === 'void_lightning'){
    const gl = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.45);
    gl.addColorStop(0, 'rgba(255,232,120,.88)'); gl.addColorStop(0.42, 'rgba(176,56,255,.72)'); gl.addColorStop(1, 'rgba(40,6,92,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.45, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#04010a'); gr.addColorStop(0.55, '#2b0959'); gr.addColorStop(0.88, '#9d38ff'); gr.addColorStop(1, '#ffe44d');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.lineWidth = 1.5; g.strokeStyle = '#ffe44d'; g.stroke();
    for(let k = 0; k < 5; k++){
      const a = t * 11 + k * 1.25;
      g.strokeStyle = k % 2 ? '#ffe44d' : '#e09eff'; g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72);
      g.lineTo(Math.cos(a + 0.35) * r * 1.65, Math.sin(a + 0.35) * r * 1.65);
      g.lineTo(Math.cos(a + 0.7) * r * 0.95, Math.sin(a + 0.7) * r * 0.95);
      g.stroke();
    }
    return;
  }
  if(id === 'retro_leather'){
    const gr = g.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#e3b081'); gr.addColorStop(0.55, '#a86432'); gr.addColorStop(1, '#5e3114');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#3d1d09'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = '#f5dec2'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-r * 0.65, -r * 0.2); g.quadraticCurveTo(0, -r * 0.55, r * 0.65, -r * 0.2); g.stroke();
    g.beginPath(); g.moveTo(-r * 0.65, r * 0.2); g.quadraticCurveTo(0, r * 0.55, r * 0.65, r * 0.2); g.stroke();
    g.beginPath(); g.moveTo(-r * 0.22, -r * 0.35); g.lineTo(-r * 0.22, r * 0.35); g.moveTo(r * 0.22, -r * 0.35); g.lineTo(r * 0.22, r * 0.35); g.stroke();
    return;
  }
  if(id === 'pixel_8bit'){
    g.fillStyle = '#0f172a'; g.fillRect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84);
    g.fillStyle = '#ffffff'; g.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
    g.fillStyle = '#38bdf8'; g.fillRect(-r * 0.36, -r * 0.36, r * 0.72, r * 0.72);
    g.fillStyle = '#0f172a';
    g.fillRect(-r * 0.72, -r * 0.72, r * 0.32, r * 0.32); g.fillRect(r * 0.4, -r * 0.72, r * 0.32, r * 0.32);
    g.fillRect(-r * 0.72, r * 0.4, r * 0.32, r * 0.32); g.fillRect(r * 0.4, r * 0.4, r * 0.32, r * 0.32);
    g.strokeStyle = '#5ce1ff'; g.lineWidth = 1.1; g.strokeRect(-r * 0.92, -r * 0.92, r * 1.84, r * 1.84);
    return;
  }
  if(id === 'emerald_leaf'){
    const gr = g.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#b8ffcf'); gr.addColorStop(0.55, '#22c55e'); gr.addColorStop(1, '#065f46');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#dcfce7'; g.lineWidth = 1.1; g.stroke();
    g.strokeStyle = '#ecfdf5'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-r * 0.55, r * 0.55); g.quadraticCurveTo(0, -r * 0.1, r * 0.55, -r * 0.55); g.stroke();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-r * 0.35, -r * 0.25); g.moveTo(0, 0); g.lineTo(r * 0.35, r * 0.25); g.stroke();
    return;
  }
  if(id === 'neon_pulse'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.0);
    gl.addColorStop(0, 'rgba(0,245,255,.7)'); gl.addColorStop(0.55, 'rgba(255,46,147,.42)'); gl.addColorStop(1, 'rgba(255,46,147,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.0, 0, 6.283); g.fill();
    g.fillStyle = '#0d0d26'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#00f5ff'; g.lineWidth = 1.6; g.stroke();
    g.strokeStyle = '#ff2e93'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 0, r * (0.45 + Math.sin(t * 10) * 0.12), 0, 6.283); g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, r * 0.22, 0, 6.283); g.fill();
    return;
  }
  if(id === 'ocean_wave'){
    const gr = g.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#e0faff'); gr.addColorStop(0.5, '#0ea5e9'); gr.addColorStop(1, '#0c4a6e');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#bae6fd'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.88)'; g.lineWidth = 1.4;
    for(const oy of [-r * 0.25, r * 0.25]){
      g.beginPath(); g.moveTo(-r * 0.65, oy); g.bezierCurveTo(-r * 0.2, oy - r * 0.35, r * 0.2, oy + r * 0.35, r * 0.65, oy); g.stroke();
    }
    return;
  }
  if(id === 'sakura_petal'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.9);
    gl.addColorStop(0, 'rgba(255,220,235,.85)'); gl.addColorStop(1, 'rgba(255,143,171,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 1.9, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#fff5f8'); gr.addColorStop(0.6, '#ff9ebb'); gr.addColorStop(1, '#d6336c');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#fff0f5'; g.lineWidth = 1.1; g.stroke();
    g.fillStyle = '#ffffff';
    for(let i = 0; i < 5; i++){
      const a = i * 6.283 / 5;
      g.beginPath(); g.ellipse(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, r * 0.28, r * 0.14, a, 0, 6.283); g.fill();
    }
    g.fillStyle = '#ffd426'; g.beginPath(); g.arc(0, 0, r * 0.18, 0, 6.283); g.fill();
    return;
  }
  if(id === 'toxic_acid'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.0);
    gl.addColorStop(0, 'rgba(180,255,60,.75)'); gl.addColorStop(1, 'rgba(50,180,20,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.0, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#eaff70'); gr.addColorStop(0.55, '#65d618'); gr.addColorStop(1, '#143b0b');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#c8ff4d'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#0d2608';
    for(let i = 0; i < 3; i++){
      const a = i * 6.283 / 3 - 1.57;
      g.beginPath(); g.arc(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, r * 0.24, 0, 6.283); g.fill();
    }
    return;
  }
  if(id === 'lava_magma'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.05);
    gl.addColorStop(0, 'rgba(255,155,30,.75)'); gl.addColorStop(1, 'rgba(220,30,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.05, 0, 6.283); g.fill();
    g.fillStyle = '#261414'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#ff6b1a'; g.lineWidth = 1.4; g.stroke();
    g.strokeStyle = '#ffe047'; g.lineWidth = 1.35;
    g.beginPath(); g.moveTo(-r * 0.68, -r * 0.3); g.lineTo(-r * 0.1, 0); g.lineTo(r * 0.65, -r * 0.35);
    g.moveTo(-r * 0.1, 0); g.lineTo(r * 0.18, r * 0.72); g.moveTo(-r * 0.1, 0); g.lineTo(-r * 0.52, r * 0.5); g.stroke();
    return;
  }
  if(id === 'ghost_wisp'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.15);
    gl.addColorStop(0, 'rgba(130,255,235,.82)'); gl.addColorStop(0.6, 'rgba(120,90,255,.42)'); gl.addColorStop(1, 'rgba(40,20,90,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.15, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#e8fffb'); gr.addColorStop(0.55, '#48d1cc'); gr.addColorStop(1, '#2a1b5e');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(200,255,250,.88)'; g.lineWidth = 1.1; g.stroke();
    g.fillStyle = '#0d1b2a';
    g.beginPath(); g.arc(-r * 0.26, -r * 0.08, r * 0.15, 0, 6.283); g.arc(r * 0.26, -r * 0.08, r * 0.15, 0, 6.283); g.fill();
    return;
  }
  if(id === 'meteor_rock'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.1);
    gl.addColorStop(0, 'rgba(255,160,50,.72)'); gl.addColorStop(1, 'rgba(255,70,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.1, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#9c8372'); gr.addColorStop(0.65, '#594238'); gr.addColorStop(1, '#2b1d18');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#ff9526'; g.lineWidth = 1.35; g.stroke();
    g.fillStyle = '#33221c';
    g.beginPath(); g.arc(-r * 0.32, -r * 0.18, r * 0.22, 0, 6.283); g.arc(r * 0.3, r * 0.24, r * 0.26, 0, 6.283); g.arc(r * 0.22, -r * 0.34, r * 0.14, 0, 6.283); g.fill();
    return;
  }
  if(id === 'crystal_ice'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.05);
    gl.addColorStop(0, 'rgba(210,248,255,.9)'); gl.addColorStop(0.55, 'rgba(56,189,248,.48)'); gl.addColorStop(1, 'rgba(14,116,144,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.05, 0, 6.283); g.fill();
    const gr = g.createLinearGradient(-r, -r, r, r);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#7dd3fc'); gr.addColorStop(1, '#0369a1');
    g.fillStyle = gr;
    g.beginPath();
    for(let i = 0; i < 8; i++){
      const a = i * Math.PI / 4;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.fill(); g.strokeStyle = '#e0f7ff'; g.lineWidth = 1.2; g.stroke();
    drawStar4(g, 0, 0, r * 0.56, '#ffffff');
    return;
  }
  if(id === 'royal_ruby'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.15);
    gl.addColorStop(0, 'rgba(255,140,175,.85)'); gl.addColorStop(0.55, 'rgba(220,20,75,.52)'); gl.addColorStop(1, 'rgba(120,0,30,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.15, 0, 6.283); g.fill();
    const gr = g.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#ffadc4'); gr.addColorStop(0.45, '#e6194b'); gr.addColorStop(1, '#5e041d');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#ffd426'; g.lineWidth = 1.3; g.stroke();
    g.strokeStyle = 'rgba(255,220,235,.85)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -r * 0.72); g.lineTo(r * 0.65, 0); g.lineTo(0, r * 0.72); g.lineTo(-r * 0.65, 0); g.closePath(); g.stroke();
    drawStar4(g, -r * 0.25, -r * 0.25, r * 0.4, '#ffffff');
    return;
  }
  if(id === 'solar_flare'){
    const pulse = 0.92 + Math.sin(t * 16) * 0.12;
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.35 * pulse);
    gl.addColorStop(0, 'rgba(255,252,200,.95)'); gl.addColorStop(0.5, 'rgba(255,155,0,.68)'); gl.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.35 * pulse, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(255,228,90,.85)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 0, r * 1.28, 0, 6.283); g.stroke();
    const gr = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.48, '#ffd426'); gr.addColorStop(1, '#d9480f');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#fff5b8'; g.lineWidth = 1.1; g.stroke();
    return;
  }
  if(id === 'phoenix_heart'){
    const gl = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.35);
    gl.addColorStop(0, 'rgba(255,245,160,.95)'); gl.addColorStop(0.5, 'rgba(255,95,20,.68)'); gl.addColorStop(1, 'rgba(180,15,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.35, 0, 6.283); g.fill();
    g.save(); g.rotate(t * 3.5);
    g.fillStyle = '#ffd426';
    for(let i = 0; i < 4; i++){
      const a = i * Math.PI / 2;
      g.beginPath(); g.ellipse(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15, r * 0.42, r * 0.16, a + 0.5, 0, 6.283); g.fill();
    }
    g.restore();
    const gr = g.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.1, 0, 0, r);
    gr.addColorStop(0, '#fffbe0'); gr.addColorStop(0.45, '#ff9500'); gr.addColorStop(1, '#9b111e');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
    g.strokeStyle = '#ffe44d'; g.lineWidth = 1.4; g.stroke();
    drawStar4(g, 0, 0, r * 0.58, '#fffce6');
    return;
  }
  if(id === 'blackhole_singularity'){
    const gl = g.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 2.45);
    gl.addColorStop(0, 'rgba(0,0,0,.9)'); gl.addColorStop(0.45, 'rgba(199,75,255,.78)'); gl.addColorStop(0.78, 'rgba(72,245,226,.35)'); gl.addColorStop(1, 'rgba(20,0,48,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.45, 0, 6.283); g.fill();
    g.save(); g.rotate(t * 4.5);
    g.strokeStyle = '#e08aff'; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, 0, r * 1.6, r * 0.5, 0.3, 0, 6.283); g.stroke();
    g.strokeStyle = '#48f5e2'; g.lineWidth = 1.1;
    g.beginPath(); g.ellipse(0, 0, r * 1.38, r * 0.42, -0.5, 0, 6.283); g.stroke();
    g.restore();
    g.fillStyle = '#04010a'; g.beginPath(); g.arc(0, 0, r * 0.88, 0, 6.283); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.stroke();
    return;
  }
  if(id === 'prism_infinity'){
    const gl = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.4);
    gl.addColorStop(0, 'rgba(255,255,255,.95)'); gl.addColorStop(0.45, 'rgba(98,255,242,.62)'); gl.addColorStop(0.75, 'rgba(255,107,224,.4)'); gl.addColorStop(1, 'rgba(90,40,220,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 2.4, 0, 6.283); g.fill();
    const gr = g.createLinearGradient(-r, -r, r, r);
    gr.addColorStop(0, '#ff6be0'); gr.addColorStop(0.35, '#ffe44d'); gr.addColorStop(0.68, '#58fff0'); gr.addColorStop(1, '#a855f7');
    g.fillStyle = gr;
    g.beginPath();
    for(let i = 0; i < 6; i++){
      const a = i * Math.PI / 3 + t * 2.2;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 1.4; g.stroke();
    drawStar4(g, 0, 0, r * 0.65, '#ffffff');
    return;
  }
  // Classic ball: crisp soft rim glow + bright outer rim + dark ink edge for instant readability
  const cGlow = g.createRadialGradient(0, 0, r * 0.55, 0, 0, r * 1.9);
  cGlow.addColorStop(0, 'rgba(255,253,235,.55)'); cGlow.addColorStop(1, 'rgba(255,253,235,0)');
  g.fillStyle = cGlow; g.beginPath(); g.arc(0, 0, r * 1.9, 0, 6.283); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
  g.lineWidth = 2.1; g.strokeStyle = 'rgba(255,253,238,.9)'; g.beginPath(); g.arc(0, 0, r + 1.1, 0, 6.283); g.stroke();
  g.lineWidth = 1.2; g.strokeStyle = '#0c131d'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.stroke();
  g.fillStyle = '#121212'; g.beginPath(); for(let i = 0; i < 5; i++){ const a = i / 5 * 6.283 - 1.57; g.lineTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); } g.closePath(); g.fill();
  g.strokeStyle = '#121212'; for(let i = 0; i < 5; i++){ const a = i / 5 * 6.283 - 1.57; g.beginPath(); g.moveTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); g.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95); g.stroke(); }
}

function currentPose(){
  if(state === 'menu') return Math.sin(t * 6.4) > 0 ? 'flap' : 'idle';
  if(state === 'dying' || state === 'fouled') return 'ouch';
  if(celebT > 1.3 && P.spinT <= 0){
    if(celebStyle === 'knee_slide') return 'kneeSlide';
    if(celebStyle === 'arms_crossed') return 'crossed';
    if(celebStyle === 'crown_bow') return celebT > 2.15 ? 'calma' : 'bow';
  }
  if(skillMove){
    const sk = skillMove, u = sk.t / sk.dur;
    if(sk.id === 'stepover') return (Math.floor(sk.t * 16) % 2 === 0) ? 'stepA' : 'stepB';
    if(sk.id === 'rabona') return (u > 0.18 && u < 0.78) ? 'rabona' : 'kick';
    if(sk.id === 'slide_dribble') return 'lowSlide';
    if(sk.id === 'rainbow') return u < 0.35 ? 'rabona' : (u < 0.75 ? 'flap' : 'kick');
    if(sk.id === 'juggle_volley') return u < 0.52 ? ((Math.floor(sk.t * 10) % 2) ? 'kick' : 'idle') : (u < 0.82 ? 'flap' : 'kick');
    if(sk.id === 'roulette') return 'kick';
  }
  if(P.spinT > 0 || P.poseT > 0) return 'dash';
  if(P.kickT > 0) return 'kick';
  if(P.flapT > 0) return 'flap';
  return (Math.sin(t * 10) > 0 && P.vy < 120) ? 'kick' : 'idle';
}

function drawGoalTop(g, x, G){
  const p1 = { x: x + 5, y: G.top + 4 }, p2 = { x: x + 5, y: G.bot - 4 }, bx = x + PW + 14, b1 = G.top + 18, b2 = G.bot - 18, R = G.rip;
  g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(bx, b1); g.lineTo(bx, b2); g.lineTo(p2.x, p2.y); g.closePath(); g.fillStyle = 'rgba(0,0,0,.22)'; g.fill();
  g.save(); g.clip(); g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1;
  for(let i = 1; i < 9; i++){ const k = i / 9; g.beginPath(); g.moveTo(p1.x, p1.y + (p2.y - p1.y) * k); g.lineTo(bx, b1 + (b2 - b1) * k); g.stroke(); }
  for(let i = 1; i < 6; i++){ const k = i / 6, xx = p1.x + (bx - p1.x) * k; g.beginPath(); g.moveTo(xx, p1.y + (b1 - p1.y) * k); g.lineTo(xx, p2.y + (b2 - p2.y) * k); g.stroke(); }
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(p2.x, p2.y); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(p1.x, p1.y); g.lineTo(bx, b1); g.moveTo(p2.x, p2.y); g.lineTo(bx, b2); g.stroke();
  if(R){
    const k = Math.min(1, R.t / 0.12), hole = 26 * k, cy = clamp(R.y, b1 + 6, b2 - 6), bulge = 18 * k;
    g.beginPath(); g.moveTo(bx, b1); g.quadraticCurveTo(bx + bulge * 0.5, (b1 + cy - hole) / 2, bx + bulge * 0.6, cy - hole);
    g.moveTo(bx + bulge * 0.6, cy + hole); g.quadraticCurveTo(bx + bulge * 0.5, (cy + hole + b2) / 2, bx, b2); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1;
    for(let i = 0; i < 9; i++){ const a = -1.1 + i * 0.275, sx = bx + bulge * 0.6, sy = cy + (i < 5 ? -hole : hole) * (0.4 + 0.6 * Math.abs(i - 4) / 4); g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(a) * 12 + Math.sin(t * 10 + i) * 2, sy + Math.sin(a) * 12); g.stroke(); }
  } else { g.beginPath(); g.moveTo(bx, b1); g.lineTo(bx, b2); g.stroke(); }
  for(const q of [p1, p2]){ g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(q.x + 2, q.y + 2, 6, 0, 6.283); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(q.x, q.y, 5.5, 0, 6.283); g.fill(); g.strokeStyle = 'rgba(11,17,13,.5)'; g.lineWidth = 1.2; g.stroke(); }
}

function drawDribble(g, pose){
  const ph = t * 9; let bx = 13 + Math.sin(ph) * 3.5, by = FEET - 4.5 - Math.abs(Math.sin(ph)) * 2.2, bRot = t * 11;
  if(skillMove){
    const sk = skillMove, u = clamp(sk.t / sk.dur, 0, 1);
    if(sk.id === 'roulette'){
      const a = u * Math.PI * 4;
      bx = Math.cos(a) * 16; by = FEET - 4 + Math.sin(a) * 4.5; bRot = t * 24;
    } else if(sk.id === 'rainbow'){
      bx = -13 + u * 30;
      by = (FEET - 3) - Math.sin(u * Math.PI) * 58;
      bRot = -t * 18;
    } else if(sk.id === 'stepover'){
      bx = 14 + Math.sin(sk.t * 22) * 3.5; by = FEET - 4;
    } else if(sk.id === 'rabona'){
      bx = 12 + Math.sin(u * Math.PI) * 30;
      by = FEET - 5 - Math.sin(u * Math.PI * 2) * 14;
      bRot = t * 26;
    } else if(sk.id === 'juggle_volley'){
      if(u < 0.52){
        const j = (u / 0.52) * 2;
        bx = 13; by = FEET - 8 - Math.abs(Math.sin(j * Math.PI)) * 24;
      } else {
        const v = (u - 0.52) / 0.48;
        bx = 14 + Math.sin(v * Math.PI) * 36;
        by = FEET - 16 - Math.sin(v * Math.PI) * 18;
        bRot = t * 28;
      }
    } else if(sk.id === 'slide_dribble'){
      bx = 21 + Math.sin(sk.t * 16) * 2; by = FEET - 7;
    }
  } else {
    if(pose === 'flap'){ bx = 10; by = FEET - 8; } else if(pose === 'dash'){ bx = 16; by = FEET - 4; } else if(pose === 'kick'){ bx = 15 + Math.sin(ph) * 2; }
  }
  g.save(); g.translate(bx, by); g.rotate(bRot); ballPix(g, 5.2); g.restore();
}

function isPlayerHoldingTrophy(){
  if(!SHOP.trophy || !getTrophyDef(SHOP.trophy)) return false;
  // Auto-hide handheld accessory during championship celebration, set pieces, foul, death, goal celebrations & ALL skill moves!
  if(state === 'trophy' || state === 'setpiece' || state === 'fouled' || state === 'dying' || state === 'over') return false;
  if(celebT > 0 || party > 0 || !!skillMove) return false;
  if(P.spinT > 0 || P.poseT > 0 || P.kickT > 0 || headstartT > 0) return false;
  return true;
}

/* ================= LUXURY METALLIC CANVAS TROPHY RENDERER ================= */
function drawTrophyPedestal(g, w, baseCol, trimCol, plateCol){
  // Two-tier luxury pedestal with gold engraved nameplate
  const bg = g.createLinearGradient(-w, 12, w, 24);
  bg.addColorStop(0, baseCol || '#2a1d14'); bg.addColorStop(0.5, '#110d14'); bg.addColorStop(1, '#261b18');
  g.fillStyle = bg;
  rr(g, -w * 0.82, 11, w * 1.64, 5.5, 2); g.fill();
  g.strokeStyle = trimCol || '#ffe459'; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = bg;
  rr(g, -w, 16, w * 2, 7.5, 2.5); g.fill();
  g.strokeStyle = trimCol || '#ffe459'; g.lineWidth = 1.4; g.stroke();
  // Engraved metallic nameplate plaque
  const pg = g.createLinearGradient(-w * 0.56, 17.5, w * 0.56, 22);
  pg.addColorStop(0, '#fff7ba'); pg.addColorStop(0.5, plateCol || '#ffd426'); pg.addColorStop(1, '#b87200');
  g.fillStyle = pg;
  rr(g, -w * 0.56, 17.6, w * 1.12, 4.2, 1.2); g.fill();
}

function drawTrophyShimmer(g, phase, topY, botY, halfW){
  // Periodic diagonal shimmer glint sweeping smoothly across trophy body
  const cycle = ((phase * 0.65) % 2.4);
  if(cycle > 0.9) return;
  const u = cycle / 0.9; // 0 -> 1
  const sx = -halfW * 1.5 + u * (halfW * 3.0);
  g.save();
  g.globalAlpha = Math.sin(u * Math.PI) * 0.68;
  const sg = g.createLinearGradient(sx - 6, topY, sx + 10, botY);
  sg.addColorStop(0, 'rgba(255,255,255,0)');
  sg.addColorStop(0.5, 'rgba(255,255,240,.95)');
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sg;
  g.beginPath();
  g.moveTo(sx - 5, botY); g.lineTo(sx + 2, botY);
  g.lineTo(sx + 11, topY); g.lineTo(sx + 4, topY);
  g.closePath(); g.fill();
  g.restore();
}

function drawLuxuryTrophy(g, id, x, y, sc, phase){
  const ph = phase || 0;
  g.save();
  g.translate(x, y);
  g.scale(sc, sc);

  // Subtle ambient radiance behind trophy
  const pulse = 0.78 + Math.sin(ph * 4.2) * 0.22;
  const glowCol = id === 'eternal_crown' || id === 'mythic_wings_trophy' ? `rgba(216,120,255,${0.48 * pulse})`
    : id === 'super_cup' || id === 'diamond_boot' || id === 'galactic_globe_cup' ? `rgba(72,245,226,${0.44 * pulse})`
    : id === 'emerald_chalice' ? `rgba(52,232,101,${0.40 * pulse})`
    : id === 'captain_flag' || id === 'legend_medallion' ? `rgba(255,82,119,${0.40 * pulse})`
    : id === 'continental_cup' || id === 'silver_shield' ? `rgba(180,230,255,${0.36 * pulse})`
    : `rgba(255,218,72,${0.38 * pulse})`;
  const aura = g.createRadialGradient(0, -6, 3, 0, -6, 32);
  aura.addColorStop(0, glowCol); aura.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = aura; g.beginPath(); g.arc(0, -6, 32, 0, 6.283); g.fill();

  const goldGr = g.createLinearGradient(-16, -24, 16, 12);
  goldGr.addColorStop(0, '#a86700'); goldGr.addColorStop(0.26, '#fff8c9');
  goldGr.addColorStop(0.5, '#ffd426'); goldGr.addColorStop(0.78, '#d98800'); goldGr.addColorStop(1, '#7a4400');

  const silverGr = g.createLinearGradient(-16, -24, 16, 12);
  silverGr.addColorStop(0, '#6a7c94'); silverGr.addColorStop(0.28, '#ffffff');
  silverGr.addColorStop(0.52, '#d5e4f5'); silverGr.addColorStop(0.8, '#8fa6c2'); silverGr.addColorStop(1, '#4b5b70');

  if(id === 'continental_cup'){
    // Continental Cup ("Tai Voi"): Gleaming platinum-silver amphora with huge sweeping big-ear handles
    drawTrophyPedestal(g, 13.5, '#131d2e', '#d5e6fa', '#ffe459');
    // Giant curved "Big Ears" handles
    g.strokeStyle = silverGr; g.lineWidth = 4.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-10, -19); g.bezierCurveTo(-25, -24, -24, -4, -9, -1); g.stroke();
    g.beginPath(); g.moveTo(10, -19); g.bezierCurveTo(25, -24, 24, -4, 9, -1); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-11, -19); g.bezierCurveTo(-23, -22, -22, -6, -10, -2); g.stroke();
    g.beginPath(); g.moveTo(11, -19); g.bezierCurveTo(23, -22, 22, -6, 10, -2); g.stroke();
    // Sleek amphora chalice body
    g.fillStyle = silverGr;
    g.beginPath();
    g.moveTo(-11.5, -23); g.lineTo(11.5, -23);
    g.bezierCurveTo(13, -10, 8, -1, 3.8, 3);
    g.lineTo(5.5, 11); g.lineTo(-5.5, 11); g.lineTo(-3.8, 3);
    g.bezierCurveTo(-8, -1, -13, -10, -11.5, -23);
    g.closePath(); g.fill();
    g.strokeStyle = '#33465e'; g.lineWidth = 1.2; g.stroke();
    // Rim & waist accent ring
    g.fillStyle = '#ffffff'; rr(g, -12.5, -25, 25, 3, 1.5); g.fill();
    g.fillStyle = '#ffd426'; rr(g, -5.5, 2, 11, 2.6, 1); g.fill();
    drawTrophyShimmer(g, ph, -24, 11, 13);
  } else if(id === 'global_crown'){
    // Global Crown / World Cup: Twisting solid-gold sculptural ribs lifting an ornate globe at apex
    drawTrophyPedestal(g, 13, '#10291b', '#ffd426', '#ffe459');
    // Malachite green bands on base
    g.fillStyle = '#189e4e'; g.fillRect(-10.5, 12.2, 21, 2.2); g.fillRect(-12, 17, 24, 1.8);
    // Twisting golden rising body
    g.fillStyle = goldGr;
    g.beginPath();
    g.moveTo(-6, 11); g.bezierCurveTo(-9, 1, -12, -6, -9, -14);
    g.lineTo(9, -14); g.bezierCurveTo(12, -6, 9, 1, 6, 11);
    g.closePath(); g.fill();
    g.strokeStyle = '#703d00'; g.lineWidth = 1.1; g.stroke();
    // Sculpted spiral relief ribbons
    g.strokeStyle = '#fff9cc'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-4, 9); g.quadraticCurveTo(-8, -2, 3, -12); g.stroke();
    g.beginPath(); g.moveTo(4, 9); g.quadraticCurveTo(8, -2, -2, -12); g.stroke();
    // Crowned golden globe at top
    const glG = g.createRadialGradient(-3.5, -21.5, 1.5, 0, -19, 10);
    glG.addColorStop(0, '#fffce0'); glG.addColorStop(0.45, '#ffd426'); glG.addColorStop(0.85, '#c47800'); glG.addColorStop(1, '#703f00');
    g.fillStyle = glG;
    g.beginPath(); g.arc(0, -19, 9.2, 0, 6.283); g.fill();
    g.strokeStyle = '#7a4500'; g.lineWidth = 1.1; g.stroke();
    // Engraved globe latitude/longitude lines
    g.strokeStyle = 'rgba(255,250,210,.78)'; g.lineWidth = 1;
    g.beginPath(); g.ellipse(0, -19, 9, 3.2, -0.25, 0, 6.283); g.stroke();
    g.beginPath(); g.ellipse(0, -19, 3.6, 9, 0.15, 0, 6.283); g.stroke();
    drawTrophyShimmer(g, ph, -28, 11, 11);
  } else if(id === 'golden_orb'){
    // Golden Orb (Quả Bóng Vàng): Sculpted faceted golden football atop black-gold crystal base
    drawTrophyPedestal(g, 13.5, '#16111c', '#ffd426', '#ffe459');
    // Faceted obsidian-gold crystal plinth
    const cryG = g.createLinearGradient(-11, 0, 11, 12);
    cryG.addColorStop(0, '#3a2c4a'); cryG.addColorStop(0.45, '#140f1d'); cryG.addColorStop(1, '#4d3716');
    g.fillStyle = cryG;
    g.beginPath(); g.moveTo(-10, 11); g.lineTo(-7, 1); g.lineTo(0, -1); g.lineTo(7, 1); g.lineTo(10, 11); g.closePath(); g.fill();
    g.strokeStyle = '#ffd426'; g.lineWidth = 1.2; g.stroke();
    // Engraved Golden Ball
    const ballG = g.createRadialGradient(-4.5, -14.5, 2, 0, -11, 13.5);
    ballG.addColorStop(0, '#fffce6'); ballG.addColorStop(0.35, '#ffe047');
    ballG.addColorStop(0.75, '#d48600'); ballG.addColorStop(1, '#6e3d00');
    g.fillStyle = ballG;
    g.beginPath(); g.arc(0, -11, 12.6, 0, 6.283); g.fill();
    g.strokeStyle = '#6b3a00'; g.lineWidth = 1.3; g.stroke();
    // Engraved classic pentagon seam pattern
    g.fillStyle = 'rgba(138,74,0,.45)'; g.strokeStyle = 'rgba(255,248,200,.72)'; g.lineWidth = 1;
    g.beginPath();
    for(let i = 0; i < 5; i++){
      const a = i * 6.283 / 5 - Math.PI / 2;
      const px = Math.cos(a) * 4.8, py = -11 + Math.sin(a) * 4.8;
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.fill(); g.stroke();
    for(let i = 0; i < 5; i++){
      const a = i * 6.283 / 5 - Math.PI / 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 4.8, -11 + Math.sin(a) * 4.8);
      g.lineTo(Math.cos(a) * 11.4, -11 + Math.sin(a) * 11.4); g.stroke();
    }
    drawTrophyShimmer(g, ph, -24, 2, 13);
  } else if(id === 'golden_boot'){
    // Golden Boot: Sleek 24k striker cleat with metallic soleplate & studs on trophy stand
    drawTrophyPedestal(g, 15, '#1d140e', '#ffd426', '#ffe459');
    g.save();
    g.translate(0, -1);
    // Cleat studs underneath sole
    g.fillStyle = '#fff5b8'; g.strokeStyle = '#7a4500'; g.lineWidth = 0.9;
    [-10, -5, 1, 7, 12].forEach(sx => { g.fillRect(sx, 7.5, 2.4, 3.4); g.strokeRect(sx, 7.5, 2.4, 3.4); });
    // Sculpted athletic boot body
    const btG = g.createLinearGradient(-14, -18, 16, 8);
    btG.addColorStop(0, '#fff9cc'); btG.addColorStop(0.35, '#ffd426');
    btG.addColorStop(0.75, '#d68200'); btG.addColorStop(1, '#754100');
    g.fillStyle = btG;
    g.beginPath();
    g.moveTo(-13, -15); g.lineTo(-3, -15); g.lineTo(-1, -5);
    g.quadraticCurveTo(8, -5, 16, 1.5); g.quadraticCurveTo(18, 5, 14, 7.5);
    g.lineTo(-12, 7.5); g.quadraticCurveTo(-15, 7, -14.5, 2); g.lineTo(-13, -15);
    g.closePath(); g.fill();
    g.strokeStyle = '#6b3900'; g.lineWidth = 1.3; g.stroke();
    // Sleek racing speed stripes & laces
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-8, 1); g.lineTo(-2, -3); g.moveTo(-4, 2); g.lineTo(2, -2); g.stroke();
    g.fillStyle = '#fff7cc'; g.fillRect(-13, 5.2, 28, 2.2);
    drawTrophyShimmer(g, ph, -16, 8, 16);
    g.restore();
  } else if(id === 'super_cup'){
    // Super Cup: Winged diamond-turquoise platinum chalice
    drawTrophyPedestal(g, 13.5, '#0d1e33', '#48f5e2', '#8afff4');
    // Sweeping crystalline wings
    g.fillStyle = '#48f5e2'; g.strokeStyle = '#e8ffff'; g.lineWidth = 1.2;
    for(const dir of [-1, 1]){
      g.save(); g.scale(dir, 1);
      g.beginPath(); g.moveTo(8, -4); g.quadraticCurveTo(22, -16, 20, -24);
      g.quadraticCurveTo(14, -18, 11, -13); g.quadraticCurveTo(17, -9, 13, -1); g.closePath();
      g.fill(); g.stroke();
      g.restore();
    }
    g.fillStyle = goldGr;
    g.beginPath();
    g.moveTo(-10, -22); g.lineTo(10, -22); g.quadraticCurveTo(11, -4, 3.5, 3);
    g.lineTo(5, 11); g.lineTo(-5, 11); g.lineTo(-3.5, 3); g.quadraticCurveTo(-11, -4, -10, -22);
    g.closePath(); g.fill(); g.strokeStyle = '#5e3900'; g.lineWidth = 1.2; g.stroke();
    // Faceted diamond core emblem
    g.fillStyle = '#62fff2'; g.strokeStyle = '#ffffff'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(0, -17); g.lineTo(5.5, -11); g.lineTo(0, -4.5); g.lineTo(-5.5, -11); g.closePath(); g.fill(); g.stroke();
    drawTrophyShimmer(g, ph, -23, 11, 14);
  } else if(id === 'eternal_crown'){
    // SUPER VIP Eternal Crown Trophy: Levitating purple-gold crystal crown chalice + orbiting energy ring!
    drawTrophyPedestal(g, 13.5, '#1d0938', '#ffe44d', '#d878ff');
    const floatY = Math.sin(ph * 4.5) * 2.2;
    // Rotating cosmic energy ring around levitating crown
    g.save();
    g.translate(0, -10 + floatY);
    g.strokeStyle = 'rgba(216,120,255,.88)'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 2, 20, 6.2, -0.25 + Math.sin(ph * 2.2) * 0.14, 0, 6.283); g.stroke();
    g.strokeStyle = 'rgba(255,228,77,.85)'; g.lineWidth = 1.3;
    g.beginPath(); g.ellipse(0, 2, 17, 4.8, 0.35 - Math.sin(ph * 2.2) * 0.12, 0, 6.283); g.stroke();
    // Orbiting twin stars
    const oa = ph * 3.2;
    drawStar4(g, Math.cos(oa) * 19, Math.sin(oa) * 6 + 2, 3.6, '#ffe44d');
    drawStar4(g, -Math.cos(oa) * 19, -Math.sin(oa) * 6 + 2, 3.0, '#8afff4');

    // Floating crystal goblet + royal mythic crown
    const vipG = g.createLinearGradient(-13, -16, 13, 12);
    vipG.addColorStop(0, '#ffe97d'); vipG.addColorStop(0.45, '#d878ff');
    vipG.addColorStop(0.75, '#7621c4'); vipG.addColorStop(1, '#ffe44d');
    g.fillStyle = vipG;
    g.beginPath();
    g.moveTo(-13, -12); g.lineTo(-8, -2); g.lineTo(-4, -15); g.lineTo(0, -3);
    g.lineTo(4, -15); g.lineTo(8, -2); g.lineTo(13, -12);
    g.lineTo(10, 4); g.quadraticCurveTo(0, 10, -10, 4); g.closePath(); g.fill();
    g.strokeStyle = '#fff8c9'; g.lineWidth = 1.5; g.stroke();
    // Glowing crystal heart gem
    g.fillStyle = '#48f5e2'; g.beginPath(); g.moveTo(0, -5); g.lineTo(4, 1); g.lineTo(0, 6); g.lineTo(-4, 1); g.closePath(); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.stroke();
    // Crown tip pearls
    [-13, -4, 4, 13].forEach((tx, idx) => {
      g.fillStyle = idx === 1 || idx === 2 ? '#ffe44d' : '#ff6be0';
      g.beginPath(); g.arc(tx, idx === 1 || idx === 2 ? -15.5 : -12.5, 2.2, 0, 6.283); g.fill();
    });
    drawTrophyShimmer(g, ph, -16, 10, 14);
    g.restore();
  } else if(id === 'golden_glove'){
    // Golden Glove: Sculpted 24k goalkeeper glove standing upright on marble plinth
    drawTrophyPedestal(g, 13.5, '#1c1510', '#ffd426', '#ffe459');
    g.fillStyle = goldGr; g.strokeStyle = '#6b3a00'; g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-7, 11); g.lineTo(-9, 1); g.lineTo(-14, -4); g.quadraticCurveTo(-15, -8, -11, -8); g.lineTo(-8, -5);
    g.lineTo(-8, -19); g.quadraticCurveTo(-8, -23, -5, -23); g.lineTo(-4, -14);
    g.lineTo(-3, -24); g.quadraticCurveTo(0, -26, 2, -23); g.lineTo(2, -14);
    g.lineTo(4, -22); g.quadraticCurveTo(7, -23, 7, -19); g.lineTo(7, -13);
    g.lineTo(9, -18); g.quadraticCurveTo(12, -18, 11, -14); g.lineTo(9, 1); g.lineTo(7, 11);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff5b8'; rr(g, -7.5, 5, 15, 3.5, 1); g.fill();
    drawTrophyShimmer(g, ph, -24, 11, 13);
  } else if(id === 'captain_flag'){
    // Captain Armband Flag: Glowing gold-crimson captain pennant banner with 'C' badge
    drawTrophyPedestal(g, 12.5, '#241016', '#ffd426', '#ff5268');
    // Golden flagpole
    g.fillStyle = goldGr; g.fillRect(-10, -24, 3, 35);
    g.fillStyle = '#fff6b8'; g.beginPath(); g.arc(-8.5, -25.5, 3, 0, 6.283); g.fill();
    // Fluttering pennant flag
    const wv = Math.sin(ph * 6) * 2.2;
    const flG = g.createLinearGradient(-7, -22, 16, -6);
    flG.addColorStop(0, '#e31b3b'); flG.addColorStop(0.55, '#ff4d6d'); flG.addColorStop(1, '#ffd426');
    g.fillStyle = flG; g.strokeStyle = '#ffd426'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-7, -22); g.quadraticCurveTo(5, -23 + wv, 16, -15 + wv); g.quadraticCurveTo(5, -7 + wv, -7, -6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fffbe0'; g.font = 'bold 10px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('C', 2, -14 + wv * 0.4); g.textBaseline = 'alphabetic';
    drawTrophyShimmer(g, ph, -24, 10, 14);
  } else if(id === 'silver_shield'){
    // Silver Shield: Polished platinum championship heraldic shield with royal crest
    drawTrophyPedestal(g, 13.5, '#121d2e', '#d8ebff', '#7fe8ff');
    g.fillStyle = silverGr; g.strokeStyle = '#2d4059'; g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(0, -23); g.lineTo(13, -18); g.quadraticCurveTo(13, -2, 0, 9); g.quadraticCurveTo(-13, -2, -13, -18); g.closePath();
    g.fill(); g.stroke();
    g.strokeStyle = '#ffd426'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(0, -19); g.lineTo(9.5, -15); g.quadraticCurveTo(9.5, -3, 0, 5.5); g.quadraticCurveTo(-9.5, -3, -9.5, -15); g.closePath(); g.stroke();
    drawStar4(g, 0, -8, 5.2, '#ffd426');
    drawTrophyShimmer(g, ph, -23, 9, 13);
  } else if(id === 'olympian_torch'){
    // Olympian Torch: Sculpted metallic stadium torch with lively golden flame
    drawTrophyPedestal(g, 12.5, '#26140c', '#ff9526', '#ffe459');
    g.fillStyle = goldGr; g.strokeStyle = '#6b3900'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-4, 11); g.lineTo(-9, -9); g.lineTo(9, -9); g.lineTo(4, 11); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff3b8'; rr(g, -11, -12, 22, 3.6, 1.5); g.fill();
    // Animated flame plume
    const fl = Math.sin(ph * 9) * 1.8;
    const fG = g.createLinearGradient(0, -28, 0, -10);
    fG.addColorStop(0, '#fff9cc'); fG.addColorStop(0.5, '#ffaa00'); fG.addColorStop(1, '#e62e00');
    g.fillStyle = fG;
    g.beginPath(); g.moveTo(-8, -11); g.quadraticCurveTo(-10, -20, fl, -28); g.quadraticCurveTo(10, -20, 8, -11); g.closePath(); g.fill();
    g.fillStyle = '#fffbe6';
    g.beginPath(); g.moveTo(-4, -11); g.quadraticCurveTo(-4, -17, fl * 0.5, -22); g.quadraticCurveTo(4, -17, 4, -11); g.closePath(); g.fill();
    drawTrophyShimmer(g, ph, -26, 11, 11);
  } else if(id === 'puskas_star'){
    // Puskas Star: Gleaming golden 5-point shooting star sculpture on obsidian base
    drawTrophyPedestal(g, 13.5, '#131626', '#ffd426', '#ffe459');
    g.fillStyle = goldGr; g.fillRect(-3, -2, 6, 13);
    g.strokeStyle = '#ffe459'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-14, 4); g.quadraticCurveTo(-5, -2, 0, -10); g.stroke();
    g.fillStyle = goldGr; g.strokeStyle = '#6b3a00'; g.lineWidth = 1.2;
    g.beginPath();
    for(let i = 0; i < 10; i++){
      const rad = i % 2 === 0 ? 13 : 5.5;
      const a = i * Math.PI / 5 - Math.PI / 2;
      const px = Math.cos(a) * rad, py = -12 + Math.sin(a) * rad;
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.closePath(); g.fill(); g.stroke();
    drawStar4(g, 0, -12, 4.5, '#ffffff');
    drawTrophyShimmer(g, ph, -25, 11, 13);
  } else if(id === 'emerald_chalice'){
    // Emerald Chalice: Royal gold goblet with vivid emerald jewel core
    drawTrophyPedestal(g, 13.5, '#092417', '#34e865', '#ffd426');
    g.fillStyle = goldGr; g.strokeStyle = '#5e3900'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-11, -22); g.lineTo(11, -22); g.bezierCurveTo(12, -8, 7, -1, 3.4, 3);
    g.lineTo(5.5, 11); g.lineTo(-5.5, 11); g.lineTo(-3.4, 3); g.bezierCurveTo(-7, -1, -12, -8, -11, -22); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#22e584'; g.strokeStyle = '#d1fae5'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -19); g.lineTo(6, -12); g.lineTo(0, -4); g.lineTo(-6, -12); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#34e865'; rr(g, -12, -24.5, 24, 3, 1.5); g.fill();
    drawTrophyShimmer(g, ph, -24, 11, 13);
  } else if(id === 'champions_ring'){
    // Champions Ring: Levitating jeweled gold championship ring with radiant diamond halo
    drawTrophyPedestal(g, 13.5, '#1b1429', '#ffd426', '#fff5b8');
    const fy = Math.sin(ph * 4.5) * 1.8;
    g.save(); g.translate(0, -10 + fy);
    g.strokeStyle = goldGr; g.lineWidth = 5;
    g.beginPath(); g.arc(0, 2, 10.5, 0, 6.283); g.stroke();
    g.strokeStyle = '#6b3900'; g.lineWidth = 1;
    g.beginPath(); g.arc(0, 2, 13, 0, 6.283); g.stroke();
    g.beginPath(); g.arc(0, 2, 8, 0, 6.283); g.stroke();
    // Large championship bezel diamond on crown of ring
    g.fillStyle = '#66fff2'; g.strokeStyle = '#ffffff'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -14); g.lineTo(6.5, -8.5); g.lineTo(0, -3.5); g.lineTo(-6.5, -8.5); g.closePath(); g.fill(); g.stroke();
    drawTrophyShimmer(g, ph, -14, 14, 13);
    g.restore();
  } else if(id === 'diamond_boot'){
    // Diamond Boot: Faceted cyan-diamond striker boot on crystal stand
    drawTrophyPedestal(g, 15, '#0b1e33', '#48f5e2', '#b8ffff');
    const diaG = g.createLinearGradient(-14, -18, 16, 8);
    diaG.addColorStop(0, '#ffffff'); diaG.addColorStop(0.4, '#66fff2'); diaG.addColorStop(0.8, '#0ea5e9'); diaG.addColorStop(1, '#0c4a6e');
    g.fillStyle = diaG; g.strokeStyle = '#e0fbff'; g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(-13, -15); g.lineTo(-3, -15); g.lineTo(-1, -5);
    g.quadraticCurveTo(8, -5, 16, 1.5); g.quadraticCurveTo(18, 5, 14, 7.5);
    g.lineTo(-12, 7.5); g.quadraticCurveTo(-15, 7, -14.5, 2); g.lineTo(-13, -15);
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(-9, -12); g.lineTo(-4, 5); g.moveTo(-2, -3); g.lineTo(6, 5); g.stroke();
    drawTrophyShimmer(g, ph, -16, 8, 16);
  } else if(id === 'legend_medallion'){
    // Legend Medallion: Royal crimson-gold hall-of-fame laurel medallion
    drawTrophyPedestal(g, 13.5, '#260b16', '#ffd426', '#ff5277');
    // Crimson neck ribbon V
    g.fillStyle = '#d91b42'; g.strokeStyle = '#ffd426'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-9, -25); g.lineTo(-4, -25); g.lineTo(0, -14); g.lineTo(4, -25); g.lineTo(9, -25); g.lineTo(3, -11); g.lineTo(-3, -11); g.closePath(); g.fill(); g.stroke();
    // Gold medallion disc
    g.fillStyle = goldGr; g.strokeStyle = '#6b3900'; g.lineWidth = 1.3;
    g.beginPath(); g.arc(0, -4, 11.5, 0, 6.283); g.fill(); g.stroke();
    g.strokeStyle = '#fff5b8'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, -4, 8.5, 0, 6.283); g.stroke();
    drawStar4(g, 0, -4, 5.2, '#ff3366');
    drawTrophyShimmer(g, ph, -24, 10, 12);
  } else if(id === 'immortal_scepter'){
    // SUPER VIP Immortal Scepter: Royal golden football scepter crowned with levitating solar orb
    drawTrophyPedestal(g, 13, '#261408', '#ffe44d', '#ff9500');
    g.fillStyle = goldGr; g.strokeStyle = '#6b3900'; g.lineWidth = 1.1;
    rr(g, -2.5, -14, 5, 25, 2); g.fill(); g.stroke();
    // Winged gold collar under orb
    g.fillStyle = '#ffe44d';
    g.beginPath(); g.moveTo(-12, -13); g.quadraticCurveTo(0, -7, 12, -13); g.lineTo(7, -8); g.lineTo(-7, -8); g.closePath(); g.fill(); g.stroke();
    const orbG = g.createRadialGradient(-2.5, -21, 1.5, 0, -19, 8.5);
    orbG.addColorStop(0, '#ffffff'); orbG.addColorStop(0.45, '#ffe44d'); orbG.addColorStop(1, '#d95b00');
    g.fillStyle = orbG; g.beginPath(); g.arc(0, -19, 8, 0, 6.283); g.fill(); g.strokeStyle = '#fff8c9'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = 'rgba(255,228,77,.85)'; g.lineWidth = 1.3;
    g.beginPath(); g.ellipse(0, -19, 14, 4.2, Math.sin(ph * 2.5) * 0.35, 0, 6.283); g.stroke();
    drawTrophyShimmer(g, ph, -27, 11, 13);
  } else if(id === 'galactic_globe_cup'){
    // SUPER VIP Galactic Globe Cup: Rotating nebula globe suspended between twin gold arcs
    drawTrophyPedestal(g, 13.5, '#0b1633', '#72efdd', '#c77dff');
    // Twin golden cradling arcs
    g.strokeStyle = goldGr; g.lineWidth = 3.2; g.lineCap = 'round';
    g.beginPath(); g.arc(0, -12, 13.5, Math.PI * 0.25, Math.PI * 0.75); g.stroke();
    g.fillStyle = goldGr; g.fillRect(-3.5, 1, 7, 10);
    // Cosmic nebula sphere
    const nebG = g.createRadialGradient(-3, -16, 1.5, 0, -13, 10.5);
    nebG.addColorStop(0, '#72efdd'); nebG.addColorStop(0.5, '#7b2cbf'); nebG.addColorStop(1, '#10002b');
    g.fillStyle = nebG; g.beginPath(); g.arc(0, -13, 9.8, 0, 6.283); g.fill();
    g.strokeStyle = '#e0aaff'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = 'rgba(114,239,221,.88)'; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(0, -13, 16, 4.8, -0.35 + Math.sin(ph * 2) * 0.12, 0, 6.283); g.stroke();
    drawStar4(g, -3, -15, 3.2, '#ffffff'); drawStar4(g, 4, -10, 2.6, '#ffe44d');
    drawTrophyShimmer(g, ph, -24, 11, 14);
  } else if(id === 'mythic_wings_trophy'){
    // SUPER VIP Mythic Wings Trophy: Crystal angelic wings embracing a glowing mythic chalice
    drawTrophyPedestal(g, 14, '#240b36', '#ff85f2', '#ffe44d');
    const flap = Math.sin(ph * 4.5) * 1.5;
    const wgG = g.createLinearGradient(0, -24, 0, 2);
    wgG.addColorStop(0, '#ffffff'); wgG.addColorStop(0.5, '#ff9cf0'); wgG.addColorStop(1, '#9d4edd');
    g.fillStyle = wgG; g.strokeStyle = '#fff5ff'; g.lineWidth = 1.1;
    for(const dir of [-1, 1]){
      g.save(); g.scale(dir, 1);
      g.beginPath();
      g.moveTo(6, -2); g.quadraticCurveTo(22, -12 + flap, 22, -25 + flap);
      g.quadraticCurveTo(15, -20 + flap, 12, -13); g.quadraticCurveTo(18, -8 + flap * 0.5, 13, 2);
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    g.fillStyle = goldGr; g.strokeStyle = '#5e3900'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-9, -20); g.lineTo(9, -20); g.quadraticCurveTo(10, -4, 3.2, 3);
    g.lineTo(5, 11); g.lineTo(-5, 11); g.lineTo(-3.2, 3); g.quadraticCurveTo(-10, -4, -9, -20); g.closePath(); g.fill(); g.stroke();
    drawStar4(g, 0, -11, 5, '#ffffff');
    drawTrophyShimmer(g, ph, -24, 11, 15);
  } else {
    // League Trophy (default): Majestic golden two-handle chalice with royal ribbons
    drawTrophyPedestal(g, 13.5, '#26140c', '#ffd426', '#ffe459');
    // Fluttering royal crimson ribbons tied to handles
    const ribWave = Math.sin(ph * 5) * 2;
    g.fillStyle = '#e3202b'; g.strokeStyle = '#ffd426'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-14, -7); g.quadraticCurveTo(-19, 1, -17 + ribWave, 9); g.lineTo(-13 + ribWave, 7); g.quadraticCurveTo(-15, 0, -12, -6); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(14, -7); g.quadraticCurveTo(19, 1, 17 - ribWave, 9); g.lineTo(13 - ribWave, 7); g.quadraticCurveTo(15, 0, 12, -6); g.closePath(); g.fill(); g.stroke();
    // Grand golden handles
    g.strokeStyle = goldGr; g.lineWidth = 3.4; g.lineCap = 'round';
    g.beginPath(); g.arc(-12, -13, 6.8, Math.PI * 0.52, Math.PI * 1.55); g.stroke();
    g.beginPath(); g.arc(12, -13, 6.8, -Math.PI * 0.55, Math.PI * 0.48); g.stroke();
    // Chalice cup body
    g.fillStyle = goldGr;
    g.beginPath();
    g.moveTo(-12.5, -23); g.lineTo(12.5, -23);
    g.bezierCurveTo(13, -7, 8, -1, 3.6, 3);
    g.lineTo(5.6, 11); g.lineTo(-5.6, 11); g.lineTo(-3.6, 3);
    g.bezierCurveTo(-8, -1, -13, -7, -12.5, -23);
    g.closePath(); g.fill();
    g.strokeStyle = '#703d00'; g.lineWidth = 1.2; g.stroke();
    // Crown rim lip + front star emblem
    g.fillStyle = '#fff8c4'; rr(g, -13.5, -25, 27, 3, 1.5); g.fill();
    drawStar4(g, 0, -12, 4.5, '#fffbe0');
    drawTrophyShimmer(g, ph, -24, 11, 13);
  }

  // Crisp twinkling glints
  const sp1 = Math.max(0, Math.sin(ph * 4.8));
  const sp2 = Math.max(0, Math.cos(ph * 3.7 + 1.2));
  if(sp1 > 0.2) drawStar4(g, -9, -18, 3.6 * sp1, '#ffffff');
  if(sp2 > 0.25) drawStar4(g, 10, -8, 2.8 * sp2, '#fff5b8');
  g.restore();
}

function drawHandheldTrophy(g, trophyId, x, y, sc, phase){
  const def = getTrophyDef(trophyId);
  if(!def) return;
  drawLuxuryTrophy(g, def.id, x, y - 5 * sc, sc * 0.36, phase || t);
}

function drawCharacter(g, pose, noBall, forceNoTrophy){
  g.imageSmoothingEnabled = false;
  const holding = !forceNoTrophy && isPlayerHoldingTrophy() && (HOLD_POSES[pose] != null);
  const sprSet = holding ? SPR_HOLD : SPR;
  g.drawImage(sprSet[pose] || sprSet.idle || SPR.idle, -ANX * CS, -ANY * CS, CW * CS, CH * CS);
  if(holding && trophyRevealK > 0.02){
    const bob = Math.sin(t * 7.5) * 1.1 - (pose === 'flap' ? 1.6 : 0);
    const k = trophyRevealK < 1 ? (0.4 + 0.6 * trophyRevealK) : 1;
    drawHandheldTrophy(g, SHOP.trophy, 20.5, -2.5 + bob, 1.42 * k, t);
  }
  if(!noBall) drawDribble(g, pose);
}

function drawPhoenixWings(g, x, y, sc, phase, openK){
  const k = clamp(openK, 0, 1);
  if(k <= 0.04) return;
  g.save();
  g.translate(x, y);
  g.scale(sc * (0.65 + k * 0.48), sc * (0.65 + k * 0.42));
  g.globalAlpha = Math.min(1, k * 1.25);
  for(const dir of [-1, 1]){
    g.save();
    g.scale(dir, 1);
    g.rotate(-0.28 + Math.sin(phase * 14) * 0.14);
    const fg = g.createLinearGradient(0, -10, 32, 8);
    fg.addColorStop(0, 'rgba(255,248,175,.95)');
    fg.addColorStop(0.45, 'rgba(255,145,18,.88)');
    fg.addColorStop(1, 'rgba(235,28,12,.18)');
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(2, -1);
    g.quadraticCurveTo(16, -24, 34, -14);
    g.quadraticCurveTo(22, -6, 28, 0);
    g.quadraticCurveTo(18, 4, 22, 10);
    g.quadraticCurveTo(10, 8, 2, 5);
    g.closePath(); g.fill();
    g.restore();
  }
  g.restore();
}

function drawFloatingCrown(g, x, y, sc, phase){
  const bob = Math.sin(phase * 4.6) * 2.4;
  g.save();
  g.translate(x, y + bob);
  g.scale(sc, sc);
  g.globalAlpha = 0.78 + Math.sin(phase * 6) * 0.14;
  const cg = g.createRadialGradient(0, 0, 2, 0, 0, 18);
  cg.addColorStop(0, 'rgba(255,248,185,.72)'); cg.addColorStop(1, 'rgba(255,212,38,0)');
  g.fillStyle = cg; g.beginPath(); g.arc(0, 0, 18, 0, 6.283); g.fill();
  g.fillStyle = 'rgba(255,228,77,.82)'; g.strokeStyle = '#fff9d6'; g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-10, 4); g.lineTo(-11, -5); g.lineTo(-5, -1); g.lineTo(0, -8); g.lineTo(5, -1); g.lineTo(11, -5); g.lineTo(10, 4);
  g.closePath(); g.fill(); g.stroke();
  g.restore();
}

function drawCelestialWings(g, x, y, sc, phase){
  const breath = 0.94 + Math.sin(phase * 3.8) * 0.09;
  const flap = Math.sin(phase * 5.8) * 0.20;
  g.save();
  g.translate(x, y);
  g.scale(sc * breath, sc * breath);
  for(const dir of [-1, 1]){
    g.save();
    g.scale(dir, 1);
    g.rotate(-0.18 + flap);
    const wg = g.createLinearGradient(0, -16, 38, 10);
    wg.addColorStop(0, 'rgba(255,244,160,.96)');
    wg.addColorStop(0.45, 'rgba(214,108,255,.84)');
    wg.addColorStop(0.82, 'rgba(92,235,255,.45)');
    wg.addColorStop(1, 'rgba(92,235,255,0)');
    g.fillStyle = wg;
    g.beginPath();
    g.moveTo(4, -3);
    g.quadraticCurveTo(20, -26, 40, -17);
    g.quadraticCurveTo(28, -7, 34, -2);
    g.quadraticCurveTo(22, 2, 28, 8);
    g.quadraticCurveTo(16, 8, 20, 13);
    g.quadraticCurveTo(10, 9, 4, 5);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,250,210,.88)'; g.lineWidth = 1.25; g.stroke();
    g.restore();
  }
  g.restore();
}

function drawPlayer(){
  const g = ctx; g.save(); g.translate(P.x, P.y);
  let ang = (state === 'dying' || state === 'fouled') ? P.rot : Math.max(-0.4, Math.min(0.75, P.vy / 800));
  if(state === 'play' && blackhole){
    const bdx = blackhole.x - P.x, bdy = blackhole.y - P.y, bdist = Math.hypot(bdx, bdy);
    const pullZone = blackhole.pullR * 1.32;
    if(bdist < pullZone && bdist > 1){
      const pr = 1 - bdist / pullZone;
      const toHole = clamp(Math.atan2(bdy, bdx), -0.85, 0.85);
      ang = ang * (1 - pr * 0.55) + toHole * (pr * 0.65);
    }
  }
  let sx = 1;
  if(P.spinT > 0){
    const prog = 1 - P.spinT / SPIN;
    if(celebStyle === 'backflip'){
      ang = -prog * Math.PI * 2;
      sx = 1;
    } else {
      sx = Math.cos(prog * Math.PI * 2);
      ang *= 0.3;
    }
  } else if(skillMove){
    const u = skillMove.t / skillMove.dur;
    if(skillMove.id === 'roulette'){ sx = Math.cos(u * Math.PI * 4); ang *= 0.25; }
    else if(skillMove.id === 'slide_dribble'){ ang = -0.26; }
    else if(skillMove.id === 'juggle_volley' && u > 0.5 && u < 0.85){ ang = -0.35; }
  } else if(celebT > 1.3){
    if(celebStyle === 'knee_slide') ang = -0.18;
    else if(celebStyle === 'arms_crossed') ang = 0;
    else if(celebStyle === 'crown_bow') ang = celebT <= 2.15 ? 0.16 : 0;
  }
  // Soft luminous rim glow behind player so every kit color separates crisply from any stadium backdrop
  const rimHalo = g.createRadialGradient(0, 2, 10, 0, 2, 42);
  rimHalo.addColorStop(0, 'rgba(255,253,238,.26)');
  rimHalo.addColorStop(0.55, 'rgba(130,220,255,.12)');
  rimHalo.addColorStop(1, 'rgba(255,253,238,0)');
  g.fillStyle = rimHalo;
  g.beginPath(); g.arc(0, 2, 42, 0, 6.283); g.fill();

  // Premium Kit live body auras (Golden Legend, Shadow Striker, Blaze Phoenix, Thunder Emperor, Samurai, Galactic GOAT)
  const skId = SHOP.skin;
  if(skId === 'royal'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 38);
    gl.addColorStop(0, 'rgba(255,244,180,.32)'); gl.addColorStop(0.6, 'rgba(246,195,59,.16)'); gl.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 38, 0, 6.283); g.fill();
  } else if(skId === 'shadow'){
    // Clean main character without muddy dark/red halo blob behind back
  } else if(skId === 'inferno'){
    const fl = 0.85 + Math.sin(t * 20) * 0.18;
    const gl = g.createRadialGradient(0, FEET - 4, 4, 0, FEET - 4, 32 * fl);
    gl.addColorStop(0, 'rgba(255,220,90,.55)'); gl.addColorStop(0.55, 'rgba(255,95,15,.35)'); gl.addColorStop(1, 'rgba(255,40,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, FEET - 4, 32 * fl, 0, 6.283); g.fill();
    if(P.flapT > 0) drawPhoenixWings(g, -4, -2, 0.96, t, Math.min(1, P.flapT / 0.16));
  } else if(skId === 'thunder'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 40);
    gl.addColorStop(0, 'rgba(92,225,255,.32)'); gl.addColorStop(0.6, 'rgba(246,195,59,.14)'); gl.addColorStop(1, 'rgba(0,140,255,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 40, 0, 6.283); g.fill();
    g.save();
    g.strokeStyle = 'rgba(92,225,255,.82)'; g.lineWidth = 1.8;
    g.beginPath(); g.ellipse(0, FEET - 2, 22 + Math.sin(t * 16) * 2.5, 6.5, 0, 0, 6.283); g.stroke();
    g.strokeStyle = '#7fe8ff'; g.lineWidth = 1.5;
    for(let k = 0; k < 2; k++){
      const a = t * 9 + k * 3.14;
      g.beginPath();
      g.moveTo(Math.cos(a) * 18, Math.sin(a) * 24);
      g.lineTo(Math.cos(a + 0.5) * 28, Math.sin(a + 0.5) * 32);
      g.lineTo(Math.cos(a + 1.0) * 19, Math.sin(a + 1.0) * 24);
      g.stroke();
    }
    g.restore();
  } else if(skId === 'samurai'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 38);
    gl.addColorStop(0, 'rgba(255,143,171,.34)'); gl.addColorStop(0.6, 'rgba(227,32,43,.18)'); gl.addColorStop(1, 'rgba(227,32,43,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 38, 0, 6.283); g.fill();
  } else if(skId === 'galactic'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 44);
    gl.addColorStop(0, 'rgba(72,245,226,.34)'); gl.addColorStop(0.52, 'rgba(155,93,229,.26)'); gl.addColorStop(1, 'rgba(20,10,48,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 44, 0, 6.283); g.fill();
    g.save();
    g.rotate(t * 1.8);
    g.strokeStyle = 'rgba(72,245,226,.62)'; g.lineWidth = 1.6;
    g.beginPath(); g.ellipse(0, 2, 34, 12, 0.35, 0, 6.283); g.stroke();
    drawStar4(g, Math.cos(t * 3.2) * 31, Math.sin(t * 3.2) * 11, 3.8, '#ffd426');
    drawStar4(g, -Math.cos(t * 3.2) * 31, -Math.sin(t * 3.2) * 11, 3.2, '#ffffff');
    g.restore();
  } else if(skId === 'sovereign7'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 46);
    gl.addColorStop(0, 'rgba(255,248,192,.52)'); gl.addColorStop(0.52, 'rgba(255,204,38,.26)'); gl.addColorStop(1, 'rgba(255,180,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 46, 0, 6.283); g.fill();
    g.save(); g.rotate(t * 2.2);
    g.strokeStyle = 'rgba(255,232,120,.65)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, 29, 0, 6.283); g.stroke();
    for(let k = 0; k < 4; k++){
      const a = k * Math.PI / 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 18, Math.sin(a) * 18); g.lineTo(Math.cos(a) * 34, Math.sin(a) * 34); g.stroke();
    }
    g.restore();
    drawFloatingCrown(g, 0, -37, 0.92, t);
  } else if(skId === 'cyber_phantom'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 42);
    gl.addColorStop(0, 'rgba(0,245,255,.34)'); gl.addColorStop(0.55, 'rgba(255,42,157,.28)'); gl.addColorStop(1, 'rgba(20,10,48,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 42, 0, 6.283); g.fill();
    g.save();
    g.strokeStyle = 'rgba(0,245,255,.72)'; g.lineWidth = 1.5; g.setLineDash([7, 5]);
    g.beginPath(); g.ellipse(0, 4, 30, 14, -0.25 + Math.sin(t * 3) * 0.15, 0, 6.283); g.stroke();
    g.setLineDash([]); g.restore();
  } else if(skId === 'celestial_emperor'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 48);
    gl.addColorStop(0, 'rgba(255,228,92,.46)'); gl.addColorStop(0.5, 'rgba(192,82,255,.34)'); gl.addColorStop(1, 'rgba(20,8,48,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 48, 0, 6.283); g.fill();
    drawCelestialWings(g, -2, -2, 1.08, t);
  } else if(skId === 'frost_paladin'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 36);
    gl.addColorStop(0, 'rgba(186,230,253,.32)'); gl.addColorStop(1, 'rgba(56,189,248,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 36, 0, 6.283); g.fill();
  } else if(skId === 'emerald_viper'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 36);
    gl.addColorStop(0, 'rgba(34,229,132,.30)'); gl.addColorStop(1, 'rgba(16,185,129,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 36, 0, 6.283); g.fill();
  } else if(skId === 'crimson_knight'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 36);
    gl.addColorStop(0, 'rgba(255,212,38,.28)'); gl.addColorStop(0.6, 'rgba(184,29,46,.16)'); gl.addColorStop(1, 'rgba(184,29,46,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 36, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(255,224,102,.52)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 2, 26 + Math.sin(t * 7) * 1.5, 0, 6.283); g.stroke();
  } else if(skId === 'solar_striker'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 40);
    gl.addColorStop(0, 'rgba(255,244,170,.40)'); gl.addColorStop(0.6, 'rgba(255,149,0,.20)'); gl.addColorStop(1, 'rgba(255,149,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 40, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(255,212,38,.72)'; g.lineWidth = 1.6;
    g.beginPath(); g.arc(0, 2, 27, 0, 6.283); g.stroke();
  } else if(skId === 'inferno_overlord'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 42);
    gl.addColorStop(0, 'rgba(255,149,0,.38)'); gl.addColorStop(0.55, 'rgba(255,36,36,.22)'); gl.addColorStop(1, 'rgba(120,10,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 42, 0, 6.283); g.fill();
  } else if(skId === 'astral_monarch'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 42);
    gl.addColorStop(0, 'rgba(216,120,255,.36)'); gl.addColorStop(0.6, 'rgba(123,44,191,.20)'); gl.addColorStop(1, 'rgba(20,8,48,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 42, 0, 6.283); g.fill();
    g.save(); g.rotate(t * 2.0);
    g.strokeStyle = 'rgba(224,170,255,.68)'; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, 2, 31, 11, 0.25, 0, 6.283); g.stroke();
    drawStar4(g, 30, 4, 3.6, '#ffe44d'); drawStar4(g, -30, 0, 3.0, '#ffffff');
    g.restore();
  } else if(skId === 'chrono_ace'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 40);
    gl.addColorStop(0, 'rgba(127,232,255,.32)'); gl.addColorStop(0.6, 'rgba(255,212,38,.18)'); gl.addColorStop(1, 'rgba(10,30,60,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 40, 0, 6.283); g.fill();
    g.save();
    g.strokeStyle = 'rgba(127,232,255,.68)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 2, 28, 0, 6.283); g.stroke();
    g.strokeStyle = '#ffd426'; g.lineWidth = 1.6;
    const hA = t * 1.4, mA = t * 5.2;
    g.beginPath(); g.moveTo(0, 2); g.lineTo(Math.cos(hA) * 14, 2 + Math.sin(hA) * 14);
    g.moveTo(0, 2); g.lineTo(Math.cos(mA) * 22, 2 + Math.sin(mA) * 22); g.stroke();
    g.restore();
  }
  // Clean eyes-free visual feedback: golden glowing aura rim when charged 7/7 (no obstructing text)
  if(dashMeter >= DASH_MAX - 1e-4 && state === 'play' && P.inv <= 0){
    const pulse = 0.55 + Math.sin(t * 9) * 0.45;
    g.save();
    const gl = g.createRadialGradient(0, 2, 10, 0, 2, 42);
    gl.addColorStop(0, 'rgba(246,195,59,.24)'); gl.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 42, 0, 6.283); g.fill();
    g.rotate(t * 2.8);
    g.strokeStyle = 'rgba(246,195,59,' + (0.68 + pulse * 0.3) + ')';
    g.lineWidth = 2.5; g.setLineDash([10, 7]);
    g.beginPath(); g.arc(0, 2, 34, 0, 6.283); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#fff3c4';
    for(let i = 0; i < 4; i++){
      const a = i * Math.PI / 2;
      g.beginPath(); g.arc(Math.cos(a) * 34, 2 + Math.sin(a) * 34, 2.6, 0, 6.283); g.fill();
    }
    g.restore();
  }
  if(P.inv > 0 && state === 'play'){
    const pulse = 0.55 + Math.sin(t * 20) * 0.2, gr = g.createRadialGradient(0, 0, 8, 0, 0, 48);
    const isCold = celebT > 1.2 && celebStyle === 'arms_crossed';
    const isBhSafe = bhExitInvT > 0;
    gr.addColorStop(0, isBhSafe ? 'rgba(255,255,245,' + (0.58 * pulse) + ')' : isCold ? 'rgba(130,248,255,' + (0.52 * pulse) + ')' : 'rgba(58,160,255,' + (0.4 * pulse) + ')');
    gr.addColorStop(0.6, isBhSafe ? 'rgba(135,245,255,' + (0.32 * pulse) + ')' : 'rgba(246,195,59,' + (0.25 * pulse) + ')'); gr.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 4, 48, 0, 6.283); g.fill();
    if(isBhSafe){
      g.strokeStyle = 'rgba(255,255,240,' + (0.55 + Math.sin(t * 24) * 0.35) + ')';
      g.lineWidth = 2.2;
      g.beginPath(); g.arc(0, 2, 34, 0, 6.283); g.stroke();
    }
  }
  if(bhExitInvT > 0 && state === 'play'){
    // Clear blinking invincibility feedback for 2s after White Hole release
    g.globalAlpha = Math.floor(t * 14) % 2 === 0 ? 1 : 0.45;
  }
  // Floating Skill Move live badge right above player while performing trick
  if(skillMove && state === 'play'){
    const u = skillMove.t / skillMove.dur;
    g.save();
    g.globalAlpha = Math.min(1, Math.sin(u * Math.PI) * 2.2);
    smallText(g, '★ ' + I18n.t('skill_' + skillMove.id), 0, isCompactView ? -42 : -48, isCompactView ? 9.5 : 11.5, '#ffe44d');
    g.restore();
  }
  const pose = currentPose(), noBall = state === 'menu' || state === 'dying' || state === 'fouled' || !!ballFx;
  if(P.spinT > 0){
    for(let k = 1; k <= 2; k++){
      g.save(); g.globalAlpha = 0.2 / k; g.translate(-k * 7, k * 3); g.scale(Math.cos((1 - (P.spinT + k * 0.06) / SPIN) * 6.283) || 0.1, 1); drawCharacter(g, pose, true, true); g.restore();
    }
  }
  g.rotate(ang); g.scale(Math.abs(sx) < 0.1 ? 0.1 * (sx < 0 ? -1 : 1) : sx, 1);
  drawCharacter(g, pose, noBall);
  g.restore();
}

function drawDiamondGem(g, r, phase){
  const rot = Math.sin(phase) * 0.22;
  const turn = Math.cos(phase * 1.4);
  const crownW = r * (0.62 + Math.abs(turn) * 0.22);
  const girdleW = r * (0.95 + Math.abs(turn) * 0.12);
  g.save();
  g.rotate(rot);
  const halo = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.35);
  halo.addColorStop(0, 'rgba(170,255,250,.85)');
  halo.addColorStop(0.45, 'rgba(40,240,224,.45)');
  halo.addColorStop(1, 'rgba(0,180,216,0)');
  g.fillStyle = halo;
  g.beginPath(); g.arc(0, 0, r * 2.35, 0, 6.283); g.fill();

  const topY = -r * 0.92, midY = -r * 0.22, botY = r * 1.08;
  const midOff = turn * r * 0.24;
  // Outer crystal silhouette
  g.beginPath();
  g.moveTo(-crownW, topY);
  g.lineTo(crownW, topY);
  g.lineTo(girdleW, midY);
  g.lineTo(0, botY);
  g.lineTo(-girdleW, midY);
  g.closePath();
  g.fillStyle = '#00cbe6';
  g.fill();

  // Top table facet
  g.beginPath();
  g.moveTo(-crownW, topY);
  g.lineTo(crownW, topY);
  g.lineTo(crownW * 0.58 + midOff * 0.5, midY);
  g.lineTo(-crownW * 0.58 + midOff * 0.5, midY);
  g.closePath();
  g.fillStyle = '#d4ffff';
  g.fill();

  // Left & right crown facets
  g.beginPath();
  g.moveTo(-crownW, topY);
  g.lineTo(-crownW * 0.58 + midOff * 0.5, midY);
  g.lineTo(-girdleW, midY);
  g.closePath();
  g.fillStyle = '#5efce8';
  g.fill();

  g.beginPath();
  g.moveTo(crownW, topY);
  g.lineTo(girdleW, midY);
  g.lineTo(crownW * 0.58 + midOff * 0.5, midY);
  g.closePath();
  g.fillStyle = '#14a8cc';
  g.fill();

  // Lower pavilion facets (3D rotating shimmer)
  g.beginPath();
  g.moveTo(-girdleW, midY);
  g.lineTo(-crownW * 0.45 + midOff, midY);
  g.lineTo(0, botY);
  g.closePath();
  g.fillStyle = '#009ec2';
  g.fill();

  g.beginPath();
  g.moveTo(-crownW * 0.45 + midOff, midY);
  g.lineTo(crownW * 0.45 + midOff, midY);
  g.lineTo(0, botY);
  g.closePath();
  g.fillStyle = '#56fff0';
  g.fill();

  g.beginPath();
  g.moveTo(crownW * 0.45 + midOff, midY);
  g.lineTo(girdleW, midY);
  g.lineTo(0, botY);
  g.closePath();
  g.fillStyle = '#007599';
  g.fill();

  // Crisp dual contrast crystal rim (dark ink edge + bright outer sparkle rim)
  g.beginPath();
  g.moveTo(-crownW, topY);
  g.lineTo(crownW, topY);
  g.lineTo(girdleW, midY);
  g.lineTo(0, botY);
  g.lineTo(-girdleW, midY);
  g.closePath();
  g.strokeStyle = 'rgba(8,18,30,.75)';
  g.lineWidth = 3.0;
  g.stroke();
  g.strokeStyle = '#f2ffff';
  g.lineWidth = 1.5;
  g.stroke();
  g.beginPath(); g.moveTo(-girdleW, midY); g.lineTo(girdleW, midY); g.stroke();

  // Sparkling star glints
  const sp1 = 0.5 + Math.abs(Math.sin(phase * 2.6)) * 0.65;
  const sp2 = 0.4 + Math.abs(Math.cos(phase * 2.1 + 1)) * 0.6;
  drawStar4(g, -crownW * 0.55, topY + 1, r * 0.44 * sp1, '#ffffff');
  drawStar4(g, girdleW * 0.72, midY - 2, r * 0.34 * sp2, '#b8ffff');
  g.restore();
}

function drawVipBox(g, phase){
  const pulse = 0.92 + Math.sin(phase * 2.4) * 0.08;
  const rot = Math.sin(phase * 1.2) * 0.14;
  g.save();
  g.rotate(rot);
  g.scale(pulse, pulse);
  // Radiant purple-gold mythic beacon halo
  const halo = g.createRadialGradient(0, 0, 4, 0, 0, 32);
  halo.addColorStop(0, 'rgba(255,235,110,.92)');
  halo.addColorStop(0.45, 'rgba(199,75,255,.55)');
  halo.addColorStop(1, 'rgba(110,20,200,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, 32, 0, 6.283); g.fill();

  // Crisp bright outer rim + dark ink edge around gift box
  rr(g, -13, -11, 26, 23, 5);
  g.lineWidth = 3.8; g.strokeStyle = 'rgba(255,252,220,.95)'; g.stroke();
  g.lineWidth = 1.8; g.strokeStyle = '#120826'; g.stroke();

  // Royal purple box body & lid
  const bxGr = g.createLinearGradient(-12, -10, 12, 12);
  bxGr.addColorStop(0, '#c74bff'); bxGr.addColorStop(0.55, '#7b1fd9'); bxGr.addColorStop(1, '#410e82');
  g.fillStyle = bxGr;
  rr(g, -12, -10, 24, 21, 4); g.fill();

  // Lid highlight bar
  g.fillStyle = '#e078ff';
  rr(g, -13, -11, 26, 7, 3); g.fill();
  g.strokeStyle = '#1a0936'; g.lineWidth = 1.2; g.stroke();

  // Shimmering golden cross ribbon
  g.fillStyle = '#ffe44d';
  g.fillRect(-3, -11, 6, 22);
  g.fillRect(-12, -1, 24, 4.5);

  // Golden crown bow on top
  g.fillStyle = '#ffe44d'; g.strokeStyle = '#6e3400'; g.lineWidth = 1.1;
  g.beginPath(); g.ellipse(-4.5, -13.5, 4.8, 3, -0.35, 0, 6.283); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(4.5, -13.5, 4.8, 3, 0.35, 0, 6.283); g.fill(); g.stroke();
  g.fillStyle = '#fff9d1'; g.beginPath(); g.arc(0, -12.5, 2.4, 0, 6.283); g.fill();

  // Subtle orbiting sparkle stars around the purple-gold mystery box (zero text)
  const sp = 0.6 + Math.abs(Math.sin(phase * 3)) * 0.5;
  const oa = phase * 1.45;
  drawStar4(g, Math.cos(oa) * 19, Math.sin(oa) * 15, 4.6 * sp, '#ffffff');
  drawStar4(g, Math.cos(oa + Math.PI) * 19, Math.sin(oa + Math.PI) * 15, 4.2 * sp, '#ffe44d');
  g.restore();
}

function drawBolt(b){
  const g = ctx;
  if(b.kind === 'vipbox'){
    const y = b.y + Math.sin(t * 3.4 + b.bob) * 5;
    g.save();
    g.translate(b.x, y);
    drawVipBox(g, t * 2.4 + b.bob);
    g.restore();
    return;
  }
  if(b.kind === 'd'){
    const y = b.y + Math.sin(t * 3.6 + b.bob) * 4;
    g.save();
    g.translate(b.x, y);
    drawDiamondGem(g, 11.5, t * 3.1 + b.bob);
    g.restore();
    return;
  }
  const o = b.kind === 'o', y = b.y + Math.sin(t * 4 + b.bob) * 3, s = o ? 1.3 : 1, fl = 0.85 + Math.sin(t * 18 + b.bob) * 0.15, c = o ? '#ff8a1f' : '#3aa0ff', c2 = o ? '#ffd29a' : '#cfe8ff';
  g.save(); g.translate(b.x, y);
  const gl = g.createRadialGradient(0, 0, 2, 0, 0, 25 * s); gl.addColorStop(0, o ? 'rgba(255,190,90,.72)' : 'rgba(120,215,255,.68)'); gl.addColorStop(0.55, o ? 'rgba(255,120,20,.28)' : 'rgba(58,160,255,.26)'); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.beginPath(); g.arc(0, 0, 25 * s, 0, 6.283); g.fill();
  g.scale(s * fl, s); g.rotate(0.12);
  g.beginPath(); g.moveTo(-1, -12); g.lineTo(7, -12); g.lineTo(2, -3); g.lineTo(7, -3); g.lineTo(-5, 13); g.lineTo(-1, 2); g.lineTo(-7, 2); g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 3.4; g.strokeStyle = 'rgba(255,255,255,.92)'; g.stroke();
  g.fillStyle = c; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#0b110d'; g.stroke();
  g.beginPath(); g.moveTo(0, -10); g.lineTo(4, -10); g.lineTo(0, -3.5); g.closePath(); g.fillStyle = c2; g.fill();
  if(o){ g.font = '700 8px ' + FONT_U; g.fillStyle = '#0b110d'; g.textAlign = 'center'; g.fillText('3', 0.5, 0); }
  g.restore();
}

/* Overhead Stadium Roof Truss, Suspended LED Board & Floodlight Pod (never upside-down people) */
function drawStadiumGantry(g, x, y0, y1, p, opts){
  opts = opts || {};
  const h = y1 - y0;
  if(h <= 2) return;
  const podH = Math.min(20, h);
  const trussEnd = y1 - podH;

  if(trussEnd > y0 + 2){
    // Subtle dark stadium truss backing
    g.fillStyle = 'rgba(10,18,32,.52)';
    g.fillRect(x + 6, y0, PW - 12, trussEnd - y0);

    // Diagonal steel Warren X-bracing
    g.save();
    g.beginPath(); g.rect(x + 5, y0, PW - 10, trussEnd - y0); g.clip();
    const step = 24;
    g.strokeStyle = '#33496b'; g.lineWidth = 2.6;
    for(let yy = trussEnd; yy > y0 - step; yy -= step){
      g.beginPath();
      g.moveTo(x + 8, yy); g.lineTo(x + PW - 8, yy - step);
      g.moveTo(x + PW - 8, yy); g.lineTo(x + 8, yy - step);
      g.stroke();
      g.fillStyle = '#1e2c42';
      g.fillRect(x + 6, yy - 2, PW - 12, 3);
    }
    g.restore();

    // Heavy left & right steel I-beam girders
    const beamGr = g.createLinearGradient(x + 4, 0, x + 12, 0);
    beamGr.addColorStop(0, '#182336'); beamGr.addColorStop(0.45, '#557199'); beamGr.addColorStop(1, '#121b2b');
    g.fillStyle = beamGr;
    g.fillRect(x + 4, y0, 7, trussEnd - y0);
    g.fillRect(x + PW - 11, y0, 7, trussEnd - y0);
    g.strokeStyle = 'rgba(8,14,24,.8)'; g.lineWidth = 1.2;
    g.strokeRect(x + 4, y0, 7, trussEnd - y0);
    g.strokeRect(x + PW - 11, y0, 7, trussEnd - y0);

    // Suspended Stadium LED Ribbon / Scoreboard when height permits
    if(opts.led && (trussEnd - y0) >= 42){
      const bh = 28, by = Math.max(y0 + 6, trussEnd - bh - 6);
      g.fillStyle = '#0b1322';
      rr(g, x + 1, by, PW - 2, bh, 5); g.fill();
      g.strokeStyle = scene ? scene.led : '#ffd426';
      g.lineWidth = 1.8;
      rr(g, x + 1, by, PW - 2, bh, 5); g.stroke();
      // Top sun hood visor
      g.fillStyle = '#1f304d';
      g.fillRect(x + 2, by, PW - 4, 4);
      // Glowing pixel matrix text
      const oppCode = (MATCH && MATCH.opp && MATCH.opp.code) || (scene && scene.opp && scene.opp.code) || 'OPP';
      const meCode = (TOUR && TOUR.me && TOUR.me.code) || (scene && scene.me && scene.me.code) || 'STR';
      const showGoal = celebT > 0 || party > 0;
      const ledTxt = showGoal ? 'GOAL!' : ((Math.floor(t * 0.9 + p.ph) % 2 === 0) ? (meCode + '·' + oppCode) : '★ LIVE');
      g.font = '800 9.5px ' + FONT_U;
      g.textAlign = 'center';
      g.fillStyle = showGoal ? '#ffe247' : (scene ? scene.led : '#48f5e2');
      g.fillText(ledTxt, x + PW / 2, by + 18.5);
    }
  }

  // Lower Horizontal Floodlight Gantry Pod (marks exact ceiling of flight gap)
  const podGr = g.createLinearGradient(0, y1 - podH, 0, y1);
  podGr.addColorStop(0, '#2c3f5e'); podGr.addColorStop(0.5, '#182438'); podGr.addColorStop(1, '#0e1726');
  g.fillStyle = podGr;
  rr(g, x + 2, y1 - podH, PW - 4, podH, 5); g.fill();
  g.strokeStyle = '#5c7ba6'; g.lineWidth = 1.4;
  rr(g, x + 2, y1 - podH, PW - 4, podH, 5); g.stroke();

  // Safety accent strip along bottom edge
  const trimCol = (MATCH && MATCH.opp && MATCH.opp.shirt) || (scene && scene.led) || '#ffd426';
  g.fillStyle = trimCol;
  g.fillRect(x + 5, y1 - 3.5, PW - 10, 2.5);

  // Clean recessed halogen stadium lamps (no beams/lasers extending into the flight gap)
  if(opts.lights && podH >= 14){
    const lampXs = [x + 14, x + PW / 2, x + PW - 14];
    for(let i = 0; i < lampXs.length; i++){
      const lx = lampXs[i], ly = y1 - 8;
      g.fillStyle = '#09101c';
      g.beginPath(); g.arc(lx, ly, 4.8, 0, 6.283); g.fill();
      const pulse = 0.88 + Math.sin(t * 7 + i + p.ph) * 0.12;
      g.fillStyle = 'rgba(255,252,224,' + pulse + ')';
      g.beginPath(); g.arc(lx, ly, 3.3, 0, 6.283); g.fill();
    }
  }
}

/* Bottom Obstacle: 2-3 Opponent Players in Defensive Wall Formation + Turf Riser & Shadows */
function drawPlayerWall(g, p, bot){
  const x = p.x, cx = x + PW / 2;
  const cnt = p.wallCount || 3;
  const wallW = cnt === 3 ? 60 : 46;
  const ws = 1.76;
  const charHeadOff = 17 * ws; // 29.92px from anchor to top of head
  const charFeetOff = 20 * ws; // 35.2px from anchor to bottom of boots
  const charH = charHeadOff + charFeetOff; // ~65.1px
  const hopMax = p.wallHop ? 7 : 0;
  const hopOff = p.wallHop ? (1 - Math.abs(Math.sin(t * 3.8 + p.ph))) * 7 : 0;
  const floorY = bot + hopMax + charH;
  const oppKit = (MATCH && MATCH.opp) || (scene && scene.opp) || TEAMS.FLM;

  // When the gap is elevated, support the defensive wall on an authentic 3D Stadium Turf Platform
  if(floorY < GROUND + 4){
    const platW = wallW + 10, px0 = cx - platW / 2;
    const platH = GROUND + 4 - floorY;
    // Ground shadow under the turf riser on the main pitch
    g.fillStyle = 'rgba(0,0,0,.34)';
    g.beginPath(); g.ellipse(cx, GROUND + 6, platW * 0.54, 4.5, 0, 0, 6.283); g.fill();

    if(platH > 18){
      // Steel stadium riser scaffolding down to pitch
      const supGr = g.createLinearGradient(px0, 0, px0 + platW, 0);
      supGr.addColorStop(0, '#101a2b'); supGr.addColorStop(0.5, '#1e304d'); supGr.addColorStop(1, '#0d1624');
      g.fillStyle = supGr;
      g.fillRect(px0 + 4, floorY + 18, platW - 8, platH - 18);
      g.save();
      g.beginPath(); g.rect(px0 + 4, floorY + 18, platW - 8, platH - 18); g.clip();
      g.strokeStyle = 'rgba(110,150,205,.28)'; g.lineWidth = 2;
      for(let yy = floorY + 18; yy < GROUND + 6; yy += 26){
        g.beginPath();
        g.moveTo(px0 + 6, yy); g.lineTo(px0 + platW - 6, yy + 26);
        g.moveTo(px0 + platW - 6, yy); g.lineTo(px0 + 6, yy + 26);
        g.stroke();
      }
      g.restore();
      g.strokeStyle = '#334b70'; g.lineWidth = 1.4;
      g.strokeRect(px0 + 4, floorY + 18, platW - 8, platH - 18);
    }

    // Team-colored LED Fascia Box right below turf cap
    const fasciaH = Math.min(16, Math.max(6, platH - 2));
    g.fillStyle = '#0d1626';
    rr(g, px0, floorY + 3, platW, fasciaH, 3); g.fill();
    g.fillStyle = oppKit.shirt;
    g.fillRect(px0 + 2, floorY + 4, platW - 4, 3);
    if(fasciaH >= 13){
      g.font = '800 8.5px ' + FONT_U; g.textAlign = 'center';
      g.fillStyle = lum(oppKit.shirt) > 0.45 ? oppKit.shirt : '#9be8ff';
      g.fillText(oppKit.code || 'DEF', cx, floorY + 15.5);
    }
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.1;
    rr(g, px0, floorY + 3, platW, fasciaH, 3); g.stroke();

    // Lush Stadium Turf Cap
    const pCol = scene ? scene.pitch : ['#2e8a47', '#257a3c'];
    g.fillStyle = pCol[0];
    rr(g, px0 - 1, floorY - 4, platW + 2, 8, 3); g.fill();
    g.fillStyle = pCol[1];
    g.fillRect(cx - platW * 0.22, floorY - 4, platW * 0.44, 7);
    g.fillStyle = '#fff9e8';
    g.fillRect(px0, floorY - 4, platW, 1.8);
  }

  const surfaceY = Math.min(floorY, GROUND + 8);
  // Referee vanishing white free-kick spray line in front of the wall's boots
  g.save();
  g.strokeStyle = 'rgba(255,255,255,.78)';
  g.lineWidth = 2.4;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - wallW * 0.5 - 3, surfaceY + 2);
  g.lineTo(cx + wallW * 0.5 + 1, surfaceY + 2);
  g.stroke();
  g.restore();

  const offsets = cnt === 3 ? [-18.5, 0, 18.5] : [-11.5, 11.5];
  const jumpAir = Math.max(0, hopMax - hopOff);
  const headerMidIdx = p.header ? Math.floor(cnt / 2) : -1;

  // Pass 1: Crisp dual-layer contact shadows under every player's boots
  for(let i = 0; i < cnt; i++){
    if(p.smashT > 0) continue;
    const px = cx + offsets[i];
    let air = jumpAir;
    if(i === headerMidIdx && p.header && p.header.hit <= 0){
      air = Math.max(0, Math.sin(t * p.header.rate + p.header.ph)) * p.header.h;
    }
    const shScale = Math.max(0.45, 1 - air * 0.01);
    g.fillStyle = 'rgba(0,0,0,' + (0.22 * shScale) + ')';
    g.beginPath(); g.ellipse(px, surfaceY + 0.5, 12.5 * shScale, 3.6 * shScale, 0, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(0,0,0,' + (0.42 * shScale) + ')';
    g.beginPath(); g.ellipse(px, surfaceY + 0.5, 7.8 * shScale, 2.2 * shScale, 0, 0, 6.283); g.fill();
  }

  // Pass 2: Draw the 2-3 Opponent Players wearing MATCH.opp kit
  if(!SPR_WALL.length) return;
  for(let i = 0; i < cnt; i++){
    if(i === headerMidIdx) continue; // Drawn below with aerial header jump!
    const wSpr = SPR_WALL[(p.wallIds && p.wallIds[i] != null ? p.wallIds[i] : i) % SPR_WALL.length];
    let px = cx + offsets[i];
    const braceBob = (!p.wallHop && !p.fx) ? Math.sin(t * 5.5 + p.ph + i * 0.9) * 1.1 : 0;
    let py = bot + hopOff + charHeadOff + braceBob;
    let rot = 0;
    let spr = (p.wallHop && hopOff < 3.6) ? wSpr.hop : wSpr.guard;

    if(p.fx && p.smashT > 0){
      const el = 0.85 - p.smashT;
      px += el * (180 + i * 55);
      py += -el * (95 + i * 25) + el * el * 340;
      rot = el * (i % 2 === 0 ? 7.5 : -7.5);
      spr = wSpr.ouch;
    } else if(p.fx){
      continue;
    }

    // Soft rim contrast halo behind defensive wall player so wall stands out crisply against stands
    if(!p.fx){
      const wRim = g.createRadialGradient(px, py + 2, 8, px, py + 2, 30);
      wRim.addColorStop(0, 'rgba(255,245,228,.18)');
      wRim.addColorStop(1, 'rgba(255,245,228,0)');
      g.fillStyle = wRim; g.beginPath(); g.arc(px, py + 2, 30, 0, 6.283); g.fill();
    }

    g.save();
    g.translate(px, py);
    if(rot) g.rotate(rot);
    g.scale(-1, 1); // Face left toward the striker
    g.imageSmoothingEnabled = false;
    g.drawImage(spr, -ANX * ws, -ANY * ws, CW * ws, CH * ws);
    g.restore();
  }

  // Pass 3: Upright Aerial Header Defender leaping from the wall (no stray floating ball above wall)
  if(p.header){
    const Hx = p.header;
    const jump = Hx.hit > 0 ? 0 : Math.max(0, Math.sin(t * Hx.rate + Hx.ph));
    const wSpr = SPR_WALL[(p.wallIds ? p.wallIds[headerMidIdx] : 1) % SPR_WALL.length] || SPR_WALL[0];
    const dx = cx + Hx.ox, dy = bot - 16 - jump * Hx.h + Hx.oy;
    const spr = Hx.hit > 0 ? wSpr.ouch : (jump > 0.18 ? wSpr.header : wSpr.guard);
    if(Hx.hit <= 0){
      const hRim = g.createRadialGradient(dx, dy, 7, dx, dy, 32);
      hRim.addColorStop(0, 'rgba(255,240,210,.24)'); hRim.addColorStop(1, 'rgba(255,240,210,0)');
      g.fillStyle = hRim; g.beginPath(); g.arc(dx, dy, 32, 0, 6.283); g.fill();
    }
    g.save();
    g.translate(dx, dy);
    if(Hx.hit > 0) g.rotate((1.5 - Hx.hit) * 7);
    g.scale(-1, 1);
    g.imageSmoothingEnabled = false;
    g.drawImage(spr, -ANX * CS, -ANY * CS, CW * CS, CH * CS);
    g.restore();
  }
}

function drawPost(p){
  const g = ctx, top = p.gy - p.gap / 2, bot = p.gy + p.gap / 2, x = p.x;
  if(p.goal){
    const G = p.goal;
    drawStadiumGantry(g, x, -2, G.top, p, { led: false, lights: false });
    drawGoalTop(g, x, G);
    g.fillStyle = '#f6c33b'; rr(g, x + PW / 2 - 15, G.top - 24, 30, 15, 7); g.fill(); g.font = '12px ' + FONT_D; g.textAlign = 'center'; g.fillStyle = '#0b110d'; g.fillText('+5', x + PW / 2, G.top - 12);
    const vf = G.flashT > 0 && Math.floor(G.flashT * 10) % 2 === 0, vc = G.void ? (vf ? '#ff4b55' : 'rgba(255,75,85,.8)') : '#ffe066';
    g.strokeStyle = vc; g.lineWidth = 2.5; g.setLineDash([8, 5]); g.beginPath(); g.moveTo(x - 8, G.line); g.lineTo(x + PW + 8, G.line); g.stroke(); g.setLineDash([]);
    g.fillStyle = vc; rr(g, x + PW + 6, G.line - 7, 26, 14, 4); g.fill(); g.font = '700 9px ' + FONT_U; g.fillStyle = '#0b110d'; g.fillText('VAR', x + PW + 19, G.line + 3);
    // Diving goalkeeper patrolling goal mouth
    if(G.gk && SPR_GK.dive){
      const K = G.gk, kx = x + 2 + K.ox, ky = K.y + K.oy;
      if(K.hit <= 0){
        g.fillStyle = 'rgba(0,0,0,.26)';
        g.beginPath(); g.ellipse(kx, G.bot - 3, 11, 2.8, 0, 0, 6.283); g.fill();
        const gkRim = g.createRadialGradient(kx, ky, 6, kx, ky, 28);
        gkRim.addColorStop(0, K.chilled ? 'rgba(130,245,255,.42)' : 'rgba(215,252,255,.26)');
        gkRim.addColorStop(1, 'rgba(215,252,255,0)');
        g.fillStyle = gkRim; g.beginPath(); g.arc(kx, ky, 28, 0, 6.283); g.fill();
      }
      g.save(); g.translate(kx, ky); if(K.hit > 0) g.rotate((1.4 - K.hit) * 6);
      g.scale(-1, 1); g.imageSmoothingEnabled = false;
      const gkAnim = K.animPh !== undefined ? K.animPh : (t * K.speed + K.ph);
      const spr = Math.abs(Math.cos(gkAnim)) > 0.35 ? SPR_GK.dive : SPR_GK.idle;
      g.drawImage(spr, -ANX * CS * 0.9, -ANY * CS * 0.9, CW * CS * 0.9, CH * CS * 0.9);
      g.restore();
    }
    // Active shoot target reticle on the goal mouth when goal is ahead
    if(!G.done && !G.shot && !ballFx && x > P.x + 12 && x < W + 10){
      const cy = (G.top + G.bot) / 2, pulse = 0.65 + Math.sin(t * 10) * 0.35;
      g.save(); g.translate(x + 12, cy); g.globalAlpha = pulse;
      g.save(); g.rotate(t * 2.2); g.strokeStyle = '#ffd166'; g.lineWidth = 2; g.setLineDash([6, 4]);
      g.beginPath(); g.arc(0, 0, 17, 0, 6.283); g.stroke(); g.setLineDash([]); g.restore();
      g.strokeStyle = '#ff6b1a'; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 9, 0, 6.283); g.moveTo(-14, 0); g.lineTo(-5, 0); g.moveTo(5, 0); g.lineTo(14, 0); g.moveTo(0, -14); g.lineTo(0, -5); g.moveTo(0, 5); g.lineTo(0, 14); g.stroke();
      g.restore();
    }
    drawStadiumGantry(g, x, G.bot + 6, top, p, { led: false, lights: true });
  } else {
    drawStadiumGantry(g, x, -2, top, p, { led: true, lights: true });
  }

  // Bottom Opponent Defensive Wall
  drawPlayerWall(g, p, bot);
}

function drawCard(c){
  const g = ctx;
  if(c.warn > 0){
    if(Math.floor(c.warn * 10) % 2 === 0){
      g.fillStyle = '#ff3b44'; rr(g, W - 30, c.y - 14, 20, 28, 5); g.fill();
      g.fillStyle = '#fff'; g.font = '22px ' + FONT_D; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', W - 20, c.y + 1); g.textBaseline = 'alphabetic';
    }
    return;
  }
  g.save(); g.translate(c.x, c.y); g.fillStyle = 'rgba(255,59,68,.25)'; g.fillRect(4, -3, 26, 6);
  g.rotate(c.rot); g.fillStyle = '#e3202b'; rr(g, -8, -11, 16, 22, 3); g.fill(); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(-5, -8, 3, 16); g.restore();
}

function drawOpp(x, y, pose, rot){
  const g = ctx; g.save(); g.translate(x, y);
  const oRim = g.createRadialGradient(0, 2, 7, 0, 2, 32);
  oRim.addColorStop(0, 'rgba(255,236,216,.24)'); oRim.addColorStop(1, 'rgba(255,236,216,0)');
  g.fillStyle = oRim; g.beginPath(); g.arc(0, 2, 32, 0, 6.283); g.fill();
  g.rotate(rot || 0); g.scale(-1, 1); g.imageSmoothingEnabled = false;
  g.drawImage(SPR_OPP[pose], -ANX * CS, -ANY * CS, CW * CS, CH * CS); g.restore();
}

function drawOffside(g){
  if(!(off.on || off.warn > 0)) return;
  if(off.warn > 0 && Math.floor(off.warn * 8) % 2) return;
  g.save(); g.globalAlpha = off.on ? 0.9 : 0.6; g.strokeStyle = '#ffe066'; g.lineWidth = 2; g.setLineDash([10, 7]); g.beginPath(); g.moveTo(0, off.y); g.lineTo(W, off.y); g.stroke(); g.setLineDash([]);
  const fx = W - 26, fy = off.y - 26; g.strokeStyle = '#14110f'; g.lineWidth = 2; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy + 26); g.stroke();
  for(let i = 0; i < 3; i++) for(let j = 0; j < 2; j++){ g.fillStyle = (i + j) % 2 ? '#ffe066' : '#e3202b'; g.fillRect(fx + 1 + i * 5, fy + j * 5, 5, 5); }
  g.restore();
}

const STARS = []; for(let k = 0; k < 110; k++) STARS.push({ x: Math.random() * 1200, y: Math.random() * 300, p: Math.random() * 6 });

function drawScene(g, S, withWeather){
  const sky = g.createLinearGradient(0, 0, 0, GROUND); sky.addColorStop(0, S.sky[0]); sky.addColorStop(1, S.sky[1]); g.fillStyle = sky; g.fillRect(0, 0, W, GROUND);
  if(S.sun === 'night'){
    for(const s of STARS){ g.fillStyle = 'rgba(255,255,255,' + (0.35 + Math.sin(t * 2 + s.p) * 0.3) + ')'; g.fillRect(s.x, s.y, 1.6, 1.6); }
    g.fillStyle = '#f3efd9'; g.beginPath(); g.arc(70, 80, 18, 0, 6.283); g.fill(); g.fillStyle = S.sky[0]; g.beginPath(); g.arc(78, 74, 16, 0, 6.283); g.fill();
  }
  if(S.sun === 'day'){ const s = g.createRadialGradient(325, 90, 10, 325, 90, 70); s.addColorStop(0, 'rgba(255,250,220,.95)'); s.addColorStop(0.3, 'rgba(255,240,180,.5)'); s.addColorStop(1, 'rgba(255,240,180,0)'); g.fillStyle = s; g.fillRect(250, 20, 150, 150); }
  if(S.sun === 'haze'){ const s = g.createRadialGradient(290, 120, 20, 290, 120, 150); s.addColorStop(0, 'rgba(255,255,240,.95)'); s.addColorStop(0.25, 'rgba(255,240,190,.6)'); s.addColorStop(1, 'rgba(255,240,190,0)'); g.fillStyle = s; g.fillRect(140, 0, 260, 300); }
  if(S.sun === 'sunset'){ g.fillStyle = '#ffcf6e'; g.beginPath(); g.arc(300, 330, 48, 0, 6.283); g.fill(); }
  if(S.sun === 'overcast'){ g.fillStyle = 'rgba(70,82,94,.55)'; const on = Math.ceil((W + 160) / 97), op = on * 97; for(let i = 0; i < on; i++){ const cx = ((i * 97 - standScroll * 0.3) % op + op) % op - 80, cy = 30 + (i % 3) * 40; g.beginPath(); g.ellipse(cx, cy, 70, 18, 0, 0, 6.283); g.ellipse(cx + 40, cy + 8, 50, 14, 0, 0, 6.283); g.fill(); } }
  if(S.fx === 'clouds'){ g.fillStyle = 'rgba(255,255,255,.75)'; const cn = Math.ceil((W + 160) / 137), cp = cn * 137; for(let i = 0; i < cn; i++){ const cx = ((i * 137 - standScroll * 0.35) % cp + cp) % cp - 80, cy = 54 + (i % 4) * 36; g.beginPath(); g.ellipse(cx, cy, 34, 11, 0, 0, 6.283); g.ellipse(cx + 22, cy - 7, 22, 12, 0, 0, 6.283); g.ellipse(cx - 18, cy - 4, 18, 9, 0, 0, 6.283); g.fill(); } }
  if(withWeather){ for(const p of parts) if(p.back){ g.globalAlpha = Math.max(0, p.life / p.max); g.fillStyle = p.col; g.fillRect(p.x, p.y, p.s, p.s); } g.globalAlpha = 1; drawWeatherBack(g); }

  const sy = GROUND - 20 - 170; // 386
  const midY = sy - 74;         // 312
  const upperY = midY - 82;     // 230
  const night = S.sun === 'night' || S.sun === 'dusk';
  const floodBright = night ? 1 : (S.key === 'rain' || S.key === 'overcast' || S.key === 'snow') ? 0.72 : 0.36;

  // Parallax Layer 1: Tall Stadium Floodlight Towers (behind upper bowl)
  const nl = Math.ceil((W + 240) / 240), lper = nl * 240;
  const towerXs = [];
  for(let k = 0; k < nl; k++){
    const lx = ((k * 240 + 80 - standScroll * 0.45) % lper + lper) % lper - 120;
    towerXs.push({ lx, dir: (k % 2 === 0) ? 1 : -1 });
    const tyTop = upperY - 64;
    // Steel lattice tower mast
    g.fillStyle = '#1e2838';
    g.fillRect(lx - 3.5, tyTop + 22, 7, sy - tyTop);
    g.strokeStyle = 'rgba(130,165,210,.3)'; g.lineWidth = 1.2;
    for(let yy = tyTop + 24; yy < upperY + 24; yy += 14){
      g.beginPath(); g.moveTo(lx - 3.5, yy); g.lineTo(lx + 3.5, yy + 14); g.moveTo(lx + 3.5, yy); g.lineTo(lx - 3.5, yy + 14); g.stroke();
    }
    // Floodlight headframe bank (4x3 high-intensity stadium lamps)
    g.fillStyle = '#141d2b';
    rr(g, lx - 22, tyTop, 44, 24, 4); g.fill();
    g.strokeStyle = '#4c658a'; g.lineWidth = 1.3;
    rr(g, lx - 22, tyTop, 44, 24, 4); g.stroke();
    for(let r = 0; r < 3; r++){
      for(let c = 0; c < 4; c++){
        const bx = lx - 15 + c * 10, by2 = tyTop + 5 + r * 7;
        g.fillStyle = night ? '#fffef2' : '#e6f4ff';
        g.beginPath(); g.arc(bx, by2, 2.3, 0, 6.283); g.fill();
      }
    }
    // Radial halo around floodlight bank
    const halo = g.createRadialGradient(lx, tyTop + 12, 4, lx, tyTop + 12, 95);
    halo.addColorStop(0, 'rgba(255,250,224,' + (0.48 * floodBright) + ')');
    halo.addColorStop(0.45, 'rgba(190,230,255,' + (0.18 * floodBright) + ')');
    halo.addColorStop(1, 'rgba(190,230,255,0)');
    g.fillStyle = halo;
    g.fillRect(lx - 95, tyTop - 80, 190, 190);
  }

  // Parallax Layer 2: Upper Stadium Bowl & Curved Roof Arch (0.40x standScroll)
  if(S.upperBowl){
    const uo = (((standScroll * 0.40) % 400) + 400) % 400;
    for(let bx = -uo; bx < W; bx += 400) g.drawImage(S.upperBowl, bx, upperY);
  }

  // Parallax Layer 3: Mid-Tier Spectator Stands & VIP Skyboxes (0.68x standScroll)
  if(S.midStands){
    const mo = (((standScroll * 0.68) % 400) + 400) % 400;
    for(let bx = -mo; bx < W; bx += 400) g.drawImage(S.midStands, bx, midY);
  }

  // Parallax Layer 4: Lower Bowl Pitch-Side Stands (1.0x standScroll)
  const st = S.stands, o = ((standScroll % 400) + 400) % 400, party2 = party > 0 || state === 'trophy' || celebT > 0;
  if(party2){ for(let base = -o; base < W; base += 400) for(let i = 0; i < 20; i++){ const X = base + i * 20; if(X > W || X < -20) continue; g.drawImage(st, i * 20, 0, 20, 170, X, sy + Math.max(0, Math.sin(t * 9 - X * 0.03)) * -7, 20, 170); } }
  else { for(let bx = -o; bx < W; bx += 400) g.drawImage(st, bx, sy); }

  // Atmospheric Haze & Soft Desaturated Vignette over the Stands (recedes backdrop so player, ball, wall & items pop!)
  const hazeTop = upperY - 40, hazeH = (GROUND - 20) - hazeTop;
  const hazeGr = g.createLinearGradient(0, hazeTop, 0, GROUND - 20);
  if(night){
    hazeGr.addColorStop(0, 'rgba(6,13,26,.22)');
    hazeGr.addColorStop(0.45, 'rgba(8,16,30,.40)');
    hazeGr.addColorStop(1, 'rgba(6,13,24,.50)');
  } else {
    hazeGr.addColorStop(0, 'rgba(12,22,38,.18)');
    hazeGr.addColorStop(0.42, 'rgba(14,24,40,.34)');
    hazeGr.addColorStop(1, 'rgba(10,19,32,.44)');
  }
  g.fillStyle = hazeGr;
  g.fillRect(0, hazeTop, W, hazeH);
  // Gentle atmospheric vignette around upper & side stand edges
  const vig = g.createRadialGradient(W * 0.45, GROUND * 0.52, Math.min(W, GROUND) * 0.28, W * 0.5, GROUND * 0.5, Math.max(W, GROUND) * 0.82);
  vig.addColorStop(0, 'rgba(8,16,28,0)');
  vig.addColorStop(1, 'rgba(6,12,24,.26)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, GROUND - 20);

  // Pitch-side LED Advertising Board with bevel rail (clean stadium air without cross-pitch beams)
  const by = GROUND - 20;
  g.fillStyle = '#1e2b3c'; g.fillRect(0, by - 2, W, 2);
  g.fillStyle = '#090d12'; g.fillRect(0, by, W, 20);
  g.fillStyle = S.led; g.font = '700 12px ' + FONT_U; g.textBaseline = 'middle'; g.textAlign = 'left';
  const bt = state === 'trophy' ? I18n.t('ledChampions') : (party > 0 || celebT > 0) ? I18n.t('ledGoal') : S.board;
  const mw = g.measureText(bt).width || 600, bo = (scroll * 0.9) % mw;
  for(let x = -bo; x < W; x += mw) g.fillText(bt, x, by + 10.5);
  g.textBaseline = 'alphabetic';
  g.fillStyle = 'rgba(255,255,255,.07)'; for(let x = 0; x < W; x += 3) g.fillRect(x, by, 1, 20);

  // Smooth Multi-Directional Mowed Stadium Turf (Vertical + Horizontal checkered lawn + markings)
  const pitchH = H - GROUND;
  const sw = S.stripe, so = scroll % (sw * 2);
  const cA = S.pitch[0], cB = S.pitch[1];
  g.fillStyle = cB;
  g.fillRect(0, GROUND, W, pitchH);
  for(let x = -so - sw * 2; x < W + sw; x += sw * 2){
    const sGr = g.createLinearGradient(x, 0, x + sw, 0);
    sGr.addColorStop(0, mix(cB, cA, 0.55));
    sGr.addColorStop(0.12, cA);
    sGr.addColorStop(0.88, cA);
    sGr.addColorStop(1, mix(cA, cB, 0.45));
    g.fillStyle = sGr;
    g.fillRect(x, GROUND, sw, pitchH);
  }
  // Horizontal mowed turf bands (cross-cut stadium sheen)
  const hBands = [
    { y: GROUND, h: pitchH * 0.22, a: 'rgba(255,255,255,.06)' },
    { y: GROUND + pitchH * 0.22, h: pitchH * 0.24, a: 'rgba(0,0,0,.04)' },
    { y: GROUND + pitchH * 0.46, h: pitchH * 0.26, a: 'rgba(255,255,255,.05)' },
    { y: GROUND + pitchH * 0.72, h: pitchH * 0.28, a: 'rgba(0,0,0,.09)' }
  ];
  for(const hb of hBands){
    g.fillStyle = hb.a;
    g.fillRect(0, hb.y, W, hb.h);
  }
  // Scrolling perspective white chalk pitch lines (halfway line & center circle arc)
  const markPeriod = 520, mo2 = ((scroll % markPeriod) + markPeriod) % markPeriod;
  g.save();
  g.beginPath(); g.rect(0, GROUND + 2, W, pitchH - 2); g.clip();
  g.strokeStyle = 'rgba(255,249,232,.42)'; g.lineWidth = 2.2;
  for(let mx = -mo2; mx < W + markPeriod; mx += markPeriod){
    g.beginPath();
    g.moveTo(mx, GROUND + 2);
    g.lineTo(mx - 26, H);
    g.stroke();
    g.beginPath();
    g.ellipse(mx - 12, GROUND + pitchH * 0.52, 46, 13, 0, 0, 6.283);
    g.stroke();
    g.fillStyle = 'rgba(255,249,232,.55)';
    g.beginPath(); g.ellipse(mx - 12, GROUND + pitchH * 0.52, 3.5, 1.4, 0, 0, 6.283); g.fill();
  }
  g.restore();

  if(S.night){ g.fillStyle = 'rgba(4,10,24,.18)'; g.fillRect(0, GROUND, W, pitchH); }
  if(S.fx === 'rain'){ g.fillStyle = 'rgba(180,200,220,.12)'; g.fillRect(0, GROUND, W, pitchH); }
  if(S.fx === 'snow'){ g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, GROUND, W, pitchH); }
  // Crisp white touchline & LED board drop shadow
  g.fillStyle = 'rgba(0,0,0,.24)'; g.fillRect(0, GROUND, W, 6);
  g.fillStyle = '#fff9e8'; g.fillRect(0, GROUND, W, 2.8);
}

function kitChip(g, k, x, y, w, h){
  g.save(); g.beginPath(); rr(g, x, y, w, h, 3); g.clip(); g.fillStyle = k.shirt; g.fillRect(x, y, w, h);
  if(k.pat === 'vstripes'){ g.fillStyle = k.alt; for(let i = 0; i < w; i += 6) g.fillRect(x + i + 3, y, 3, h); }
  else if(k.pat === 'hoops'){ g.fillStyle = k.alt; for(let i = 0; i < h; i += 6) g.fillRect(x, y + i + 3, w, 3); }
  else if(k.pat === 'sash'){ g.fillStyle = k.alt; g.beginPath(); g.moveTo(x - 2, y + 2); g.lineTo(x + 6, y - 2); g.lineTo(x + w + 2, y + h * 0.72); g.lineTo(x + w - 6, y + h * 0.78); g.closePath(); g.fill(); }
  else if(k.pat === 'band'){ g.fillStyle = k.alt; g.fillRect(x + w * 0.38, y, w * 0.24, h); }
  else if(k.pat === 'checker'){ g.fillStyle = k.alt; for(let i = 0; i < w; i += 5) for(let j = 0; j < h; j += 5) if(((i + j) / 5) % 2) g.fillRect(x + i, y + j, 5, 5); }
  if(k.sleeve){ g.fillStyle = k.sleeve; g.fillRect(x, y, w * 0.2, h * 0.5); g.fillRect(x + w * 0.8, y, w * 0.2, h * 0.5); }
  g.fillStyle = k.shorts; g.fillRect(x, y + h * 0.72, w, h * 0.28); g.restore();
  g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.5; rr(g, x, y, w, h, 3); g.stroke();
}

function cupStyleForTour(tourId){
  if(tourId === 'WTR') return 'global_crown';
  if(tourId === 'WMT') return 'golden_boot';
  if(tourId === 'CHC') return 'eternal_crown';
  if(tourId === 'NAT') return 'super_cup';
  if(tourId === 'CON') return 'continental_cup';
  if(tourId === 'RYL') return 'golden_orb';
  return 'league_cup';
}

function drawCup(g, x, y, s){
  const tid = (TOUR && TOUR.def && TOUR.def.id) || 'PRM';
  drawLuxuryTrophy(g, cupStyleForTour(tid), x, y, s * 0.92, t);
}

/* ================= BLACKHOLE DIMENSION (3-STAGE COSMIC GAUNTLET) ================= */
function makeBlackHolePortal(x, y, r, pullR){
  const infall = [];
  const cols = ['#38f5ff', '#c74bff', '#ff4fd8', '#ffe47a', '#ffffff'];
  const count = isCompactView ? 20 : 30;
  for(let i = 0; i < count; i++){
    infall.push({
      ang: Math.random() * 6.283,
      r: r * (0.65 + Math.random() * 2.55),
      vr: 42 + Math.random() * 52,
      vang: 2.6 + Math.random() * 3.0,
      s: 1.5 + Math.random() * 2.5,
      col: cols[i % cols.length]
    });
  }
  return { x, y, r, pullR, ph: 0, spawnT: 0, riftShook: false, infall };
}

function updateBlackHoleInfall(bh, dt){
  if(!bh || !bh.infall) return;
  const maxR = bh.r * 3.2;
  for(const d of bh.infall){
    const near = 1 - Math.min(1, d.r / maxR);
    d.r -= d.vr * (0.9 + near * 2.1) * dt;
    d.ang += d.vang * (1 + near * 2.9) * dt;
    if(d.r < 4.5){
      d.r = bh.r * (2.4 + Math.random() * 0.9);
      d.ang = Math.random() * 6.283;
    }
  }
}

function makeWhiteHoleFx(x, y, r, dur){
  const outflow = [];
  const cols = ['#ffffff', '#48f5e2', '#ffe44d', '#b8ffff'];
  const count = isCompactView ? 22 : 32;
  for(let i = 0; i < count; i++){
    outflow.push({
      ang: (i / count) * 6.283 + (Math.random() - 0.5) * 0.22,
      r: 3 + Math.random() * 14,
      vr: 135 + Math.random() * 210,
      vang: -(2.1 + Math.random() * 2.4),
      len: 12 + Math.random() * 22,
      s: 1.8 + Math.random() * 2.8,
      col: cols[i % cols.length]
    });
  }
  return { x, y, r, t: 0, dur, shockDur: 0.48, collapseDur: 0.40, ph: 0, outflow };
}

function updateWhiteHoleOutflow(wh, dt){
  if(!wh || !wh.outflow) return;
  for(const o of wh.outflow){
    o.r += o.vr * dt;
    o.ang += o.vang * dt;
    if(o.r > wh.r * 4.8 && wh.t < wh.dur * 0.55){
      o.r = 4 + Math.random() * 8;
      o.ang = Math.random() * 6.283;
    }
  }
}

const BH_WAVE_TYPES = ['meteors', 'missiles', 'lasers', 'satellites', 'boss'];

function spawnBhCoinRibbon(count, baseY, amp, vx){
  if(!BH) return;
  const n = count || 7;
  const by = clamp(baseY != null ? baseY : (130 + Math.random() * (H - 260)), 104, H - 116);
  const a = amp != null ? amp : 54;
  const sp = vx || (isCompactView ? 195 : 230);
  for(let i = 0; i < n; i++){
    BH.coins.push({
      x: W + 55 + i * 48,
      y: clamp(by + Math.sin(i * 0.78) * a, 84, H - 96),
      vx: sp,
      ph: i * 0.55,
      got: false
    });
  }
}

function spawnBhDiamond(){
  if(!BH) return;
  // Place on a thrilling high or low risk-reward flight lane
  const high = Math.random() < 0.5;
  const dy = high ? clamp(96 + Math.random() * 58, 88, H * 0.34) : clamp(H - 154 + Math.random() * 52, H * 0.64, H - 96);
  BH.dias.push({ x: W + 44, y: dy, baseY: dy, vx: isCompactView ? 182 : 212, ph: Math.random() * 6.28, got: false });
}

function spawnBhShardOrb(slotIdx){
  if(!BH) return;
  const item = BH.shardPlan[slotIdx] || pick(VIP_ITEMS);
  const sy = clamp(H * 0.48 + (Math.random() - 0.5) * 140, 108, H - 118);
  BH.packs.push({
    slotIdx,
    itemId: item.id,
    kind: item.kind,
    x: W + 48,
    y: sy,
    baseY: sy,
    vx: slotIdx === 2 ? (isCompactView ? 148 : 172) : (isCompactView ? 162 : 188),
    ph: Math.random() * 6.28,
    centerBias: slotIdx === 2,
    got: false,
    missed: false
  });
}

function startBhWave(idx){
  if(!BH) return;
  const wIdx = clamp(idx, 0, BH.waves.length - 1);
  const wType = BH.waves[wIdx];
  BH.waveIdx = wIdx;
  BH.waveType = wType;
  BH.waveT = 0;
  BH.stepIdx = 0;
  BH.nextEventT = 0.45;
  // Smoothly clear prior wave anchored ships when leaving their wave
  if(wType !== 'lasers') BH.ufos = [];
  if(wType !== 'boss' && BH.boss && !BH.boss.dead){
    BH.boss.departing = true;
  }

  if(wType === 'meteors'){
    spawnBhCoinRibbon(7, H * 0.46, 62);
  } else if(wType === 'missiles'){
    spawnBhCoinRibbon(6, H * 0.52, 48);
  } else if(wType === 'lasers'){
    const ux = W - (isCompactView ? 46 : 64);
    const ufoCount = isCompactView ? 2 : 3;
    BH.ufos = [];
    for(let i = 0; i < ufoCount; i++){
      const by = ufoCount === 2 ? (i === 0 ? H * 0.30 : H * 0.68) : (H * (0.24 + i * 0.25));
      BH.ufos.push({ x: W + 80 + i * 32, targetX: ux, y: by, baseY: by, amp: H * 0.09, ph: i * 2.1 });
    }
  } else if(wType === 'satellites'){
    spawnBhCoinRibbon(7, H * 0.44, 58);
  } else if(wType === 'boss'){
    BH.boss = {
      x: W + 140,
      targetX: W - (isCompactView ? 62 : 90),
      y: H * 0.48,
      ph: 0,
      state: 'enter',
      volleys: 0,
      chargeT: 0.75,
      departing: false,
      dead: false
    };
    spawnBhCoinRibbon(8, H * 0.32, 42);
  }
  const waveIc = wType === 'meteors' ? '☄️' : wType === 'missiles' ? '🚀' : wType === 'lasers' ? '🛸' : wType === 'satellites' ? '🛰️' : '👾';
  pushSlimToast(waveIc, I18n.t('bhWave_' + wType), '', 'match');
  syncBlackholeHud();
}

function enterBlackhole(bh){
  // Snapshot the live stadium canvas BEFORE entering Blackhole for the 14-ring Full-Screen Vortex Swirl!
  captureFullFrame();
  const snapPortal = makeBlackHolePortal(bh.x, bh.y, bh.r * 1.16, bh.pullR);
  snapPortal.ph = bh.ph || 0;
  snapPortal.spawnT = 1.0;
  blackhole = null;
  pipes = []; items = []; cards = []; opps = []; tackle = null; ballFx = null; skillMove = null;
  off.on = false; off.warn = 0;
  state = 'blackhole';
  if(sfx.warpIn) sfx.warpIn(); else sfx.shield();
  Audio.ambSet(0.22);
  shake(0.38, 6);
  flash = 0.24; flashCol = '#c74bff';

  const starCount = isCompactView ? 88 : 155;
  const bhStars = [];
  for(let i = 0; i < starCount; i++){
    bhStars.push({
      x: Math.random() * W,
      y: Math.random() * H,
      sp: 195 + Math.random() * 540,
      s: 1 + Math.random() * 2.5,
      col: pick(['#ffffff', '#8cf6ff', '#e4b8ff', '#ffe699', '#ff80df'])
    });
  }
  const bhNebulas = [
    { x: W * 0.25, y: H * 0.30, r: 200, col: 'rgba(128,36,214,.28)' },
    { x: W * 0.72, y: H * 0.65, r: 230, col: 'rgba(24,142,214,.24)' },
    { x: W * 0.55, y: H * 0.22, r: 175, col: 'rgba(218,52,188,.20)' }
  ];

  // Random 25–30s duration with 5 randomly shuffled challenge waves & 3 Mythic Shard Orbs (25%, 58%, 85%)
  const totalDur = 25 + Math.random() * 5;
  const waves = shuffle(BH_WAVE_TYPES);
  const shardPlan = pickVipShardsWeighted(3);
  const diaTimes = Math.random() < 0.65 ? [totalDur * 0.40, totalDur * 0.74] : [totalDur * 0.48];

  BH = {
    phase: 'enter', // 'enter' (0.65s 14-ring full-screen vortex + 0.10s flash) -> 'play' (25-30s + 0.36s zoom-in) -> 'exit'
    t: 0,
    introZoomT: 0,
    elapsed: 0,
    totalDur,
    waveDur: totalDur / waves.length,
    waves,
    waveIdx: 0,
    waveType: waves[0],
    waveT: 0,
    climaxFired: false,
    climaxExtraT: 0.7,
    shardPlan,
    shardTimes: [totalDur * 0.25, totalDur * 0.58, totalDur * 0.85],
    shardsSpawned: [false, false, false],
    packsGot: [false, false, false],
    packsCount: 0,
    diaTimes,
    diasSpawned: diaTimes.map(() => false),
    ringTime: totalDur * 0.50,
    ringSpawned: false,
    hits: 0,
    ringShield: 0,
    hurtLock: 0,
    hitFlash: 0,
    knockX: 0,
    basePx: clamp(Math.round(W * 0.25), 96, 215),
    ejected: false,
    stars: bhStars,
    nebulas: bhNebulas,
    meteors: [],
    missiles: [],
    lasers: [],
    satellites: [],
    orbs: [],
    coins: [],
    rings: [],
    dias: [],
    packs: [],
    ufos: [],
    boss: null,
    stepIdx: 0,
    nextEventT: 0.45,
    startX: P.x,
    startY: P.y,
    portalX: bh.x,
    portalY: bh.y,
    enterPortal: snapPortal,
    exitWh: null
  };
  P.vy = 0; P.spinT = 0; P.inv = 0;
  $('hud').classList.add('bh');
  if($('hudBlackhole')) $('hudBlackhole').hidden = false;
  syncBlackholeHud();
}

function syncBlackholeHud(){
  if(!BH) return;
  const pct = BH.phase === 'play' ? clamp(Math.round((BH.elapsed / BH.totalDur) * 100), 0, 100) : (BH.phase === 'exit' ? 100 : 0);
  const inClimax = BH.phase === 'play' && (BH.totalDur - BH.elapsed) <= 5.0;
  if($('hudBlackhole')){
    $('hudBlackhole').classList.toggle('ring-shield', BH.ringShield > 0);
    $('hudBlackhole').classList.toggle('climax', inClimax);
  }
  if($('hudBhProgFill')) $('hudBhProgFill').style.width = pct + '%';
  if($('hudBhPacks')) $('hudBhPacks').textContent = BH.packsCount + '/3';
  for(let i = 0; i < 3; i++){
    const el = $('bhPack' + i);
    if(el){
      el.classList.toggle('got', !!BH.packsGot[i]);
      const planV = BH.shardPlan && BH.shardPlan[i];
      if(planV && el.dataset.planId !== planV.id){
        el.dataset.planId = planV.id;
        el.innerHTML = vipShardIconSvg(planV);
      }
    }
    const hEl = $('bhHit' + i);
    if(hEl){
      const alive = i < (3 - BH.hits);
      hEl.classList.toggle('on', alive);
      hEl.classList.toggle('lost', !alive);
    }
  }
}

function bhFlap(){
  if(!BH || BH.phase !== 'play') return;
  P.vy = -345;
  P.flapT = 0.2;
  sfx.flap();
  for(let i = 0; i < (isCompactView ? 2 : 4); i++){
    pushPart({ x: P.x - 8, y: P.y + FEET - 4, vx: -90 - Math.random() * 60, vy: (Math.random() - 0.5) * 40, life: 0.34, max: 0.34, col: i % 2 ? '#d878ff' : '#8cf6ff', s: 3.2, g: 0 });
  }
  emitSkinFlap();
}

function startWhiteHoleExit(ejected){
  if(!BH || BH.phase === 'exit') return;
  BH.phase = 'exit';
  BH.t = 0;
  BH.ejected = !!ejected;
  BH.lasers = [];
  BH.missiles = [];
  BH.meteors = [];
  BH.satellites = [];
  BH.orbs = [];
  BH.exitX = clamp(P.x + 56, W * 0.22, W * 0.56);
  BH.exitY = clamp(P.y, 120, H - 140);
  BH.exitStartX = P.x;
  BH.exitStartY = P.y;
  BH.exitWh = makeWhiteHoleFx(BH.exitX, BH.exitY, 56, 0.28);
  if(sfx.warpOut) sfx.warpOut(); else sfx.revive();
  flash = 0.32; flashCol = '#ffffff';
  shake(0.28, 6);
  syncBlackholeHud();
}

function finishBlackholeExit(){
  const wasEjected = BH ? BH.ejected : false;
  BH = null;
  blackhole = null;
  state = 'play';
  $('hud').classList.remove('bh');
  if($('hudBlackhole')) $('hudBlackhole').hidden = true;

  // Safety guarantee: clear nearby hazards, pre-seed fair obstacles ahead & grant 2.0s blinking invincibility!
  pipes = []; items = []; cards = []; opps = []; tackle = null; ballFx = null; skillMove = null;
  P.x = clamp(Math.round(W * 0.27), 112, 230);
  P.y = clamp(P.y, 130, GROUND - 150);
  P.vy = -195;
  P.rot = 0;
  seedInitialLayout();

  // 2 seconds of blinking invincibility right after White Hole launch + 60s Blackhole cooldown
  P.inv = Math.max(P.inv, 2.0);
  bhExitInvT = 2.0;
  bhLaunchT = 0.45;
  bhCooldown = 60.0;
  whiteHoleFx = makeWhiteHoleFx(P.x - 24, P.y, 46, 0.65);
  whiteHoleFx.shockDur = 0.65;
  whiteHoleFx.collapseDur = 0.42;

  flash = 0.42; flashCol = '#fffef5';
  shake(0.36, 7.5);
  burst(P.x, P.y, '#ffffff', 22, 280);
  burst(P.x, P.y, '#48f5e2', 18, 240);
  burst(P.x, P.y, '#ffe44d', 14, 210);
  for(let i = 0; i < 6; i++){
    pushPart({ type: 'comet', x: P.x - 16, y: P.y + (Math.random() - 0.5) * 26, vx: -180 - Math.random() * 90, vy: (Math.random() - 0.5) * 40, life: 0.36, max: 0.36, col: i % 2 === 0 ? '#ffffff' : '#48f5e2', s: 22, g: 0 }, true);
  }
  Audio.ambSet(0.75);
  if(!wasEjected){
    CAREER.bhClears = (CAREER.bhClears || 0) + 1;
    store.set('career', CAREER);
    checkAch();
  }
  pushSlimToast('✨', I18n.t(wasEjected ? 'bhEject' : 'bhReturn'), '', 'match');
  hud();
}

function bhOnPlayerHit(){
  if(!BH || BH.phase !== 'play' || BH.hurtLock > 0) return;
  if(BH.ringShield > 0){
    BH.ringShield = 0;
    BH.hurtLock = 1.0;
    sfx.shield();
    shake(0.22, 5);
    burst(P.x, P.y, '#42f578', 18, 210);
    pushPart({ type: 'shock', x: P.x, y: P.y, life: 0.42, max: 0.42, col: '#42f578', s: 66 }, true);
    syncBlackholeHud();
    return;
  }
  // Dedicated 3-pip Space Energy Armor: -1 Armor + 1.0s red-flash invincibility; 0 Armor = early White Hole eject (all Shards kept!)
  BH.hits += 1;
  BH.hurtLock = 1.0;
  BH.hitFlash = 0.55;
  BH.knockX = -22;
  P.vy = -165;
  sfx.hit();
  shake(0.28, 6.5);
  burst(P.x, P.y, '#ff4d6d', 18, 210);
  pushPart({ type: 'shock', x: P.x, y: P.y, life: 0.36, max: 0.36, col: '#ff4d6d', s: 62 }, true);
  syncBlackholeHud();
  if(BH.hits >= 3){
    startWhiteHoleExit(true);
  }
}

function makeBhMeteor(x, y, r, vx, vy, vrot){
  const nVerts = 9 + Math.floor(Math.random() * 3); // 9 to 11 irregular rocky vertices
  const verts = [];
  for(let i = 0; i < nVerts; i++){
    const a = (i / nVerts) * 6.283 + (Math.random() - 0.5) * 0.24;
    const rad = r * (0.76 + Math.random() * 0.40);
    verts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  const nCraters = 2 + (Math.random() < 0.55 ? 1 : 0);
  const craters = [];
  for(let i = 0; i < nCraters; i++){
    const ca = (i / nCraters) * 6.283 + Math.random() * 1.1;
    const cd = r * (0.18 + Math.random() * 0.30);
    craters.push({ x: Math.cos(ca) * cd, y: Math.sin(ca) * cd, cr: r * (0.15 + Math.random() * 0.13) });
  }
  const cracks = [];
  for(let i = 0; i < 3; i++){
    const ca = Math.PI + (i - 1) * 0.55 + (Math.random() - 0.5) * 0.2;
    cracks.push({
      x0: Math.cos(ca) * r * 0.82, y0: Math.sin(ca) * r * 0.82,
      xm: Math.cos(ca + 0.18) * r * 0.42, ym: Math.sin(ca + 0.18) * r * 0.42,
      x1: Math.cos(ca - 0.14) * r * 0.12, y1: Math.sin(ca - 0.14) * r * 0.12
    });
  }
  return { x, y, r, vx, vy, rot: Math.random() * 6.28, vrot, verts, craters, cracks, ph: Math.random() * 6.28, hitDone: false };
}

function updateBlackhole(dt){
  if(!BH) return;
  BH.t += dt;
  const inWarp = BH.phase === 'enter' && BH.t >= 0.75;
  const inClimax = BH.phase === 'play' && (BH.totalDur - BH.elapsed) <= 5.0;
  const starBoost = inWarp ? 8.5 : (BH.phase === 'enter' || BH.phase === 'exit' ? 3.2 : (inClimax ? 2.1 : 1.25));
  for(const s of BH.stars){
    s.x -= s.sp * starBoost * dt;
    if(s.x < -40){ s.x = W + 24; s.y = Math.random() * H; }
  }

  if(BH.phase === 'enter'){
    const suckDur = 0.75, totalDur = 0.85; // 0.75s True Spacetime Collapse + 0.10s violet-white flash
    if(BH.t < suckDur){
      const k = Math.min(1, BH.t / suckDur);
      if(BH.enterPortal){
        BH.enterPortal.ph += dt * (10 + k * 20);
        updateBlackHoleInfall(BH.enterPortal, dt * (2.0 + k * 3.0));
      }
      const dx0 = BH.startX - BH.portalX, dy0 = BH.startY - BH.portalY;
      const baseR = Math.max(22, Math.hypot(dx0, dy0));
      const baseA = Math.atan2(dy0, dx0);
      const spiralR = baseR * Math.pow(1 - k, 1.7);
      const spiralA = baseA + k * 8.8;
      P.x = BH.portalX + Math.cos(spiralA) * spiralR;
      P.y = BH.portalY + Math.sin(spiralA) * spiralR;
    } else if(BH.t >= totalDur){
      try { if(WebGLWarp) WebGLWarp.hide(); } catch(_e){}
      BH.phase = 'play';
      BH.t = 0;
      BH.introZoomT = 0.36; // Smooth depth zoom-in into Cosmic Dimension!
      P.x = BH.basePx;
      P.y = H * 0.48;
      P.vy = -120;
      flash = 0.34; flashCol = '#e6b8ff';
      startBhWave(0);
    }
    return;
  }

  if(BH.phase === 'exit'){
    const dur = 0.26; // 0.15s tight compression -> 0.11s explosive White Hole burst into Stadium shockwave
    const k = Math.min(1, BH.t / dur);
    if(BH.exitWh){
      BH.exitWh.t = BH.t;
      BH.exitWh.ph += dt * (9 + k * 16);
      updateWhiteHoleOutflow(BH.exitWh, dt * (1.8 + k * 2.6));
    }
    const e = k * k;
    P.x = BH.exitStartX + (BH.exitX - BH.exitStartX) * e;
    P.y = BH.exitStartY + (BH.exitY - BH.exitStartY) * e;
    if(BH.t >= dur){
      finishBlackholeExit();
    }
    return;
  }

  // ================= PHASE: 'play' (25–30s Non-Stop Shuffled 5-Wave Gauntlet) =================
  BH.elapsed += dt;
  BH.waveT += dt;
  if(BH.introZoomT > 0) BH.introZoomT = Math.max(0, BH.introZoomT - dt);
  if(BH.hurtLock > 0) BH.hurtLock = Math.max(0, BH.hurtLock - dt);
  if(BH.hitFlash > 0) BH.hitFlash = Math.max(0, BH.hitFlash - dt);
  if(BH.knockX < 0) BH.knockX = Math.min(0, BH.knockX + 58 * dt);
  P.x = BH.basePx + BH.knockX;

  // Responsive low-gravity flight physics
  P.vy = clamp(P.vy + 940 * dt, -430, 430);
  P.y += P.vy * dt;
  if(P.flapT > 0) P.flapT -= dt;
  if(P.y < 62){ P.y = 62; P.vy = Math.max(0, P.vy * 0.2); }
  if(P.y > H - 76){ P.y = H - 76; P.vy = -210; }
  if(Math.random() < dt * (SHOP.ball === 'classic' ? 12 : 24)) emitBallTrail(P.x + 14, P.y + FEET - 5, 0.9);
  emitSkinFlight(dt);

  // Smoothly update top progress bar every frame
  if($('hudBhProgFill')) $('hudBhProgFill').style.width = clamp((BH.elapsed / BH.totalDur) * 100, 0, 100).toFixed(1) + '%';

  // Trigger final 5-second Escape Climax!
  const remaining = BH.totalDur - BH.elapsed;
  if(remaining <= 5.0 && !BH.climaxFired){
    BH.climaxFired = true;
    if(sfx.bhClimax) sfx.bhClimax(); else if(sfx.alienWarn) sfx.alienWarn();
    pushSlimToast('⚡', I18n.t('bhClimaxTitle'), I18n.t('bhClimaxSub'), 'ach');
    syncBlackholeHud();
  }

  // Advance seamlessly through all 5 shuffled waves (zero dead gaps!)
  const targetWave = Math.min(BH.waves.length - 1, Math.floor(BH.elapsed / BH.waveDur));
  if(targetWave !== BH.waveIdx){
    startBhWave(targetWave);
  }

  // Spawn 3 Mythic Shard Orbs evenly at 25%, 58%, and 85% of total duration
  for(let si = 0; si < 3; si++){
    if(!BH.shardsSpawned[si] && BH.elapsed >= BH.shardTimes[si]){
      BH.shardsSpawned[si] = true;
      spawnBhShardOrb(si);
    }
  }
  // Spawn 1–2 high-risk Cosmic Diamonds & mid-run Green Energy Ring
  for(let di = 0; di < BH.diaTimes.length; di++){
    if(!BH.diasSpawned[di] && BH.elapsed >= BH.diaTimes[di]){
      BH.diasSpawned[di] = true;
      spawnBhDiamond();
    }
  }
  if(!BH.ringSpawned && BH.elapsed >= BH.ringTime){
    BH.ringSpawned = true;
    const ry = clamp(H * 0.48 + (Math.random() - 0.5) * 90, 120, H - 130);
    BH.rings.push({ x: W + 44, y: ry, r: 34, vx: isCompactView ? 172 : 204, ph: 0, got: false });
  }

  // Exit via White Hole right when duration finishes (give tiny grace up to 1.6s if Shard #3 is still in front of player!)
  const shard3Active = BH.packs.some(pk => pk.slotIdx === 2 && !pk.got && pk.x > P.x - 16);
  if(BH.elapsed >= BH.totalDur && (!shard3Active || BH.elapsed >= BH.totalDur + 1.6)){
    startWhiteHoleExit(false);
    return;
  }

  const pace = inClimax ? 1.24 : 1.0;

  // ================= 5 SHUFFLED COSMIC CHALLENGE WAVES =================
  if(BH.waveType === 'meteors'){
    // 1) Diagonal Meteor Storm: fast angled blazing meteors at varied speeds
    BH.nextEventT -= dt * pace;
    if(BH.nextEventT <= 0){
      BH.stepIdx++;
      const fromTop = Math.random() < 0.5;
      const sy = fromTop ? (74 + Math.random() * (H * 0.42)) : (H * 0.48 + Math.random() * (H * 0.36));
      const spd = (isCompactView ? 255 : 310) + Math.random() * 95;
      const slope = (fromTop ? 1 : -1) * (72 + Math.random() * 95);
      const rad = 16 + Math.random() * 8;
      BH.meteors.push(makeBhMeteor(W + 36, clamp(sy, 76, H - 88), rad, spd * pace, slope, (Math.random() < 0.5 ? -1 : 1) * (2.6 + Math.random() * 2.2)));
      // Occasional twin staggered meteor for crisp skill dodging
      if(BH.stepIdx % 3 === 0){
        const sy2 = clamp(H - sy, 86, H - 96);
        BH.meteors.push(makeBhMeteor(W + 92, sy2, 15, (spd + 45) * pace, -slope * 0.72, 3.6));
      }
      BH.nextEventT = 0.58 + Math.random() * 0.22;
    }
  } else if(BH.waveType === 'missiles'){
    // 2) Plasma Missile Squadrons: natural surprise entry without red warning aim lines (lasers keep lines)
    BH.nextEventT -= dt * pace;
    if(BH.nextEventT <= 0){
      BH.stepIdx++;
      const count = (BH.stepIdx % 2 === 0 || inClimax) ? 4 : 3;
      const baseAlt = clamp(P.y, 118, H - 132);
      const spread = isCompactView ? 58 : 72;
      for(let i = 0; i < count; i++){
        const offIdx = i - (count - 1) * 0.5;
        const my = clamp(baseAlt + offIdx * spread + (Math.random() - 0.5) * 14, 84, H - 96);
        BH.missiles.push({
          x: W + 34 + i * 74,
          y: my,
          vx: (isCompactView ? 375 : 440) * pace,
          warn: 0,
          ph: Math.random() * 6.28,
          hitDone: false
        });
      }
      BH.nextEventT = 1.55;
    }
  } else if(BH.waveType === 'lasers'){
    // 3) Laser Grid Sweep: 2-3 UFOs firing rhythmic Horizontal & Vertical telegraphed lasers (0.8s warn)
    for(const u of BH.ufos){
      u.x += (u.targetX - u.x) * Math.min(1, dt * 4.8);
      u.ph += dt * 2.5;
      u.y = clamp(u.baseY + Math.sin(u.ph) * u.amp, 86, H - 98);
    }
    BH.nextEventT -= dt * pace;
    if(BH.nextEventT <= 0){
      BH.stepIdx++;
      const pattern = BH.stepIdx % 3;
      if(pattern === 1){
        // Dual horizontal laser gate leaving a clean dodge corridor
        const gapY = clamp(150 + Math.random() * (H - 300), 140, H - 150);
        const halfGap = isCompactView ? 68 : 78;
        const y1 = clamp(gapY - halfGap, 84, H - 120);
        const y2 = clamp(gapY + halfGap, 120, H - 92);
        BH.lasers.push({ orient: 'h', y: y1, x: 0, state: 'warn', timer: 0.80, fireDur: 0.45, hitDone: false });
        BH.lasers.push({ orient: 'h', y: y2, x: 0, state: 'warn', timer: 0.80, fireDur: 0.45, hitDone: false });
      } else if(pattern === 2){
        // Cross-grid: 1 horizontal UFO laser + 1 sweeping vertical laser gate with a clear passable gap!
        const shooter = BH.ufos[BH.stepIdx % Math.max(1, BH.ufos.length)];
        const ly = shooter ? clamp(shooter.y, 90, H - 104) : clamp(P.y, 96, H - 108);
        const gapY = ly > H * 0.5 ? clamp(H * 0.30, 128, H * 0.42) : clamp(H * 0.68, H * 0.56, H - 134);
        BH.lasers.push({ orient: 'h', y: ly, x: 0, state: 'warn', timer: 0.80, fireDur: 0.44, hitDone: false });
        BH.lasers.push({ orient: 'v', x: W - 18, vx: (isCompactView ? 235 : 275) * pace, gapY, halfGap: isCompactView ? 66 : 74, state: 'warn', timer: 0.80, fireDur: 4.0, hitDone: false });
      } else {
        // Staggered dual horizontal beams from UFOs
        const uA = BH.ufos[0], uB = BH.ufos[BH.ufos.length - 1];
        if(uA) BH.lasers.push({ orient: 'h', y: clamp(uA.y, 88, H - 102), x: 0, state: 'warn', timer: 0.80, fireDur: 0.44, hitDone: false });
        if(uB && uB !== uA) BH.lasers.push({ orient: 'h', y: clamp(uB.y, 88, H - 102), x: 0, state: 'warn', timer: 1.05, fireDur: 0.44, hitDone: false });
      }
      if(sfx.alienWarn) sfx.alienWarn();
      BH.nextEventT = 1.48;
    }
  } else if(BH.waveType === 'satellites'){
    // 4) Spinning Satellite Storm: sinusoidal clusters & rotating twin-orbit satellite rings
    BH.nextEventT -= dt * pace;
    if(BH.nextEventT <= 0){
      BH.stepIdx++;
      const cy = clamp(145 + Math.random() * (H - 290), 130, H - 140);
      const vx = (isCompactView ? 195 : 235) * pace;
      if(BH.stepIdx % 2 === 1){
        // Spinning twin orbiting satellite cluster
        const orbitR = isCompactView ? 42 : 50;
        const basePh = Math.random() * 6.28;
        for(let k = 0; k < 2; k++){
          BH.satellites.push({
            cx: W + 64, cy, baseY: cy, vx,
            mode: 'orbit', orbitR, ang: basePh + k * Math.PI, vang: 2.9 * pace,
            amp: 36, wavePh: Math.random() * 6.28, x: W + 64, y: cy, r: 15, spin: 0, hitDone: false
          });
        }
      } else {
        // Sinusoidal sweeping satellite formation (2 staggered drones)
        for(let k = 0; k < 2; k++){
          BH.satellites.push({
            cx: W + 56 + k * 76, cy, baseY: cy, vx: vx * 1.08,
            mode: 'sine', orbitR: 0, ang: 0, vang: 0,
            amp: isCompactView ? 78 : 96, wavePh: k * 1.9, x: W + 56 + k * 76, y: cy, r: 16, spin: 0, hitDone: false
          });
        }
      }
      BH.nextEventT = 1.12;
    }
  } else if(BH.waveType === 'boss'){
    // 5) Mini-Boss Mothership Climax: rapid plasma fan volleys + central laser beam + bonus coin trails!
    const B = BH.boss;
    if(B && !B.dead){
      B.ph += dt * 2.5;
      B.x += (B.targetX - B.x) * Math.min(1, dt * 4.2);
      B.y = H * 0.48 + Math.sin(B.ph * 0.92) * (H * 0.19);
      B.chargeT -= dt * pace;
      if(B.state === 'enter' && B.chargeT <= 0){
        B.state = 'charge';
        B.chargeT = 0.58;
        if(sfx.alienWarn) sfx.alienWarn();
      } else if(B.state === 'charge' && B.chargeT <= 0){
        // Alternate 5-orb plasma fan volley & central telegraphed Mothership laser!
        B.volleys++;
        const angles = [-0.48, -0.24, 0, 0.24, 0.48];
        const spd = (isCompactView ? 265 : 315) * pace;
        for(const da of angles){
          const a = Math.PI + da;
          BH.orbs.push({ x: B.x - 44, y: B.y + 4, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: 9.5, ph: Math.random() * 6.28, hitDone: false });
        }
        if(B.volleys % 2 === 0){
          // Central Mothership plasma beam
          BH.lasers.push({ orient: 'h', y: clamp(B.y + 4, 88, H - 102), x: 0, state: 'warn', timer: 0.78, fireDur: 0.48, hitDone: false });
          if(sfx.alienWarn) sfx.alienWarn();
        }
        if(sfx.alienLaser) sfx.alienLaser();
        shake(0.15, 3.8);
        B.state = 'wait';
        B.chargeT = 1.15;
      } else if(B.state === 'wait' && B.chargeT <= 0){
        B.state = 'charge';
        B.chargeT = 0.58;
        if(sfx.alienWarn) sfx.alienWarn();
      }
    }
  }

  // Smoothly fly out departing Boss when another wave takes over
  if(BH.boss && BH.boss.departing && !BH.boss.dead){
    BH.boss.x += 240 * dt;
    if(BH.boss.x > W + 160){ BH.boss.dead = true; BH.boss = null; }
  }

  // Final 5-second Escape Climax overlay hazard: extra diagonal meteors keep pressure non-stop until White Hole!
  if(inClimax){
    BH.climaxExtraT -= dt;
    if(BH.climaxExtraT <= 0){
      BH.climaxExtraT = 0.92;
      const fromTop = Math.random() < 0.5;
      const sy = fromTop ? 82 : H - 92;
      BH.meteors.push(makeBhMeteor(W + 32, sy, 15, isCompactView ? 320 : 385, (fromTop ? 1 : -1) * (95 + Math.random() * 75), 3.8));
    }
  }

  // ================= STEP ENTITIES =================
  // Blazing Diagonal Meteors
  for(const mt of BH.meteors){
    mt.x -= mt.vx * dt;
    mt.y += mt.vy * dt;
    if(mt.y < 68 || mt.y > H - 72) mt.vy *= -0.85;
    mt.rot += mt.vrot * dt;
    if(Math.random() < dt * 24){
      const sp = Math.hypot(mt.vx, mt.vy) || 1;
      const tx = mt.vx / sp, ty = -mt.vy / sp;
      pushPart({
        type: Math.random() < 0.45 ? 'flame' : 'star',
        x: mt.x + tx * mt.r * 0.85 + (Math.random() - 0.5) * mt.r * 0.7,
        y: mt.y + ty * mt.r * 0.85 + (Math.random() - 0.5) * mt.r * 0.7,
        vx: tx * (75 + Math.random() * 65) + (Math.random() - 0.5) * 35,
        vy: ty * (75 + Math.random() * 65) + (Math.random() - 0.5) * 35,
        rot: Math.atan2(ty, tx),
        life: 0.30, max: 0.30,
        col: pick(['#ff4500', '#ff9500', '#ffe459']),
        s: 4.5 + Math.random() * 2.5, g: 0
      });
    }
    if(!mt.hitDone && Math.hypot(P.x - mt.x, P.y - mt.y) < P.r + mt.r * 0.8){
      mt.hitDone = true;
      bhOnPlayerHit();
      if(!BH || BH.phase !== 'play') return;
    }
  }
  BH.meteors = BH.meteors.filter(mt => mt.x > -60 && !mt.hitDone);

  // Spinning Energy Satellites
  for(const S of BH.satellites){
    S.cx -= S.vx * dt;
    S.spin += dt * 5.2;
    S.wavePh += dt * 3.1;
    if(S.mode === 'orbit'){
      S.ang += S.vang * dt;
      S.cy = clamp(S.baseY + Math.sin(S.wavePh) * S.amp, 96, H - 108);
      S.x = S.cx + Math.cos(S.ang) * S.orbitR;
      S.y = clamp(S.cy + Math.sin(S.ang) * S.orbitR, 74, H - 82);
    } else {
      S.x = S.cx;
      S.y = clamp(S.baseY + Math.sin(S.wavePh) * S.amp, 76, H - 86);
    }
    if(!S.hitDone && Math.hypot(P.x - S.x, P.y - S.y) < P.r + S.r){
      S.hitDone = true;
      bhOnPlayerHit();
      if(!BH || BH.phase !== 'play') return;
    }
  }
  BH.satellites = BH.satellites.filter(S => S.cx > -90 && !S.hitDone);

  // Horizontal & Vertical Telegraphed Laser Grid (0.8s red warn -> plasma fire / vertical sweep gate)
  for(const L of BH.lasers){
    L.timer -= dt;
    if(L.state === 'warn' && L.timer <= 0){
      L.state = 'fire';
      L.timer = L.fireDur;
      if(sfx.alienLaser) sfx.alienLaser();
      shake(0.14, 3.5);
    }
    if(L.state === 'fire' && L.orient === 'v'){
      L.x -= (L.vx || 260) * dt;
    }
    if(L.state === 'fire' && !L.hitDone){
      let hit = false;
      if(L.orient === 'v'){
        hit = Math.abs(P.x - L.x) < P.r + 6 && (P.y < L.gapY - L.halfGap + 8 || P.y > L.gapY + L.halfGap - 8);
      } else {
        hit = Math.abs(P.y - L.y) < P.r + 7;
      }
      if(hit){
        L.hitDone = true;
        bhOnPlayerHit();
        if(!BH || BH.phase !== 'play') return;
      }
    }
  }
  BH.lasers = BH.lasers.filter(L => !(L.state === 'fire' && (L.timer <= 0 || (L.orient === 'v' && L.x < -36))));

  // Homing Plasma Missiles (0.75s red aim line -> high-speed launch)
  for(const M of BH.missiles){
    if(M.warn > 0){ M.warn -= dt; continue; }
    M.x -= M.vx * dt;
    M.ph += dt * 16;
    if(Math.random() < dt * 24){
      pushPart({ type: 'flame', x: M.x + 14, y: M.y + (Math.random() - 0.5) * 5, vx: 72, vy: (Math.random() - 0.5) * 24, rot: 0, life: 0.24, max: 0.24, col: Math.random() < 0.5 ? '#ff5c77' : '#ffae33', s: 4.4, g: 0 });
    }
    if(!M.hitDone && Math.hypot(P.x - M.x, P.y - M.y) < P.r + 12){
      M.hitDone = true;
      bhOnPlayerHit();
      if(!BH || BH.phase !== 'play') return;
    }
  }
  BH.missiles = BH.missiles.filter(M => M.x > -48 && !M.hitDone);

  // Boss Fan Plasma Orbs
  for(const O of BH.orbs){
    O.x += O.vx * dt;
    O.y += O.vy * dt;
    O.ph += dt * 10;
    if(!O.hitDone && Math.hypot(P.x - O.x, P.y - O.y) < P.r + O.r - 1){
      O.hitDone = true;
      bhOnPlayerHit();
      if(!BH || BH.phase !== 'play') return;
    }
  }
  BH.orbs = BH.orbs.filter(O => O.x > -30 && O.y > 20 && O.y < H - 20 && !O.hitDone);

  // Cosmic Coins (+2 Coins each)
  for(const C of BH.coins){
    C.x -= C.vx * dt;
    C.ph += dt * 5;
    if(!C.got && Math.hypot(P.x - C.x, P.y - C.y) < P.r + 19){
      C.got = true;
      addCoins(2, C.x, C.y - 14);
      sfx.point();
      burst(C.x, C.y, '#ffe44d', 6, 110);
    }
  }
  BH.coins = BH.coins.filter(C => !C.got && C.x > -30);

  // Green Energy Ring (+20 Coins + Temporary Shield)
  for(const R of BH.rings){
    R.x -= R.vx * dt;
    R.ph += dt * 4.5;
    if(!R.got && Math.abs(P.x - R.x) < 24 && Math.abs(P.y - R.y) < R.r + 6){
      R.got = true;
      BH.ringShield = 1;
      addCoins(20, R.x, R.y - 26);
      if(sfx.energyRing) sfx.energyRing(); else sfx.gift();
      burst(R.x, R.y, '#42f578', 22, 240);
      pushPart({ type: 'shock', x: R.x, y: R.y, life: 0.48, max: 0.48, col: '#42f578', s: 86 }, true);
      pushSlimToast('🛡️', I18n.t('bhRingPop'), '', 'gift');
      syncBlackholeHud();
    }
  }
  BH.rings = BH.rings.filter(R => !R.got && R.x > -60);

  // High-Risk Cosmic Diamonds (+1 Diamond each)
  for(const D of BH.dias){
    D.x -= D.vx * dt;
    D.ph += dt * 4.2;
    D.y = D.baseY + Math.sin(D.ph) * 14;
    if(Math.random() < dt * 14){
      pushPart({ type: 'star', x: D.x + (Math.random() - 0.5) * 18, y: D.y + (Math.random() - 0.5) * 18, vx: -26, vy: (Math.random() - 0.5) * 20, life: 0.4, max: 0.4, col: '#48f5e2', s: 4.5, g: 0 });
    }
    if(!D.got && Math.hypot(P.x - D.x, P.y - D.y) < P.r + 22){
      D.got = true;
      addDiamonds(1, D.x, D.y - 22, true);
      if(sfx.diamond) sfx.diamond(); else sfx.gift();
      burst(D.x, D.y, '#48f5e2', 20, 220);
      pushPart({ type: 'shock', x: D.x, y: D.y, life: 0.46, max: 0.46, col: '#48f5e2', s: 72 }, true);
    }
  }
  BH.dias = BH.dias.filter(D => !D.got && D.x > -44);

  // 3 Mythic Shard Orbs (direct +1 Shard of specific VIP item — NO VIP Box!)
  for(const PK of BH.packs){
    PK.x -= PK.vx * dt;
    PK.ph += dt * 4.0;
    if(PK.centerBias){
      PK.baseY += (H * 0.48 - PK.baseY) * Math.min(1, dt * 2.2);
      PK.y = clamp(PK.baseY + Math.sin(PK.ph) * 16, 96, H - 106);
    } else {
      PK.y = clamp(PK.baseY + Math.sin(PK.ph) * 22, 88, H - 98);
    }
    // Mythic trailing stardust ribbon behind the orb
    if(Math.random() < dt * 22){
      const pal = VIP_SHARD_PALETTE[PK.itemId] || VIP_SHARD_PALETTE.sovereign7;
      pushPart({ type: 'star', x: PK.x + (Math.random() - 0.5) * 24, y: PK.y + (Math.random() - 0.5) * 24, vx: -48 - Math.random() * 28, vy: (Math.random() - 0.5) * 26, life: 0.52, max: 0.52, col: Math.random() < 0.5 ? pal.c1 : pal.c2, s: 5.2, g: 0 });
    }
    if(!PK.got && Math.hypot(P.x - PK.x, P.y - PK.y) < P.r + 30){
      PK.got = true;
      const idx = clamp(PK.slotIdx, 0, 2);
      if(!BH.packsGot[idx]){
        BH.packsGot[idx] = true;
        BH.packsCount++;
      }
      const vDef = getVipDef(PK.itemId);
      const newCur = addVipShards(vDef.id, 1);
      if(sfx.shardChime) sfx.shardChime(); else if(sfx.diamond) sfx.diamond();
      const pal = VIP_SHARD_PALETTE[vDef.id] || VIP_SHARD_PALETTE.sovereign7;
      burst(PK.x, PK.y, pal.c1, 24, 260);
      burst(PK.x, PK.y, pal.c2, 18, 220);
      pushPart({ type: 'shock', x: PK.x, y: PK.y, life: 0.52, max: 0.52, col: '#ffe44d', s: 94 }, true);
      pushPart({ type: 'shock', x: PK.x, y: PK.y, life: 0.38, max: 0.38, col: pal.c2, s: 64 }, true);
      pushSlimToast('💎', I18n.t('bhShardToast', { name: getVipName(vDef), cur: newCur, max: vDef.shards }), '', 'ach');
      syncBlackholeHud();
    } else if(!PK.got && PK.x < -52){
      PK.missed = true;
    }
  }
  BH.packs = BH.packs.filter(PK => !PK.got && !PK.missed);
}

/* ================= GPU-ACCELERATED GRAVITATIONAL LENSING & VORTEX ENGINE ================= */
let curShakeX = 0, curShakeY = 0;
const lensCvs = document.createElement('canvas');
const lensCtx = lensCvs.getContext('2d');
const vortexCvs = document.createElement('canvas');
const vortexCtx = vortexCvs.getContext('2d');
let vortexMeta = { w: 400, h: 640, shakeX: 0, shakeY: 0, ready: false };

function easeOutBack(u){
  const c1 = 1.70158, c3 = c1 + 1;
  const x = clamp(u, 0, 1) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

function captureLensPatch(cx, cy, outerR){
  const sDpr = Math.max(0.5, scale * dpr);
  const patchSz = Math.min(280, Math.max(96, Math.round(outerR * 2 * Math.min(sDpr, 1.35))));
  if(lensCvs.width !== patchSz || lensCvs.height !== patchSz){
    lensCvs.width = patchSz;
    lensCvs.height = patchSz;
  }
  const sx = (cx + curShakeX - outerR) * sDpr;
  const sy = (cy + curShakeY - outerR) * sDpr;
  const sw = outerR * 2 * sDpr;
  const sh = outerR * 2 * sDpr;
  lensCtx.clearRect(0, 0, patchSz, patchSz);
  const clX0 = Math.max(0, sx), clY0 = Math.max(0, sy);
  const clX1 = Math.min(cvs.width, sx + sw), clY1 = Math.min(cvs.height, sy + sh);
  const clW = clX1 - clX0, clH = clY1 - clY0;
  if(clW <= 1 || clH <= 1) return false;
  const dx = ((clX0 - sx) / sw) * patchSz;
  const dy = ((clY0 - sy) / sh) * patchSz;
  const dw = (clW / sw) * patchSz;
  const dh = (clH / sh) * patchSz;
  lensCtx.imageSmoothingEnabled = true;
  lensCtx.drawImage(cvs, clX0, clY0, clW, clH, dx, dy, dw, dh);
  return true;
}

function captureFullFrame(){
  if(!cvs.width || !cvs.height) return false;
  const sDpr = Math.max(0.5, scale * dpr);
  const capDpr = Math.min(sDpr, 1.25, 960 / Math.max(1, W));
  const vw = Math.max(64, Math.round(W * capDpr));
  const vh = Math.max(64, Math.round(H * capDpr));
  if(vortexCvs.width !== vw || vortexCvs.height !== vh){
    vortexCvs.width = vw;
    vortexCvs.height = vh;
  }
  vortexCtx.clearRect(0, 0, vw, vh);
  vortexCtx.imageSmoothingEnabled = true;
  vortexCtx.drawImage(cvs, 0, 0, cvs.width, cvs.height, 0, 0, vw, vh);
  vortexMeta = { w: W, h: H, shakeX: curShakeX, shakeY: curShakeY, ready: true };
  return true;
}

function drawAnnularLens(g, cx, cy, coreR, outerR, isWhiteHole, strength, ph){
  if(outerR <= 4 || strength <= 0.02) return;
  if(!captureLensPatch(cx, cy, outerR)) return;
  const rings = isCompactView ? 10 : 12;
  const minR = Math.max(2, coreR * (isWhiteHole ? 0.45 : 0.72));
  g.save();
  g.imageSmoothingEnabled = true;
  // Draw concentric clipped rings from outside -> inside (zero seam gaps, GPU accelerated!)
  for(let i = 0; i < rings; i++){
    const u = i / (rings - 1); // 0 at outer rim -> 1 near event horizon
    const rRing = outerR - (outerR - minR) * u;
    const curve = u * u;
    let sx, sy, rot;
    if(isWhiteHole){
      // White Hole: convex outward bulge & magnification + subtle reverse swirl
      const mag = 1 + curve * 0.56 * strength;
      sx = mag * (1 + u * 0.08 * strength);
      sy = mag * (1 - u * 0.04 * strength);
      rot = -(curve * 0.36 + Math.sin(ph * 1.5 - u * 3) * 0.025) * strength;
    } else {
      // Black Hole: inward gravitational pinch, tangential stretching & vortex twist
      const mag = Math.max(0.36, 1 - curve * 0.48 * strength);
      sx = mag * (1 + u * 0.16 * strength);
      sy = mag * (1 - u * 0.10 * strength);
      rot = (curve * 0.68 + Math.sin(ph * 1.6 + u * 3.4) * 0.03) * strength;
    }
    g.save();
    g.beginPath();
    g.arc(0, 0, rRing, 0, 6.283);
    g.clip();
    g.rotate(rot);
    g.scale(sx, sy);
    g.drawImage(lensCvs, -outerR, -outerR, outerR * 2, outerR * 2);
    g.restore();
  }

  // Subtle cinematic Chromatic Aberration (1.5px cyan & magenta dispersion right on the photon ring!)
  const abR = coreR * (isWhiteHole ? 1.08 : 1.14);
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 0.58 * strength;
  g.lineWidth = 2.0;
  g.strokeStyle = isWhiteHole ? '#48f5e2' : '#38f5ff';
  g.beginPath(); g.arc(-1.6, -1.0, abR, 0, 6.283); g.stroke();
  g.strokeStyle = isWhiteHole ? '#ffe44d' : '#ff4fd8';
  g.beginPath(); g.arc(1.6, 1.0, abR, 0, 6.283); g.stroke();
  g.restore();
  g.restore();
}

function drawShockwaveLensRing(g, cx, cy, waveR, bandW, bulge, alpha, tintA, tintB, useFullBuffer){
  if(waveR <= 3 || alpha <= 0.01) return;
  const rOut = waveR + bandW * 0.55;
  const rIn = Math.max(0, waveR - bandW * 0.55);
  const srcCvs = useFullBuffer ? vortexCvs : lensCvs;
  if(useFullBuffer){
    if(!vortexMeta.ready) return;
  } else {
    if(!captureLensPatch(cx, cy, rOut + 6)) return;
  }
  const subRings = 3;
  g.save();
  g.imageSmoothingEnabled = true;
  // Concentric refracting wave crest bending live scene behind the ring
  for(let i = 0; i < subRings; i++){
    const f = i / subRings;
    const ro = rOut - f * (rOut - rIn) * 0.72;
    const ri = Math.max(0, rIn + (subRings - 1 - i) * (rOut - rIn) * 0.14);
    if(ro <= ri + 1) continue;
    const sc = 1 + bulge * (0.55 + (1 - f) * 0.45) * alpha;
    g.save();
    g.beginPath();
    g.arc(0, 0, ro, 0, 6.283, false);
    if(ri > 0.5) g.arc(0, 0, ri, 0, 6.283, true);
    g.clip('evenodd');
    g.scale(sc, sc);
    if(useFullBuffer){
      g.drawImage(srcCvs, -cx - vortexMeta.shakeX, -cy - vortexMeta.shakeY, W, H);
    } else {
      const capR = rOut + 6;
      g.drawImage(srcCvs, -capR, -capR, capR * 2, capR * 2);
    }
    g.restore();
  }
  // Luminous refractive rim + subtle chromatic split along the shockwave crest
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = alpha * 0.72;
  g.strokeStyle = tintA || '#48f5e2'; g.lineWidth = Math.max(1.5, bandW * 0.16);
  g.beginPath(); g.arc(-1.8, -1.0, waveR + 1.5, 0, 6.283); g.stroke();
  g.strokeStyle = tintB || '#ff52d9'; g.lineWidth = Math.max(1.4, bandW * 0.14);
  g.beginPath(); g.arc(1.8, 1.0, Math.max(1, waveR - 1.5), 0, 6.283); g.stroke();
  g.globalAlpha = alpha * 0.92;
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.8, bandW * 0.22);
  g.beginPath(); g.arc(0, 0, waveR, 0, 6.283); g.stroke();
  g.restore();
}

function drawFullScreenVortex(g, cx, cy, k){
  if(!vortexMeta.ready) return;
  const rings = 14;
  const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.12;
  const ke = k * k;
  g.save();
  g.translate(cx, cy);
  g.imageSmoothingEnabled = true;

  // 14 concentric annular rings swirling & collapsing the ENTIRE stadium into the Black Hole!
  for(let i = 0; i < rings; i++){
    const u = i / (rings - 1); // 0 = outermost corner -> 1 = event horizon
    const rRing = maxR * (1 - u * 0.96);
    const twist = ke * (0.95 + u * u * 5.6);
    const shrink = Math.max(0.06, 1 - ke * (0.32 + u * 0.64));
    const stretchX = shrink * (1 + u * ke * 0.22);
    const stretchY = shrink * (1 - u * ke * 0.14);
    g.save();
    g.beginPath();
    g.arc(0, 0, Math.max(2, rRing), 0, 6.283);
    g.clip();
    g.globalAlpha = Math.max(0.08, 1 - ke * (0.18 + u * 0.65));
    g.rotate(twist);
    g.scale(stretchX, stretchY);
    g.drawImage(vortexCvs, -cx - vortexMeta.shakeX, -cy - vortexMeta.shakeY, W, H);
    g.restore();
  }

  // Progressive RGB Chromatic Aberration splitting edges as spacetime tears
  if(k > 0.15){
    const ab = Math.min(1, (k - 0.15) / 0.85);
    const shift = ab * 7.5;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = ab * 0.28;
    g.rotate(ke * 2.2);
    g.scale(Math.max(0.25, 1 - ke * 0.55), Math.max(0.25, 1 - ke * 0.55));
    g.drawImage(vortexCvs, -cx - vortexMeta.shakeX - shift, -cy - vortexMeta.shakeY - shift * 0.5, W, H);
    g.drawImage(vortexCvs, -cx - vortexMeta.shakeX + shift, -cy - vortexMeta.shakeY + shift * 0.5, W, H);
    g.restore();
  }

  // Closing cosmic dark vignette squeezing inward toward the Black Hole center
  const vigInner = Math.max(12, maxR * (0.72 - ke * 0.66));
  const vigG = g.createRadialGradient(0, 0, vigInner * 0.35, 0, 0, maxR * 0.98);
  vigG.addColorStop(0, 'rgba(0,0,0,0)');
  vigG.addColorStop(0.55, `rgba(14,4,34,${(0.25 + ke * 0.52).toFixed(3)})`);
  vigG.addColorStop(1, `rgba(3,1,10,${(0.45 + ke * 0.55).toFixed(3)})`);
  g.fillStyle = vigG;
  g.fillRect(-cx - 20, -cy - 20, W + 40, H + 40);
  g.restore();
}

function drawBlackHolePortal(g, bh, showPlayerPull){
  const ph = bh.ph || t * 5.8;
  const baseR = bh.r || 31;
  const spT = bh.spawnT !== undefined ? bh.spawnT : 1.0;

  // ================= 3-STAGE SPACETIME RIFT SPAWNING ANIMATION (0.00s .. 0.55s) =================
  if(spT < 0.55){
    g.save();
    g.translate(bh.x, bh.y);
    if(spT < 0.20){
      // Stage 1 (0 - 0.20s): Blinding pinpoint singularity flash snapping surrounding light streaks inward
      const u = spT / 0.20;
      const starR = 8 + Math.sin(u * Math.PI) * 26;
      const flG = g.createRadialGradient(0, 0, 1, 0, 0, starR * 1.8);
      flG.addColorStop(0, 'rgba(255,255,255,1)');
      flG.addColorStop(0.35, 'rgba(220,145,255,.88)');
      flG.addColorStop(0.7, 'rgba(56,245,255,.35)');
      flG.addColorStop(1, 'rgba(120,20,220,0)');
      g.fillStyle = flG; g.beginPath(); g.arc(0, 0, starR * 1.8, 0, 6.283); g.fill();
      for(let i = 0; i < 8; i++){
        const a = i * 0.785 + ph * 0.5;
        const d1 = baseR * (2.6 * (1 - u) + 0.15);
        const d2 = d1 + 18 * (1 - u * 0.6);
        g.strokeStyle = i % 2 === 0 ? '#ffffff' : '#5ef2ff';
        g.lineWidth = 2.0 * (1 - u * 0.3);
        g.beginPath(); g.moveTo(Math.cos(a) * d2, Math.sin(a) * d2); g.lineTo(Math.cos(a) * d1, Math.sin(a) * d1); g.stroke();
      }
      drawStar4(g, 0, 0, starR * 0.9, '#ffffff');
      g.restore();
      return;
    }
    if(spT < 0.40){
      // Stage 2 (0.20 - 0.40s): Real refractive Lensing Ripple Ring expands fast then recoils slightly!
      const u = (spT - 0.20) / 0.20;
      const waveCurve = u < 0.72 ? (u / 0.72) : (1 - ((u - 0.72) / 0.28) * 0.24);
      const waveR = Math.max(8, baseR * 2.95 * waveCurve);
      drawShockwaveLensRing(g, bh.x, bh.y, waveR, baseR * 0.95, 0.24, 1 - u * 0.28, '#38f5ff', '#ff4fd8', false);
      // Growing pinpoint core ready to bloom
      const pinR = baseR * (0.14 + u * 0.26);
      g.fillStyle = '#000000'; g.beginPath(); g.arc(0, 0, pinR, 0, 6.283); g.fill();
      g.strokeStyle = '#fff5cc'; g.lineWidth = 2.4; g.stroke();
      g.restore();
      return;
    }
    // Stage 3 (0.40 - 0.55s): Smooth easeOutBack core expansion activating real-time Gravitational Lensing!
    const u3 = (spT - 0.40) / 0.15;
    const popSc = Math.max(0.15, easeOutBack(u3));
    const r3 = baseR * popSc;
    drawAnnularLens(g, bh.x, bh.y, r3, r3 * 2.42, false, Math.min(1, u3 * 1.15), ph);
    // Crisp photon ring & absolute-black core blooming open
    g.fillStyle = '#000000'; g.beginPath(); g.arc(0, 0, r3 * 0.72, 0, 6.283); g.fill();
    g.strokeStyle = '#fff6c8'; g.lineWidth = 2.6; g.beginPath(); g.arc(0, 0, r3 * 0.84, 0, 6.283); g.stroke();
    g.strokeStyle = 'rgba(214,104,255,.85)'; g.lineWidth = 4.2; g.beginPath(); g.arc(0, 0, r3 * 0.96, 0, 6.283); g.stroke();
    g.restore();
    return;
  }

  const r = baseR;

  // Glowing curved gravitational pull streams connecting from the player into the Black Hole center!
  if(showPlayerPull !== false && state === 'play'){
    const dx = bh.x - P.x, dy = bh.y - P.y, dist = Math.hypot(dx, dy);
    const pullZone = bh.pullR * 1.32;
    if(dist < pullZone && dist > r * 0.5){
      const prox = Math.min(1, 1 - dist / pullZone);
      const nx = -dy / dist, ny = dx / dist;
      g.save();
      for(let i = 0; i < 6; i++){
        const spread = (i - 2.5) * 14;
        const sx = P.x + nx * spread + Math.sin(ph * 2.6 + i) * 5;
        const sy = P.y + ny * spread + Math.cos(ph * 2.6 + i) * 5;
        const cx = (sx + bh.x) * 0.5 + nx * (spread * 0.55 + Math.sin(ph * 3.8 + i) * 18);
        const cy = (sy + bh.y) * 0.5 + ny * (spread * 0.55 + Math.cos(ph * 3.8 + i) * 18);
        const lg = g.createLinearGradient(sx, sy, bh.x, bh.y);
        lg.addColorStop(0, `rgba(56,245,255,${0.18 + prox * 0.45})`);
        lg.addColorStop(0.5, i % 2 === 0 ? `rgba(199,75,255,${0.32 + prox * 0.58})` : `rgba(56,245,255,${0.28 + prox * 0.55})`);
        lg.addColorStop(1, `rgba(255,79,216,${0.48 + prox * 0.52})`);
        g.strokeStyle = lg;
        g.lineWidth = 1.6 + prox * 2.6;
        g.setLineDash([16, 10]);
        g.lineDashOffset = -ph * 32 - i * 11;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(cx, cy, bh.x, bh.y);
        g.stroke();
      }
      g.setLineDash([]);
      g.restore();
    }
  }

  g.save();
  g.translate(bh.x, bh.y);

  // 1) REAL-TIME GRAVITATIONAL LENSING (10–12 concentric clipped rings warping the live stadium/space scene!)
  drawAnnularLens(g, bh.x, bh.y, r, r * 2.45, false, 1.0, ph);

  // 2) Subtle deep-violet gravitational rim shadow & Gargantua lensing arches (upper & lower bent light)
  const diskTilt = -0.30 + Math.sin(ph * 0.55) * 0.06;
  const diskW = r * 2.08, diskH = r * 0.48;
  const einR = r * 1.12;

  g.save();
  g.rotate(diskTilt);
  // Rear upper & lower Gargantua bent Einstein arches (warped light from behind the black hole!)
  const archG = g.createLinearGradient(-einR, -einR, einR, 0);
  archG.addColorStop(0, 'rgba(56,245,255,.22)');
  archG.addColorStop(0.5, 'rgba(255,242,175,.95)');
  archG.addColorStop(1, 'rgba(255,82,217,.26)');
  g.strokeStyle = archG; g.lineWidth = 4.4;
  g.beginPath(); g.arc(0, 0, einR, Math.PI * 1.06, Math.PI * 1.94); g.stroke();
  g.strokeStyle = 'rgba(196,105,255,.78)'; g.lineWidth = 2.6;
  g.beginPath(); g.arc(0, 0, einR * 1.04, Math.PI * 0.10, Math.PI * 0.90); g.stroke();

  // Rear half of tilted blazing accretion disk
  g.strokeStyle = 'rgba(255,79,216,.76)'; g.lineWidth = 5.4;
  g.beginPath(); g.ellipse(0, 0, diskW, diskH, 0, Math.PI, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(82,240,255,.86)'; g.lineWidth = 2.6;
  g.beginPath(); g.ellipse(0, 0, diskW * 0.86, diskH * 0.78, 0, Math.PI, Math.PI * 2); g.stroke();
  g.restore();

  // 3) Curved starlight & plasma streaks sucked inward along spiral orbits
  if(bh.infall){
    for(const d of bh.infall){
      const px = Math.cos(d.ang) * d.r;
      const py = Math.sin(d.ang) * d.r * 0.86;
      const tailAng = d.ang - 0.36;
      const tailR = d.r + 8.5;
      const tx = Math.cos(tailAng) * tailR;
      const ty = Math.sin(tailAng) * tailR * 0.86;
      const al = Math.min(1, Math.max(0.16, (d.r - 4) / (r * 2.3)));
      g.strokeStyle = d.col;
      g.globalAlpha = al * 0.9;
      g.lineWidth = d.s * 0.9;
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(px, py); g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(px, py, d.s * 0.48, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
  }

  // 4) Absolute Black Event Horizon Core (#000) + Razor-Sharp White-Gold-Violet Photon Ring
  const coreG = g.createRadialGradient(0, 0, r * 0.58, 0, 0, r * 1.06);
  coreG.addColorStop(0, '#000000');
  coreG.addColorStop(0.72, '#000000');
  coreG.addColorStop(0.86, '#a845ff');
  coreG.addColorStop(0.95, '#ffe47a');
  coreG.addColorStop(1, '#ffffff');
  g.fillStyle = coreG;
  g.beginPath(); g.arc(0, 0, r * 1.04, 0, 6.283); g.fill();
  g.fillStyle = '#000000';
  g.beginPath(); g.arc(0, 0, r * 0.76, 0, 6.283); g.fill();

  // Thin blazing inner photon halo
  g.strokeStyle = 'rgba(255,252,225,.96)'; g.lineWidth = 1.6;
  g.beginPath(); g.arc(0, 0, r * 0.80, 0, 6.283); g.stroke();

  // 5) Foreground Accretion Disk crossing cleanly in front of lower event horizon for 3D Gargantua depth
  g.save();
  g.rotate(diskTilt);
  g.strokeStyle = 'rgba(255,240,150,.96)'; g.lineWidth = 4.4;
  g.beginPath(); g.ellipse(0, 0, diskW * 0.94, diskH * 0.86, 0, 0.05, Math.PI - 0.05); g.stroke();
  g.strokeStyle = 'rgba(255,104,230,.86)'; g.lineWidth = 2.4;
  g.beginPath(); g.ellipse(0, 0, diskW * 1.08, diskH * 1.02, 0, 0.12, Math.PI - 0.12); g.stroke();
  g.restore();

  g.restore();
}

function drawWhiteHolePortal(g, wh, isOpening){
  const ph = wh.ph || t * 7.2;
  let r, alpha, lensStrength = 1;
  if(isOpening){
    // Cosmic Dimension Exit: 0.15s tight compression -> explosive white hole burst!
    const compDur = 0.15;
    if(wh.t < compDur){
      const u = wh.t / compDur;
      r = Math.max(6, wh.r * (0.95 - u * 0.62));
      alpha = 0.78 + u * 0.22;
      lensStrength = 0.65 + u * 0.5;
    } else {
      const u = Math.min(1, (wh.t - compDur) / Math.max(0.05, wh.dur - compDur));
      r = Math.max(10, wh.r * (0.33 + Math.pow(u, 0.55) * 1.45));
      alpha = 1;
      lensStrength = 1.15;
    }
  } else {
    // Stadium Spit-Out: clean counter-rotating collapse over 0.40s after launching player!
    const colDur = wh.collapseDur || 0.40;
    const ck = Math.min(1, wh.t / colDur);
    const shrink = Math.max(0, 1 - ck * ck);
    r = Math.max(0, wh.r * (0.92 + Math.sin(Math.min(1, ck * 3) * Math.PI * 0.5) * 0.22) * shrink);
    alpha = Math.max(0, 1 - ck * 1.05);
    lensStrength = shrink;
  }

  g.save();
  g.translate(wh.x, wh.y);

  // 1) Full-screen expanding Refractive Shockwave Ring (2D Canvas fallback only when WebGL is unavailable)
  if(!isOpening && !WebGLWarp.isAvailable()){
    const shDur = wh.shockDur || 0.65;
    if(wh.t < shDur){
      const sk = wh.t / shDur;
      const easeSk = 1 - Math.pow(1 - sk, 2.2);
      const maxCorner = Math.hypot(Math.max(wh.x, W - wh.x), Math.max(wh.y, H - wh.y)) * 1.08;
      const waveR = 16 + easeSk * maxCorner;
      const bandW = (isCompactView ? 54 : 74) * (1 - sk * 0.45);
      drawShockwaveLensRing(g, wh.x, wh.y, waveR, bandW, 0.18, Math.max(0, 1 - sk * sk), '#48f5e2', '#ffe44d', true);
    }
  }

  if(r <= 2 || alpha <= 0.01){ g.restore(); return; }

  // 2) REAL-TIME CONVEX GRAVITATIONAL LENSING pushing & magnifying live scene outward around White Hole!
  drawAnnularLens(g, wh.x, wh.y, r, r * 2.4, true, lensStrength, ph);

  g.globalAlpha = alpha;

  // 3) Soft luminous turquoise-gold corona + gentle radiant rays
  const wg = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 2.45);
  wg.addColorStop(0, 'rgba(255,255,255,1)');
  wg.addColorStop(0.34, 'rgba(180,255,248,.92)');
  wg.addColorStop(0.64, 'rgba(255,228,96,.48)');
  wg.addColorStop(1, 'rgba(72,245,226,0)');
  g.fillStyle = wg;
  g.beginPath(); g.arc(0, 0, r * 2.45, 0, 6.283); g.fill();

  const rayCount = 12;
  for(let i = 0; i < rayCount; i++){
    const a = -ph * 0.9 + (i / rayCount) * 6.283;
    const len = r * (1.7 + (i % 2 ? 0.72 : 0.34) + Math.sin(ph * 3.2 + i) * 0.2);
    const rg = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    rg.addColorStop(0, 'rgba(255,255,255,.95)');
    rg.addColorStop(0.55, i % 2 === 0 ? 'rgba(72,245,226,.65)' : 'rgba(255,228,92,.62)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = rg;
    g.lineWidth = i % 2 === 0 ? 3.8 : 2.2;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len, Math.sin(a) * len); g.stroke();
  }

  // 4) Outward-shooting light streaks
  if(wh.outflow){
    for(const o of wh.outflow){
      const px = Math.cos(o.ang) * o.r;
      const py = Math.sin(o.ang) * o.r;
      const tx = Math.cos(o.ang) * Math.max(0, o.r - o.len);
      const ty = Math.sin(o.ang) * Math.max(0, o.r - o.len);
      g.strokeStyle = o.col; g.lineWidth = o.s;
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(px, py); g.stroke();
    }
  }

  // 5) Blinding pure-white core with crisp turquoise-gold rim (ZERO wireframe, ZERO text!)
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(0, 0, r * 0.72, 0, 6.283); g.fill();
  g.strokeStyle = '#62fff2'; g.lineWidth = 2.6;
  g.beginPath(); g.arc(0, 0, r * 0.84, 0, 6.283); g.stroke();
  g.strokeStyle = 'rgba(255,232,115,.9)'; g.lineWidth = 1.6;
  g.beginPath(); g.arc(0, 0, r * 0.96, 0, 6.283); g.stroke();

  g.restore();
}

function drawAlienUFO(g, x, y, phase, sc){
  const s = sc || 1;
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.rotate(Math.sin(phase * 1.4) * 0.08);
  const ug = g.createRadialGradient(0, 10, 4, 0, 14, 38);
  ug.addColorStop(0, 'rgba(72,245,226,.55)');
  ug.addColorStop(0.5, 'rgba(199,75,255,.26)');
  ug.addColorStop(1, 'rgba(72,245,226,0)');
  g.fillStyle = ug; g.beginPath(); g.arc(0, 12, 38, 0, 6.283); g.fill();

  const domeG = g.createRadialGradient(-5, -12, 2, 0, -8, 18);
  domeG.addColorStop(0, '#e8ffff'); domeG.addColorStop(0.55, '#48f5e2'); domeG.addColorStop(1, '#125c78');
  g.fillStyle = domeG;
  g.beginPath(); g.ellipse(0, -7, 16, 12, 0, Math.PI, 0); g.closePath(); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 1.4; g.stroke();

  const hullG = g.createLinearGradient(0, -6, 0, 11);
  hullG.addColorStop(0, '#9db2d4'); hullG.addColorStop(0.5, '#3b4a6e'); hullG.addColorStop(1, '#182138');
  g.fillStyle = hullG;
  g.beginPath(); g.ellipse(0, 2, 32, 10.5, 0, 0, 6.283); g.fill();
  g.strokeStyle = '#e0f7ff'; g.lineWidth = 1.8; g.stroke();

  const cols = ['#ff4d6d', '#ffe44d', '#48f5e2', '#d878ff'];
  for(let i = 0; i < 4; i++){
    const bx = -20 + i * 13.3;
    g.fillStyle = cols[(i + Math.floor(phase * 4)) % cols.length];
    g.beginPath(); g.arc(bx, 2.5, 2.6, 0, 6.283); g.fill();
  }
  g.fillStyle = '#ff4d6d';
  g.beginPath(); g.arc(-30, 2, 4.2, 0, 6.283); g.fill();
  g.fillStyle = '#fff5f7';
  g.beginPath(); g.arc(-31, 2, 1.8, 0, 6.283); g.fill();
  g.restore();
}

function drawBossUFO(g, B){
  g.save();
  const ox = B.state === 'overload' ? (Math.random() - 0.5) * 10 : 0;
  const oy = B.state === 'overload' ? (Math.random() - 0.5) * 10 : 0;
  g.translate(B.x + ox, B.y + oy);
  g.rotate(Math.sin(B.ph * 1.1) * 0.05);

  // Massive cosmic thruster aura
  const bg = g.createRadialGradient(0, 8, 12, 0, 8, 78);
  bg.addColorStop(0, B.state === 'overload' ? 'rgba(255,228,77,.85)' : 'rgba(216,75,255,.55)');
  bg.addColorStop(0.55, 'rgba(72,245,226,.22)');
  bg.addColorStop(1, 'rgba(72,245,226,0)');
  g.fillStyle = bg; g.beginPath(); g.arc(0, 8, 78, 0, 6.283); g.fill();

  // Twin armored wing pods
  g.fillStyle = '#2d1c54'; g.strokeStyle = '#d878ff'; g.lineWidth = 2;
  g.beginPath(); g.ellipse(6, -24, 34, 9, -0.18, 0, 6.283); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(6, 26, 34, 9, 0.18, 0, 6.283); g.fill(); g.stroke();

  // Armored mothership hull
  const hullG = g.createLinearGradient(0, -18, 0, 20);
  hullG.addColorStop(0, '#c2d4f2'); hullG.addColorStop(0.45, '#4c3880'); hullG.addColorStop(1, '#1a1036');
  g.fillStyle = hullG;
  g.beginPath(); g.ellipse(0, 2, 54, 19, 0, 0, 6.283); g.fill();
  g.strokeStyle = B.state === 'overload' ? '#ffe44d' : '#9cf8ff'; g.lineWidth = 2.4; g.stroke();

  // Glowing crystal command dome
  const dG = g.createRadialGradient(-6, -18, 3, 0, -12, 26);
  dG.addColorStop(0, '#ffffff'); dG.addColorStop(0.45, '#d878ff'); dG.addColorStop(1, '#441278');
  g.fillStyle = dG;
  g.beginPath(); g.ellipse(0, -10, 24, 17, 0, Math.PI, 0); g.closePath(); g.fill();
  g.strokeStyle = '#fff8c9'; g.lineWidth = 1.8; g.stroke();

  // Pulsing rim lights
  const rCols = ['#ffe44d', '#ff4d6d', '#48f5e2', '#d878ff'];
  for(let i = 0; i < 6; i++){
    g.fillStyle = rCols[(i + Math.floor(B.ph * 5)) % rCols.length];
    g.beginPath(); g.arc(-34 + i * 13.6, 3, 3.6, 0, 6.283); g.fill();
  }

  // Front plasma cannon emitter + charge telegraph glow!
  const charging = B.state === 'charge';
  if(charging){
    const cg = g.createRadialGradient(-48, 4, 2, -48, 4, 28);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.45, 'rgba(255,79,168,.88)'); cg.addColorStop(1, 'rgba(255,79,168,0)');
    g.fillStyle = cg; g.beginPath(); g.arc(-48, 4, 28, 0, 6.283); g.fill();
  }
  g.fillStyle = charging ? '#ffffff' : '#ff3b6b';
  g.beginPath(); g.arc(-48, 4, charging ? 8.5 : 6.5, 0, 6.283); g.fill();
  g.strokeStyle = '#ffe44d'; g.lineWidth = 2; g.stroke();

  g.restore();
}

function drawBhSatellite(g, S){
  g.save();
  g.translate(S.x, S.y);
  // Subtle plasma hazard aura
  const sg = g.createRadialGradient(0, 0, 4, 0, 0, S.r * 2.05);
  sg.addColorStop(0, 'rgba(0,245,255,.55)');
  sg.addColorStop(0.55, 'rgba(199,75,255,.32)');
  sg.addColorStop(1, 'rgba(120,20,220,0)');
  g.fillStyle = sg; g.beginPath(); g.arc(0, 0, S.r * 2.05, 0, 6.283); g.fill();

  g.rotate(S.spin);
  // Twin glowing energy solar wings
  g.fillStyle = '#0e4a80'; g.strokeStyle = '#6cf4ff'; g.lineWidth = 1.6;
  rr(g, -S.r - 8, -4.5, 11, 9, 2); g.fill(); g.stroke();
  rr(g, S.r - 3, -4.5, 11, 9, 2); g.fill(); g.stroke();
  // Energy orbit ring
  g.strokeStyle = 'rgba(255,79,216,.78)'; g.lineWidth = 1.6;
  g.beginPath(); g.ellipse(0, 0, S.r + 3, S.r * 0.55, 0.4, 0, 6.283); g.stroke();
  // Metallic core sphere
  const cG = g.createRadialGradient(-3, -3, 1.5, 0, 0, S.r * 0.72);
  cG.addColorStop(0, '#ffffff'); cG.addColorStop(0.5, '#7deeff'); cG.addColorStop(1, '#261452');
  g.fillStyle = cG; g.beginPath(); g.arc(0, 0, S.r * 0.68, 0, 6.283); g.fill();
  g.strokeStyle = '#ffe44d'; g.lineWidth = 1.6; g.stroke();
  g.restore();
}

function drawPuzzlePiecePath(g, s){
  // Classic balanced Jigsaw Puzzle Piece centered at (0, 0) with half-size s
  // Outward smooth rounded knobs on Top & Right; inward smooth sockets on Bottom & Left
  const k = s * 0.34, n = s * 0.22, h = s * 0.42;
  g.beginPath();
  g.moveTo(-s, -s);
  // Top edge with outward rounded knob
  g.lineTo(-n, -s);
  g.bezierCurveTo(-n, -s - h * 0.55, -k - n * 0.4, -s - h, 0, -s - h);
  g.bezierCurveTo(k + n * 0.4, -s - h, n, -s - h * 0.55, n, -s);
  g.lineTo(s, -s);
  // Right edge with outward rounded knob
  g.lineTo(s, -n);
  g.bezierCurveTo(s + h * 0.55, -n, s + h, -k - n * 0.4, s + h, 0);
  g.bezierCurveTo(s + h, k + n * 0.4, s + h * 0.55, n, s, n);
  g.lineTo(s, s);
  // Bottom edge with inward socket
  g.lineTo(n, s);
  g.bezierCurveTo(n, s - h * 0.55, k + n * 0.35, s - h * 0.92, 0, s - h * 0.92);
  g.bezierCurveTo(-k - n * 0.35, s - h * 0.92, -n, s - h * 0.55, -n, s);
  g.lineTo(-s, s);
  // Left edge with inward socket
  g.lineTo(-s, n);
  g.bezierCurveTo(-s + h * 0.55, n, -s + h * 0.92, k + n * 0.35, -s + h * 0.92, 0);
  g.bezierCurveTo(-s + h * 0.92, -k - n * 0.35, -s + h * 0.55, -n, -s, -n);
  g.closePath();
}

/* ================= UNIFIED VIP PUZZLE SHARD RENDERER (CANVAS & CACHED UI ICON) ================= */
let vipPuzzleUrlCache = {};
function drawVipPuzzleShard(g, itemId, cx, cy, size, phase){
  const v = getVipDef(itemId) || VIP_ITEMS[0];
  const pal = VIP_SHARD_PALETTE[v.id] || VIP_SHARD_PALETTE.sovereign7;
  const ph = phase != null ? phase : 0.45;
  // Piece spans from -s to +(s + 0.42*s) horizontally & -(s + 0.42*s) to +s vertically -> total = 2.42*s
  const s = size / 2.58;

  g.save();
  g.translate(cx - s * 0.21, cy + s * 0.21);

  // 1) Tactile 3D extruded bevel base directly beneath puzzle piece
  g.save();
  g.translate(0, Math.max(1.5, s * 0.11));
  drawPuzzlePiecePath(g, s);
  g.fillStyle = '#4a2604';
  g.fill();
  g.restore();

  // 2) Clip interior of Jigsaw Puzzle Piece: deep midnight-violet luxury backdrop so actual item pops crisply!
  g.save();
  drawPuzzlePiecePath(g, s);
  g.clip();

  const bgG = g.createRadialGradient(0, -s * 0.08, s * 0.08, 0, 0, s * 1.45);
  bgG.addColorStop(0, '#2e1663');
  bgG.addColorStop(0.55, '#150c36');
  bgG.addColorStop(1, '#08061a');
  g.fillStyle = bgG;
  g.fillRect(-s * 1.5, -s * 1.5, s * 3.0, s * 3.0);

  // Subtle soft item-tinted spotlight right behind the centerpiece (~24% opacity, never overpowering)
  const spotG = g.createRadialGradient(0, 0, s * 0.05, 0, 0, s * 0.95);
  spotG.addColorStop(0, 'rgba(255,240,175,.28)');
  spotG.addColorStop(0.55, 'rgba(182,102,255,.16)');
  spotG.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = spotG;
  g.beginPath(); g.arc(0, 0, s * 0.95, 0, 6.283); g.fill();

  // 3) ACTUAL VIP ITEM ART (~75% of the puzzle piece interior — unmistakably recognizable at a glance!)
  const itemBox = s * 1.62;
  if(v.kind === 'skin'){
    const sprs = getShopSprites(v.id);
    if(v.id === 'celestial_emperor') drawCelestialWings(g, 0, -s * 0.05, s / 42, ph);
    if(v.id === 'sovereign7') drawFloatingCrown(g, 0, -s * 0.86, s / 40, ph);
    const sw = itemBox * 0.94, sh = sw * (CH / CW);
    g.imageSmoothingEnabled = false;
    g.drawImage(sprs.idle, -sw * 0.5, -sh * 0.52, sw, sh);
  } else if(v.kind === 'ball'){
    g.save();
    g.rotate(ph * 0.9);
    ballPix(g, s * 0.62, v.id);
    g.restore();
  } else {
    drawLuxuryTrophy(g, v.id, 0, s * 0.06, s / 27, ph);
  }

  // 4) Crisp diagonal glass sheen sweeping across top-left corner inside the mask
  const glossG = g.createLinearGradient(-s * 1.2, -s * 1.3, s * 0.35, s * 0.25);
  glossG.addColorStop(0, 'rgba(255,255,255,.36)');
  glossG.addColorStop(0.45, 'rgba(255,255,255,.12)');
  glossG.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glossG;
  g.beginPath();
  g.moveTo(-s * 1.3, -s * 1.45);
  g.lineTo(s * 0.65, -s * 1.45);
  g.lineTo(-s * 1.3, s * 0.5);
  g.closePath();
  g.fill();
  g.restore();

  // 5) Thick metallic Gold / Purple-Gold outer frame + crisp specular rim highlight
  const rimG = g.createLinearGradient(-s * 1.1, -s * 1.2, s * 1.2, s * 1.1);
  rimG.addColorStop(0, '#fff9cc');
  rimG.addColorStop(0.32, '#ffd426');
  rimG.addColorStop(0.68, pal.c1 === '#ffe966' ? '#ff9d00' : '#d878ff');
  rimG.addColorStop(1, '#ffe44d');
  drawPuzzlePiecePath(g, s);
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2.0, s * 0.14);
  g.strokeStyle = rimG;
  g.stroke();

  g.lineWidth = Math.max(0.8, s * 0.045);
  g.strokeStyle = 'rgba(255,255,255,.88)';
  g.stroke();

  g.restore();
}

function getVipPuzzleDataUrl(itemId){
  const v = getVipDef(itemId) || VIP_ITEMS[0];
  if(vipPuzzleUrlCache[v.id]) return vipPuzzleUrlCache[v.id];
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g2 = c.getContext('2d');
  drawVipPuzzleShard(g2, v.id, 64, 64, 114, 0.45);
  const url = c.toDataURL('image/png');
  vipPuzzleUrlCache[v.id] = url;
  return url;
}

function drawMythicShardOrb(g, PK){
  const vDef = getVipDef(PK.itemId);
  const pulse = 0.96 + Math.sin(PK.ph * 2.2) * 0.04;
  const bobY = Math.sin(PK.ph * 2.1) * 4.5;
  const pzSize = 68 * pulse; // Crisp 64–72px luxury Puzzle Shard with live item inside!
  g.save();
  g.translate(PK.x, PK.y + bobY);

  // 1) Clean Soft Multi-Stop Purple-Gold Radial Glow (ZERO dashed rings or overlapping ellipses!)
  const hG = g.createRadialGradient(0, 0, 8, 0, 0, 52 * pulse);
  hG.addColorStop(0, 'rgba(255,232,120,.58)');
  hG.addColorStop(0.45, 'rgba(186,78,255,.34)');
  hG.addColorStop(0.78, 'rgba(110,30,210,.12)');
  hG.addColorStop(1, 'rgba(60,10,140,0)');
  g.fillStyle = hG;
  g.beginPath(); g.arc(0, 0, 52 * pulse, 0, 6.283); g.fill();

  // 2) Unified Luxury VIP Jigsaw Puzzle Shard showing the exact item inside!
  drawVipPuzzleShard(g, PK.itemId, 0, 0, pzSize, PK.ph);

  // 3) Subtle sparkling 4-point rarity stars twinkling softly around the puzzle shard
  const starPts = [
    [-34, -22, 0.0, '#fff7cc', 5.2],
    [35, -16, 1.6, '#ffe44d', 4.6],
    [30, 24, 3.1, '#e0aaff', 4.4],
    [-31, 20, 4.7, '#ffffff', 3.8]
  ];
  for(const [sx, sy, off, col, sr] of starPts){
    const tw = Math.max(0, Math.sin(PK.ph * 2.8 + off));
    if(tw > 0.15){
      g.save();
      g.globalAlpha = 0.35 + tw * 0.65;
      drawStar4(g, sx, sy, sr * (0.55 + tw * 0.55), col);
      g.restore();
    }
  }

  // 4) Clean Compact Translucent Dark Pill Label underneath (never blends into satellites or nebula!)
  const lbl = getVipName(vDef);
  g.font = '800 10.5px ' + FONT_U;
  const tw = Math.min(138, g.measureText(lbl).width + 16);
  const ly = 44;
  g.fillStyle = 'rgba(10,8,28,.82)';
  rr(g, -tw * 0.5, ly - 9.5, tw, 19, 9.5); g.fill();
  g.strokeStyle = 'rgba(255,224,102,.62)'; g.lineWidth = 1.2; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff5c4';
  g.fillText(lbl, 0, ly + 0.5);
  g.textBaseline = 'alphabetic';

  g.restore();
}

function drawBlackholeDimension(g){
  if(!BH) return;
  g.save();
  curShakeX = shakeT > 0 ? (Math.random() - 0.5) * shakeMag : 0;
  curShakeY = shakeT > 0 ? (Math.random() - 0.5) * shakeMag : 0;
  if(curShakeX || curShakeY) g.translate(curShakeX, curShakeY);

  // Smooth cosmic depth zoom-in (0.78 -> 1.0) right after the purple-white singularity flash!
  if(BH.phase === 'play' && BH.introZoomT > 0){
    const zk = 1 - Math.min(1, BH.introZoomT / 0.36);
    const zEase = 1 - Math.pow(1 - zk, 3);
    const zSc = 0.78 + 0.22 * zEase;
    g.translate(W * 0.5, H * 0.5);
    g.scale(zSc, zSc);
    g.translate(-W * 0.5, -H * 0.5);
  }

  // Deep cosmic space backdrop
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#050212');
  bg.addColorStop(0.5, '#13072e');
  bg.addColorStop(1, '#060518');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);

  // Swirling cosmic nebula clouds
  for(const n of BH.nebulas){
    const ng = g.createRadialGradient(n.x, n.y, 12, n.x, n.y, n.r);
    ng.addColorStop(0, n.col); ng.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = ng; g.beginPath(); g.arc(n.x, n.y, n.r, 0, 6.283); g.fill();
  }

  // ENTER PHASE (0..0.85s): WebGL True Spacetime Collapse (non-linear radial pinch + differential swirl!)
  const useGlEnter = BH.phase === 'enter' && WebGLWarp.isAvailable();
  const inWarp = BH.phase === 'enter' && BH.t >= 0.75;
  if(BH.phase === 'enter'){
    if(useGlEnter){
      // Draw pristine captured stadium frame + spaghettified spiraling player onto #game;
      // WebGLWarp shader then warps the entire frame into the burning Black Hole!
      if(vortexMeta.ready){
        g.drawImage(vortexCvs, -vortexMeta.shakeX, -vortexMeta.shakeY, W, H);
      } else if(scene){
        drawScene(g, scene, false);
      }
      if(!inWarp){
        const k = Math.min(1, BH.t / 0.75);
        const sc = Math.max(0.04, 1 - Math.pow(k, 1.35) * 0.96);
        const stretch = 1 + Math.sin(k * Math.PI) * 2.55;
        const pullAng = Math.atan2(BH.portalY - P.y, BH.portalX - P.x);
        g.save();
        g.translate(P.x, P.y);
        g.rotate(pullAng);
        g.scale(sc * stretch, sc / Math.sqrt(stretch));
        g.rotate(BH.t * 24);
        g.translate(-P.x, -P.y);
        drawPlayer();
        g.restore();
      }
      g.restore();
      const hx = (BH.portalX + curShakeX) / Math.max(1, W);
      const hy = (BH.portalY + curShakeY) / Math.max(1, H);
      WebGLWarp.render(cvs, 0, Math.min(1, BH.t / 0.85), hx, hy, t);
      return;
    } else if(BH.t < 0.75){
      const k = Math.min(1, BH.t / 0.75);
      drawFullScreenVortex(g, BH.portalX, BH.portalY, k);
    }
  } else {
    WebGLWarp.hide();
  }

  // High-speed parallax stars (gravitationally bent smoothly around active Black/White Hole rims!)
  const lensHole = (BH.phase === 'enter' && BH.t < 0.75 && BH.enterPortal) ? { x: BH.enterPortal.x, y: BH.enterPortal.y, r: BH.enterPortal.r || 36, rep: false }
    : (BH.phase === 'exit' && BH.exitWh) ? { x: BH.exitWh.x, y: BH.exitWh.y, r: BH.exitWh.r || 36, rep: true } : null;
  for(const s of BH.stars){
    g.fillStyle = s.col;
    g.globalAlpha = inWarp ? 0.92 : 0.75;
    const len = inWarp ? (s.s * 24) : (BH.phase === 'play' ? s.s * 3.4 : s.s * 9);
    if(lensHole){
      const dx = s.x - lensHole.x, dy = s.y - lensHole.y;
      const d = Math.hypot(dx, dy);
      const infl = lensHole.r * 4.2;
      if(d > 1 && d < infl){
        const k = 1 - d / infl;
        const bend = k * k * lensHole.r * (lensHole.rep ? 0.95 : 0.75);
        const nx = dx / d, ny = dy / d;
        // Bend passing starlight smoothly around the hole edge in a curved gravitational arc
        const bx = s.x + nx * bend, by = s.y + ny * bend;
        const tx = -ny * len * 0.7, ty = nx * len * 0.7;
        g.strokeStyle = s.col; g.lineWidth = s.s * 0.95;
        g.beginPath(); g.moveTo(bx - tx, by - ty); g.quadraticCurveTo(bx + nx * bend * 0.35, by + ny * bend * 0.35, bx + tx, by + ty); g.stroke();
        continue;
      }
    }
    g.fillRect(s.x, s.y, len, s.s * (inWarp ? 1.1 : 0.85));
  }
  g.globalAlpha = 1;

  if(BH.phase === 'play' || BH.phase === 'exit'){
    // Soft top/bottom cosmic containment rails
    g.strokeStyle = 'rgba(199,75,255,.32)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 56); g.lineTo(W, 56); g.moveTo(0, H - 56); g.lineTo(W, H - 56); g.stroke();
  }

  // Stage 1 Cosmic Coins
  for(const C of BH.coins){
    g.save(); g.translate(C.x, C.y);
    const cg = g.createRadialGradient(0, 0, 2, 0, 0, 14);
    cg.addColorStop(0, 'rgba(255,232,96,.85)'); cg.addColorStop(1, 'rgba(255,204,0,0)');
    g.fillStyle = cg; g.beginPath(); g.arc(0, 0, 14, 0, 6.283); g.fill();
    g.fillStyle = '#ffd426'; g.strokeStyle = '#fff8c9'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, 8 * Math.max(0.35, Math.abs(Math.cos(C.ph))), 8, 0, 0, 6.283); g.fill(); g.stroke();
    g.restore();
  }

  // Stage 2 Green Energy Ring (+20 Coins & Temp Shield)
  for(const R of BH.rings){
    g.save(); g.translate(R.x, R.y);
    const rg = g.createRadialGradient(0, 0, R.r * 0.4, 0, 0, R.r * 1.45);
    rg.addColorStop(0, 'rgba(66,245,120,.22)'); rg.addColorStop(0.6, 'rgba(66,245,120,.45)'); rg.addColorStop(1, 'rgba(66,245,120,0)');
    g.fillStyle = rg; g.beginPath(); g.ellipse(0, 0, R.r * 0.72, R.r * 1.45, 0, 0, 6.283); g.fill();
    g.strokeStyle = '#42f578'; g.lineWidth = 5;
    g.beginPath(); g.ellipse(0, 0, R.r * 0.44, R.r, 0, 0, 6.283); g.stroke();
    g.strokeStyle = '#d8ffe4'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, R.r * 0.38, R.r * 0.9, 0, 0, 6.283); g.stroke();
    smallText(g, '+20 🪙 · 🛡️', 0, -R.r - 10, 10, '#7dffb3');
    g.restore();
  }

  // High-Risk Bonus Cosmic Diamonds
  for(const D of BH.dias){
    g.save(); g.translate(D.x, D.y);
    const dg = g.createRadialGradient(0, 0, 3, 0, 0, 28);
    dg.addColorStop(0, 'rgba(200,255,255,.95)'); dg.addColorStop(0.5, 'rgba(72,245,226,.55)'); dg.addColorStop(1, 'rgba(0,180,220,0)');
    g.fillStyle = dg; g.beginPath(); g.arc(0, 0, 28, 0, 6.283); g.fill();
    g.beginPath(); g.moveTo(0, -14); g.lineTo(13, -3); g.lineTo(0, 14); g.lineTo(-13, -3); g.closePath();
    g.fillStyle = '#48f5e2'; g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 2.4; g.stroke();
    drawStar4(g, 0, -2, 6, '#ffffff');
    smallText(g, '+1 💎', 0, -20, 10.5, '#8afff4');
    g.restore();
  }

  // Spinning Energy Satellites
  for(const S of BH.satellites) drawBhSatellite(g, S);

  // Realistic 3D Rocky Meteors / Asteroids (irregular jagged rock, craters, glowing lava cracks, fiery atmospheric tail!)
  for(const mt of BH.meteors){
    const tailAng = Math.atan2(-mt.vy, mt.vx); // Opposite flight vector
    const fl = 0.88 + Math.sin(t * 22 + (mt.ph || 0)) * 0.14;
    g.save();
    g.translate(mt.x, mt.y);

    // 1) Fiery Atmospheric Entry Tail streaming strictly behind the meteor
    g.save();
    g.rotate(tailAng);
    const tailLen = mt.r * (3.1 * fl);
    const outerG = g.createLinearGradient(-mt.r * 0.6, 0, tailLen, 0);
    outerG.addColorStop(0, 'rgba(255,145,25,.92)');
    outerG.addColorStop(0.42, 'rgba(255,68,12,.68)');
    outerG.addColorStop(0.8, 'rgba(180,24,8,.22)');
    outerG.addColorStop(1, 'rgba(120,10,0,0)');
    g.fillStyle = outerG;
    g.beginPath();
    g.moveTo(-mt.r * 0.4, -mt.r * 1.08);
    g.quadraticCurveTo(tailLen * 0.45, -mt.r * (0.92 + Math.sin(t * 26 + mt.ph) * 0.22), tailLen, Math.sin(t * 20 + mt.ph) * mt.r * 0.32);
    g.quadraticCurveTo(tailLen * 0.45, mt.r * (0.92 - Math.sin(t * 26 + mt.ph) * 0.22), -mt.r * 0.4, mt.r * 1.08);
    g.closePath();
    g.fill();

    // Bright yellow-white hot inner core flame
    const coreLen = mt.r * (1.95 * fl);
    const innerG = g.createLinearGradient(-mt.r * 0.4, 0, coreLen, 0);
    innerG.addColorStop(0, 'rgba(255,252,195,.95)');
    innerG.addColorStop(0.5, 'rgba(255,204,48,.75)');
    innerG.addColorStop(1, 'rgba(255,100,0,0)');
    g.fillStyle = innerG;
    g.beginPath();
    g.moveTo(-mt.r * 0.3, -mt.r * 0.62);
    g.quadraticCurveTo(coreLen * 0.55, -mt.r * 0.42, coreLen, 0);
    g.quadraticCurveTo(coreLen * 0.55, mt.r * 0.42, -mt.r * 0.3, mt.r * 0.62);
    g.closePath();
    g.fill();

    // Superheated nose bow-shock glow
    const bowG = g.createRadialGradient(-mt.r * 0.82, 0, mt.r * 0.1, -mt.r * 0.55, 0, mt.r * 1.28);
    bowG.addColorStop(0, 'rgba(255,244,160,.82)');
    bowG.addColorStop(0.55, 'rgba(255,110,20,.32)');
    bowG.addColorStop(1, 'rgba(255,50,0,0)');
    g.fillStyle = bowG;
    g.beginPath(); g.arc(-mt.r * 0.55, 0, mt.r * 1.28, 0, 6.283); g.fill();
    g.restore();

    // 2) Irregular 9–11 Vertex 3D Rocky Asteroid Body (smooth rotation, zero boxy shapes)
    g.save();
    g.rotate(mt.rot);
    const verts = mt.verts || [[-mt.r, 0], [-mt.r * 0.6, -mt.r * 0.85], [mt.r * 0.2, -mt.r * 0.95], [mt.r * 0.95, -mt.r * 0.3], [mt.r * 0.8, mt.r * 0.65], [0, mt.r * 0.92], [-mt.r * 0.78, mt.r * 0.6]];
    g.beginPath();
    verts.forEach((v, idx) => { if(idx === 0) g.moveTo(v[0], v[1]); else g.lineTo(v[0], v[1]); });
    g.closePath();
    const rockG = g.createRadialGradient(-mt.r * 0.38, -mt.r * 0.34, mt.r * 0.12, mt.r * 0.15, mt.r * 0.15, mt.r * 1.28);
    rockG.addColorStop(0, '#9e8574');
    rockG.addColorStop(0.45, '#5e493e');
    rockG.addColorStop(0.82, '#332520');
    rockG.addColorStop(1, '#1c1311');
    g.fillStyle = rockG;
    g.fill();

    // Clip details strictly inside the jagged rock surface
    g.save();
    g.clip();
    // 2–3 Recessed 3D Impact Craters (dark pit + subtle lit lower-right rim)
    if(mt.craters){
      for(const cr of mt.craters){
        g.fillStyle = 'rgba(20,12,10,.68)';
        g.beginPath(); g.arc(cr.x, cr.y, cr.cr, 0, 6.283); g.fill();
        g.strokeStyle = 'rgba(185,155,135,.38)'; g.lineWidth = 1.1;
        g.beginPath(); g.arc(cr.x + cr.cr * 0.15, cr.y + cr.cr * 0.15, cr.cr * 0.86, 0.2, 2.5); g.stroke();
      }
    }
    // Glowing molten-orange atmospheric heating cracks
    if(mt.cracks){
      g.strokeStyle = '#ff6b1a'; g.lineWidth = 2.0; g.lineCap = 'round';
      for(const ck of mt.cracks){
        g.beginPath(); g.moveTo(ck.x0, ck.y0); g.lineTo(ck.xm, ck.ym); g.lineTo(ck.x1, ck.y1); g.stroke();
      }
      g.strokeStyle = '#ffe875'; g.lineWidth = 0.9;
      for(const ck of mt.cracks){
        g.beginPath(); g.moveTo(ck.x0, ck.y0); g.lineTo(ck.xm, ck.ym); g.stroke();
      }
    }
    g.restore();

    // Crisp rocky silhouette rim with hot orange edge glint
    g.strokeStyle = 'rgba(255,148,58,.75)'; g.lineWidth = 1.5; g.stroke();
    g.restore();
    g.restore();
  }

  // Horizontal & Vertical Telegraphed Laser Grid (0.8s flashing red warn -> bright plasma beam)
  for(const L of BH.lasers){
    if(L.orient === 'v'){
      const gTop = Math.max(56, L.gapY - L.halfGap);
      const gBot = Math.min(H - 56, L.gapY + L.halfGap);
      if(L.state === 'warn'){
        const blink = Math.floor(t * 18) % 2 === 0;
        g.save();
        g.fillStyle = blink ? 'rgba(255,48,78,.22)' : 'rgba(255,48,78,.08)';
        g.fillRect(L.x - 9, 56, 18, Math.max(0, gTop - 56));
        g.fillRect(L.x - 9, gBot, 18, Math.max(0, (H - 56) - gBot));
        g.strokeStyle = blink ? '#ff3b5c' : '#ff99aa';
        g.lineWidth = 2.4; g.setLineDash([10, 7]);
        g.beginPath(); g.moveTo(L.x, 56); g.lineTo(L.x, gTop); g.moveTo(L.x, gBot); g.lineTo(L.x, H - 56); g.stroke(); g.setLineDash([]);
        g.restore();
      } else {
        g.save();
        // Upper & lower sweeping vertical plasma beams with clear glowing doorway gap!
        g.fillStyle = 'rgba(255,42,96,.34)';
        g.fillRect(L.x - 13, 56, 26, Math.max(0, gTop - 56));
        g.fillRect(L.x - 13, gBot, 26, Math.max(0, (H - 56) - gBot));
        g.fillStyle = '#ff2e63';
        g.fillRect(L.x - 6, 56, 12, Math.max(0, gTop - 56));
        g.fillRect(L.x - 6, gBot, 12, Math.max(0, (H - 56) - gBot));
        g.fillStyle = '#fff5f8';
        g.fillRect(L.x - 2.2, 56, 4.4, Math.max(0, gTop - 56));
        g.fillRect(L.x - 2.2, gBot, 4.4, Math.max(0, (H - 56) - gBot));
        // Emitter nodes framing the safe pass-through gap
        g.fillStyle = '#ffe44d'; g.strokeStyle = '#ff2e63'; g.lineWidth = 2;
        g.beginPath(); g.arc(L.x, gTop, 6, 0, 6.283); g.fill(); g.stroke();
        g.beginPath(); g.arc(L.x, gBot, 6, 0, 6.283); g.fill(); g.stroke();
        g.restore();
      }
      continue;
    }
    if(L.state === 'warn'){
      const blink = Math.floor(t * 18) % 2 === 0;
      g.save();
      g.fillStyle = blink ? 'rgba(255,48,78,.24)' : 'rgba(255,48,78,.09)';
      g.fillRect(0, L.y - 10, W, 20);
      g.strokeStyle = blink ? '#ff3b5c' : '#ff99aa';
      g.lineWidth = 2.6; g.setLineDash([12, 8]);
      g.beginPath(); g.moveTo(0, L.y); g.lineTo(W, L.y); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#ff2a4d';
      rr(g, W - 78, L.y - 10, 66, 20, 6); g.fill();
      g.strokeStyle = '#fff5f7'; g.lineWidth = 1.4; rr(g, W - 78, L.y - 10, 66, 20, 6); g.stroke();
      g.font = '800 10.5px ' + FONT_U; g.textAlign = 'center'; g.fillStyle = '#fff';
      g.fillText('! ' + I18n.t('bhLaserWarn'), W - 45, L.y + 3.5);
      g.restore();
    } else {
      g.save();
      g.fillStyle = 'rgba(255,42,96,.34)'; g.fillRect(0, L.y - 15, W, 30);
      g.fillStyle = '#ff2e63'; g.fillRect(0, L.y - 7, W, 14);
      g.fillStyle = '#fff5f8'; g.fillRect(0, L.y - 2.6, W, 5.2);
      g.restore();
    }
  }

  // Plasma Missiles (clean natural flight — ZERO red warning guidance lines; lines reserved strictly for UFO Lasers)
  for(const M of BH.missiles){
    g.save(); g.translate(M.x, M.y);
    // Glowing engine exhaust flame behind missile
    const fl = 0.85 + Math.sin(M.ph * 2.2) * 0.2;
    const exG = g.createLinearGradient(10, 0, 34 * fl, 0);
    exG.addColorStop(0, 'rgba(255,245,160,.95)');
    exG.addColorStop(0.5, 'rgba(255,95,40,.65)');
    exG.addColorStop(1, 'rgba(255,40,80,0)');
    g.fillStyle = exG;
    g.beginPath(); g.moveTo(10, -4.5); g.lineTo(34 * fl, 0); g.lineTo(10, 4.5); g.closePath(); g.fill();
    const mg = g.createRadialGradient(0, 0, 3, 0, 0, 22);
    mg.addColorStop(0, 'rgba(255,230,110,.92)'); mg.addColorStop(0.5, 'rgba(255,70,96,.55)'); mg.addColorStop(1, 'rgba(255,40,90,0)');
    g.fillStyle = mg; g.beginPath(); g.arc(0, 0, 22, 0, 6.283); g.fill();
    g.fillStyle = '#ff3b5c'; g.strokeStyle = '#fff5d1'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(-16, 0); g.lineTo(8, -7); g.lineTo(14, 0); g.lineTo(8, 7); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ffe44d'; g.beginPath(); g.arc(-4, 0, 3.5, 0, 6.283); g.fill();
    g.restore();
  }

  // Boss Fan Plasma Orbs
  for(const O of BH.orbs){
    g.save(); g.translate(O.x, O.y);
    const og = g.createRadialGradient(0, 0, 2, 0, 0, O.r * 2.1);
    og.addColorStop(0, '#ffffff'); og.addColorStop(0.45, '#ff4fd8'); og.addColorStop(1, 'rgba(180,30,255,0)');
    g.fillStyle = og; g.beginPath(); g.arc(0, 0, O.r * 2.1, 0, 6.283); g.fill();
    g.fillStyle = '#fff0fb'; g.strokeStyle = '#ff4fd8'; g.lineWidth = 2.4;
    g.beginPath(); g.arc(0, 0, O.r * 0.72, 0, 6.283); g.fill(); g.stroke();
    g.restore();
  }

  // 3 Mythic Shard Orbs (direct VIP item shards with live mini-sprites & mythic VFX!)
  for(const PK of BH.packs) drawMythicShardOrb(g, PK);

  // Stage 2 Dual UFO Squadron
  for(const u of BH.ufos) drawAlienUFO(g, u.x, u.y, u.ph, 0.96);

  // Stage 3 Giant Mothership Boss
  if(BH.boss && !BH.boss.dead) drawBossUFO(g, BH.boss);

  // Black Hole vortex during suck-in (2D fallback), or White Hole compressing & exploding open on exit
  if(BH.phase === 'enter' && BH.t < 0.75 && BH.enterPortal){
    drawBlackHolePortal(g, BH.enterPortal, false);
  } else if(BH.phase === 'exit' && BH.exitWh){
    drawWhiteHolePortal(g, BH.exitWh, true);
  }

  // Player character (spaghettified along inward spiral during 0..0.75s suck-in, hidden during 0.10s flash)
  if(!inWarp){
    g.save();
    if(BH.hurtLock > 0 && Math.floor(t * 18) % 2 === 0) g.globalAlpha = 0.42;
    if(BH.phase === 'enter'){
      const k = Math.min(1, BH.t / 0.75);
      const sc = Math.max(0.04, 1 - Math.pow(k, 1.35) * 0.96);
      // Dramatic spaghettification stretching tightly along the inward spiral tangent!
      const stretch = 1 + Math.sin(k * Math.PI) * 2.35;
      const pullAng = Math.atan2(BH.portalY - P.y, BH.portalX - P.x);
      g.translate(P.x, P.y);
      g.rotate(pullAng);
      g.scale(sc * stretch, sc / Math.sqrt(stretch));
      g.rotate(BH.t * 24);
      g.translate(-P.x, -P.y);
    } else if(BH.phase === 'exit'){
      const k = Math.min(1, BH.t / 0.26);
      const sc = Math.max(0.14, 1 - k * 0.86);
      g.translate(P.x, P.y); g.rotate(-BH.t * 18); g.scale(sc, sc); g.translate(-P.x, -P.y);
    }
    // Green temporary Energy Ring shield aura around player
    if(BH.phase === 'play' && BH.ringShield > 0){
      g.save();
      g.strokeStyle = 'rgba(66,245,120,.9)'; g.lineWidth = 3;
      g.fillStyle = 'rgba(66,245,120,.16)';
      g.beginPath(); g.arc(P.x, P.y, 32 + Math.sin(t * 10) * 2.5, 0, 6.283); g.fill(); g.stroke();
      g.restore();
    }
    drawPlayer();
    g.restore();
  }

  // Foreground particles & floating popups
  for(const p of parts){
    if(p.back || p.type === 'flash' || p.type === 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    if(drawGeoParticle(g, p, false)) continue;
    g.globalAlpha = k; g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalAlpha = 1;
  g.textAlign = 'center';
  for(const x of texts){ g.globalAlpha = Math.min(1, x.life / x.max * 1.6); g.font = x.size + 'px ' + FONT_D; g.lineWidth = 3; g.strokeStyle = 'rgba(6,8,20,.88)'; g.strokeText(x.text, x.x, x.y); g.fillStyle = x.col; g.fillText(x.text, x.x, x.y); }
  g.globalAlpha = 1;

  // Red vignette flash on non-fatal hit inside Blackhole
  if(BH.hitFlash > 0){
    g.fillStyle = 'rgba(255,36,68,' + (BH.hitFlash * 0.36) + ')';
    g.fillRect(0, 0, W, H);
  }

  // Brief 0.10s Purple-White Singularity Flash (2D fallback), or Explosive White Hole Burst on Exit
  if(BH.phase === 'enter'){
    if(BH.t >= 0.70){
      const fk = BH.t < 0.78 ? ((BH.t - 0.70) / 0.08) : Math.max(0, 1 - (BH.t - 0.78) / 0.08);
      g.fillStyle = 'rgba(242,210,255,' + (Math.max(0, Math.min(1, fk)) * 0.92) + ')';
      g.fillRect(-30, -30, W + 60, H + 60);
    }
  } else if(BH.phase === 'exit' && BH.t > 0.14){
    const k = Math.min(1, (BH.t - 0.14) / 0.12);
    g.fillStyle = 'rgba(255,255,255,' + (0.94 * k * k) + ')';
    g.fillRect(-30, -30, W + 60, H + 60);
  }
  g.restore();
}

function render(){
  const g = ctx; g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  if(BH && (state === 'blackhole' || (state === 'paused' && pausedFrom === 'blackhole'))){ drawBlackholeDimension(g); return; }
  if(SP && (state === 'setpiece' || (state === 'paused' && pausedFrom === 'setpiece'))){ WebGLWarp.hide(); drawSetPiece(g); return; }
  if(state === 'trophy' || (state === 'paused' && pausedFrom === 'trophy')){ WebGLWarp.hide(); drawTrophy(g); return; }
  g.save();
  curShakeX = shakeT > 0 ? (Math.random() - 0.5) * shakeMag : 0;
  curShakeY = shakeT > 0 ? (Math.random() - 0.5) * shakeMag : 0;
  if(curShakeX || curShakeY) g.translate(curShakeX, curShakeY);
  drawScene(g, scene, true);
  if(switchT > 1.3 && prevScene){ g.globalAlpha = Math.min(1, (switchT - 1.3) / 1.3); drawScene(g, prevScene, false); g.globalAlpha = 1; }
  for(const p of parts) if(p.type === 'flash'){ g.fillStyle = 'rgba(255,255,255,' + Math.min(1, p.life * 4) + ')'; g.beginPath(); g.arc(p.x, p.y, 2.5, 0, 6.283); g.fill(); }
  for(const p of pipes) drawPost(p);
  for(const b of items) drawBolt(b);
  for(const c of cards) drawCard(c);
  if(blackhole) drawBlackHolePortal(g, blackhole);
  if(whiteHoleFx){
    // Fallback 2D capture only if WebGL is unavailable
    if(!WebGLWarp.isAvailable() && whiteHoleFx.t < (whiteHoleFx.shockDur || 0.65)) captureFullFrame();
    drawWhiteHolePortal(g, whiteHoleFx);
  }
  for(const o of opps){
    if(o.hit <= 0){
      const oh = Math.max(0, GROUND - (o.y + FEET));
      g.fillStyle = 'rgba(0,0,0,' + Math.max(0.08, 0.28 - oh * 0.0005) + ')';
      g.beginPath(); g.ellipse(o.x, GROUND + 6, Math.max(6, 15 - oh * 0.025), 3.2, 0, 0, 6.283); g.fill();
    }
    drawOpp(o.x, o.y, (Math.sin(t * 2.2 + o.ph) > 0.3 || o.hit > 0) ? 'flap' : 'idle', o.hit > 0 ? (1.2 - o.hit) * 5 : 0);
  }
  if(tackle){
    if(tackle.warn > 0){
      if(Math.floor(tackle.warn * 10) % 2 === 0){
        g.fillStyle = '#ff3b44'; rr(g, W - 30, tackle.y - 14, 20, 28, 5); g.fill();
        g.fillStyle = '#fff'; g.font = '22px ' + FONT_D; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', W - 20, tackle.y + 1); g.textBaseline = 'alphabetic';
      }
    } else {
      const th2 = Math.max(0, GROUND - (tackle.y + 28));
      g.fillStyle = 'rgba(0,0,0,' + Math.max(0.12, 0.34 - th2 * 0.0006) + ')';
      g.beginPath(); g.ellipse(tackle.x + 2, GROUND + 6, 18, 3.8, 0, 0, 6.283); g.fill();
      drawOpp(tackle.x, tackle.y, 'slide', -0.3);
      g.fillStyle = 'rgba(255,247,223,.5)'; for(let i = 0; i < 4; i++) g.fillRect(tackle.x + 20 + i * 12, tackle.y + 28 + Math.sin(t * 30 + i) * 3, 6, 3);
    }
  }
  drawOffside(g);
  // Clean 2-layer monochromatic tinted silhouette afterimages (no muddy backdrop blobs!)
  for(const p of parts){
    if(p.type !== 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    const spr = SPR[p.pose] || SPR.idle;
    const sil = getTintedSilhouette(spr, p.tint || '#e63946');
    if(!sil) continue;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.ang || 0);
    g.globalAlpha = k * (p.alpha || 0.24);
    g.imageSmoothingEnabled = false;
    g.drawImage(sil, -ANX * CS, -ANY * CS, CW * CS, CH * CS);
    g.restore();
  }
  g.globalAlpha = 1;
  if(state === 'menu') drawMenuPlayer(g);
  else {
    const h = Math.max(0, GROUND - (P.y + FEET)), sw = Math.max(7, 21 - h * 0.032);
    const sa = Math.max(0.1, 0.38 - h * 0.00065);
    g.fillStyle = 'rgba(0,0,0,' + (sa * 0.55) + ')'; g.beginPath(); g.ellipse(P.x + 2, GROUND + 6.5, sw * 1.35, 5.2, 0, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(0,0,0,' + sa + ')'; g.beginPath(); g.ellipse(P.x + 2, GROUND + 6.5, sw, 3.4, 0, 0, 6.283); g.fill();
    if(bhLaunchT > 0){
      const lk = 1 - Math.min(1, bhLaunchT / 0.45);
      const posEase = 1 - Math.pow(1 - lk, 3);
      const sc = Math.max(0.18, 0.18 + 0.82 * easeOutBack(lk));
      const ox = whiteHoleFx ? (whiteHoleFx.x - P.x) * (1 - posEase) : -28 * (1 - posEase);
      const oy = whiteHoleFx ? (whiteHoleFx.y - P.y) * (1 - posEase) : 0;
      // Luminous spit-out launch streak connecting White Hole center to the bursting player!
      if(lk < 0.78){
        const stG = g.createLinearGradient(P.x + ox - 36, P.y + oy, P.x + ox, P.y + oy);
        stG.addColorStop(0, 'rgba(72,245,226,0)');
        stG.addColorStop(0.55, `rgba(72,245,226,${((1 - lk) * 0.72).toFixed(3)})`);
        stG.addColorStop(1, `rgba(255,255,255,${((1 - lk) * 0.92).toFixed(3)})`);
        g.strokeStyle = stG; g.lineWidth = (1 - lk) * 16 + 3; g.lineCap = 'round';
        g.beginPath();
        g.moveTo(whiteHoleFx ? whiteHoleFx.x : P.x - 36, whiteHoleFx ? whiteHoleFx.y : P.y);
        g.lineTo(P.x + ox, P.y + oy);
        g.stroke();
      }
      g.save();
      g.translate(P.x + ox, P.y + oy);
      g.rotate(-(1 - posEase) * 10.5);
      g.scale(sc, sc);
      g.translate(-P.x, -P.y);
      drawPlayer();
      g.restore();
    } else {
      drawPlayer();
    }
  }
  if(looseBall){
    const lbh = Math.max(0, GROUND + 2 - looseBall.y);
    g.fillStyle = 'rgba(0,0,0,' + Math.max(0.08, 0.32 - lbh * 0.001) + ')';
    g.beginPath(); g.ellipse(looseBall.x, GROUND + 6.5, Math.max(4, 8 - lbh * 0.02), 2.4, 0, 0, 6.283); g.fill();
    g.save(); g.translate(looseBall.x, looseBall.y); g.rotate(looseBall.r); ballPix(g, 5.2); g.restore();
  }
  drawBallFx(g);
  for(const p of parts){
    if(p.back || p.type === 'flash' || p.type === 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    if(p.type === 'confetti'){
      g.save();
      g.globalAlpha = Math.min(1, k * 1.8);
      g.translate(p.x, p.y);
      g.rotate(p.rot || 0);
      g.scale(1, Math.max(0.18, Math.abs(Math.cos((p.rot || 0) * 2.1))));
      g.fillStyle = p.col;
      g.fillRect(-(p.w || 7) * 0.5, -(p.h || 3.5) * 0.5, p.w || 7, p.h || 3.5);
      g.restore();
      continue;
    }
    if(p.type === 'ycard'){ g.globalAlpha = Math.min(1, p.life * 2); g.save(); g.translate(p.x, p.y); g.rotate(0.2); g.fillStyle = p.c; rr(g, -7, -10, 14, 20, 2); g.fill(); g.restore(); continue; }
    if(p.type === 'ring'){ const u = 1 - k; g.globalAlpha = 1; g.strokeStyle = 'rgba(246,195,59,' + k + ')'; g.lineWidth = 6 * k + 1; g.beginPath(); g.arc(p.x, p.y, 20 + u * 140, 0, 6.283); g.stroke(); continue; }
    if(drawGeoParticle(g, p, false)) continue;
    g.globalAlpha = k; g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalAlpha = 1;
  drawWeatherFront(g);
  g.textAlign = 'center';
  for(const x of texts){ g.globalAlpha = Math.min(1, x.life / x.max * 1.6); g.font = x.size + 'px ' + FONT_D; g.lineWidth = 3; g.strokeStyle = 'rgba(6,19,12,.8)'; g.strokeText(x.text, x.x, x.y); g.fillStyle = x.col; g.fillText(x.text, x.x, x.y); }
  g.globalAlpha = 1;
  g.restore();

  if(state === 'ready' && TOUR){
    // Ultra-compact snug bottom-edge pill: single short line only ("Tap or press to play")
    g.save();
    const isRev = readyMode === 'revive';
    const msg = I18n.t('tapToKick');
    g.font = '700 11.5px ' + FONT_U;
    const tw = Math.min(W - 24, g.measureText(msg).width + 20);
    const py = GROUND + 25;
    g.globalAlpha = 0.74 + Math.sin(t * 4.5) * 0.2;
    g.fillStyle = isRev ? 'rgba(6,34,46,.76)' : 'rgba(8,18,34,.72)';
    rr(g, W / 2 - tw / 2, py - 11, tw, 22, 11); g.fill();
    g.strokeStyle = isRev ? 'rgba(72,245,226,.72)' : 'rgba(255,228,77,.58)';
    g.lineWidth = 1.3; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = isRev ? '#98fff5' : '#fff7df';
    g.fillText(msg, W / 2, py + 0.5);
    g.textBaseline = 'alphabetic';
    g.restore();
  }
  if(state === 'fouled'){
    const k = Math.min(1, foulT / 0.22);
    g.save();
    g.fillStyle = 'rgba(6,19,12,' + (0.38 * k) + ')'; g.fillRect(0, 0, W, H);
    g.globalAlpha = k;
    const sc = 0.75 + k * 0.25;
    g.save(); g.translate(W / 2, 215); g.scale(sc, sc);
    bigText(g, I18n.t(foulKind === 'pen' ? 'foulPen' : 'foulFk'), 0, 0, foulKind === 'pen' ? 62 : 42, '#f6c33b', 10);
    g.restore();
    smallText(g, I18n.t('foulTitle'), W / 2, 165, 16, '#ff4b55');
    g.restore();
  }
  if(flash > 0){ g.globalAlpha = Math.max(0, flash) * 0.6; g.fillStyle = flashCol; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  drawTutorial(g);

  // WebGL White Hole Refractive Burst Overlay (active ONLY during 0.65s spit-out; hidden immediately after!)
  if(whiteHoleFx && whiteHoleFx.t < (whiteHoleFx.shockDur || 0.65) && WebGLWarp.isAvailable()){
    const wp = Math.min(1, whiteHoleFx.t / (whiteHoleFx.shockDur || 0.65));
    const whx = (whiteHoleFx.x + curShakeX) / Math.max(1, W);
    const why = (whiteHoleFx.y + curShakeY) / Math.max(1, H);
    WebGLWarp.render(cvs, 1, wp, whx, why, t);
  } else {
    WebGLWarp.hide();
  }
}

/* ---------- progressive onboarding: hints drawn on the canvas, shown only when relevant ---------- */
function drawTutorial(g){
  // Keep ready & gameplay view 100% clear of center-screen tutorial bubbles
  return;
}

function drawMenuPlayer(g){
  const ox = P.x, oy = P.y, ph = Math.sin(t * 3.2);
  P.x = W / 2; P.y = GROUND - FEET - 22 - Math.abs(ph) * 10;
  const sw = 21 - Math.abs(ph) * 4;
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(P.x + 2, GROUND + 6.5, sw * 1.38, 5.5, 0, 0, 6.283); g.fill();
  g.fillStyle = 'rgba(0,0,0,.38)'; g.beginPath(); g.ellipse(P.x + 2, GROUND + 6.5, sw, 3.6, 0, 0, 6.283); g.fill();
  drawPlayer();
  const bx = W / 2 + Math.sin(t * 1.7) * 26, by = P.y - 64 - Math.abs(Math.sin(t * 3.2 + 1)) * 44;
  g.fillStyle = 'rgba(0,0,0,.22)'; g.beginPath(); g.ellipse(bx, GROUND + 8, 9, 2.5, 0, 0, 6.283); g.fill();
  g.save(); g.translate(bx, by); g.rotate(t * 6); ballPix(g, 7); g.restore();
  P.x = ox; P.y = oy;
}
function drawTrophy(g){
  g.save(); if(shakeT > 0) g.translate((Math.random() - 0.5) * shakeMag, (Math.random() - 0.5) * shakeMag);
  drawScene(g, scene, true);
  for(const p of parts) if(p.type === 'flash'){ g.fillStyle = 'rgba(255,255,255,' + Math.min(1, p.life * 4) + ')'; g.beginPath(); g.arc(p.x, p.y, 2.5, 0, 6.283); g.fill(); }
  const k = trophyT, cs = CS * 1.32, feetY = GROUND + 44;
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(W / 2, feetY + 2, 170, 9, 0, 0, 6.283); g.fill();
  const xs = [W / 2 - 138, W / 2 - 72, W / 2 + 72, W / 2 + 138];
  SPR_MATES.forEach((m, i) => {
    const ph = i * 0.7; let spr = m.idle, jump = 0;
    if(k > 1.2 && k < 2.0){ spr = m.flap; jump = Math.sin((k - 1.2) / 0.8 * Math.PI) * 26; }
    else if(k >= 2.8 && k < 4.4) spr = m.dash;
    else if(k >= 4.4){ spr = Math.sin(k * 6 + ph) > 0 ? m.flap : m.idle; jump = Math.max(0, Math.sin(k * 6 + ph)) * 18; }
    g.save(); g.translate(xs[i], feetY - jump); g.imageSmoothingEnabled = false; g.drawImage(spr, -(OX + 5) * cs, -(OY + 38) * cs, CW * cs, CH * cs); g.restore();
  });
  const trStyle = (TR && TR.style) || 'siuuu';
  let spr = SPR.flap, jump = 0, sx = 1, rot = 0, dxSlide = 0;
  if(k >= 2.0 && k < 2.8){
    const e = (k - 2.0) / 0.8;
    if(trStyle === 'backflip'){ jump = Math.sin(e * Math.PI) * 82; rot = -e * Math.PI * 2; }
    else if(trStyle === 'knee_slide'){ dxSlide = -45 + e * 45; spr = SPR.kneeSlide; }
    else { jump = Math.sin(e * Math.PI) * 70; sx = Math.cos(e * Math.PI * 2); }
  } else if(k >= 2.8 && k < 4.4){
    spr = trStyle === 'arms_crossed' ? SPR.crossed : trStyle === 'knee_slide' ? SPR.kneeSlide : trStyle === 'crown_bow' ? (k < 3.6 ? SPR.calma : SPR.bow) : SPR.dash;
  } else if(k >= 4.4){ jump = Math.max(0, Math.sin(k * 5)) * 24; }
  const cupUp = !(k >= 2.0 && k < 4.4);
  g.save(); g.translate(W / 2 + dxSlide, feetY - jump); if(rot) g.rotate(rot); g.scale(Math.abs(sx) < 0.1 ? 0.1 * (sx < 0 ? -1 : 1) : sx, 1); g.imageSmoothingEnabled = false; g.drawImage(spr, -(OX + 5) * cs, -(OY + 38) * cs, CW * cs, CH * cs); g.restore();
  smallText(g, '#' + getPlayerShirtNum() + ' ' + getPlayerBackName(), W / 2 + dxSlide, feetY + 18, 12.5, '#ffe44d');
  if(cupUp) drawCup(g, W / 2, feetY - jump - (OY + 36) * cs - 22 - Math.abs(Math.sin(k * 4)) * 4, 1.25);
  else drawCup(g, W / 2 + 44, feetY - 30, 1);
  for(const p of parts){
    if(p.back || p.type === 'flash' || p.type === 'ghost') continue;
    const pk = Math.max(0, p.life / p.max);
    if(p.type === 'confetti'){
      g.save(); g.globalAlpha = Math.min(1, pk * 1.8); g.translate(p.x, p.y); g.rotate(p.rot || 0);
      g.scale(1, Math.max(0.2, Math.abs(Math.cos((p.rot || 0) * 2.1))));
      g.fillStyle = p.col; g.fillRect(-(p.w || 7) * 0.5, -(p.h || 3.5) * 0.5, p.w || 7, p.h || 3.5);
      g.restore(); continue;
    }
    if(p.type === 'star'){ g.globalAlpha = pk; drawStar4(g, p.x, p.y, (p.s || 4) * (0.5 + pk * 0.6), p.col); continue; }
    if(!p.s) continue;
    g.globalAlpha = Math.max(0, Math.min(1, pk * 2)); g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalAlpha = 1;
  drawWeatherFront(g);
  g.restore();
  if(flash > 0){ g.globalAlpha = Math.max(0, flash) * 0.6; g.fillStyle = flashCol; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
}

/* ---------- set pieces: penalty & free kick (physics untouched) ---------- */
const GW = 3.66, GH = 2.44;
function ease(k){ return k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(1 - k, 3); }
function pj(x, y, z){ const S = SP, d = Math.max(0.35, z - S.zc); return { x: W / 2 + S.f * (x - S.cx) / d, y: S.hy - S.f * (y - S.ch) / d, s: S.f / d }; }
function seg(g, x1, z1, x2, z2){
  const zm = SP.zc + 0.8; if(z1 < zm && z2 < zm) return;
  if(z1 < zm){ const k = (zm - z1) / (z2 - z1); x1 += (x2 - x1) * k; z1 = zm; }
  if(z2 < zm){ const k = (zm - z2) / (z1 - z2); x2 += (x1 - x2) * k; z2 = zm; }
  const a = pj(x1, 0, z1), b = pj(x2, 0, z2); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
}

function startSetPiece(kind, isRevive){
  const pen = kind === 'pen', D = pen ? 11 : 20 + Math.random() * 5, bx = pen ? 0 : (Math.random() - 0.5) * 5, side = Math.random() < 0.5 ? -1 : 1;
  SP = {
    kind, revive: !!isRevive, D, bx, cx: bx, zc: -8, ch: 2.6, f: 675, hy: 230, phase: 'intro', t: 0, clock: 0, timer: pen ? 6 : 10,
    hold: false, holdT: 0, power: 0, down: null, cur: null, path: [], aim: null, kb: false, kbx: 0, kby: -150, kbB: 0, kbLift: pen ? 0 : 80, traj: null, locked: false,
    ball: { x: bx, y: 0.11, z: 0 }, bv: null, kd: 0, k0: pen ? 0 : -side * 1.6, dive: null, rip: 0, ix: 0, iy: 1, wallJ: 0, shot: null, celebDash: false, pts: 0
  };
  if(!pen){ const wc = bx * (1 - 9.15 / D) + side * 1.4; SP.wall = { x0: wc - 2.5, x1: wc + 2.5, men: [] }; for(let i = 0; i < 10; i++) SP.wall.men.push(wc - 2.25 + i * 0.5); }
  spLockT = Math.max(spLockT, 0.25);
  state = 'setpiece'; $('hud').classList.add('sp'); show(null); sfx.whistle([[0, 0.35]]); Audio.say(pen ? 'penalty' : 'freekick', null, true); Audio.ambSet(0.4);
  if(isRevive) PortalSDK.gameplayStart();
}

function endSetPiece(goal){
  const wasRevive = !!(SP && SP.revive);
  SP = null; $('hud').classList.remove('sp');
  if(wasRevive && !goal){
    gameOverScreen();
    return;
  }
  toReady('continue'); Audio.ambSet(0.75);
  if(goal){
    shields = Math.min(getMaxShields(), shields + 1);
    buffs.x2 = Math.max(buffs.x2, 5);
    party = 5 + (SHOP.skin === 'celestial_emperor' ? 1.5 : SHOP.skin === 'inferno_overlord' ? 1.2 : SHOP.skin === 'inferno' ? 1 : SHOP.skin === 'solar_striker' ? 0.8 : 0);
    pushSlimToast('🛡️', I18n.t('spRewardBanner'), '', 'gift');
  }
  hud();
}

function unproj(sx, sy, z){ const S = SP, d = z - S.zc; return { x: S.cx + (sx - W / 2) * d / S.f, y: S.ch - (sy - S.hy) * d / S.f, z }; }
function resample(pts, n){
  const cum = [0]; for(let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1], out = []; let j = 1;
  for(let k = 0; k <= n; k++){
    const d = L * k / n; while(j < cum.length - 1 && cum[j] < d) j++;
    const a = cum[j - 1], c = cum[j], tt = c > a ? Math.min(1, (d - a) / (c - a)) : 0;
    out.push({ x: pts[j - 1].x + (pts[j].x - pts[j - 1].x) * tt, y: pts[j - 1].y + (pts[j].y - pts[j - 1].y) * tt });
  }
  return out;
}

function spAim(){
  const S = SP; if(!S || !S.path || S.path.length < 2){ if(S) S.traj = null; return; }
  let pts = S.path.map(q => ({ x: q.x, y: q.y }));
  if(pts.length > 4){
    const src = pts;
    pts = src.map((q, i) => { let sx = 0, sy = 0, n = 0; for(let j = Math.max(0, i - 2); j <= Math.min(src.length - 1, i + 2); j++){ sx += src[j].x; sy += src[j].y; n++; } return { x: sx / n, y: sy / n }; });
    pts[0] = src[0]; pts[pts.length - 1] = src[src.length - 1];
  }
  const b = pj(S.bx, 0.11, 0), ox = b.x - pts[0].x, oy = b.y - pts[0].y; pts = pts.map(q => ({ x: q.x + ox, y: q.y + oy }));
  let end = pts[pts.length - 1];
  if(b.y - end.y < 10){ S.traj = null; return; }
  const gl = pj(0, 0, S.D).y - 2;
  if(end.y > gl){ const k = Math.min(6, (b.y - gl) / (b.y - end.y)); pts = pts.map(q => ({ x: b.x + (q.x - b.x) * k, y: b.y + (q.y - b.y) * k })); end = pts[pts.length - 1]; }
  const e3 = unproj(end.x, end.y, S.D), tx = e3.x, ty = Math.max(0, e3.y - 0.11), A = resample(pts, 20);
  let best = { c: 0, lift: 0 }, bd = Infinity;
  for(let ci = -14; ci <= 14; ci++) for(let li = -2; li <= 18; li++){
    const sh = { tx, ty, c: ci * 0.25, lift: li * 0.25 }, B = [];
    for(let k = 0; k <= 30; k++){ const q = ballAt(sh, k / 30), r = pj(q.x, q.y, q.z); B.push({ x: r.x, y: r.y }); }
    const Bs = resample(B, 20); let d = 0; for(let k = 1; k < 20; k++) d += (A[k].x - Bs[k].x) ** 2 + (A[k].y - Bs[k].y) ** 2;
    if(d < bd){ bd = d; best = sh; }
  }
  S.traj = best;
}

function gamePt(e){ const r = cvs.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
function spDown(pt){ const S = SP; if(!S || S.phase !== 'aim' || spLockT > 0) return; Audio.ac(); S.hold = true; S.kb = false; S.locked = false; S.holdT = 0; S.down = pt; S.cur = pt; S.path = [pt]; S.traj = null; }
function spMove(pt){ const S = SP; if(!S || !S.hold || S.kb || spLockT > 0) return; if(!S.locked){ if(Math.hypot(pt.x - S.down.x, pt.y - S.down.y) <= 12) return; S.locked = true; S.path = [S.down]; } S.cur = pt; S.path.push(pt); if(S.path.length > 240) S.path.splice(1, 1); spAim(); }
function spUp(pt){ const S = SP; if(!S || !S.hold || S.kb || spLockT > 0) return; if(pt){ S.cur = pt; spAim(); } shoot(); }
function kbSync(){
  const S = SP, b = pj(S.bx, 0.11, 0), ex = b.x + S.kbx, ey = b.y + S.kby, L = Math.hypot(S.kbx, S.kby) || 1;
  const cxp = (b.x + ex) / 2 + (-S.kby / L) * S.kbB * 2, cyp = (b.y + ey) / 2 + (S.kbx / L) * S.kbB * 2 - S.kbLift;
  S.down = b; S.path = [];
  for(let i = 0; i <= 16; i++){ const tt = i / 16, u = 1 - tt; S.path.push({ x: u * u * b.x + 2 * u * tt * cxp + tt * tt * ex, y: u * u * b.y + 2 * u * tt * cyp + tt * tt * ey }); }
  S.cur = S.path[16]; spAim();
}
function spKey(e, down){
  const S = SP; if(!S || spLockT > 0) return false; const k = e.code;
  if(k === 'Space'){ if(down){ if(!e.repeat && S.phase === 'aim' && !S.hold){ Audio.ac(); S.hold = true; S.kb = true; S.holdT = 0; kbSync(); } } else if(S.hold && S.kb) shoot(); return true; }
  if(!down || S.phase !== 'aim') return false;
  if(k === 'ArrowLeft') S.kbx -= 12; else if(k === 'ArrowRight') S.kbx += 12; else if(k === 'ArrowUp') S.kby -= 12; else if(k === 'ArrowDown') S.kby += 12;
  else if(k === 'KeyQ') S.kbB -= 8; else if(k === 'KeyE') S.kbB += 8; else if(k === 'KeyR') S.kbLift += 10; else if(k === 'KeyF') S.kbLift = Math.max(0, S.kbLift - 10); else return false;
  kbSync(); return true;
}

function ballAt(sh, s){ const S = SP; return { x: S.bx + (sh.tx - S.bx) * s + sh.c * 4 * s * (1 - s), y: Math.max(0.11, 0.11 + sh.ty * s + sh.lift * 4 * s * (1 - s)), z: S.D * s }; }

function shoot(){
  const S = SP; if(!S || S.phase !== 'aim') return;
  const p = S.hold ? S.power : 0.3, pen = S.kind === 'pen';
  const a = S.traj || { tx: 0, ty: 0.35, c: 0, lift: 0 };
  let tx = a.tx + (Math.random() - 0.5) * 0.4, ty = a.ty + (Math.random() - 0.5) * 0.25;
  if(p > 0.9){ const e = (p - 0.9) / 0.1; ty += e * 1.3 + Math.random() * e * 0.8; tx += (Math.random() - 0.5) * e * 2; }
  if(p < 0.22) ty *= 0.6;
  ty = Math.max(0, ty);
  const v = 15 + p * 20, sh = { tx, ty, c: a.c, lift: a.lift, p, v, T: Math.min(1.3, Math.max(0.6, S.D / v * 1.5)) }, ax = Math.abs(tx);
  let res = null, sStop = 1;
  if(!pen && SHOP.ball !== 'dragon'){ const sw = 9.15 / S.D, w = ballAt(sh, sw); if(w.y - 0.11 < 2.2 && w.x > S.wall.x0 - 0.11 && w.x < S.wall.x1 + 0.11){ res = 'wall'; sStop = sw; } }
  const read = Math.random() < (pen ? 0.45 : 0.5);
  const dive = read ? { x: tx + (Math.random() - 0.5) * 1.2, y: Math.min(2.0, Math.max(0.35, ty + (Math.random() - 0.5) * 0.6)) }
    : { x: [-2.6, -1.3, 0, 1.3, 2.6][(Math.random() * 5) | 0], y: [0.4, 1.2, 1.9][(Math.random() * 3) | 0] };
  dive.x = Math.max(-3.4, Math.min(3.4, dive.x));
  if(!res){
    if(ty > 2.55) res = 'over'; else if(ax > 3.85) res = 'wide'; else if(ax > 3.5 || ty > 2.3) res = 'post';
    else {
      let reach = (1.5 - (v - 15) / 20 * 0.55 + (pen ? 0 : 0.12)) * getBallGkSlowMult();
      if(ax > 2.9 && ty > 1.6) reach *= 0.62; else if(ax > 3.0 && ty < 0.5) reach *= 0.8;
      res = Math.hypot(tx - dive.x, (ty - dive.y) * 0.9) < reach ? 'save' : 'goal';
      if(res === 'save'){ dive.x = dive.x * 0.4 + tx * 0.6; dive.y = dive.y * 0.4 + ty * 0.6; sStop = (S.D - 0.45) / S.D; }
    }
  }
  sh.res = res; sh.sStop = sStop; S.shot = sh; S.dive = dive; S.phase = 'runup'; S.t = 0; S.hold = false;
}

function resolveShot(){
  const S = SP, sh = S.shot, s = sh.sStop, b = ballAt(sh, s), b2 = ballAt(sh, Math.max(0, s - 0.02)), dt = 0.02 * sh.T;
  S.ball = b; const vx = (b.x - b2.x) / dt, vy = (b.y - b2.y) / dt, vz = (b.z - b2.z) / dt; S.msgCol = '#fff7df';
  if(sh.res === 'goal'){
    S.bv = { x: vx * 0.3, y: Math.min(vy, 0) * 0.3, z: 6 }; S.rip = 1; S.ix = b.x; S.iy = b.y; S.msg = I18n.t('spGoalMsg'); S.msgCol = '#f6c33b';
    S.pts = addScore(S.kind === 'pen' ? 10 : 15);
    const spLsBonus = getBallLongShotPts();
    if(spLsBonus > 0) S.pts += addScore(spLsBonus);
    countGoal(S.kind === 'pen' ? 'pen' : 'fk'); flashScoreboard(); if(sfx.netRip) sfx.netRip(true); sfx.goal(); Audio.goalCall(S.kind, t); flash = 0.35; flashCol = '#ffffff'; shake(0.24, 5);
    const gp = pj(b.x, b.y, b.z);
    addText(gp.x, gp.y - 10, '+' + S.pts, '#ffe44d', 16, 0.55);
    pushSlimToast('⚽', S.msg, '+' + S.pts, 'match');
    spawnGoalConfetti(gp.x, gp.y);
  } else if(sh.res === 'save'){
    const dir = Math.sign(sh.tx - S.dive.x) || (Math.random() < 0.5 ? -1 : 1); S.bv = { x: dir * 5, y: 3, z: -6 }; S.msg = I18n.t('spSaveMsg'); sfx.save(); Audio.crowdOoh(); Audio.say('save', null, true);
    pushSlimToast('🧤', S.msg, '', 'match');
  } else if(sh.res === 'wall'){
    S.bv = { x: (Math.random() - 0.5) * 5, y: 3, z: -8 }; S.msg = I18n.t('spWallMsg'); sfx.save(); Audio.crowdOoh(); Audio.say('wall', null, true);
    pushSlimToast('🧱', S.msg, '', 'match');
  } else if(sh.res === 'post'){
    S.bv = { x: -Math.sign(sh.tx || 1) * 3, y: sh.ty > 2.3 ? -1 : 2, z: -7 }; S.msg = I18n.t(sh.ty > 2.3 ? 'spBarMsg' : 'spPostMsg'); sfx.post(); Audio.crowdOoh(); Audio.say('post', null, true);
    pushSlimToast('🥅', S.msg, '', 'match');
  } else {
    S.bv = { x: vx, y: vy, z: vz }; S.msg = I18n.t(sh.res === 'over' ? 'spOverMsg' : 'spWideMsg'); Audio.crowdOoh(); Audio.say('miss', null, true);
    pushSlimToast('⚽', S.msg, '', 'match');
  }
  S.phase = 'result'; S.t = 0;
}

function updateSetPiece(dt){
  const S = SP; if(!S) return; S.t += dt; S.clock += dt;
  if(S.rip > 0) S.rip = Math.max(0, S.rip - dt * 1.1);
  if(S.phase === 'intro'){ if(S.t > 0.6){ S.phase = 'aim'; S.t = 0; } return; }
  if(S.phase === 'aim'){
    S.timer -= dt;
    if(S.hold){ S.holdT += dt; const ph = (S.holdT / 1.8) % 1; S.power = ph < 0.5 ? ph * 2 : 2 - ph * 2; }
    if(S.timer <= 0){ S.timer = 0; S.timeout = true; shoot(); }
    return;
  }
  if(S.phase === 'runup'){ if(S.t >= 0.34){ S.phase = 'flight'; S.t = 0; sfx.kick(); } return; }
  if(S.phase === 'flight'){
    const sh = S.shot; S.ball = ballAt(sh, Math.min(S.t / sh.T, sh.sStop));
    const kdDur = getBallGkSlowMult() < 1 ? 0.42 / getBallGkSlowMult() : 0.42;
    S.kd = Math.max(0, Math.min(1, (S.t - 0.06) / kdDur));
    if(S.kind === 'fk') S.wallJ = Math.sin(Math.min(1, S.t / 0.6) * Math.PI) * 0.4;
    if(S.t / sh.T >= sh.sStop) resolveShot();
    return;
  }
  const b = S.ball, v = S.bv;
  if(v){
    v.y -= 9.8 * dt; b.x += v.x * dt; b.y += v.y * dt; b.z += v.z * dt;
    if(b.y < 0.11){ b.y = 0.11; v.y = Math.abs(v.y) * 0.45; v.x *= 0.85; v.z *= 0.85; }
    if(S.shot.res === 'goal' && b.z > S.D + 1.5){ b.z = S.D + 1.5; v.z = 0; v.x *= 0.6; }
  }
  S.kd = Math.min(1, S.kd + dt * 2); if(S.kind === 'fk') S.wallJ = Math.max(0, S.wallJ - dt);
  if(S.phase === 'result'){ if(S.t > 1.7){ if(S.shot.res === 'goal'){ S.phase = 'celebrate'; S.t = 0; S.celebStyle = nextCelebStyle(); } else endSetPiece(false); } return; }
  if(S.phase === 'celebrate'){
    if(Math.random() < dt * 20) parts.push({ type: 'flash', x: Math.random() * W, y: 40 + Math.random() * 200, life: 0.2 + Math.random() * 0.4, max: 0.6 });
    if(Math.random() < dt * 45) parts.push({ x: Math.random() * W, y: -5, vx: (Math.random() - 0.5) * 40, vy: 40 + Math.random() * 60, life: 3, max: 3, col: ['#f6c33b', '#d9262f', '#0f7a3a', '#ffffff', '#1d6fd6'][(Math.random() * 5) | 0], s: 4, g: 20 });
    if(S.celebStyle === 'knee_slide' && S.t > 1.15 && S.t < 2.6 && Math.random() < dt * 36){
      const sxGrass = W / 2 + 40 + Math.min(1, (S.t - 1.15) / 1.2) * 95;
      parts.push({ x: sxGrass - 16, y: 586, vx: -90 - Math.random() * 70, vy: -35 - Math.random() * 65, life: 0.45, max: 0.45, col: Math.random() < 0.72 ? '#34e865' : '#fff9e8', s: 4, g: 190 });
    }
    if(!S.celebDash && S.t > 1.3){ S.celebDash = true; sfx.dash(pick(['long', 'std', 'deep']), 0, 0.5, 1.1); Audio.cheer(0, 0.6); }
    if(!S.celebLand && S.t > 1.9){ S.celebLand = true; flash = 0.5; flashCol = '#f6c33b'; shake(0.3, 6); }
    if(S.t > 3.9) endSetPiece(true);
  }
}

function keeperState(){
  const S = SP; let x = S.k0 + Math.sin(S.clock * 2.2) * 0.35, y = 1.0 + Math.abs(Math.sin(S.clock * 4)) * 0.04, ang = 0, reach = 0;
  if(S.dive && (S.phase === 'flight' || S.phase === 'result' || S.phase === 'celebrate')){
    const e = ease(S.kd), dx = S.dive.x - S.k0; x = S.k0 + dx * e; y = 1.0 + (S.dive.y - 1.0) * e; ang = Math.max(-1.4, Math.min(1.4, dx * 0.55)) * e; reach = e;
  }
  return { x, y, ang, reach };
}
function limbM(g, u, x1, y1, x2, y2, w, c){ g.strokeStyle = c; g.lineWidth = w * u; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1 * u, y1 * u); g.lineTo(x2 * u, y2 * u); g.stroke(); g.lineCap = 'butt'; }
function drawKeeper(g){
  const S = SP, k = keeperState(), z = S.D - 0.4, p = pj(k.x, k.y, z), u = p.s, sh = pj(k.x, 0, z);
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(sh.x, sh.y, u * 0.5, u * 0.09, 0, 0, 6.283); g.fill();
  g.save(); g.translate(p.x, p.y); g.rotate(k.ang);
  const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x * u, y * u, w * u, h * u); };
  R(-0.2, 0.15, 0.14, 0.72, '#e9b48c'); R(0.06, 0.15, 0.14, 0.72, '#e9b48c'); R(-0.21, 0.45, 0.16, 0.42, '#111'); R(0.05, 0.45, 0.16, 0.42, '#111');
  R(-0.24, 0.85, 0.2, 0.08, '#f6c33b'); R(0.04, 0.85, 0.2, 0.08, '#f6c33b'); R(-0.24, 0, 0.48, 0.22, '#111');
  const gk = scene.gk, gd = shade(gk, -0.35); R(-0.25, -0.62, 0.5, 0.64, gk); R(-0.25, -0.32, 0.5, 0.06, gd); R(-0.25, -0.18, 0.5, 0.06, gd);
  const e = k.reach;
  for(const sd of [-1, 1]){ const hx = sd * (0.58 * (1 - e) + 0.22 * e), hy = -0.78 * (1 - e) - 1.28 * e; limbM(g, u, sd * 0.24, -0.55, hx, hy, 0.12, gk); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(hx * u, hy * u, 0.1 * u, 0, 6.283); g.fill(); }
  g.fillStyle = '#e9b48c'; g.beginPath(); g.arc(0, -0.78 * u, 0.14 * u, 0, 6.283); g.fill(); g.fillStyle = '#2a1a10'; g.beginPath(); g.arc(0, -0.83 * u, 0.145 * u, Math.PI, 0); g.fill();
  g.restore();
}
function drawWallMan(g, x, i){
  const S = SP, j = S.wallJ * (0.8 + ((i * 37) % 5) * 0.06), p = pj(x, 1.0 + j, 9.15), u = p.s, sh = pj(x, 0, 9.15);
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(sh.x, sh.y, u * 0.24, u * 0.05, 0, 0, 6.283); g.fill();
  g.save(); g.translate(p.x, p.y); const R = (a, b, w, h, c) => { g.fillStyle = c; g.fillRect(a * u, b * u, w * u, h * u); };
  const k = MATCH.opp, sk = SKINS[i % SKINS.length];
  R(-0.17, 0.15, 0.13, 0.72, sk); R(0.04, 0.15, 0.13, 0.72, sk); R(-0.18, 0.45, 0.15, 0.42, k.socks); R(0.03, 0.45, 0.15, 0.42, k.socks);
  R(-0.19, 0.84, 0.17, 0.08, '#151515'); R(0.02, 0.84, 0.17, 0.08, '#151515'); R(-0.21, 0, 0.42, 0.2, k.shorts);
  R(-0.22, -0.6, 0.44, 0.62, k.shirt);
  if(k.pat === 'hoops'){
    R(-0.22, -0.48, 0.44, 0.12, k.alt); R(-0.22, -0.22, 0.44, 0.12, k.alt);
  } else if(k.pat === 'sash'){
    g.fillStyle = k.alt; g.beginPath();
    g.moveTo(-0.22 * u, -0.6 * u); g.lineTo(-0.08 * u, -0.6 * u);
    g.lineTo(0.22 * u, -0.02 * u); g.lineTo(0.08 * u, -0.02 * u);
    g.closePath(); g.fill();
  } else if(k.pat === 'band'){
    R(-0.22, -0.40, 0.44, 0.16, k.alt);
  } else if(k.pat){
    R(-0.15, -0.6, 0.07, 0.6, k.alt); R(0.04, -0.6, 0.07, 0.6, k.alt);
  }
  R(-0.22, -0.6, 0.06, 0.5, k.sleeve || shade(k.shirt, -0.2)); R(0.16, -0.6, 0.06, 0.5, k.sleeve || shade(k.shirt, -0.2)); R(-0.13, -0.06, 0.26, 0.1, sk);
  g.fillStyle = sk; g.beginPath(); g.arc(0, -0.74 * u, 0.12 * u, 0, 6.283); g.fill(); g.fillStyle = ['#2a1a10', '#6b4426', '#111', '#8a5a34'][i % 4]; g.beginPath(); g.arc(0, -0.79 * u, 0.125 * u, Math.PI, 0); g.fill();
  g.restore();
}
function drawSPBall(g){
  const S = SP, b = S.ball, p = pj(b.x, b.y, b.z), r = Math.max(2, p.s * 0.11), sh = pj(b.x, 0, b.z);
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(sh.x, sh.y, r * 1.1, r * 0.35, 0, 0, 6.283); g.fill();
  g.save(); g.translate(p.x, p.y); g.rotate(S.phase === 'flight' ? S.clock * 20 : 0); ballPix(g, r); g.restore();
}
function shooterPos(){ const S = SP; let x = S.bx - 1.1, z = -1.4; if(S.phase === 'runup'){ const e = ease(S.t / 0.34); x += 0.75 * e; z += 1.15 * e; } else if(S.phase !== 'aim' && S.phase !== 'intro'){ x = S.bx - 0.35; z = -0.25; } return { x, z }; }
function drawShooter(g){
  const S = SP; if(S.phase === 'celebrate') return; const q = shooterPos(), p = pj(q.x, 0, q.z), cs = p.s * 1.85 / 38;
  let pose = 'stand'; if(S.phase === 'runup') pose = (Math.floor(S.t * 12) % 2) ? 'runA' : 'runB'; else if(S.phase === 'flight' && S.t < 0.35) pose = 'kick';
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(p.x, p.y, cs * 6, cs * 1.6, 0, 0, 6.283); g.fill();
  g.imageSmoothingEnabled = false; g.drawImage(SPR_BACK[pose], p.x - (OX + 5) * cs, p.y - (OY + 38) * cs, CW * cs, CH * cs);
  if(S.phase === 'aim' || S.phase === 'intro'){
    smallText(g, getPlayerBackName() + ' #' + getPlayerShirtNum(), p.x, p.y + 16, 11, '#ffe44d');
  }
}
function drawNet(g){
  const S = SP, D = S.D, zb = (x, y) => D + 1.8 + S.rip * 0.9 * Math.exp(-((x - S.ix) ** 2) / 1.5 - ((y - S.iy) ** 2) / 0.8);
  g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1;
  for(let i = 0; i <= 16; i++){ const x = -GW + i * GW * 2 / 16; g.beginPath(); let q = pj(x, 0, zb(x, 0)); g.moveTo(q.x, q.y); for(let y = 0.4; y < 1.61; y += 0.4){ q = pj(x, y, zb(x, y)); g.lineTo(q.x, q.y); } q = pj(x, GH, D); g.lineTo(q.x, q.y); g.stroke(); }
  for(let y = 0; y < 1.61; y += 0.4){ g.beginPath(); for(let i = 0; i <= 16; i++){ const x = -GW + i * GW * 2 / 16, q = pj(x, y, zb(x, y)); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); } g.stroke(); }
  for(const sx of [-GW, GW]) for(let k = 0; k <= 1.001; k += 0.25){ const a = pj(sx, 0, D + k * 1.8), b = pj(sx, GH - (GH - 1.6) * k, D + k * 1.8); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
}
function drawPosts(g){
  const S = SP, D = S.D, a = pj(-GW, 0, D), b = pj(-GW, GH, D), c = pj(GW, GH, D), d = pj(GW, 0, D);
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(2, a.s * 0.12); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.stroke();
}

function drawSetPiece(g){
  const S = SP, th = scene, pen = S.kind === 'pen';
  g.save(); if(shakeT > 0) g.translate((Math.random() - 0.5) * shakeMag, (Math.random() - 0.5) * shakeMag);
  const sky = g.createLinearGradient(0, 0, 0, S.hy); sky.addColorStop(0, th.sky[0]); sky.addColorStop(1, th.sky[1]); g.fillStyle = sky; g.fillRect(0, 0, W, H);
  for(const p of parts) if(p.back){ g.globalAlpha = Math.max(0, p.life / p.max); g.fillStyle = p.col; g.fillRect(p.x, p.y, p.s, p.s); } g.globalAlpha = 1;
  const bz = S.D + 5, bt = pj(0, 1.0, bz), bb = pj(0, 0, bz), celeb = S.phase === 'celebrate' || (S.phase === 'result' && S.shot && S.shot.res === 'goal');
  const st = th.stands, sh = bt.y - 34;
  for(let i = 0; i < Math.ceil(W / 20); i++){ const dy = celeb ? Math.max(0, Math.sin(S.clock * 9 - i * 0.6)) * -9 : 0; g.drawImage(st, (i % 20) * 20, 0, 20, 170, i * 20, 34 + dy, 20, sh); }
  if(th.night) for(const lx of [36, W - 36]){ const gl = g.createRadialGradient(lx, 30, 3, lx, 30, 80); gl.addColorStop(0, 'rgba(255,248,214,.7)'); gl.addColorStop(1, 'rgba(255,248,214,0)'); g.fillStyle = gl; g.fillRect(lx - 80, 0, 160, 110); g.fillStyle = '#fffbe6'; g.fillRect(lx - 14, 22, 28, 12); }
  for(const p of parts) if(p.type === 'flash'){ g.fillStyle = 'rgba(255,255,255,' + Math.min(1, p.life * 4) + ')'; g.beginPath(); g.arc(p.x, p.y, 2.6, 0, 6.283); g.fill(); }
  g.fillStyle = '#0c0f0d'; g.fillRect(0, bt.y, W, bb.y - bt.y);
  g.fillStyle = th.led; g.font = '600 ' + Math.max(9, Math.round((bb.y - bt.y) * 0.62)) + 'px ' + FONT_U; g.textBaseline = 'middle'; g.textAlign = 'left';
  const txt = celeb ? I18n.t('ledGoal') : th.board, mw = g.measureText(txt).width || 400, o = (S.clock * 40) % mw;
  for(let x = -o; x < W; x += mw) g.fillText(txt, x, (bt.y + bb.y) / 2); g.textBaseline = 'alphabetic';
  g.fillStyle = th.pitch[0]; g.fillRect(0, bb.y, W, H - bb.y);
  let alt = 0; for(let z = bz; z > S.zc + 0.8; z -= 2.5){ const y1 = pj(0, 0, z).y, y2 = Math.min(H, pj(0, 0, Math.max(S.zc + 0.8, z - 2.5)).y); if(alt++ % 2){ g.fillStyle = th.pitch[1]; g.fillRect(0, y1, W, y2 - y1); } }
  if(th.night){ g.fillStyle = 'rgba(4,10,24,.15)'; g.fillRect(0, bb.y, W, H - bb.y); }
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2; const D = S.D;
  seg(g, -40, D, 40, D); seg(g, -9.16, D, -9.16, D - 5.5); seg(g, 9.16, D, 9.16, D - 5.5); seg(g, -9.16, D - 5.5, 9.16, D - 5.5);
  seg(g, -20.16, D, -20.16, D - 16.5); seg(g, 20.16, D, 20.16, D - 16.5); seg(g, -20.16, D - 16.5, 20.16, D - 16.5);
  g.beginPath(); let first = true; for(let a = -0.92; a <= 0.921; a += 0.05){ const x = Math.sin(a) * 9.15, z = D - 11 - Math.cos(a) * 9.15; if(z < S.zc + 0.8) continue; const q = pj(x, 0, z); first ? g.moveTo(q.x, q.y) : g.lineTo(q.x, q.y); first = false; } g.stroke();
  if(!pen){ const q = pj(0, 0, D - 11); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(q.x, q.y, q.s * 0.12, q.s * 0.04, 0, 0, 6.283); g.fill(); }
  const inNet = S.ball.z > S.D;
  if(inNet) drawSPBall(g);
  drawNet(g); drawPosts(g);
  const ents = [{ z: S.D - 0.4, f: () => drawKeeper(g) }];
  if(!pen) S.wall.men.forEach((x, i) => ents.push({ z: 9.15, f: () => drawWallMan(g, x, i) }));
  if(!inNet) ents.push({ z: S.ball.z + 0.01, f: () => drawSPBall(g) });
  ents.push({ z: shooterPos().z, f: () => drawShooter(g) });
  ents.sort((a, b) => b.z - a.z).forEach(e => e.f());
  if(S.phase === 'aim' && S.traj){
    g.fillStyle = 'rgba(255,255,255,.9)';
    for(let n = 1; n <= 30; n++){ const b = ballAt(S.traj, n / 30), q = pj(b.x, b.y, b.z); g.beginPath(); g.arc(q.x, q.y, Math.max(1.6, q.s * 0.04), 0, 6.283); g.fill(); }
    const e = ballAt(S.traj, 1), tq = pj(e.x, e.y, e.z); g.strokeStyle = '#f6c33b'; g.lineWidth = 2; g.beginPath(); g.arc(tq.x, tq.y, 9, 0, 6.283); g.moveTo(tq.x - 14, tq.y); g.lineTo(tq.x + 14, tq.y); g.moveTo(tq.x, tq.y - 14); g.lineTo(tq.x, tq.y + 14); g.stroke();
  }
  if(S.phase === 'celebrate'){
    const stMode = S.celebStyle || 'siuuu';
    const q = shooterPos(), p0 = pj(q.x, 0, q.z), cs0 = p0.s * 1.85 / 38, k = S.t;
    let x = W / 2 + 120, y = 588, cs = cs0 * 1.15, spr = SPR.dash, sx = 1, jump = 0, rot = 0;
    if(k < 1.2){
      const e = k / 1.2;
      const targetX = stMode === 'knee_slide' ? (W / 2 + 35) : (W / 2 + 120);
      x = p0.x + (targetX - p0.x) * e; y = p0.y + (588 - p0.y) * e; cs = cs0 * (1 + 0.15 * e);
      spr = (Math.floor(k * 10) % 2) ? SPR.kick : SPR.idle;
    } else if(stMode === 'knee_slide'){
      const sl = Math.min(1, (k - 1.2) / 1.3);
      x = W / 2 + 35 + (1 - Math.pow(1 - sl, 2.2)) * 105;
      spr = SPR.kneeSlide;
    } else if(stMode === 'arms_crossed'){
      spr = SPR.crossed;
      const gl = g.createRadialGradient(x, y - 48, 8, x, y - 48, 68);
      gl.addColorStop(0, 'rgba(130,248,255,.45)'); gl.addColorStop(1, 'rgba(72,245,226,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(x, y - 48, 68, 0, 6.283); g.fill();
    } else if(stMode === 'backflip'){
      if(k < 2.0){ const e = (k - 1.2) / 0.8; jump = Math.sin(e * Math.PI) * 96; rot = -e * Math.PI * 2; spr = SPR.flap; }
      else spr = SPR.dash;
    } else if(stMode === 'crown_bow'){
      spr = k < 2.3 ? SPR.calma : SPR.bow;
    } else {
      if(k < 1.9){ const e = (k - 1.2) / 0.7; jump = Math.sin(e * Math.PI) * 90; sx = Math.cos(e * Math.PI * 2); spr = SPR.flap; }
      else spr = SPR.dash;
    }
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x, y, cs * 7 * (1 - jump / 200), cs * 1.8, 0, 0, 6.283); g.fill();
    g.save(); g.translate(x, y - jump); if(rot) g.rotate(rot); g.scale(Math.abs(sx) < 0.1 ? 0.1 * (sx < 0 ? -1 : 1) : sx, 1); g.imageSmoothingEnabled = false; g.drawImage(spr, -(OX + 5) * cs, -(OY + 38) * cs, CW * cs, CH * cs); g.restore();
    smallText(g, '#' + getPlayerShirtNum() + ' ' + getPlayerBackName(), x, y + 16, 12.5, '#ffe44d');
  }
  for(const p of parts){
    if(p.back || p.type === 'flash' || p.type === 'ghost') continue;
    const pk = Math.max(0, p.life / p.max);
    if(p.type === 'confetti'){
      g.save(); g.globalAlpha = Math.min(1, pk * 1.8); g.translate(p.x, p.y); g.rotate(p.rot || 0);
      g.scale(1, Math.max(0.2, Math.abs(Math.cos((p.rot || 0) * 2.1))));
      g.fillStyle = p.col; g.fillRect(-(p.w || 7) * 0.5, -(p.h || 3.5) * 0.5, p.w || 7, p.h || 3.5);
      g.restore(); continue;
    }
    if(p.type === 'star'){ g.globalAlpha = pk; drawStar4(g, p.x, p.y, (p.s || 4) * (0.5 + pk * 0.6), p.col); continue; }
    if(!p.s) continue;
    g.globalAlpha = Math.max(0, Math.min(1, pk * 2)); g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.textAlign = 'center';
  for(const tx of texts){ g.globalAlpha = Math.min(1, tx.life / tx.max * 1.6); g.font = tx.size + 'px ' + FONT_D; g.lineWidth = 3; g.strokeStyle = 'rgba(6,19,12,.82)'; g.strokeText(tx.text, tx.x, tx.y); g.fillStyle = tx.col; g.fillText(tx.text, tx.x, tx.y); }
  g.globalAlpha = 1;
  g.restore();

  // Overlay UI
  g.textAlign = 'center';
  g.fillStyle = 'rgba(11,17,13,.78)'; rr(g, W / 2 - 104, 80, 208, 26, 13); g.fill(); g.font = '600 12px ' + FONT_U; g.fillStyle = '#f6c33b';
  g.fillText(I18n.t('spPointsTag', { type: I18n.t(pen ? 'spPenalty' : 'spFreeKick'), pts: pen ? '+10' : '+15' }), W / 2, 97);
  smallText(g, TOUR.me.code + ' ' + MATCH.goals + ' – 0 ' + MATCH.opp.code, W / 2, 124, 11, '#fff7df');
  if(S.phase === 'intro'){
    const k = Math.min(1, S.t / 0.3); g.save(); g.translate(W / 2, 180); g.scale(0.6 + k * 0.4, 0.6 + k * 0.4);
    bigText(g, I18n.t(S.revive ? 'reviveTitle' : (pen ? 'spIntroPen' : 'spIntroFk')), 0, 0, S.revive ? 48 : 60, '#f6c33b', 10); g.restore();
    g.font = '600 14px ' + FONT_U; g.fillStyle = '#fff7df'; g.fillText(I18n.t(pen ? 'spTimePen' : 'spTimeFk'), W / 2, 214);
  }
  if(S.phase === 'aim'){
    const tl = Math.ceil(S.timer), warn = S.timer < 2; g.fillStyle = 'rgba(11,17,13,.78)'; g.beginPath(); g.arc(38, 40, 24, 0, 6.283); g.fill();
    g.strokeStyle = warn ? '#ff4b55' : '#f6c33b'; g.lineWidth = 4; g.beginPath(); g.arc(38, 40, 24, -Math.PI / 2, -Math.PI / 2 + 6.283 * S.timer / (pen ? 6 : 10)); g.stroke();
    g.font = '24px ' + FONT_D; g.fillStyle = warn ? '#ff4b55' : '#fff7df'; g.fillText(tl, 38, 49);
    const bx = W - 30, by = 330, bh = 210; g.fillStyle = 'rgba(11,17,13,.78)'; rr(g, bx - 6, by - 24, 32, bh + 34, 8); g.fill();
    g.fillStyle = 'rgba(43,212,107,.35)'; g.fillRect(bx, by + bh * (1 - 0.9), 20, bh * 0.4); g.fillStyle = 'rgba(255,75,85,.35)'; g.fillRect(bx, by, 20, bh * 0.1);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(bx, by, 20, bh);
    const pw = S.hold ? S.power : 0; g.fillStyle = pw > 0.9 ? '#ff4b55' : pw > 0.5 ? '#2bd46b' : '#f6c33b'; g.fillRect(bx, by + bh * (1 - pw), 20, bh * pw); g.fillStyle = '#fff7df'; g.fillRect(bx - 4, by + bh * (1 - pw) - 1.5, 28, 3);
    g.font = '600 11px ' + FONT_U; g.textAlign = 'center'; g.fillText(Math.round(pw * 100) + '%', bx + 10, by + bh + 16);
    g.font = '600 10px ' + FONT_U; g.fillStyle = '#fff7df'; g.fillText(I18n.t('spPower'), bx + 10, by - 10);
    g.font = '600 13px ' + FONT_U; g.fillStyle = '#fff7df'; g.strokeStyle = 'rgba(11,17,13,.85)'; g.lineWidth = 4;
    const h1 = !S.hold ? I18n.t('spHintHold') : (!S.locked && !S.kb ? I18n.t('spHintDrag') : I18n.t('spHintRelease'));
    const h2 = I18n.t(pen ? 'spTipPen' : 'spTipFk');
    g.strokeText(h1, W / 2, 604); g.fillText(h1, W / 2, 604); g.font = '500 11.5px ' + FONT_U; g.strokeText(h2, W / 2, 622); g.fillText(h2, W / 2, 622);
  }
  if(flash > 0){ g.globalAlpha = Math.max(0, flash) * 0.6; g.fillStyle = flashCol; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
}

/* ================= UI & INPUT ================= */
function refreshLangUI(){
  const cur = I18n.getLang();
  $('langTxt').textContent = cur.toUpperCase();
}

function refreshComUI(){
  const cur = Audio.getComMode();
  document.querySelectorAll('#segCom [data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === cur)));
}

function refreshMenuStats(){
  syncAllWallets();
  $('menuStats').innerHTML = I18n.t('menuBestHtml', { best, coins: CAREER.coins || 0, diamonds: CAREER.diamonds || 0 });
  const claimable = countClaimableAch();
  if($('menuTrophyDot')) $('menuTrophyDot').hidden = claimable <= 0;
  if($('btnMenuVipBox')){
    $('btnMenuVipBox').hidden = unopenedVipBoxes <= 0;
    if($('menuVipBoxNum')) $('menuVipBoxNum').textContent = '×' + unopenedVipBoxes;
  }
  // Sync compact Pre-Match Boost chips on Main Menu
  const coins = CAREER.coins || 0;
  PRE_BOOSTS.forEach(b => {
    const idMap = { shield: 'mBoostShield', headstart: 'mBoostHeadstart', magnet: 'mBoostMagnet' };
    const el = $(idMap[b.id]);
    if(!el) return;
    const armed = !!(SHOP.boosts && SHOP.boosts[b.id]);
    const canAfford = coins >= b.cost;
    el.classList.toggle('armed', armed);
    el.classList.toggle('cant', !armed && !canAfford);
    el.disabled = armed || !canAfford;
    const costEl = el.querySelector('.bc-cost');
    if(costEl) costEl.textContent = armed ? '✓' : ('🪙' + b.cost);
  });
}

function buyPreBoost(boostId){
  const b = PRE_BOOSTS.find(x => x.id === boostId);
  if(!b) return;
  SHOP.boosts = SHOP.boosts || { shield: false, headstart: false, magnet: false };
  if(SHOP.boosts[b.id]) return;
  if((CAREER.coins || 0) < b.cost) return;
  CAREER.coins -= b.cost;
  saveCurrencies();
  SHOP.boosts[b.id] = true;
  saveShop();
  sfx.gift();
  if(modalOpen) spawnShopBurst(162, 155, '#42f578', 22);
  refreshMenuStats();
  if(state === 'over') renderGameOverUI();
  if(modalOpen) renderModal();
}

function spinLuckyPack(){
  if((CAREER.coins || 0) < LUCKY_PACK_COST) return;
  CAREER.coins -= LUCKY_PACK_COST;
  saveCurrencies();
  const r = Math.random();
  if(r < 0.15){
    // 15% JACKPOT: 1 Mystery VIP Box!
    addUnopenedVipBoxes(1);
    lastLuckyResult = { kind: 'vipbox', text: I18n.t('luckyWinVipBox') };
    if(sfx.vipBurst) sfx.vipBurst(); else if(sfx.diamond) sfx.diamond(); else sfx.gift();
    spawnShopBurst(162, 148, '#ffd426', 28);
    spawnShopBurst(162, 148, '#d878ff', 22);
  } else if(r < 0.45){
    // 30% Random Pre-Match Boost (or fallback cashback if all 3 armed)
    const unarmed = PRE_BOOSTS.filter(b => !(SHOP.boosts && SHOP.boosts[b.id]));
    if(unarmed.length){
      const picked = pick(unarmed);
      SHOP.boosts[picked.id] = true; saveShop();
      lastLuckyResult = { kind: 'boost', text: I18n.t('luckyWinBoost', { name: I18n.t(picked.nameKey) }) };
      sfx.gift();
      spawnShopBurst(162, 152, '#42f578', 22);
    } else {
      const cash = 450;
      addCoins(cash, null, null, true);
      lastLuckyResult = { kind: 'coins', text: I18n.t('luckyWinCoins', { n: cash }) };
      sfx.gift();
      spawnShopBurst(162, 152, '#ffd426', 22);
    }
  } else if(r < 0.75){
    // 30% Coin Cashback (300 - 900 Coins)
    const cash = pick([300, 400, 500, 700, 900]);
    addCoins(cash, null, null, true);
    lastLuckyResult = { kind: 'coins', text: I18n.t('luckyWinCoins', { n: cash }) };
    sfx.gift();
    spawnShopBurst(162, 152, '#ffd426', 24);
  } else {
    // 25% Super Combo: Boost + Coin Cashback
    const unarmed = PRE_BOOSTS.filter(b => !(SHOP.boosts && SHOP.boosts[b.id]));
    const picked = unarmed.length ? pick(unarmed) : null;
    if(picked){ SHOP.boosts[picked.id] = true; saveShop(); }
    const cash = picked ? 200 : 500;
    addCoins(cash, null, null, true);
    lastLuckyResult = {
      kind: 'combo',
      text: picked
        ? I18n.t('luckyWinCombo', { name: I18n.t(picked.nameKey), n: cash })
        : I18n.t('luckyWinCoins', { n: cash })
    };
    sfx.gift();
    spawnShopBurst(162, 150, '#48f5e2', 24);
  }
  refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  if(modalOpen) renderModal();
}

/* ---------- Subway Surfers Shop Modal (Live Showcase + 5 Colored Tabs) ---------- */
let modalOpen = false, shopTab = 'kits';
const shopFilters = { kits: 'all', balls: 'all', trophies: 'all', vip: 'all' };
let previewSkin = SHOP.skin, previewBall = SHOP.ball, previewTrophy = SHOP.trophy;
let previewVipId = VIP_ITEMS[0].id, lastVipDraw = null;
let shopT = 0, shopVfxT = 0, shopBallVfxT = 0, shopLastBounce = 0;
let shopParts = [];
const shopSprCache = {};

function coinCoverInfo(cost){
  const coins = CAREER.coins || 0, dias = CAREER.diamonds || 0;
  if(coins >= cost) return { ok: true, direct: true, needDia: 0 };
  const needDia = Math.ceil((cost - coins) / DIAMOND_VALUE);
  return { ok: dias >= needDia, direct: false, needDia };
}

function payCoinsWithCover(cost){
  const info = coinCoverInfo(cost);
  if(!info.ok) return null;
  if(!info.direct && info.needDia > 0){
    CAREER.diamonds = Math.max(0, (CAREER.diamonds || 0) - info.needDia);
    CAREER.coins = (CAREER.coins || 0) + info.needDia * DIAMOND_VALUE;
  }
  CAREER.coins = Math.max(0, (CAREER.coins || 0) - cost);
  saveCurrencies();
  return info;
}

const UPG_ICONS = {
  turbo: '<path d="M13 2L4 14h6l-1 8 9-12h-6z"/>',
  magnet: '<path d="M5 3h4v9a3 3 0 0 0 6 0V3h4v9a7 7 0 0 1-14 0V3zm0 3h4V3H5v3zm10 0h4V3h-4v3z"/>',
  shield: '<path d="M12 2L4 5v6c0 5.2 3.4 9.7 8 11 4.6-1.3 8-5.8 8-11V5l-8-3zm0 4l4 1.6V11c0 3.2-1.8 6-4 7.1-2.2-1.1-4-3.9-4-7.1V7.6L12 6z"/>',
  coins: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5c0-1.1 1.1-1.8 2.5-1.8s2.5.7 2.5 1.8c0 1.4-1.5 1.8-2.5 2.1-1 .3-2.5.7-2.5 2.1 0 1.1 1.1 1.8 2.5 1.8s2.5-.7 2.5-1.8" stroke="#8a4b00" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  headstart: '<path d="M12 2c3.5 2.5 5 6.5 5 11l2 2v3l-4-1.5L12 21l-3-4.5L5 18v-3l2-2c0-4.5 1.5-8.5 5-11zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>',
  shot: '<circle cx="12" cy="12" r="8" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'
};

function getShopSprites(skinId){
  const me = (TOUR && TOUR.me) || makeTeamFromCustom(false);
  const num = getPlayerShirtNum();
  const def = getSkinDef(skinId);
  const kit = def.kit ? Object.assign({}, me, def.kit) : me;
  const key = skinId + ':' + num + ':' + kit.shirt + ':' + (kit.alt || '') + ':' + (kit.pat || '') + ':' + kit.shorts;
  if(!shopSprCache[key]){
    const opt = Object.assign({ kit, shirtNum: num }, def.opt || {});
    shopSprCache[key] = {
      idle: buildSprite(POSES.idle, opt),
      flap: buildSprite(POSES.flap, opt),
      holdIdle: buildSprite(HOLD_POSES.idle, opt),
      holdFlap: buildSprite(HOLD_POSES.flap, opt)
    };
  }
  return shopSprCache[key];
}

function pushShopPart(p){
  if(shopParts.length >= 75) shopParts.shift();
  shopParts.push(p);
}

function spawnShopBurst(x, y, col, n){
  for(let i = 0; i < (n || 14); i++){
    const a = Math.random() * 6.283, v = 45 + Math.random() * 110;
    pushShopPart({ type: i % 3 === 0 ? 'star' : 'sq', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 25, life: 0.55, max: 0.55, col, s: 4 + Math.random() * 2.5, g: 120 });
  }
}

function emitShopBallTrail(x, y, id){
  if(id === 'classic'){
    pushShopPart({ type: 'sq', x, y, vx: (Math.random() - 0.5) * 28, vy: 20 + Math.random() * 25, life: 0.25, max: 0.25, col: 'rgba(255,255,255,.65)', s: 2.6, g: 0 });
  } else if(id === 'fire'){
    pushShopPart({ type: 'flame', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 45, vy: -38 - Math.random() * 52, rot: -1.4, life: 0.42, max: 0.42, col: Math.random() < 0.5 ? '#ff5500' : '#ffb703', s: 8.5, g: -70 });
    if(Math.random() < 0.45) pushShopPart({ type: 'star', x, y, vx: (Math.random() - 0.5) * 40, vy: -45, life: 0.38, max: 0.38, col: '#ffe875', s: 3.5, g: -25 });
  } else if(id === 'volt'){
    pushShopPart({ type: 'zigzag', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, rot: (Math.random() - 0.5) * 1.4, life: 0.24, max: 0.24, col: Math.random() < 0.4 ? '#ffffff' : '#38c6ff', s: 15, g: 0 });
  } else if(id === 'frost'){
    if(Math.random() < 0.55) pushShopPart({ type: 'snowflake', x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 32, vy: 18 + Math.random() * 28, rot: Math.random() * 6.28, life: 0.58, max: 0.58, col: '#e6ffff', s: 6.2, g: 24 });
    else pushShopPart({ type: 'iceShard', x: x + (Math.random() - 0.5) * 12, y, vx: (Math.random() - 0.5) * 45, vy: 22 + Math.random() * 30, rot: Math.random() * 6.28, life: 0.44, max: 0.44, col: '#5ce6ff', s: 7.5, g: 16 });
  } else if(id === 'gold'){
    pushShopPart({ type: 'ribbon', x, y, vx: (Math.random() - 0.5) * 35, vy: 18, life: 0.4, max: 0.4, col: '#ffd426', s: 13, g: 0 });
    pushShopPart({ type: 'star', x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 40, vy: -20 + Math.random() * 40, life: 0.48, max: 0.48, col: Math.random() < 0.4 ? '#fff8cc' : '#ffd426', s: 5.5, g: 15 });
  } else if(id === 'plasma'){
    pushShopPart({ type: 'pixelGrid', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 12, vx: (Math.random() - 0.5) * 36, vy: 12, life: 0.38, max: 0.38, col: Math.random() < 0.5 ? '#00f5ff' : '#d24dff', s: 7, g: 0 });
    if(Math.random() < 0.45) pushShopPart({ type: 'holo', x, y, vx: (Math.random() - 0.5) * 20, vy: 10, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#c74bff' : '#00f5ff', s: 10, g: 0 });
  } else if(id === 'galaxy'){
    pushShopPart({ type: 'star', x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 42, vy: (Math.random() - 0.5) * 42, life: 0.55, max: 0.55, col: pick(['#ffffff', '#c77dff', '#72efdd', '#ffd166']), s: 4.8, g: 0 });
    if(Math.random() < 0.48) pushShopPart({ type: 'smoke', x, y, vx: (Math.random() - 0.5) * 24, vy: (Math.random() - 0.5) * 24, life: 0.48, max: 0.48, col: 'rgba(140,70,235,.38)', s: 7.5, g: 0 });
  } else if(id === 'diamond'){
    pushShopPart({ type: 'prism', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 42, vy: (Math.random() - 0.5) * 38, rot: Math.random() * 6.28, life: 0.5, max: 0.5, col: '#48f5e2', s: 6.5, g: 10 });
  } else if(id === 'dragon'){
    pushShopPart({ type: 'dragonSeg', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 42, vy: -22 + Math.random() * 44, life: 0.42, max: 0.42, col: '#ff3b1f', s: 11, g: -25 });
  } else if(id === 'supernova_core'){
    pushShopPart({ type: 'flame', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 12, vx: (Math.random() - 0.5) * 46, vy: -24 + Math.random() * 42, rot: -1.2, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#ffe44d' : '#ff52d9', s: 8.5, g: 0 });
    pushShopPart({ type: 'star', x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 45, vy: -22 + Math.random() * 44, life: 0.52, max: 0.52, col: pick(['#ffffff', '#ffe44d', '#ff52d9']), s: 5.5, g: 0 });
  } else if(id === 'void_lightning'){
    pushShopPart({ type: 'zigzag', x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 65, vy: (Math.random() - 0.5) * 65, rot: (Math.random() - 0.5) * 1.4, life: 0.25, max: 0.25, col: Math.random() < 0.45 ? '#ffe44d' : '#c74bff', s: 16, g: 0 });
    if(Math.random() < 0.45) pushShopPart({ type: 'rift', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, vx: 0, vy: 8, rot: (Math.random() - 0.5) * 1.2, life: 0.38, max: 0.38, col: '#c74bff', s: 14, g: 0 });
  } else if(id === 'retro_leather'){
    pushShopPart({ type: 'smoke', x, y, vx: (Math.random() - 0.5) * 28, vy: 18, life: 0.3, max: 0.3, col: 'rgba(212,154,106,.45)', s: 4.5, g: 12 });
  } else if(id === 'pixel_8bit'){
    pushShopPart({ type: 'pixelGrid', x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 32, vy: 14, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#5ce1ff' : '#ffffff', s: 6, g: 0 });
  } else if(id === 'emerald_leaf' || id === 'sakura_petal'){
    const c1 = id === 'emerald_leaf' ? '#34e865' : '#ff8fab', c2 = id === 'emerald_leaf' ? '#8affb3' : '#ffe5ec';
    pushShopPart({ type: 'petal', x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 34, vy: 16 + Math.random() * 24, rot: Math.random() * 6.28, life: 0.55, max: 0.55, col: Math.random() < 0.5 ? c1 : c2, s: 6.2, g: 16 });
  } else if(id === 'neon_pulse'){
    pushShopPart({ type: 'holo', x, y, vx: 0, vy: 10, life: 0.32, max: 0.32, col: Math.random() < 0.5 ? '#00f5ff' : '#ff2e93', s: 9, g: 0 });
  } else if(id === 'ocean_wave'){
    pushShopPart({ type: 'ribbon', x, y, vx: (Math.random() - 0.5) * 34, vy: 18, life: 0.4, max: 0.4, col: '#38bdf8', s: 12, g: 10 });
  } else if(id === 'toxic_acid' || id === 'ghost_wisp'){
    const col = id === 'toxic_acid' ? 'rgba(163,255,18,.52)' : 'rgba(94,242,214,.46)';
    pushShopPart({ type: 'smoke', x: x + (Math.random() - 0.5) * 10, y, vx: (Math.random() - 0.5) * 28, vy: -16 + Math.random() * 26, life: 0.42, max: 0.42, col, s: 6, g: -15 });
  } else if(id === 'lava_magma'){
    pushShopPart({ type: 'flame', x: x + (Math.random() - 0.5) * 10, y, vx: (Math.random() - 0.5) * 38, vy: -36 - Math.random() * 40, rot: -1.4, life: 0.38, max: 0.38, col: Math.random() < 0.5 ? '#ff5400' : '#ff9500', s: 7.5, g: -55 });
  } else if(id === 'meteor_rock' || id === 'solar_flare'){
    pushShopPart({ type: 'comet', x: x + (Math.random() - 0.5) * 10, y, vx: (Math.random() - 0.5) * 44, vy: -24 + Math.random() * 32, life: 0.4, max: 0.4, col: id === 'solar_flare' ? '#ffd426' : '#ff8c24', s: 14, g: 0 });
  } else if(id === 'crystal_ice'){
    pushShopPart({ type: 'iceShard', x: x + (Math.random() - 0.5) * 12, y, vx: (Math.random() - 0.5) * 40, vy: 18 + Math.random() * 26, rot: Math.random() * 6.28, life: 0.44, max: 0.44, col: '#7fe8ff', s: 7, g: 14 });
  } else if(id === 'royal_ruby' || id === 'prism_infinity'){
    const col = id === 'royal_ruby' ? (Math.random() < 0.5 ? '#ff3366' : '#ffd426') : pick(['#ff5c93', '#ffe44d', '#58fff0', '#c77dff']);
    pushShopPart({ type: 'prism', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 12, vx: (Math.random() - 0.5) * 42, vy: -18 + Math.random() * 38, rot: Math.random() * 6.28, life: 0.48, max: 0.48, col, s: 6.5, g: 8 });
  } else if(id === 'phoenix_heart'){
    pushShopPart({ type: 'feather', x: x + (Math.random() - 0.5) * 12, y, vx: (Math.random() - 0.5) * 40, vy: -24 + Math.random() * 32, life: 0.5, max: 0.5, col: Math.random() < 0.5 ? '#ffd426' : '#ff4d1a', s: 8.5, g: -16 });
  } else if(id === 'blackhole_singularity'){
    pushShopPart({ type: 'rift', x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 12, vx: 0, vy: 6, rot: shopT * 4, life: 0.36, max: 0.36, col: Math.random() < 0.5 ? '#c74bff' : '#48f5e2', s: 12, g: 0 });
  }
}

function updateShopPreview(dt){
  shopT += dt;
  const hasTr = !!getTrophyDef(previewTrophy);
  const px = hasTr ? 132 : 148, pyBase = 178;
  const bounce = Math.abs(Math.sin(shopT * 3.4));
  const py = pyBase - bounce * 18;
  const bx = (hasTr ? 236 : 214) + Math.sin(shopT * 2.2) * 12;
  const by = 142 - Math.abs(Math.sin(shopT * 3.4 + 0.6)) * 58;

  // Trigger jump shockwave / shadow clone / samurai slash at each bounce peak
  const phase = Math.floor(shopT * 3.4 / Math.PI);
  if(phase !== shopLastBounce){
    shopLastBounce = phase;
    if(previewSkin === 'thunder'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.45, max: 0.45, col: '#38c6ff', s: 74, g: 0 });
      pushShopPart({ type: 'zigzag', x: px - 12, y: pyBase + 30, vx: -40, vy: -30, rot: -0.4, life: 0.24, max: 0.24, col: '#7fe8ff', s: 18, g: 0 });
      pushShopPart({ type: 'zigzag', x: px + 12, y: pyBase + 30, vx: 40, vy: -30, rot: 0.4, life: 0.24, max: 0.24, col: '#ffffff', s: 18, g: 0 });
    } else if(previewSkin === 'shadow'){
      pushGhostPart(shopParts, { type: 'ghost', x: px - 22, y: py - 2, skin: previewSkin, life: 0.30, max: 0.30, alpha: 0.28, tint: '#e63946' }, false);
      pushGhostPart(shopParts, { type: 'ghost', x: px - 42, y: py + 4, skin: previewSkin, life: 0.24, max: 0.24, alpha: 0.12, tint: '#4b5678' }, false);
    } else if(previewSkin === 'samurai'){
      pushShopPart({ type: 'slash', x: px + 18, y: py, life: 0.38, max: 0.38, col: '#ff4d6d', s: 56, g: 0 });
    } else if(previewSkin === 'galactic'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.45, max: 0.45, col: '#48f5e2', s: 78, g: 0 });
    } else if(previewSkin === 'sovereign7'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.48, max: 0.48, col: '#ffe44d', s: 82, g: 0 });
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.34, max: 0.34, col: '#fff8d1', s: 52, g: 0 });
    } else if(previewSkin === 'cyber_phantom'){
      pushGhostPart(shopParts, { type: 'ghost', x: px - 22, y: py - 2, skin: previewSkin, life: 0.30, max: 0.30, alpha: 0.28, tint: '#00f5ff' }, false);
      pushGhostPart(shopParts, { type: 'ghost', x: px - 40, y: py + 4, skin: previewSkin, life: 0.24, max: 0.24, alpha: 0.12, tint: '#ff2a9d' }, false);
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.44, max: 0.44, col: '#00f5ff', s: 76, g: 0 });
    } else if(previewSkin === 'celestial_emperor'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.48, max: 0.48, col: '#d878ff', s: 82, g: 0 });
    } else if(previewSkin === 'crimson_knight' || previewSkin === 'solar_striker'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.42, max: 0.42, col: '#ffd426', s: 68, g: 0 });
    } else if(previewSkin === 'inferno_overlord'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.44, max: 0.44, col: '#ff5e14', s: 74, g: 0 });
    } else if(previewSkin === 'astral_monarch'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.44, max: 0.44, col: '#c77dff', s: 74, g: 0 });
    } else if(previewSkin === 'chrono_ace'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.44, max: 0.44, col: '#7fe8ff', s: 74, g: 0 });
    }
  }

  // Continuous premium Kit VFX on stage
  shopVfxT -= dt;
  if(shopVfxT <= 0){
    if(previewSkin === 'royal'){
      shopVfxT = 0.075;
      pushShopPart({ type: 'ribbon', x: px - 18, y: py + (Math.random() - 0.5) * 32, vx: -46, vy: -8 + Math.random() * 16, life: 0.44, max: 0.44, col: '#ffd426', s: 18, g: 0 });
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 56, y: py + (Math.random() - 0.5) * 76, vx: (Math.random() - 0.5) * 24, vy: -22 - Math.random() * 25, life: 0.55, max: 0.55, col: Math.random() < 0.45 ? '#fff8cc' : '#ffd426', s: 5.5, g: 0 });
    } else if(previewSkin === 'shadow'){
      shopVfxT = 0.16;
      pushShopPart({ type: 'sq', x: px + (Math.random() - 0.5) * 44, y: py + (Math.random() - 0.5) * 56, vx: -36 + (Math.random() - 0.5) * 18, vy: -18 - Math.random() * 20, life: 0.34, max: 0.34, col: '#e63946', s: 4, g: 0 });
    } else if(previewSkin === 'inferno'){
      shopVfxT = 0.06;
      pushShopPart({ type: 'flame', x: px + (Math.random() - 0.5) * 52, y: py + 26, vx: (Math.random() - 0.5) * 36, vy: -48 - Math.random() * 44, rot: -1.4, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#ff5e14' : '#ffd426', s: 9.5, g: -45 });
    } else if(previewSkin === 'thunder'){
      shopVfxT = 0.075;
      pushShopPart({ type: 'zigzag', x: px + (Math.random() - 0.5) * 58, y: py + (Math.random() - 0.5) * 72, vx: (Math.random() - 0.5) * 34, vy: (Math.random() - 0.5) * 34, rot: (Math.random() - 0.5) * 1.4, life: 0.22, max: 0.22, col: Math.random() < 0.35 ? '#ffffff' : '#5ce1ff', s: 16, g: 0 });
    } else if(previewSkin === 'samurai'){
      shopVfxT = 0.075;
      pushShopPart({ type: 'petal', x: px + (Math.random() - 0.5) * 58, y: py + (Math.random() - 0.5) * 70, vx: -18 + (Math.random() - 0.5) * 26, vy: 12 + Math.random() * 26, rot: Math.random() * 6.28, life: 0.65, max: 0.65, col: Math.random() < 0.5 ? '#ff8fab' : '#ffe5ec', s: 6.5, g: 12 });
    } else if(previewSkin === 'galactic'){
      shopVfxT = 0.07;
      pushShopPart({ type: 'comet', x: px + (Math.random() - 0.5) * 62, y: py + (Math.random() - 0.5) * 74, vx: -58 - Math.random() * 24, vy: (Math.random() - 0.5) * 24, life: 0.52, max: 0.52, col: pick(['#48f5e2', '#ffd426', '#d878ff', '#ffffff']), s: 15, g: 0 });
    } else if(previewSkin === 'sovereign7'){
      shopVfxT = 0.068;
      pushShopPart({ type: 'ribbon', x: px - 16, y: py + (Math.random() - 0.5) * 34, vx: -50, vy: -10 + Math.random() * 18, life: 0.44, max: 0.44, col: '#ffe44d', s: 20, g: 0 });
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 62, y: py + (Math.random() - 0.5) * 78, vx: (Math.random() - 0.5) * 28, vy: -26 - Math.random() * 24, life: 0.55, max: 0.55, col: Math.random() < 0.45 ? '#fff8cc' : '#ffd426', s: 6, g: 0 });
    } else if(previewSkin === 'cyber_phantom'){
      shopVfxT = 0.08;
      pushShopPart({ type: 'circuit', x: px + (Math.random() - 0.5) * 44, y: py + (Math.random() - 0.5) * 58, vx: -42, vy: 0, rot: Math.random() < 0.5 ? 1 : -1, life: 0.36, max: 0.36, col: Math.random() < 0.5 ? '#00f5ff' : '#ff2a9d', s: 14, g: 0 });
      if(Math.random() < 0.55) pushShopPart({ type: 'pixelGrid', x: px + (Math.random() - 0.5) * 38, y: py + 20, vx: -20, vy: -14, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#00f5ff' : '#ff2a9d', s: 7, g: 0 });
    } else if(previewSkin === 'celestial_emperor'){
      shopVfxT = 0.06;
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 76, y: py + (Math.random() - 0.5) * 82, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 22, life: 0.58, max: 0.58, col: pick(['#ffe44d', '#d878ff', '#ffffff', '#62fff2']), s: 5.8, g: 0 });
    } else if(previewSkin === 'frost_paladin'){
      shopVfxT = 0.095;
      pushShopPart({ type: 'snowflake', x: px + (Math.random() - 0.5) * 60, y: py - 30 + Math.random() * 50, vx: (Math.random() - 0.5) * 20, vy: 20 + Math.random() * 20, rot: Math.random() * 6.28, life: 0.65, max: 0.65, col: '#e0f7ff', s: 5.5, g: 10 });
    } else if(previewSkin === 'emerald_viper'){
      shopVfxT = 0.085;
      pushShopPart({ type: 'petal', x: px + (Math.random() - 0.5) * 56, y: py + (Math.random() - 0.5) * 66, vx: -28 + (Math.random() - 0.5) * 22, vy: 10 + Math.random() * 22, rot: Math.random() * 6.28, life: 0.55, max: 0.55, col: Math.random() < 0.5 ? '#22e584' : '#a7f3d0', s: 6, g: 10 });
    } else if(previewSkin === 'crimson_knight' || previewSkin === 'solar_striker'){
      shopVfxT = 0.09;
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 58, y: py + (Math.random() - 0.5) * 70, vx: (Math.random() - 0.5) * 24, vy: -20 - Math.random() * 20, life: 0.48, max: 0.48, col: previewSkin === 'solar_striker' ? '#ffb703' : '#ffd426', s: 5, g: 0 });
    } else if(previewSkin === 'inferno_overlord'){
      shopVfxT = 0.075;
      pushShopPart({ type: 'flame', x: px + (Math.random() - 0.5) * 52, y: py + 24, vx: (Math.random() - 0.5) * 32, vy: -44 - Math.random() * 36, rot: -1.4, life: 0.4, max: 0.4, col: Math.random() < 0.5 ? '#ff3b1f' : '#ff9500', s: 8, g: -40 });
    } else if(previewSkin === 'astral_monarch'){
      shopVfxT = 0.075;
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 64, y: py + (Math.random() - 0.5) * 74, vx: (Math.random() - 0.5) * 26, vy: -18 - Math.random() * 20, life: 0.55, max: 0.55, col: Math.random() < 0.5 ? '#e0aaff' : '#ffe44d', s: 5.2, g: 0 });
    } else if(previewSkin === 'chrono_ace'){
      shopVfxT = 0.085;
      pushShopPart({ type: 'comet', x: px + (Math.random() - 0.5) * 58, y: py + (Math.random() - 0.5) * 68, vx: -52, vy: (Math.random() - 0.5) * 18, life: 0.42, max: 0.42, col: Math.random() < 0.5 ? '#7fe8ff' : '#ffd426', s: 13, g: 0 });
    } else {
      shopVfxT = 0.2;
    }
  }

  // Continuous Ball VFX on stage
  shopBallVfxT -= dt;
  if(shopBallVfxT <= 0){
    shopBallVfxT = previewBall === 'classic' ? 0.14 : 0.055;
    emitShopBallTrail(bx, by, previewBall);
  }

  for(const p of shopParts){
    p.life -= dt;
    if(p.vx !== undefined){ p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g || 0) * dt; }
    if(p.type === 'petal' || p.type === 'snowflake' || p.type === 'iceShard' || p.type === 'prism') p.rot = (p.rot || 0) + (p.type === 'snowflake' ? 1.8 : 4) * dt;
  }
  shopParts = shopParts.filter(p => p.life > 0);
}

function renderShopPreview(){
  const c = $('shopPreview'); if(!c) return;
  const g = c.getContext('2d'), cw = c.width, ch = c.height;
  g.clearRect(0, 0, cw, ch);

  // Night stadium backdrop
  const bg = g.createLinearGradient(0, 0, 0, ch);
  bg.addColorStop(0, '#091833'); bg.addColorStop(0.65, '#13305e'); bg.addColorStop(1, '#08172b');
  g.fillStyle = bg; g.fillRect(0, 0, cw, ch);

  // Subtle curved stadium crowd arcs & camera flashes
  g.fillStyle = 'rgba(255,255,255,.05)';
  g.fillRect(0, 140, cw, 55);
  for(let i = 0; i < 12; i++){
    const fx = (i * 29 + 15) % cw, fy = 152 + (i % 3) * 14;
    const tw = Math.max(0, Math.sin(shopT * 5 + i * 1.7));
    if(tw > 0.72){ g.fillStyle = 'rgba(255,250,220,' + ((tw - 0.72) * 3) + ')'; g.beginPath(); g.arc(fx, fy, 2.2, 0, 6.283); g.fill(); }
  }

  // Twin volumetric spotlights from top corners
  const sw1 = Math.sin(shopT * 1.1) * 16;
  const sp1 = g.createLinearGradient(40, 0, 160 + sw1, 240);
  sp1.addColorStop(0, 'rgba(130,220,255,.32)'); sp1.addColorStop(1, 'rgba(130,220,255,0)');
  g.fillStyle = sp1;
  g.beginPath(); g.moveTo(22, 0); g.lineTo(64, 0); g.lineTo(228 + sw1, 250); g.lineTo(95 + sw1, 250); g.closePath(); g.fill();

  const sp2 = g.createLinearGradient(cw - 40, 0, 160 - sw1, 240);
  sp2.addColorStop(0, 'rgba(255,224,110,.26)'); sp2.addColorStop(1, 'rgba(255,224,110,0)');
  g.fillStyle = sp2;
  g.beginPath(); g.moveTo(cw - 64, 0); g.lineTo(cw - 22, 0); g.lineTo(225 - sw1, 250); g.lineTo(92 - sw1, 250); g.closePath(); g.fill();

  // Circular pitch pedestal podium
  const podY = 236;
  g.fillStyle = '#071426'; g.beginPath(); g.ellipse(162, podY + 14, 118, 28, 0, 0, 6.283); g.fill();
  const podGr = g.createLinearGradient(44, podY - 24, 280, podY + 24);
  podGr.addColorStop(0, '#1fa84a'); podGr.addColorStop(0.5, '#34d966'); podGr.addColorStop(1, '#148537');
  g.fillStyle = podGr; g.beginPath(); g.ellipse(162, podY, 112, 24, 0, 0, 6.283); g.fill();
  g.strokeStyle = previewSkin === 'galactic' ? '#48f5e2' : previewSkin === 'samurai' ? '#ff4d6d' : previewSkin === 'thunder' ? '#5ce1ff' : previewSkin === 'inferno' ? '#ff8a1f' : previewSkin === 'shadow' ? '#ff3b44' : '#ffd426';
  g.lineWidth = 3; g.beginPath(); g.ellipse(162, podY, 112, 24, 0, 0, 6.283); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1.5;
  g.beginPath(); g.ellipse(162, podY, 64, 13, 0, 0, 6.283); g.stroke();

  const hasTr = !!getTrophyDef(previewTrophy);
  const px = hasTr ? 132 : 148, pyBase = 178;
  const bounce = Math.abs(Math.sin(shopT * 3.4));
  const py = pyBase - bounce * 18;
  const bx = (hasTr ? 236 : 214) + Math.sin(shopT * 2.2) * 12;
  const by = 142 - Math.abs(Math.sin(shopT * 3.4 + 0.6)) * 58;
  const sprs = getShopSprites(previewSkin);
  const spr = hasTr ? (bounce > 0.45 ? sprs.holdFlap : sprs.holdIdle) : (bounce > 0.45 ? sprs.flap : sprs.idle);

  // Shadows on turf podium
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath(); g.ellipse(px, podY - 2, 34 - bounce * 6, 7.5, 0, 0, 6.283); g.fill();
  g.beginPath(); g.ellipse(bx, podY + 2, 16, 4.5, 0, 0, 6.283); g.fill();

  // Clean 2-layer tinted silhouette ghosts behind showcase character (no muddy backdrop circle!)
  for(const p of shopParts){
    if(p.type !== 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    const gs = getShopSprites(p.skin).flap;
    const sil = getTintedSilhouette(gs, p.tint || '#e63946');
    if(!sil) continue;
    g.save();
    g.globalAlpha = k * (p.alpha || 0.24);
    g.imageSmoothingEnabled = false;
    g.drawImage(sil, p.x - 52, p.y - 60, 104, 126);
    g.restore();
  }

  // Live in-place Premium Skin Aura behind player
  if(previewSkin === 'royal'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 68);
    rg.addColorStop(0, 'rgba(255,232,120,.65)'); rg.addColorStop(0.55, 'rgba(255,196,38,.25)'); rg.addColorStop(1, 'rgba(255,196,38,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 68, 0, 6.283); g.fill();
  } else if(previewSkin === 'shadow'){
    // Keep Shadow Striker silhouette crisp without a muddy dark circle behind the kit
  } else if(previewSkin === 'inferno'){
    const rg = g.createRadialGradient(px, py + 32, 10, px, py + 24, 68);
    rg.addColorStop(0, 'rgba(255,215,90,.72)'); rg.addColorStop(0.55, 'rgba(255,95,20,.34)'); rg.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 24, 68, 0, 6.283); g.fill();
    drawPhoenixWings(g, px, py - 4, 1.85, shopT, Math.min(1, bounce * 1.4));
  } else if(previewSkin === 'thunder'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 66);
    rg.addColorStop(0, 'rgba(92,225,255,.55)'); rg.addColorStop(0.6, 'rgba(255,212,38,.22)'); rg.addColorStop(1, 'rgba(56,198,255,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 66, 0, 6.283); g.fill();
  } else if(previewSkin === 'samurai'){
    const rg = g.createRadialGradient(px, py + 4, 10, px, py + 4, 68);
    rg.addColorStop(0, 'rgba(255,143,171,.58)'); rg.addColorStop(0.58, 'rgba(227,32,43,.28)'); rg.addColorStop(1, 'rgba(227,32,43,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 68, 0, 6.283); g.fill();
  } else if(previewSkin === 'galactic'){
    const rg = g.createRadialGradient(px, py + 4, 10, px, py + 4, 74);
    rg.addColorStop(0, 'rgba(72,245,226,.58)'); rg.addColorStop(0.5, 'rgba(155,93,229,.38)'); rg.addColorStop(1, 'rgba(20,10,48,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 74, 0, 6.283); g.fill();
  } else if(previewSkin === 'sovereign7'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 76);
    rg.addColorStop(0, 'rgba(255,244,170,.72)'); rg.addColorStop(0.52, 'rgba(255,204,38,.34)'); rg.addColorStop(1, 'rgba(255,180,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 76, 0, 6.283); g.fill();
    drawFloatingCrown(g, px, py - 68, 1.55, shopT);
  } else if(previewSkin === 'cyber_phantom'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 74);
    rg.addColorStop(0, 'rgba(0,245,255,.52)'); rg.addColorStop(0.52, 'rgba(255,42,157,.38)'); rg.addColorStop(1, 'rgba(20,10,48,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 74, 0, 6.283); g.fill();
  } else if(previewSkin === 'celestial_emperor'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 82);
    rg.addColorStop(0, 'rgba(255,228,92,.62)'); rg.addColorStop(0.5, 'rgba(199,75,255,.42)'); rg.addColorStop(1, 'rgba(20,8,48,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 82, 0, 6.283); g.fill();
    drawCelestialWings(g, px, py - 4, 2.05, shopT);
  } else if(previewSkin === 'frost_paladin'){
    const rg = g.createRadialGradient(px, py + 4, 10, px, py + 4, 62);
    rg.addColorStop(0, 'rgba(186,230,253,.52)'); rg.addColorStop(1, 'rgba(56,189,248,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 62, 0, 6.283); g.fill();
  } else if(previewSkin === 'emerald_viper'){
    const rg = g.createRadialGradient(px, py + 4, 10, px, py + 4, 62);
    rg.addColorStop(0, 'rgba(34,229,132,.48)'); rg.addColorStop(1, 'rgba(16,185,129,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 62, 0, 6.283); g.fill();
  } else if(previewSkin === 'crimson_knight'){
    const rg = g.createRadialGradient(px, py + 4, 10, px, py + 4, 64);
    rg.addColorStop(0, 'rgba(255,212,38,.45)'); rg.addColorStop(0.55, 'rgba(184,29,46,.28)'); rg.addColorStop(1, 'rgba(184,29,46,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 64, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(255,212,38,.58)'; g.lineWidth = 2; g.beginPath(); g.arc(px, py + 4, 48, 0, 6.283); g.stroke();
  } else if(previewSkin === 'solar_striker'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 70);
    rg.addColorStop(0, 'rgba(255,244,170,.65)'); rg.addColorStop(0.55, 'rgba(255,149,0,.30)'); rg.addColorStop(1, 'rgba(255,149,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 70, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(255,212,38,.78)'; g.lineWidth = 2.2; g.beginPath(); g.arc(px, py + 4, 48, 0, 6.283); g.stroke();
  } else if(previewSkin === 'inferno_overlord'){
    const rg = g.createRadialGradient(px, py + 12, 12, px, py + 8, 72);
    rg.addColorStop(0, 'rgba(255,149,0,.62)'); rg.addColorStop(0.55, 'rgba(255,36,36,.32)'); rg.addColorStop(1, 'rgba(120,10,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 8, 72, 0, 6.283); g.fill();
  } else if(previewSkin === 'astral_monarch'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 74);
    rg.addColorStop(0, 'rgba(216,120,255,.58)'); rg.addColorStop(0.55, 'rgba(123,44,191,.30)'); rg.addColorStop(1, 'rgba(20,8,48,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 74, 0, 6.283); g.fill();
    g.save(); g.translate(px, py + 4); g.rotate(shopT * 1.8);
    g.strokeStyle = 'rgba(224,170,255,.78)'; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, 52, 18, 0.25, 0, 6.283); g.stroke();
    drawStar4(g, 50, 5, 5.5, '#ffe44d'); drawStar4(g, -50, -5, 4.5, '#ffffff');
    g.restore();
  } else if(previewSkin === 'chrono_ace'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 72);
    rg.addColorStop(0, 'rgba(127,232,255,.52)'); rg.addColorStop(0.55, 'rgba(255,212,38,.28)'); rg.addColorStop(1, 'rgba(10,30,60,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 72, 0, 6.283); g.fill();
    g.save(); g.translate(px, py + 4);
    g.strokeStyle = 'rgba(127,232,255,.75)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 50, 0, 6.283); g.stroke();
    g.strokeStyle = '#ffd426'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(shopT * 1.4) * 26, Math.sin(shopT * 1.4) * 26);
    g.moveTo(0, 0); g.lineTo(Math.cos(shopT * 5.2) * 40, Math.sin(shopT * 5.2) * 40); g.stroke();
    g.restore();
  }

  // Draw previewed player character (crisp scaled pixel art)
  g.save();
  g.imageSmoothingEnabled = false;
  g.drawImage(spr, px - 52, py - 60, 104, 126);
  g.restore();

  // Draw previewed Handheld Trophy right in the player's extended right hand
  if(hasTr){
    const trBob = Math.sin(shopT * 5.8) * 2 - (bounce > 0.45 ? 2.5 : 0);
    drawHandheldTrophy(g, previewTrophy, px + 38, py - 8 + trBob, 2.55, shopT);
  }

  // Orbiting lightning arcs on Thunder Emperor / Nebula ring on Galactic GOAT
  if(previewSkin === 'thunder'){
    g.save(); g.strokeStyle = '#7fe8ff'; g.lineWidth = 2.2;
    for(let i = 0; i < 3; i++){
      const a = shopT * 9 + i * 2.09;
      const x1 = px + Math.cos(a) * 34, y1 = py + Math.sin(a) * 42;
      const x2 = px + Math.cos(a + 0.55) * 44, y2 = py + Math.sin(a + 0.55) * 48;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo((x1 + x2) / 2 + Math.sin(shopT * 30 + i) * 7, (y1 + y2) / 2); g.lineTo(x2, y2); g.stroke();
    }
    g.restore();
  } else if(previewSkin === 'galactic'){
    g.save(); g.translate(px, py + 4); g.rotate(shopT * 1.6);
    g.strokeStyle = 'rgba(72,245,226,.72)'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, 56, 20, 0.32, 0, 6.283); g.stroke();
    drawStar4(g, Math.cos(shopT * 3) * 52, Math.sin(shopT * 3) * 18, 6, '#ffd426');
    drawStar4(g, -Math.cos(shopT * 3) * 52, -Math.sin(shopT * 3) * 18, 5, '#ffffff');
    g.restore();
  }

  // Draw juggling previewed ball
  g.save();
  g.translate(bx, by);
  g.rotate(shopT * 5.2);
  ballPix(g, 13.5, previewBall);
  g.restore();

  // Render live showcase particles using unified geometric renderer
  for(const p of shopParts){
    if(p.type === 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    if(drawGeoParticle(g, p, true)) continue;
    g.globalAlpha = k; g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalAlpha = 1;
}

function applyCosmeticChange(){
  vipPuzzleUrlCache = {};
  const me = (TOUR && TOUR.me) || makeTeamFromCustom(false);
  const opp = (MATCH && MATCH.opp) || (scene && scene.opp) || generateRandomOpponent(me, false);
  buildKits(me, opp);
  if(state === 'menu' && scene){
    scene.me = me;
    updateSceneLabels(scene);
  }
}

function drawShopPreviews(){
  const customMe = (TOUR && TOUR.me) || makeTeamFromCustom(false);
  const num = getPlayerShirtNum();
  document.querySelectorAll('canvas[data-skin]').forEach(c => {
    const id = c.dataset.skin, def = getSkinDef(id);
    const kit = def.kit ? Object.assign({}, customMe, def.kit) : customMe;
    const spr = buildSprite(POSES.idle, Object.assign({ kit, shirtNum: num }, def.opt || {}));
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    if(def.vfx){
      const auraCol = id === 'celestial_emperor' ? 'rgba(216,120,255,.62)' : id === 'cyber_phantom' ? 'rgba(0,245,255,.58)' : id === 'sovereign7' ? 'rgba(255,224,71,.62)' : id === 'galactic' ? 'rgba(72,245,226,.58)' : id === 'samurai' ? 'rgba(255,120,160,.55)' : id === 'royal' ? 'rgba(255,212,38,.5)' : id === 'shadow' ? 'rgba(230,32,48,.5)' : id === 'inferno' ? 'rgba(255,115,24,.55)' : 'rgba(64,210,255,.55)';
      const gl = g.createRadialGradient(48, 52, 8, 48, 52, 44);
      gl.addColorStop(0, auraCol); gl.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(48, 52, 44, 0, 6.283); g.fill();
      if(id === 'celestial_emperor') drawCelestialWings(g, 48, 46, 1.15, 0.5);
      if(id === 'inferno') drawPhoenixWings(g, 48, 48, 1.05, 0.4, 0.7);
      if(id === 'sovereign7') drawFloatingCrown(g, 48, 12, 0.95, 0.3);
    }
    g.imageSmoothingEnabled = false;
    g.drawImage(spr, 10, 4, 76, 92);
  });
  document.querySelectorAll('canvas[data-ball]').forEach(c => {
    const id = c.dataset.ball, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.save(); g.translate(c.width / 2, c.height / 2); ballPix(g, 22, id); g.restore();
  });
  document.querySelectorAll('canvas[data-trophy]').forEach(c => {
    const id = c.dataset.trophy, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    drawLuxuryTrophy(g, id, c.width * 0.5, c.height * 0.54, c.width / 64, 0.55);
  });
  document.querySelectorAll('canvas[data-cup-style]').forEach(c => {
    const id = c.dataset.cupStyle, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    drawLuxuryTrophy(g, id, c.width * 0.5, c.height * 0.54, c.width / 62, 0.45);
  });
  document.querySelectorAll('canvas[data-vip-puzzle]').forEach(c => {
    const id = c.dataset.vipPuzzle, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    drawVipPuzzleShard(g, id, c.width * 0.5, c.height * 0.5, c.width * 0.90, 0.45);
  });
}

function fmtUpgradeVal(u, lv){
  const v = u.vals[lv];
  if(u.id === 'shield') return I18n.t('sh_lvl_' + lv);
  if(u.id === 'coins') return '+' + Math.round((v - 1) * 100) + '%';
  if(u.id === 'headstart') return v > 0 ? v.toFixed(1) + 's' : '0s';
  if(u.id === 'shot') return '+' + v + ' pt';
  return v;
}

function getBuyState(item, owned, eq, allowUnequip){
  const isDia = item.currency === 'dia';
  const dias = CAREER.diamonds || 0;
  if(eq){
    return {
      afford: true,
      cls: 'equipped' + (allowUnequip ? ' unequip-ok' : ''),
      txt: allowUnequip ? I18n.t('btnEquippedTrophy') : I18n.t('btnEquipped'),
      disabled: !allowUnequip
    };
  }
  if(owned){
    return { afford: true, cls: 'equip', txt: I18n.t('btnEquip'), disabled: false };
  }
  if(isDia){
    const ok = dias >= item.price;
    return { afford: ok, cls: ok ? 'dia-btn' : 'cant', txt: I18n.t('diamondsBadge', { n: item.price }), disabled: !ok };
  }
  const cover = coinCoverInfo(item.price);
  if(cover.direct){
    return { afford: true, cls: '', txt: I18n.t('coinsBadge', { n: item.price }), disabled: false };
  }
  if(cover.ok){
    return { afford: true, cls: 'cover-dia', txt: `🪙${item.price}·💎${cover.needDia}`, disabled: false };
  }
  return { afford: false, cls: 'cant', txt: I18n.t('coinsBadge', { n: item.price }), disabled: true };
}

function itemRarityInfo(item){
  if(item.rarity === 'vip' || item.vip) return { cls: 'r-vip', tier: 'vip', tag: `<span class="vfx-tag vip">${I18n.t('tagVip')}</span>` };
  if(item.rarity === 'legendary' || item.rarity === 'goat' || item.rarity === 'dia' || item.currency === 'dia'){
    const cls = item.currency === 'dia' ? 'r-goat' : 'r-leg';
    return { cls, tier: 'legendary', tag: `<span class="vfx-tag leg">${I18n.t('tagLegend')}</span>` };
  }
  if(item.rarity === 'epic' || item.rarity === 'fx' || item.vfx){
    return { cls: 'r-fx', tier: 'epic', tag: `<span class="vfx-tag fx">${I18n.t('tagEpic')}</span>` };
  }
  if(item.rarity === 'rare'){
    return { cls: 'r-rare', tier: 'rare', tag: `<span class="vfx-tag rare">${I18n.t('tagRare')}</span>` };
  }
  return { cls: 'r-std', tier: 'common', tag: `<span class="vfx-tag common">${I18n.t('tagCommon')}</span>` };
}

function filterShopItems(list, ownedArr, flt){
  if(flt === 'owned') return list.filter(it => ownedArr.includes(it.id));
  if(flt === 'low') return list.filter(it => { const t = itemRarityInfo(it).tier; return t === 'common' || t === 'rare'; });
  if(flt === 'high') return list.filter(it => { const t = itemRarityInfo(it).tier; return t === 'epic' || t === 'legendary'; });
  return list;
}

function renderFilterChips(tab, list, ownedArr){
  const cur = shopFilters[tab] || 'all';
  if(tab === 'vip'){
    const chips = [
      { id: 'all', lbl: `${I18n.t('fltAll')} (${list.length})` },
      { id: 'skin', lbl: `${I18n.t('fltKits')} (${list.filter(x => x.kind === 'skin').length})` },
      { id: 'ball', lbl: `${I18n.t('fltBalls')} (${list.filter(x => x.kind === 'ball').length})` },
      { id: 'trophy', lbl: `${I18n.t('fltTrophies')} (${list.filter(x => x.kind === 'trophy').length})` }
    ];
    return `<div class="shop-filters">${chips.map(c => `<button type="button" class="flt-chip${cur === c.id ? ' on' : ''}" data-shop-filter="${c.id}">${c.lbl}</button>`).join('')}</div>`;
  }
  const ownedCnt = list.filter(it => ownedArr.includes(it.id)).length;
  const lowCnt = list.filter(it => { const t = itemRarityInfo(it).tier; return t === 'common' || t === 'rare'; }).length;
  const highCnt = list.filter(it => { const t = itemRarityInfo(it).tier; return t === 'epic' || t === 'legendary'; }).length;
  const chips = [
    { id: 'all', lbl: `${I18n.t('fltAll')} (${list.length})` },
    { id: 'owned', lbl: `${I18n.t('fltOwned')} (${ownedCnt})` },
    { id: 'low', lbl: `${I18n.t('fltCommonRare')} (${lowCnt})` },
    { id: 'high', lbl: `${I18n.t('fltEpicLeg')} (${highCnt})` }
  ];
  return `<div class="shop-filters">${chips.map(c => `<button type="button" class="flt-chip${cur === c.id ? ' on' : ''}" data-shop-filter="${c.id}">${c.lbl}</button>`).join('')}</div>`;
}

function getVipActionState(v){
  const owned = isVipOwned(v), eq = isVipEquipped(v);
  const allowUnequip = v.kind === 'trophy';
  if(eq){
    return {
      cls: 'equipped' + (allowUnequip ? ' unequip-ok' : ''),
      txt: allowUnequip ? I18n.t('btnEquippedTrophy') : I18n.t('btnEquipped'),
      disabled: !allowUnequip
    };
  }
  if(owned){
    return { cls: 'equip', txt: I18n.t('btnEquip'), disabled: false };
  }
  const cur = getVipShards(v.id);
  if(cur >= v.shards){
    return { cls: 'vip-craft', txt: I18n.t('vipCraftBtn'), disabled: false };
  }
  return { cls: 'cant vip-shard-btn', txt: `${shardMiniBadge(v)}<span>${cur}/${v.shards}</span>`, disabled: true };
}

function applyVipPreview(v){
  if(!v) return;
  previewVipId = v.id;
  if(v.kind === 'skin') previewSkin = v.id;
  else if(v.kind === 'ball') previewBall = v.id;
  else if(v.kind === 'trophy') previewTrophy = v.id;
}

function refreshStageBar(){
  const skinName = I18n.t('skin_' + previewSkin + '_name');
  const ballName = I18n.t('ball_' + previewBall + '_name');
  const badge = $('stageBadge');
  const act = $('stageAction');
  const perkEl = $('stagePerk');

  if(shopTab === 'vip'){
    const v = getVipDef(previewVipId) || VIP_ITEMS[0];
    const eq = isVipEquipped(v);
    const st = getVipActionState(v);
    $('stageName').textContent = getVipName(v);
    $('stageSub').textContent = I18n.t('vipShardProg', { cur: getVipShards(v.id), max: v.shards });
    if(perkEl) perkEl.textContent = getVipPerk(v);
    badge.textContent = eq ? I18n.t('previewActive') : I18n.t('previewTry');
    badge.className = 'stage-badge ' + (eq ? 'eq' : 'try');
    act.hidden = false;
    act.className = 'buy-btn stage-cta ' + st.cls;
    act.disabled = st.disabled;
    act.dataset.stageKind = 'vip'; act.dataset.stageId = v.id;
    act.innerHTML = (eq && v.kind === 'trophy') ? I18n.t('btnUnequip') : st.txt;
  } else if(shopTab === 'balls'){
    const b = getBallDef(previewBall), owned = SHOP.balls.includes(b.id), eq = SHOP.ball === b.id;
    const st = getBuyState(b, owned, eq, false);
    $('stageName').textContent = ballName;
    $('stageSub').textContent = skinName;
    if(perkEl) perkEl.textContent = I18n.t('ball_' + b.id + '_perk');
    badge.textContent = eq ? I18n.t('previewActive') : I18n.t('previewTry');
    badge.className = 'stage-badge ' + (eq ? 'eq' : 'try');
    act.hidden = false;
    act.className = 'buy-btn stage-cta ' + st.cls;
    act.disabled = st.disabled;
    act.dataset.stageKind = 'ball'; act.dataset.stageId = b.id;
    act.textContent = st.txt;
  } else if(shopTab === 'trophies'){
    const trId = previewTrophy || TROPHIES_CATALOG[0].id;
    const tr = getTrophyDef(trId) || TROPHIES_CATALOG[0];
    const owned = SHOP.trophies.includes(tr.id), eq = SHOP.trophy === tr.id;
    const st = getBuyState(tr, owned, eq, true);
    $('stageName').textContent = I18n.t('trophy_' + tr.id + '_name');
    $('stageSub').textContent = skinName + ' · ' + ballName;
    if(perkEl) perkEl.textContent = I18n.t('trophy_' + tr.id + '_perk');
    badge.textContent = eq ? I18n.t('previewActive') : I18n.t('previewTry');
    badge.className = 'stage-badge ' + (eq ? 'eq' : 'try');
    act.hidden = false;
    act.className = 'buy-btn stage-cta ' + st.cls;
    act.disabled = st.disabled;
    act.dataset.stageKind = 'trophy'; act.dataset.stageId = tr.id;
    act.textContent = eq ? I18n.t('btnUnequip') : st.txt;
  } else {
    const s = getSkinDef(previewSkin), owned = SHOP.skins.includes(s.id), eq = SHOP.skin === s.id;
    const st = getBuyState(s, owned, eq, false);
    const trTxt = SHOP.trophy ? ' · ' + I18n.t('trophy_' + SHOP.trophy + '_name') : '';
    $('stageName').textContent = skinName;
    $('stageSub').textContent = ballName + trTxt;
    if(perkEl) perkEl.textContent = I18n.t('skin_' + s.id + '_perk');
    badge.textContent = eq && SHOP.ball === previewBall ? I18n.t('previewActive') : I18n.t('previewTry');
    badge.className = 'stage-badge ' + (eq ? 'eq' : 'try');
    if(shopTab === 'upgrades' || shopTab === 'rewards'){
      act.hidden = true;
    } else {
      act.hidden = false;
      act.className = 'buy-btn stage-cta ' + st.cls;
      act.disabled = st.disabled;
      act.dataset.stageKind = 'skin'; act.dataset.stageId = s.id;
      act.textContent = st.txt;
    }
  }
}

const DIA_SVG_INLINE = '<polygon points="7,3 17,3 22,9 12,21 2,9" fill="#00d4e6" stroke="#d8ffff" stroke-width="1.4" stroke-linejoin="round"/><polygon points="7,3 17,3 15,9 9,9" fill="#b8ffff"/><polygon points="2,9 9,9 12,21" fill="#00a6c2"/><polygon points="9,9 15,9 12,21" fill="#48f5e2"/><polygon points="15,9 22,9 12,21" fill="#0088ad"/>';

function renderModal(){
  const coins = CAREER.coins || 0;
  const diamonds = CAREER.diamonds || 0;
  $('shopCoins').textContent = coins;
  if($('shopDiamonds')) $('shopDiamonds').textContent = diamonds;
  if($('btnQuickD2C')) $('btnQuickD2C').disabled = diamonds < 1;
  document.querySelectorAll('#shopTabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === shopTab)));
  if(shopTab === 'trophies' && !previewTrophy) previewTrophy = SHOP.trophy || TROPHIES_CATALOG[0].id;
  refreshStageBar();
  if(shopTab === 'kits'){
    const allSkins = SKINS_CATALOG.filter(s => !s.vip);
    const flt = shopFilters.kits || 'all';
    const visSkins = filterShopItems(allSkins, SHOP.skins, flt);
    const skinCards = visSkins.length ? visSkins.map(s => {
      const owned = SHOP.skins.includes(s.id), eq = SHOP.skin === s.id, sel = previewSkin === s.id;
      const rInfo = itemRarityInfo(s);
      const st = getBuyState(s, owned, eq, false);
      return `<div class="shop-item ${rInfo.cls}${eq ? ' eq' : ''}${sel ? ' sel' : ''}" data-preview-skin="${s.id}">${rInfo.tag}<canvas width="96" height="96" data-skin="${s.id}"></canvas><b>${I18n.t('skin_' + s.id + '_name')}</b><small>${I18n.t('skin_' + s.id + '_desc')}</small><span class="perk-line">${I18n.t('skin_' + s.id + '_perk')}</span><button type="button" class="buy-btn ${st.cls}" data-buy-skin="${s.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button></div>`;
    }).join('') : `<div class="shop-empty">${I18n.t('shopEmptyFilter')}</div>`;
    $('modalBody').innerHTML = `${renderFilterChips('kits', allSkins, SHOP.skins)}<div class="shop-grid">${skinCards}</div>`;
    drawShopPreviews();
  } else if(shopTab === 'balls'){
    const allBalls = BALLS_CATALOG.filter(b => !b.vip);
    const flt = shopFilters.balls || 'all';
    const visBalls = filterShopItems(allBalls, SHOP.balls, flt);
    const ballCards = visBalls.length ? visBalls.map(b => {
      const owned = SHOP.balls.includes(b.id), eq = SHOP.ball === b.id, sel = previewBall === b.id;
      const rInfo = itemRarityInfo(b);
      const st = getBuyState(b, owned, eq, false);
      return `<div class="shop-item ${rInfo.cls}${eq ? ' eq' : ''}${sel ? ' sel' : ''}" data-preview-ball="${b.id}">${rInfo.tag}<canvas width="96" height="96" data-ball="${b.id}"></canvas><b>${I18n.t('ball_' + b.id + '_name')}</b><small>${I18n.t('ball_' + b.id + '_desc')}</small><span class="perk-line">${I18n.t('ball_' + b.id + '_perk')}</span><button type="button" class="buy-btn ${st.cls}" data-buy-ball="${b.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button></div>`;
    }).join('') : `<div class="shop-empty">${I18n.t('shopEmptyFilter')}</div>`;
    $('modalBody').innerHTML = `${renderFilterChips('balls', allBalls, SHOP.balls)}<div class="shop-grid">${ballCards}</div>`;
    drawShopPreviews();
  } else if(shopTab === 'trophies'){
    const allTrophies = TROPHIES_CATALOG.filter(tr => !tr.vip);
    const flt = shopFilters.trophies || 'all';
    const visTrophies = filterShopItems(allTrophies, SHOP.trophies, flt);
    const trophyCards = visTrophies.length ? visTrophies.map(tr => {
      const owned = SHOP.trophies.includes(tr.id), eq = SHOP.trophy === tr.id, sel = previewTrophy === tr.id;
      const rInfo = itemRarityInfo(tr);
      const st = getBuyState(tr, owned, eq, true);
      return `<div class="shop-item ${rInfo.cls}${eq ? ' eq' : ''}${sel ? ' sel' : ''}" data-preview-trophy="${tr.id}">${rInfo.tag}<canvas width="96" height="96" data-trophy="${tr.id}"></canvas><b>${I18n.t('trophy_' + tr.id + '_name')}</b><small>${I18n.t('trophy_' + tr.id + '_desc')}</small><span class="perk-line">${I18n.t('trophy_' + tr.id + '_perk')}</span><button type="button" class="buy-btn ${st.cls}" data-buy-trophy="${tr.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button></div>`;
    }).join('') : `<div class="shop-empty">${I18n.t('shopEmptyFilter')}</div>`;
    $('modalBody').innerHTML = `${renderFilterChips('trophies', allTrophies, SHOP.trophies)}<div class="shop-grid">${trophyCards}</div>`;
    drawShopPreviews();
  } else if(shopTab === 'vip'){
    const canDraw = diamonds >= VIP_DRAW_COST;
    const wishDef = SHOP.wishlist ? getVipDef(SHOP.wishlist) : null;
    const wishBarHtml = `<div class="vip-wish-bar${wishDef ? ' active' : ''}"><span>${wishDef ? `★ ${I18n.t('vipWishActive', { name: getVipName(wishDef) })}` : `☆ ${I18n.t('vipWishHint')}`}</span>${wishDef ? `<button type="button" class="vip-wish-clear" data-vip-wish="${wishDef.id}">${I18n.t('vipWishClear')}</button>` : ''}</div>`;
    const drawResHtml = lastVipDraw
      ? `<div class="vip-draw-result"><span class="vip-res-badge">${shardMiniBadge(lastVipDraw.v, true)}<span>+1</span></span><span>${I18n.t('vipDrawGot', { name: getVipName(lastVipDraw.v), cur: lastVipDraw.cur, max: lastVipDraw.v.shards })}</span></div>`
      : '';
    const vFlt = shopFilters.vip || 'all';
    const visVip = vFlt === 'all' ? VIP_ITEMS : VIP_ITEMS.filter(v => v.kind === vFlt);
    const vipCards = visVip.map(v => {
      const owned = isVipOwned(v), eq = isVipEquipped(v), sel = previewVipId === v.id, wished = SHOP.wishlist === v.id;
      const cur = getVipShards(v.id), pct = Math.min(100, Math.round(cur / v.shards * 100));
      const st = getVipActionState(v);
      const kindLbl = I18n.t(v.kind === 'skin' ? 'vipKindKit' : v.kind === 'ball' ? 'vipKindBall' : 'vipKindTrophy');
      const cvsAttr = v.kind === 'skin' ? `data-skin="${v.id}"` : v.kind === 'ball' ? `data-ball="${v.id}"` : `data-trophy="${v.id}"`;
      const descKey = (v.kind === 'skin' ? 'skin_' : v.kind === 'ball' ? 'ball_' : 'trophy_') + v.id + '_desc';
      return `<div class="shop-item r-vip${eq ? ' eq' : ''}${sel ? ' sel' : ''}${wished ? ' wished' : ''}" data-preview-vip="${v.id}">
        <span class="vip-kind-pill">${kindLbl}</span>
        <button type="button" class="vip-wish-btn${wished ? ' on' : ''}" data-vip-wish="${v.id}" title="${I18n.t('vipWishTip')}">${wished ? '★ 35%' : '☆'}</button>
        <canvas width="96" height="96" ${cvsAttr}></canvas>
        <b>${getVipName(v)}</b>
        <small>${I18n.t(descKey)}</small>
        <span class="perk-line">${getVipPerk(v)}</span>
        <div class="shard-wrap">
          <div class="shard-lbl"><span>${shardMiniBadge(v, true)}<span>${I18n.t('vipShardProg', { cur, max: v.shards })}</span></span><span>${pct}%</span></div>
          <div class="shard-track${cur >= v.shards || owned ? ' full' : ''}"><i style="width:${owned ? 100 : pct}%"></i></div>
        </div>
        <button type="button" class="buy-btn ${st.cls}" data-buy-vip="${v.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button>
      </div>`;
    }).join('');
    $('modalBody').innerHTML = `
      <div class="vip-draw-box">
        <div class="vip-draw-top">
          <div class="vip-draw-ic" aria-hidden="true">👑</div>
          <div class="vip-draw-meta">
            <b>${I18n.t('vipDrawTitle')}</b>
            <small>${I18n.t('vipDrawDesc')}</small>
          </div>
          <button type="button" class="buy-btn vip-draw-btn" data-vip-draw="1"${!canDraw ? ' disabled' : ''}>${I18n.t('vipDrawBtn')}</button>
        </div>
        ${wishBarHtml}
        ${drawResHtml}
      </div>
      ${renderFilterChips('vip', VIP_ITEMS, [])}
      <div class="shop-grid">${vipCards}</div>`;
    drawShopPreviews();
  } else if(shopTab === 'rewards'){
    const adBonus = diamonds > 0 ? Math.min(diamonds, 50) : 2;
    const adReady = shopAd2xCooldown <= 0;
    const adDesc = diamonds > 0
      ? I18n.t('shopAdDoubleDiaDesc', { n: adBonus })
      : I18n.t('shopAdDoubleDiaZeroDesc');
    const adBtnTxt = adReady
      ? `<span class="mini-ad">AD</span> 2x 💎 (+${adBonus})`
      : `${I18n.t('shopAdClaimed')} (${Math.ceil(shopAd2xCooldown)}s)`;
    const canD1 = diamonds >= 1, canD5 = diamonds >= 5;
    const canLucky = coins >= LUCKY_PACK_COST;
    const luckyResHtml = lastLuckyResult
      ? `<div class="lucky-result"><span>${lastLuckyResult.text}</span>${unopenedVipBoxes > 0 ? `<button type="button" class="lucky-open-btn" data-open-vip-now="1">🎁 ${I18n.t('luckyOpenBoxNow')} (${unopenedVipBoxes})</button>` : ''}</div>`
      : '';
    const boostCards = PRE_BOOSTS.map(b => {
      const armed = !!(SHOP.boosts && SHOP.boosts[b.id]);
      const afford = coins >= b.cost;
      const cls = armed ? 'equipped' : (afford ? '' : 'cant');
      const txt = armed ? I18n.t('boostArmed') : I18n.t('coinsBadge', { n: b.cost });
      return `<div class="boost-card${armed ? ' armed' : ''}">
        <span class="bk-ic" aria-hidden="true">${b.ic}</span>
        <b>${I18n.t(b.nameKey)}</b>
        <small>${I18n.t(b.descKey)}</small>
        <button type="button" class="buy-btn ${cls}" data-buy-boost="${b.id}"${armed || !afford ? ' disabled' : ''}>${txt}</button>
      </div>`;
    }).join('');
    $('modalBody').innerHTML = `
      <div class="sink-sec-title">🎰 ${I18n.t('luckyTitle')}</div>
      <div class="lucky-box">
        <div class="lucky-top">
          <div class="lucky-ic" aria-hidden="true">🎁</div>
          <div class="lucky-meta">
            <b>${I18n.t('luckyTitle')}</b>
            <small>${I18n.t('luckyDesc')}</small>
          </div>
          <button type="button" class="buy-btn lucky-btn ${canLucky ? '' : 'cant'}" data-lucky-spin="1"${!canLucky ? ' disabled' : ''}>${I18n.t('luckyBtn')}</button>
        </div>
        ${luckyResHtml}
      </div>
      <div class="sink-sec-title">⚡ ${I18n.t('boostSecTitle')}</div>
      <div class="boost-shop-grid">${boostCards}</div>
      <div class="rate-banner">
        <span>${I18n.t('rateInfoDesc')}</span>
        <b>1 💎 → 100 🪙</b>
      </div>
      <div class="upg-list">
        <div class="upg-row">
          <div class="upg-ic ic-ad"><svg viewBox="0 0 24 24">${DIA_SVG_INLINE}</svg></div>
          <div class="upg-info">
            <b>${I18n.t('shopAdDoubleDiaTitle')}</b>
            <small>${adDesc}</small>
          </div>
          <button type="button" class="buy-btn ${adReady ? 'ad-shop-btn' : 'cant'}" data-shop-ad-dia="1"${!adReady ? ' disabled' : ''}>${adBtnTxt}</button>
        </div>
        <div class="upg-row">
          <div class="upg-ic ic-coins"><svg viewBox="0 0 24 24">${UPG_ICONS.coins}</svg></div>
          <div class="upg-info">
            <b>${I18n.t('exchDiaToCoin1Title')}</b>
            <small>${I18n.t('exchDiaToCoin1Desc')}</small>
          </div>
          <button type="button" class="buy-btn ${canD1 ? 'dia-btn' : 'cant'}" data-exch="d2c1"${!canD1 ? ' disabled' : ''}>💎 1 → 🪙 100</button>
        </div>
        <div class="upg-row">
          <div class="upg-ic ic-coins"><svg viewBox="0 0 24 24">${UPG_ICONS.coins}</svg></div>
          <div class="upg-info">
            <b>${I18n.t('exchDiaToCoin5Title')}</b>
            <small>${I18n.t('exchDiaToCoin5Desc')}</small>
          </div>
          <button type="button" class="buy-btn ${canD5 ? 'dia-btn' : 'cant'}" data-exch="d2c5"${!canD5 ? ' disabled' : ''}>💎 5 → 🪙 500</button>
        </div>
      </div>`;
  } else {
    const rows = UPGRADES.map(u => {
      const lv = clamp(SHOP.upg[u.id] || 0, 0, u.max), isMax = lv >= u.max, cost = isMax ? 0 : u.costs[lv];
      const cover = isMax ? { ok: false, direct: false, needDia: 0 } : coinCoverInfo(cost);
      const afford = !isMax && cover.ok;
      const curVal = fmtUpgradeVal(u, lv);
      const nextVal = isMax ? curVal : fmtUpgradeVal(u, lv + 1);
      const desc = isMax ? I18n.t('upg_' + u.id + '_max', { cur: curVal }) : I18n.t('upg_' + u.id + '_desc', { cur: curVal, next: nextVal });
      let pips = ''; for(let i = 0; i < u.max; i++) pips += `<i${i < lv ? ' class="on"' : ''}></i>`;
      const btnCls = isMax ? 'buy-btn equipped' : (cover.direct ? 'buy-btn' : cover.ok ? 'buy-btn cover-dia' : 'buy-btn cant');
      const btnTxt = isMax ? I18n.t('btnMax') : (!cover.direct && cover.ok ? `🪙${cost}·💎${cover.needDia}` : I18n.t('coinsBadge', { n: cost }));
      return `<div class="upg-row"><div class="upg-ic ic-${u.id}"><svg viewBox="0 0 24 24">${UPG_ICONS[u.id] || ''}</svg></div><div class="upg-info"><b>${I18n.t('upg_' + u.id + '_name')}</b><small>${desc}</small><div class="pips${isMax ? ' max' : ''}">${pips}</div></div><button type="button" class="${btnCls}" data-buy-upg="${u.id}"${!afford ? ' disabled' : ''}>${btnTxt}</button></div>`;
    }).join('');
    $('modalBody').innerHTML = `<div class="upg-list">${rows}</div>`;
  }
}

function purchaseItemCurrency(item){
  if(item.currency === 'dia'){
    if((CAREER.diamonds || 0) < item.price) return false;
    CAREER.diamonds -= item.price;
    saveCurrencies();
    return true;
  }
  return !!payCoinsWithCover(item.price);
}

function buyOrEquipSkin(skinId){
  const s = getSkinDef(skinId);
  if(!SHOP.skins.includes(skinId)){
    if(!purchaseItemCurrency(s)) return;
    SHOP.skins.push(skinId);
    if(s.currency === 'dia' && sfx.diamond) sfx.diamond(); else sfx.gift();
    spawnShopBurst(148, 165, s.currency === 'dia' ? '#48f5e2' : '#ffd426', 26);
  } else {
    sfx.point();
    spawnShopBurst(148, 165, '#42f578', 14);
  }
  SHOP.skin = skinId; previewSkin = skinId;
  saveShop(); applyCosmeticChange(); refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  renderModal();
}

function buyOrEquipBall(ballId){
  const b = getBallDef(ballId);
  if(!SHOP.balls.includes(ballId)){
    if(!purchaseItemCurrency(b)) return;
    SHOP.balls.push(ballId);
    if(b.currency === 'dia' && sfx.diamond) sfx.diamond(); else sfx.gift();
    spawnShopBurst(214, 130, b.trail || '#ffd426', 26);
  } else {
    sfx.point();
    spawnShopBurst(214, 130, b.trail || '#42f578', 14);
  }
  SHOP.ball = ballId; previewBall = ballId;
  saveShop(); refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  renderModal();
}

function buyOrEquipTrophy(trophyId){
  const tr = getTrophyDef(trophyId); if(!tr) return;
  if(!SHOP.trophies.includes(trophyId)){
    if(!purchaseItemCurrency(tr)) return;
    SHOP.trophies.push(trophyId);
    SHOP.trophy = trophyId; previewTrophy = trophyId;
    if(tr.currency === 'dia' && sfx.diamond) sfx.diamond(); else sfx.gift();
    spawnShopBurst(170, 162, tr.glow || '#ffd426', 26);
  } else if(SHOP.trophy === trophyId){
    // Clicking equipped trophy toggles it off (empty hand)
    SHOP.trophy = null;
    sfx.click();
    spawnShopBurst(170, 162, '#9eb6d9', 10);
  } else {
    SHOP.trophy = trophyId; previewTrophy = trophyId;
    sfx.point();
    spawnShopBurst(170, 162, tr.glow || '#42f578', 16);
  }
  trophyRevealK = 1;
  saveShop(); refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  renderModal();
}

function performShopExchange(kind){
  if(kind === 'd2c1' && (CAREER.diamonds || 0) >= 1){
    addDiamonds(-1); addCoins(DIAMOND_VALUE, null, null, true);
    sfx.gift(); spawnShopBurst(162, 155, '#ffd426', 20);
  } else if(kind === 'd2c5' && (CAREER.diamonds || 0) >= 5){
    addDiamonds(-5); addCoins(DIAMOND_VALUE * 5, null, null, true);
    sfx.gift(); spawnShopBurst(162, 155, '#ffd426', 26);
  } else return;
  refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  if(modalOpen) renderModal();
}

function drawRandomVipShard(){
  if((CAREER.diamonds || 0) < VIP_DRAW_COST) return;
  addDiamonds(-VIP_DRAW_COST);
  const v = pickVipShardsWeighted(1)[0];
  const cur = addVipShards(v.id, 1, true);
  lastVipDraw = { v, cur, at: performance.now() };
  applyVipPreview(v);
  if(sfx.diamond) sfx.diamond(); else sfx.gift();
  spawnShopBurst(162, 148, '#ffd426', 24);
  spawnShopBurst(162, 148, '#d878ff', 16);
  refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  if(modalOpen) renderModal();
}

function craftOrEquipVip(id){
  const v = getVipDef(id); if(!v) return;
  const owned = isVipOwned(v);
  if(!owned){
    if(getVipShards(v.id) < v.shards) return;
    addVipShards(v.id, -v.shards);
    if(v.kind === 'skin'){
      if(!SHOP.skins.includes(v.id)) SHOP.skins.push(v.id);
      SHOP.skin = v.id; previewSkin = v.id; applyCosmeticChange();
    } else if(v.kind === 'ball'){
      if(!SHOP.balls.includes(v.id)) SHOP.balls.push(v.id);
      SHOP.ball = v.id; previewBall = v.id;
    } else {
      if(!SHOP.trophies.includes(v.id)) SHOP.trophies.push(v.id);
      SHOP.trophy = v.id; previewTrophy = v.id; trophyRevealK = 1;
    }
    if(sfx.diamond) sfx.diamond(); else sfx.gift();
    spawnShopBurst(162, 155, '#ffe44d', 30);
    spawnShopBurst(162, 155, '#d878ff', 22);
  } else if(v.kind === 'trophy' && SHOP.trophy === v.id){
    SHOP.trophy = null;
    sfx.click();
    spawnShopBurst(170, 162, '#9eb6d9', 10);
  } else {
    if(v.kind === 'skin'){ SHOP.skin = v.id; previewSkin = v.id; applyCosmeticChange(); }
    else if(v.kind === 'ball'){ SHOP.ball = v.id; previewBall = v.id; }
    else { SHOP.trophy = v.id; previewTrophy = v.id; trophyRevealK = 1; }
    sfx.point();
    spawnShopBurst(162, 155, '#42f578', 16);
  }
  previewVipId = v.id;
  saveShop(); refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  renderModal();
}

/* ---------- Post-Run Mystery VIP Box Opening Modal (1-by-1 Animated Showcase) ---------- */
let vipBoxModalOpen = false;
let vipBoxState = null;

function initVipSparkles(){
  const arr = [];
  for(let i = 0; i < 24; i++){
    arr.push({
      x: Math.random() * 420,
      y: Math.random() * 236,
      vy: 14 + Math.random() * 26,
      r: 1.5 + Math.random() * 3,
      ph: Math.random() * 6.283,
      col: i % 3 === 0 ? '#ffe44d' : (i % 3 === 1 ? '#e288ff' : '#9cf8ff')
    });
  }
  return arr;
}

function spawnVipBoxBurst(cx, cy){
  const st = vipBoxState; if(!st) return;
  const cols = ['#ffe44d', '#fff8c9', '#d878ff', '#ff5cc8', '#48f5e2', '#ffb300'];
  st.parts.push({ type: 'ring', x: cx, y: cy, r: 16, vr: 320, life: 0.48, max: 0.48, col: '#ffe44d', lw: 5 });
  st.parts.push({ type: 'ring', x: cx, y: cy, r: 8, vr: 230, life: 0.56, max: 0.56, col: '#d878ff', lw: 3.5 });
  for(let i = 0; i < 14; i++){
    const a = (i / 14) * 6.283 + (Math.random() - 0.5) * 0.16;
    const sp = 180 + Math.random() * 190;
    st.parts.push({
      type: 'ray', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 28,
      ang: a, len: 18 + Math.random() * 24, life: 0.42 + Math.random() * 0.25, max: 0.67,
      col: i % 2 === 0 ? '#fff5b8' : '#e08cff'
    });
  }
  for(let i = 0; i < 42; i++){
    const a = -Math.PI * 0.92 + Math.random() * Math.PI * 1.84;
    const sp = 90 + Math.random() * 250;
    st.parts.push({
      type: i % 3 === 0 ? 'star' : 'confetti',
      x: cx + (Math.random() - 0.5) * 26,
      y: cy + (Math.random() - 0.5) * 16,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 70,
      g: 260 + Math.random() * 120,
      s: 4 + Math.random() * 5.5,
      rot: Math.random() * 6.283,
      vr: (Math.random() - 0.5) * 12,
      life: 0.65 + Math.random() * 0.55,
      max: 1.2,
      col: cols[i % cols.length]
    });
  }
}

function spawnVipDropDust(cx, cy){
  const st = vipBoxState; if(!st) return;
  st.parts.push({ type: 'ring', x: cx, y: cy, r: 10, vr: 145, life: 0.32, max: 0.32, col: '#ffe44d', lw: 3 });
  for(let i = 0; i < 12; i++){
    const side = i % 2 === 0 ? 1 : -1;
    st.parts.push({
      type: 'star', x: cx + side * (16 + Math.random() * 22), y: cy,
      vx: side * (55 + Math.random() * 85), vy: -(30 + Math.random() * 55),
      g: 180, s: 3 + Math.random() * 3, rot: 0, vr: 6,
      life: 0.38 + Math.random() * 0.2, max: 0.58,
      col: i % 2 === 0 ? '#ffe44d' : '#d878ff'
    });
  }
}

const VIP_SHARD_PALETTE = {
  cyber_phantom: { bg: '#0b1c36', c1: '#00f5ff', c2: '#ff2a9d', rim: '#b8ffff', icon: '#091024' },
  sovereign7: { bg: '#382206', c1: '#ffe966', c2: '#ff9800', rim: '#fff7c2', icon: '#261000' },
  inferno_overlord: { bg: '#330b08', c1: '#ff9500', c2: '#ff2424', rim: '#ffe082', icon: '#240604' },
  astral_monarch: { bg: '#1e0b45', c1: '#d878ff', c2: '#6c2bd9', rim: '#f3d8ff', icon: '#160633' },
  chrono_ace: { bg: '#092242', c1: '#7fe8ff', c2: '#ffd426', rim: '#e0fbff', icon: '#07172e' },
  celestial_emperor: { bg: '#260d47', c1: '#e08aff', c2: '#ffd426', rim: '#fff4c4', icon: '#1f083b' },
  supernova_core: { bg: '#3d1404', c1: '#ffe44d', c2: '#ff4800', rim: '#fff2b8', icon: '#330c00' },
  phoenix_heart: { bg: '#3b0e08', c1: '#ffd426', c2: '#ff3b1f', rim: '#fff0b3', icon: '#290704' },
  blackhole_singularity: { bg: '#100524', c1: '#c74bff', c2: '#380a6b', rim: '#e6b8ff', icon: '#090214' },
  void_lightning: { bg: '#190a3b', c1: '#c74bff', c2: '#ffe44d', rim: '#ead1ff', icon: '#12052b' },
  prism_infinity: { bg: '#0f243b', c1: '#66fff2', c2: '#ff6be0', rim: '#ffffff', icon: '#0a1626' },
  eternal_crown: { bg: '#28114d', c1: '#ffe866', c2: '#9b4dff', rim: '#fff8cc', icon: '#220a3d' },
  immortal_scepter: { bg: '#362005', c1: '#fff07a', c2: '#e08b00', rim: '#fffbe0', icon: '#241400' },
  galactic_globe_cup: { bg: '#0b1e3b', c1: '#72efdd', c2: '#7b2cbf', rim: '#d8fff9', icon: '#071124' },
  mythic_wings_trophy: { bg: '#2c0d3d', c1: '#ff9cf0', c2: '#ffd426', rim: '#fff2fc', icon: '#1c0629' }
};
let _shardSvgUid = 0;
function vipShardIconSvg(v){
  const def = v && v.id ? v : VIP_ITEMS[0];
  const src = getVipPuzzleDataUrl(def.id);
  return `<img class="pz-shard-img" src="${src}" alt="" draggable="false">`;
}
function shardMiniBadge(v, lg){
  return `<span class="shard-mini-ic${lg ? ' lg' : ''}">${vipShardIconSvg(v)}</span>`;
}

function renderVipBoxModal(){
  const st = vipBoxState;
  if(!st) return;
  const counterEl = $('vipBoxCounter');
  const leftEl = $('vipBoxLeft');
  const tapEl = $('vipTapPrompt');
  const revRow = $('vipRevealRow');
  const sumEl = $('vipSummary');
  const openBtn = $('btnVipOpen');
  const dblBtn = $('btnVipDouble');
  const dblTxt = $('vipDoubleTxt');
  const doneBtn = $('btnVipDone');
  const leftAfterThis = Math.max(0, st.total - st.curIdx);
  const isLast = st.curIdx >= st.total;

  if(counterEl) counterEl.textContent = I18n.t('vipBoxCounter', { cur: st.curIdx, total: st.total });
  if(leftEl){
    if(isLast){
      leftEl.textContent = I18n.t('vipBoxLastTag');
      leftEl.classList.add('is-last');
    } else {
      leftEl.textContent = I18n.t('vipBoxLeft', { n: leftAfterThis });
      leftEl.classList.remove('is-last');
    }
  }

  if(st.phase === 'ready'){
    if(tapEl) tapEl.hidden = false;
    if(revRow){ revRow.hidden = true; revRow.innerHTML = ''; }
    if(sumEl) sumEl.hidden = true;
    if(openBtn){
      openBtn.hidden = false;
      openBtn.disabled = false;
      openBtn.textContent = I18n.t('vipBoxOpenBtn');
    }
    if(dblBtn) dblBtn.hidden = true;
    if(doneBtn) doneBtn.hidden = true;
  } else if(st.phase === 'charging'){
    if(tapEl) tapEl.hidden = true;
    if(revRow) revRow.hidden = true;
    if(sumEl) sumEl.hidden = true;
    if(openBtn){
      openBtn.hidden = false;
      openBtn.disabled = true;
      openBtn.textContent = I18n.t('vipBoxOpenBtn');
    }
    if(dblBtn) dblBtn.hidden = true;
    if(doneBtn) doneBtn.hidden = true;
  } else {
    // phase === 'opened'
    if(tapEl) tapEl.hidden = true;
    if(revRow && st.lastDrops.length){
      revRow.hidden = false;
      revRow.innerHTML = st.lastDrops.map((d, idx) => {
        const v = getVipDef(d.id);
        const kindTag = v.kind === 'skin' ? I18n.t('vipKindKit') : v.kind === 'ball' ? I18n.t('vipKindBall') : I18n.t('vipKindTrophy');
        const attr = v.kind === 'skin' ? `data-skin="${v.id}"` : v.kind === 'ball' ? `data-ball="${v.id}"` : `data-trophy="${v.id}"`;
        const beforePct = Math.min(100, (d.before / v.shards) * 100);
        const afterVal = st.doubled ? getVipShards(v.id) : d.after;
        const afterPct = Math.min(100, (afterVal / v.shards) * 100);
        const fullCls = afterVal >= v.shards ? ' full' : '';
        return `<div class="vip-shard-card" data-card-idx="${idx}">
          <div class="vsc-top"><span class="vsc-kind">${kindTag}</span><span class="vs-tag">${I18n.t('vipShardPlus')}</span></div>
          <div class="vsc-art"><canvas width="168" height="168" data-vip-puzzle="${v.id}"></canvas></div>
          <b>${getVipName(v)}</b>
          <div class="vsc-prog">
            <div class="vsc-prog-num"><span>${d.before} → ${afterVal} / ${v.shards}</span><span class="vsc-delta">${shardMiniBadge(v)}<span>+${st.doubled ? 2 : 1}</span></span></div>
            <div class="vsc-prog-track${fullCls}"><i class="vsc-prog-bar" style="width:${beforePct.toFixed(1)}%" data-target-w="${afterPct.toFixed(1)}%"></i></div>
          </div>
        </div>`;
      }).join('');
      drawShopPreviews();
      requestAnimationFrame(() => {
        setTimeout(() => {
          if(!vipBoxState || vipBoxState !== st) return;
          revRow.querySelectorAll('.vsc-prog-bar').forEach(bar => {
            const tw = bar.getAttribute('data-target-w');
            if(tw) bar.style.width = tw;
          });
        }, 150);
      });
    }

    if(!isLast){
      if(sumEl) sumEl.hidden = true;
      if(openBtn){
        openBtn.hidden = false;
        openBtn.disabled = false;
        openBtn.textContent = I18n.t('vipBoxNextBtn', { n: leftAfterThis });
      }
      if(dblBtn) dblBtn.hidden = true;
      if(doneBtn) doneBtn.hidden = true;
    } else {
      if(openBtn) openBtn.hidden = true;
      const keys = Object.keys(st.totals);
      if(sumEl){
        if(st.total > 1 || st.doubled){
          sumEl.hidden = false;
          sumEl.innerHTML = keys.map(id => {
            const v = getVipDef(id);
            const gain = st.totals[id] * (st.doubled ? 2 : 1);
            const cur = getVipShards(id);
            return `<div class="vip-sum-row"><div class="vs-item"><span class="vs-ic">${vipShardIconSvg(v)}</span><span class="vs-name">${getVipName(v)}</span></div><span class="vs-gain">+${gain}</span><span class="vs-prog">${cur}/${v.shards}</span></div>`;
          }).join('');
        } else {
          sumEl.hidden = true;
        }
      }
      if(dblBtn){
        dblBtn.hidden = false;
        dblBtn.disabled = st.doubled;
      }
      if(dblTxt) dblTxt.textContent = st.doubled ? I18n.t('vipBoxDoubledDone') : I18n.t('vipBoxDoubleBtn');
      if(doneBtn) doneBtn.hidden = false;
    }
  }
}

function openVipBoxModal(boxCount, onDone){
  const totalBoxes = Math.max(0, Math.floor(boxCount || unopenedVipBoxes || 0));
  if(totalBoxes <= 0){
    if(typeof onDone === 'function') onDone();
    return;
  }
  vipBoxModalOpen = true;
  vipBoxState = {
    total: totalBoxes,
    curIdx: 1,
    phase: 'ready',
    phaseT: 0,
    t: 0,
    dropT: 0.42,
    landed: false,
    flash: 0,
    lidFly: null,
    parts: [],
    sparkles: initVipSparkles(),
    totals: {},
    lastDrops: [],
    doubled: false,
    onDone: typeof onDone === 'function' ? onDone : null
  };
  $('vipBoxModal').hidden = false;
  if(sfx.vipDrop) sfx.vipDrop();
  renderVipBoxModal();
  setTimeout(() => { if($('btnVipOpen')) $('btnVipOpen').focus({ preventScroll: true }); }, 60);
}

function triggerOpenVipBox(){
  const st = vipBoxState;
  if(!st || st.phase !== 'ready') return;
  Audio.ac();
  st.phase = 'charging';
  st.phaseT = 0;
  st.dropT = 0;
  if(sfx.vipCharge) sfx.vipCharge(); else sfx.tab();
  renderVipBoxModal();
}

function burstCurrentVipBox(){
  const st = vipBoxState;
  if(!st || st.phase !== 'charging') return;
  st.phase = 'opened';
  st.phaseT = 0;
  st.flash = 1;
  st.lidFly = { y: 0, vy: -420, rot: 0, vrot: -4.2, alpha: 1 };
  // Consume 1 box persistently from localStorage ONLY when it actually bursts open!
  unopenedVipBoxes = Math.max(0, unopenedVipBoxes - 1);
  saveUnopenedVipBoxes();
  spawnVipBoxBurst(210, 146);
  if(sfx.vipBurst) sfx.vipBurst();
  else if(sfx.diamond) sfx.diamond();
  else sfx.gift();

  // Strictly 1 box per reveal: drops 1 or 2 VIP shards
  const dropCount = Math.random() < 0.62 ? 2 : 1;
  const picked = pickVipShardsWeighted(dropCount);
  st.lastDrops = [];
  for(const v of picked){
    const before = getVipShards(v.id);
    const after = addVipShards(v.id, 1);
    st.totals[v.id] = (st.totals[v.id] || 0) + 1;
    st.lastDrops.push({ id: v.id, before, after });
  }
  renderVipBoxModal();
  refreshMenuStats();
  if(state === 'over') renderGameOverUI();
}

function advanceToNextVipBox(){
  const st = vipBoxState;
  if(!st || st.phase !== 'opened' || st.curIdx >= st.total) return;
  Audio.ac();
  st.curIdx += 1;
  st.phase = 'ready';
  st.phaseT = 0;
  st.dropT = 0.42;
  st.landed = false;
  st.flash = 0;
  st.lidFly = null;
  st.lastDrops = [];
  if(sfx.vipDrop) sfx.vipDrop(); else sfx.tab();
  renderVipBoxModal();
}

function handleVipStageAction(){
  const st = vipBoxState;
  if(!st) return;
  if(st.phase === 'ready') triggerOpenVipBox();
  else if(st.phase === 'opened' && st.curIdx < st.total) advanceToNextVipBox();
}

function updateVipBoxStage(dt){
  const st = vipBoxState;
  if(!st) return;
  st.t += dt;
  st.phaseT += dt;
  if(st.flash > 0) st.flash = Math.max(0, st.flash - dt * 2.4);

  if(st.dropT > 0){
    const prev = st.dropT;
    st.dropT = Math.max(0, st.dropT - dt);
    if(!st.landed && prev > 0.16 && st.dropT <= 0.16){
      st.landed = true;
      spawnVipDropDust(210, 194);
    }
  }

  // Beat 2 -> Beat 3 automatic trigger after ~0.55s escalating shake
  if(st.phase === 'charging'){
    const k = Math.min(1, st.phaseT / 0.56);
    if(Math.random() < 0.35 + k * 0.55){
      const a = Math.random() * 6.283;
      const dist = 62 - k * 24;
      st.parts.push({
        type: 'star',
        x: 210 + Math.cos(a) * dist,
        y: 142 + Math.sin(a) * dist * 0.72,
        vx: -Math.cos(a) * (40 + k * 90),
        vy: -Math.sin(a) * (35 + k * 70) - 18,
        g: 0, s: 2.5 + k * 3.5, rot: 0, vr: 8,
        life: 0.28, max: 0.28,
        col: Math.random() < 0.55 ? '#ffe44d' : '#e08cff'
      });
    }
    if(st.phaseT >= 0.56) burstCurrentVipBox();
  }

  if(st.lidFly){
    st.lidFly.y += st.lidFly.vy * dt;
    st.lidFly.vy += 620 * dt;
    st.lidFly.rot += st.lidFly.vrot * dt;
    st.lidFly.alpha = Math.max(0, st.lidFly.alpha - dt * 1.45);
  }

  for(const sp of st.sparkles){
    sp.y -= sp.vy * dt;
    sp.x += Math.sin(st.t * 2.1 + sp.ph) * 10 * dt;
    if(sp.y < -8){ sp.y = 242; sp.x = Math.random() * 420; }
  }

  for(let i = st.parts.length - 1; i >= 0; i--){
    const p = st.parts[i];
    p.life -= dt;
    if(p.life <= 0){ st.parts.splice(i, 1); continue; }
    if(p.type === 'ring'){ p.r += p.vr * dt; continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if(p.g) p.vy += p.g * dt;
    if(p.vr) p.rot += p.vr * dt;
  }
}

function drawVipBoxBody(g, w, h, seamGlow, isOpen){
  const hw = w / 2, hh = h / 2;
  // Soft shadow lip under chest
  g.fillStyle = 'rgba(0,0,0,.38)';
  g.beginPath(); g.roundRect(-hw + 3, -hh + 6, w, h, 12); g.fill();

  // Main sculpted royal-purple 3D chest body
  const bg = g.createLinearGradient(-hw, -hh, hw, hh);
  bg.addColorStop(0, '#8d2fe0');
  bg.addColorStop(0.45, '#5b169c');
  bg.addColorStop(1, '#2d0959');
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(-hw, -hh, w, h, 11); g.fill();

  // Beveled top highlight & inner shadow
  g.fillStyle = 'rgba(255,215,255,.16)';
  g.fillRect(-hw + 6, -hh + 4, w - 12, 8);
  g.fillStyle = 'rgba(12,3,28,.35)';
  g.fillRect(-hw + 4, hh - 10, w - 8, 8);

  // Thick gold vertical ribbon & corner brackets
  const gold = g.createLinearGradient(-14, -hh, 14, hh);
  gold.addColorStop(0, '#fff4a3');
  gold.addColorStop(0.45, '#ffd426');
  gold.addColorStop(1, '#c97800');
  g.fillStyle = gold;
  g.fillRect(-13, -hh, 26, h);
  // Horizontal trim bands
  g.fillRect(-hw, hh - 12, w, 6);
  g.fillRect(-hw, -hh, w, 7);

  // Gold metallic border outline
  g.strokeStyle = '#ffe97d'; g.lineWidth = 3;
  g.beginPath(); g.roundRect(-hw, -hh, w, h, 11); g.stroke();
  g.strokeStyle = '#3a1163'; g.lineWidth = 1.4;
  g.beginPath(); g.roundRect(-hw - 1.5, -hh - 1.5, w + 3, h + 3, 12); g.stroke();

  // Glowing inner cavity when opened or charging seam light
  if(isOpen){
    const ig = g.createRadialGradient(0, -hh + 2, 4, 0, -hh + 2, 54);
    ig.addColorStop(0, '#ffffff');
    ig.addColorStop(0.4, 'rgba(255,228,77,.85)');
    ig.addColorStop(1, 'rgba(199,75,255,0)');
    g.fillStyle = ig;
    g.beginPath(); g.ellipse(0, -hh + 2, hw + 6, 22, 0, 0, 6.283); g.fill();
  } else if(seamGlow > 0.02){
    g.save();
    g.globalAlpha = Math.min(1, seamGlow);
    const sg = g.createLinearGradient(0, -hh - 12, 0, -hh + 12);
    sg.addColorStop(0, 'rgba(255,248,180,0)');
    sg.addColorStop(0.5, '#ffffff');
    sg.addColorStop(1, 'rgba(255,212,38,0)');
    g.fillStyle = sg;
    g.fillRect(-hw - 8, -hh - 7, w + 16, 14);
    g.restore();
  }

  // Glowing crown emblem lock on front
  g.save();
  g.translate(0, -2);
  const lk = g.createRadialGradient(0, 0, 2, 0, 0, 22);
  lk.addColorStop(0, '#fff9c4'); lk.addColorStop(0.55, '#ffb300'); lk.addColorStop(1, '#7020b8');
  g.fillStyle = lk;
  g.beginPath(); g.arc(0, 0, 17, 0, 6.283); g.fill();
  g.strokeStyle = '#fff8c9'; g.lineWidth = 2.2;
  g.stroke();
  // Mini gold crown inside lock
  g.fillStyle = '#381260';
  g.beginPath();
  g.moveTo(-9, 6); g.lineTo(-10, -4); g.lineTo(-4, 0); g.lineTo(0, -7); g.lineTo(4, 0); g.lineTo(10, -4); g.lineTo(9, 6);
  g.closePath(); g.fill();
  g.fillStyle = '#ffe44d';
  g.beginPath(); g.arc(0, 2, 2.4, 0, 6.283); g.fill();
  g.restore();
}

function drawVipBoxLid(g, w, lidH){
  const hw = w / 2 + 5;
  const lg = g.createLinearGradient(-hw, -lidH, hw, 0);
  lg.addColorStop(0, '#b54bff');
  lg.addColorStop(0.5, '#7621c4');
  lg.addColorStop(1, '#3d0c73');
  g.fillStyle = lg;
  g.beginPath(); g.roundRect(-hw, -lidH, hw * 2, lidH, [12, 12, 5, 5]); g.fill();

  // Top glossy sheen
  g.fillStyle = 'rgba(255,245,255,.26)';
  g.beginPath(); g.roundRect(-hw + 8, -lidH + 3, hw * 2 - 16, 6, 4); g.fill();

  // Center gold strap
  const gold = g.createLinearGradient(-14, -lidH, 14, 0);
  gold.addColorStop(0, '#fff7b2'); gold.addColorStop(0.5, '#ffd426'); gold.addColorStop(1, '#c97800');
  g.fillStyle = gold;
  g.fillRect(-14, -lidH, 28, lidH);

  // Crown bow on top of lid
  g.save();
  g.translate(0, -lidH);
  g.fillStyle = '#ffe44d'; g.strokeStyle = '#fff9d6'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-24, -22, -32, 4, -4, 3); g.closePath(); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(24, -22, 32, 4, 4, 3); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#ff4fd8'; g.beginPath(); g.arc(0, -1, 6, 0, 6.283); g.fill();
  g.strokeStyle = '#fff9d6'; g.lineWidth = 1.6; g.stroke();
  g.restore();

  g.strokeStyle = '#ffe97d'; g.lineWidth = 2.8;
  g.beginPath(); g.roundRect(-hw, -lidH, hw * 2, lidH, [12, 12, 5, 5]); g.stroke();
}

function renderVipBoxStage(){
  const st = vipBoxState;
  const cv = $('vipBoxCanvas');
  if(!st || !cv) return;
  const g = cv.getContext('2d');
  const Wc = cv.width, Hc = cv.height;
  const cx = Wc * 0.5, pedY = Hc * 0.82;
  const chargeK = st.phase === 'charging' ? Math.min(1, st.phaseT / 0.56) : 0;

  g.clearRect(0, 0, Wc, Hc);

  // Deep cosmic spotlight backdrop
  const bg = g.createRadialGradient(cx, Hc * 0.52, 12, cx, Hc * 0.52, Wc * 0.58);
  bg.addColorStop(0, st.phase === 'opened' ? 'rgba(255,212,68,.38)' : `rgba(176,72,255,${0.28 + chargeK * 0.34})`);
  bg.addColorStop(0.55, 'rgba(54,18,108,.48)');
  bg.addColorStop(1, 'rgba(10,6,24,.1)');
  g.fillStyle = bg;
  g.fillRect(0, 0, Wc, Hc);

  // Rotating god rays behind the VIP box
  g.save();
  g.translate(cx, st.phase === 'opened' ? Hc * 0.48 : Hc * 0.56);
  const raySpd = st.phase === 'charging' ? (0.8 + chargeK * 2.6) : (st.phase === 'opened' ? 0.65 : 0.35);
  g.rotate(st.t * raySpd);
  const rayCount = 12;
  const rayAlpha = st.phase === 'opened' ? 0.24 : (0.14 + chargeK * 0.32);
  for(let i = 0; i < rayCount; i++){
    g.rotate(6.283 / rayCount);
    const rg = g.createLinearGradient(0, 0, 0, -210);
    rg.addColorStop(0, i % 2 === 0 ? `rgba(255,228,88,${rayAlpha})` : `rgba(216,120,255,${rayAlpha * 0.85})`);
    rg.addColorStop(1, 'rgba(255,228,88,0)');
    g.fillStyle = rg;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-18, -215); g.lineTo(18, -215); g.closePath(); g.fill();
  }
  g.restore();

  // Rising ambient glowing sparkles
  for(const sp of st.sparkles){
    const al = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(st.t * 4.5 + sp.ph));
    g.save();
    g.globalAlpha = al;
    drawStar4(g, sp.x, sp.y, sp.r, sp.col);
    g.restore();
  }

  // Spotlight pedestal disc
  g.save();
  const pd = g.createRadialGradient(cx, pedY, 10, cx, pedY, 112);
  pd.addColorStop(0, 'rgba(255,230,92,.72)');
  pd.addColorStop(0.52, 'rgba(199,75,255,.42)');
  pd.addColorStop(1, 'rgba(199,75,255,0)');
  g.fillStyle = pd;
  g.beginPath(); g.ellipse(cx, pedY, 112, 24, 0, 0, 6.283); g.fill();
  g.strokeStyle = 'rgba(255,236,130,.75)'; g.lineWidth = 2;
  g.beginPath(); g.ellipse(cx, pedY, 74, 15, 0, 0, 6.283); g.stroke();
  g.restore();

  // Compute chest position, drop-in bounce ("bụp"), breathing, or accelerating shake
  let boxY = pedY - 52;
  let sx = 1, sy = 1, rot = 0, ox = 0, oy = 0, lidLift = 0;

  if(st.phase === 'ready'){
    if(st.dropT > 0){
      const p = 1 - st.dropT / 0.42; // 0 -> 1
      if(p < 0.62){
        const k = p / 0.62;
        boxY = -48 + (pedY - 52 + 48) * (k * k);
        sx = 0.88 + k * 0.1; sy = 1.16 - k * 0.14;
      } else {
        const b = (p - 0.62) / 0.38; // landing squash & rebound
        const s = Math.sin(b * Math.PI);
        sx = 1 + s * 0.22; sy = 1 - s * 0.2;
        boxY = pedY - 52 + s * 9;
      }
    } else {
      const br = Math.sin(st.t * 3.6);
      boxY = pedY - 56 + br * 6;
      sx = 1 + Math.sin(st.t * 3.6 + 0.4) * 0.032;
      sy = 1 - Math.sin(st.t * 3.6 + 0.4) * 0.032;
    }
  } else if(st.phase === 'charging'){
    const amp = 3.5 + chargeK * 11;
    const freq = 34 + chargeK * 46;
    ox = Math.sin(st.phaseT * freq) * amp;
    oy = Math.cos(st.phaseT * freq * 1.3) * (amp * 0.35);
    rot = Math.sin(st.phaseT * freq * 0.9) * (0.04 + chargeK * 0.12);
    const swell = 1 + chargeK * 0.15 + Math.sin(st.phaseT * 42) * 0.03 * chargeK;
    sx = swell * 1.04; sy = swell * 0.97;
    lidLift = chargeK * 11 + Math.abs(Math.sin(st.phaseT * 44)) * 5 * chargeK;
  } else {
    // Opened chest rests slightly lower & subtler behind the Shard Cards
    boxY = pedY - 26;
    sx = 0.92; sy = 0.84;
  }

  // Shadow directly under the box
  const shScale = Math.max(0.35, 1 - Math.max(0, (pedY - 52 - boxY) / 140));
  g.fillStyle = 'rgba(0,0,0,.48)';
  g.beginPath(); g.ellipse(cx + ox * 0.5, pedY - 2, 56 * shScale, 11 * shScale, 0, 0, 6.283); g.fill();

  // Draw Chest Body + Seam Light Rays + Lid
  g.save();
  g.translate(cx + ox, boxY + oy);
  g.rotate(rot);
  g.scale(sx, sy);

  // Charging light rays bursting from the lid seam!
  if(st.phase === 'charging' && chargeK > 0.05){
    g.save();
    g.globalAlpha = Math.min(1, chargeK * 1.15);
    for(let i = 0; i < 9; i++){
      const a = -Math.PI + (i / 8) * Math.PI + Math.sin(st.t * 14 + i) * 0.06;
      const len = 36 + chargeK * 85;
      const lg = g.createLinearGradient(0, -34, Math.cos(a) * len, -34 + Math.sin(a) * len);
      lg.addColorStop(0, '#ffffff');
      lg.addColorStop(0.5, i % 2 === 0 ? '#ffe44d' : '#d878ff');
      lg.addColorStop(1, 'rgba(255,228,77,0)');
      g.strokeStyle = lg; g.lineWidth = 4 + chargeK * 5;
      g.beginPath(); g.moveTo(0, -34); g.lineTo(Math.cos(a) * len, -34 + Math.sin(a) * len); g.stroke();
    }
    g.restore();
  }

  drawVipBoxBody(g, 108, 70, chargeK, st.phase === 'opened');

  if(st.phase !== 'opened'){
    g.save();
    g.translate(0, -35 - lidLift);
    g.rotate(st.phase === 'charging' ? Math.sin(st.phaseT * 52) * 0.08 * chargeK : 0);
    drawVipBoxLid(g, 108, 26);
    g.restore();
  } else if(st.lidFly && st.lidFly.alpha > 0.01){
    g.save();
    g.globalAlpha = st.lidFly.alpha;
    g.translate(0, -35 + st.lidFly.y);
    g.rotate(st.lidFly.rot);
    drawVipBoxLid(g, 108, 26);
    g.restore();
  }
  g.restore();

  // Render Burst Particles (shockwave rings, energy rays, fireworks & stars)
  for(const p of st.parts){
    const k = Math.max(0, p.life / p.max);
    g.save();
    g.globalAlpha = k;
    if(p.type === 'ring'){
      g.strokeStyle = p.col; g.lineWidth = p.lw * k + 0.8;
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.stroke();
    } else if(p.type === 'ray'){
      g.strokeStyle = p.col; g.lineWidth = 3 * k + 1;
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - Math.cos(p.ang) * p.len, p.y - Math.sin(p.ang) * p.len); g.stroke();
    } else if(p.type === 'star'){
      drawStar4(g, p.x, p.y, p.s * (0.5 + k * 0.6), p.col);
    } else {
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = p.col;
      g.fillRect(-p.s * 0.6, -p.s * 0.35, p.s * 1.2, p.s * 0.7);
    }
    g.restore();
  }

  // Beat 3 bright golden-white burst flash
  if(st.flash > 0.01){
    g.save();
    g.globalAlpha = st.flash * 0.72;
    const fg = g.createRadialGradient(cx, Hc * 0.5, 10, cx, Hc * 0.5, Wc * 0.55);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.5, '#ffe875');
    fg.addColorStop(1, 'rgba(255,212,38,0)');
    g.fillStyle = fg;
    g.fillRect(0, 0, Wc, Hc);
    g.restore();
  }
}

function doubleVipBoxShards(){
  const st = vipBoxState;
  if(!st || st.phase !== 'opened' || st.curIdx < st.total || st.doubled || PortalSDK.isAdPlaying()) return;
  Audio.ac();
  PortalSDK.showRewardedAd(() => {
    if(!vipBoxState || vipBoxState !== st || st.doubled) return;
    for(const id in st.totals){
      addVipShards(id, st.totals[id]);
    }
    st.doubled = true;
    st.flash = 0.85;
    spawnVipBoxBurst(210, 118);
    if(sfx.vipBurst) sfx.vipBurst(); else if(sfx.diamond) sfx.diamond(); else sfx.gift();
    renderVipBoxModal();
  }, () => {});
}

function closeVipBoxModal(){
  const cb = vipBoxState && vipBoxState.onDone;
  vipBoxModalOpen = false;
  vipBoxState = null;
  $('vipBoxModal').hidden = true;
  refreshMenuStats();
  if(state === 'over') renderGameOverUI();
  if(modalOpen) renderModal();
  if(typeof cb === 'function'){ cb(); return; }
  if(state === 'over') setTimeout(() => $('btnRetry').focus({ preventScroll: true }), 60);
}

/* ---------- Dedicated Hall of Fame Modal (CHAMPIONSHIPS + HONOURS & CAREER) ---------- */
let trophyModalOpen = false, trophyTab = 'cups';

function renderTrophyModal(){
  syncAllWallets();
  document.querySelectorAll('#trophyTabs [data-ttab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.ttab === trophyTab)));
  const wonCupsCount = TOURS.filter(tr => ((CAREER.cups && CAREER.cups[tr.id]) || 0) > 0).length;
  if($('trophyStatsStrip')){
    $('trophyStatsStrip').textContent = I18n.t('trStatsSummary', {
      best,
      goals: CAREER.goals || 0,
      cups: wonCupsCount,
      totalCups: TOURS.length,
      ach: CAREER.ach.length,
      totalAch: ACH.length
    });
  }
  const body = $('trophyBody');
  if(!body) return;
  if(trophyTab === 'cups'){
    body.innerHTML = `<div class="trophy-grid">${TOURS.map((tr, idx) => {
      const wins = (CAREER.cups && CAREER.cups[tr.id]) || 0;
      const won = wins > 0;
      const styleId = cupStyleForTour(tr.id);
      const tName = tourName(tr);
      const lockCond = idx === 0
        ? I18n.t('trCupLocked')
        : I18n.t('trCupLockedPrev', { prev: tourName(TOURS[idx - 1]) });
      return `<div class="tr-card ${won ? 'unlocked' : 'locked'}">
        <span class="tr-tier">${I18n.t('trTierLbl', { t: idx + 1 })}</span>
        ${won ? `<span class="tr-win-corner">×${wins}</span>` : ''}
        <div class="tr-emblem" aria-hidden="true"><canvas width="64" height="64" data-cup-style="${styleId}"></canvas></div>
        <b>${tName}</b>
        <small>${won ? I18n.t('trCupWon', { n: wins }) : lockCond}</small>
        <span class="tr-badge-won">${won ? ('🏆 ×' + wins) : '🔒'}</span>
      </div>`;
    }).join('')}</div>`;
    drawShopPreviews();
  } else {
    const cGoals = CAREER.goals || 0;
    const gPct = Math.min(100, Math.round((cGoals / 1000) * 100));
    const careerBarHtml = `<div class="hof-career-bar">
      <div class="hof-career-top">
        <b>⚽ ${I18n.t('trCareerGoalsLbl', { cur: cGoals })}</b>
        <span>${I18n.t('trCareerGoalsSub')} (${gPct}%)</span>
      </div>
      <div class="hof-career-track"><i style="width:${gPct}%"></i></div>
    </div>`;
    body.innerHTML = careerBarHtml + `<div class="trophy-grid">${ACH.map(a => {
      const unlocked = CAREER.ach.includes(a.id);
      const claimed = CAREER.claimedAch.includes(a.id);
      const [cur, max] = a.prog ? a.prog(run, CAREER) : [unlocked ? 1 : 0, 1];
      const dispCur = unlocked ? max : cur;
      const pct = Math.min(100, Math.round((dispCur / Math.max(1, max)) * 100));
      const rwTxt = fmtAchReward(a.reward);
      const btnCls = !unlocked ? 'locked' : (claimed ? 'claimed' : '');
      const btnTxt = !unlocked ? `${I18n.t('trLocked')} (${rwTxt})` : (claimed ? I18n.t('trClaimed') : I18n.t('trClaimBtn', { reward: rwTxt }));
      return `<div class="tr-card ${unlocked ? 'unlocked' : 'locked'}">
        <div class="tr-emblem" aria-hidden="true">${a.ic || '🎖️'}</div>
        <b>${achName(a.id)}</b>
        <small>${achDesc(a.id)}</small>
        <div class="tr-prog">
          <span class="tr-prog-lbl">${dispCur} / ${max}</span>
          <div class="tr-prog-bar"><i style="width:${pct}%"></i></div>
        </div>
        <button type="button" class="tr-claim-btn ${btnCls}" data-claim-ach="${a.id}"${!unlocked || claimed ? ' disabled' : ''}>${btnTxt}</button>
      </div>`;
    }).join('')}</div>`;
  }
}

function claimAchievement(id){
  const a = ACH.find(x => x.id === id);
  if(!a || !CAREER.ach.includes(id) || CAREER.claimedAch.includes(id)) return;
  CAREER.claimedAch.push(id);
  if(a.reward.kind === 'dia'){
    addDiamonds(a.reward.amt, null, null, false);
    if(sfx.diamond) sfx.diamond(); else sfx.gift();
  } else {
    addCoins(a.reward.amt, null, null, true);
    sfx.gift();
  }
  store.set('career', CAREER);
  refreshMenuStats();
  if(state === 'over') renderGameOverUI();
  renderTrophyModal();
}

function openTrophyModal(tab){
  Audio.ac(); sfx.click();
  trophyTab = tab || (countClaimableAch() > 0 ? 'honours' : 'cups');
  trophyModalOpen = true;
  renderTrophyModal();
  if($('trophyModal')) $('trophyModal').hidden = false;
  setTimeout(() => { if($('trophyClose')) $('trophyClose').focus({ preventScroll: true }); }, 40);
}

function closeTrophyModal(){
  trophyModalOpen = false;
  if($('trophyModal')) $('trophyModal').hidden = true;
  if(state === 'menu') $('btnStart').focus({ preventScroll: true });
  else if(state === 'over') $('btnRetry').focus({ preventScroll: true });
}

if($('btnMenuTrophy')) $('btnMenuTrophy').addEventListener('click', () => openTrophyModal());
if($('btnOverTrophy')) $('btnOverTrophy').addEventListener('click', () => openTrophyModal());
if($('btnNewHonourChip')) $('btnNewHonourChip').addEventListener('click', () => {
  const tab = (run && run.newAch && run.newAch.length > 0) ? 'honours' : 'cups';
  openTrophyModal(tab);
});
if($('trophyClose')) $('trophyClose').addEventListener('click', () => { Audio.ac(); sfx.click(); closeTrophyModal(); });
if($('trophyModal')) $('trophyModal').addEventListener('click', e => { if(e.target === $('trophyModal')) closeTrophyModal(); });
if($('trophyTabs')){
  $('trophyTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-ttab]');
    if(!b) return;
    Audio.ac(); sfx.tab();
    trophyTab = b.dataset.ttab;
    renderTrophyModal();
  });
}
if($('trophyBody')){
  $('trophyBody').addEventListener('click', e => {
    const btn = e.target.closest('[data-claim-ach]');
    if(!btn || btn.disabled) return;
    Audio.ac();
    claimAchievement(btn.dataset.claimAch);
  });
}
if($('btnOverVipBoxes')){
  $('btnOverVipBoxes').addEventListener('click', () => {
    $('btnOverVipBoxes').blur();
    if(unopenedVipBoxes <= 0) return;
    Audio.ac();
    openVipBoxModal(unopenedVipBoxes);
  });
}
if($('btnMenuVipBox')){
  $('btnMenuVipBox').addEventListener('click', () => {
    $('btnMenuVipBox').blur();
    if(unopenedVipBoxes <= 0) return;
    Audio.ac();
    openVipBoxModal(unopenedVipBoxes);
  });
}
if($('menuBoosts')){
  $('menuBoosts').addEventListener('click', e => {
    const btn = e.target.closest('[data-boost]');
    if(!btn || btn.disabled) return;
    Audio.ac();
    buyPreBoost(btn.dataset.boost);
  });
}

if($('vipBoxStage')){
  $('vipBoxStage').addEventListener('click', handleVipStageAction);
  $('vipBoxStage').addEventListener('keydown', e => {
    if(e.code === 'Space' || e.code === 'Enter'){ e.preventDefault(); handleVipStageAction(); }
  });
}
if($('vipBoxCard')){
  $('vipBoxCard').addEventListener('click', e => {
    if(e.target.closest('button') || e.target.closest('#vipBoxStage')) return;
    handleVipStageAction();
  });
}
if($('btnVipOpen')) $('btnVipOpen').addEventListener('click', handleVipStageAction);
if($('btnVipDouble')) $('btnVipDouble').addEventListener('click', doubleVipBoxShards);
if($('btnVipDone')) $('btnVipDone').addEventListener('click', () => { Audio.ac(); sfx.click(); closeVipBoxModal(); });

$('modalBody').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if(btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true'){
    Audio.ac();
    const skinId = btn.dataset.buySkin, ballId = btn.dataset.buyBall, trophyId = btn.dataset.buyTrophy, upgId = btn.dataset.buyUpg;
    const exch = btn.dataset.exch, shopAdDia = btn.dataset.shopAdDia, vipId = btn.dataset.buyVip, vipDraw = btn.dataset.vipDraw;
    const buyBoost = btn.dataset.buyBoost, luckySpin = btn.dataset.luckySpin, openVipNow = btn.dataset.openVipNow;
    const shopFlt = btn.dataset.shopFilter, vipWish = btn.dataset.vipWish;
    if(shopFlt){ sfx.click(); shopFilters[shopTab] = shopFlt; renderModal(); return; }
    if(vipWish){ toggleVipWishlist(vipWish); return; }
    if(openVipNow){ if(unopenedVipBoxes > 0){ closeModal(); openVipBoxModal(unopenedVipBoxes); } return; }
    if(luckySpin){ spinLuckyPack(); return; }
    if(buyBoost){ buyPreBoost(buyBoost); return; }
    if(vipDraw){ drawRandomVipShard(); return; }
    if(vipId){ craftOrEquipVip(vipId); return; }
    if(skinId){ buyOrEquipSkin(skinId); return; }
    if(ballId){ buyOrEquipBall(ballId); return; }
    if(trophyId){ buyOrEquipTrophy(trophyId); return; }
    if(upgId){
      const u = UPGRADES.find(x => x.id === upgId); if(!u) return;
      const lv = SHOP.upg[upgId] || 0; if(lv >= u.max) return;
      const cost = u.costs[lv];
      if(!payCoinsWithCover(cost)) return;
      SHOP.upg[upgId] = lv + 1; saveShop(); sfx.gift();
      spawnShopBurst(160, 155, '#ffd426', 22);
      refreshMenuStats(); hud();
      if(state === 'over') renderGameOverUI();
      renderModal();
      return;
    }
    if(shopAdDia){
      if(shopAd2xCooldown > 0 || PortalSDK.isAdPlaying()) return;
      PortalSDK.showRewardedAd(() => {
        const curDia = CAREER.diamonds || 0;
        const bonus = curDia > 0 ? Math.min(curDia, 50) : 2;
        addDiamonds(bonus, null, null, false);
        shopAd2xCooldown = 30;
        if(sfx.diamond) sfx.diamond(); else sfx.gift();
        spawnShopBurst(162, 155, '#48f5e2', 26);
        refreshMenuStats(); hud();
        if(state === 'over') renderGameOverUI();
        if(modalOpen) renderModal();
      }, () => {});
      return;
    }
    if(exch){ performShopExchange(exch); return; }
    return;
  }
  // Clicking anywhere on a card (even locked/unaffordable) previews it LIVE on the spotlight stage!
  const card = e.target.closest('.shop-item');
  if(!card) return;
  Audio.ac(); sfx.click();
  if(card.dataset.previewVip){
    const v = getVipDef(card.dataset.previewVip);
    if(v){
      applyVipPreview(v);
      spawnShopBurst(162, 158, '#ffe44d', 16);
      spawnShopBurst(162, 158, '#d878ff', 10);
      renderModal();
    }
  } else if(card.dataset.previewSkin){
    previewSkin = card.dataset.previewSkin;
    spawnShopBurst(148, 170, '#7fe8ff', 14);
    renderModal();
  } else if(card.dataset.previewBall){
    previewBall = card.dataset.previewBall;
    const b = getBallDef(previewBall);
    spawnShopBurst(214, 130, b.trail || '#ffd426', 14);
    renderModal();
  } else if(card.dataset.previewTrophy){
    previewTrophy = card.dataset.previewTrophy;
    const tr = getTrophyDef(previewTrophy);
    spawnShopBurst(170, 162, (tr && tr.glow) || '#ffd426', 14);
    renderModal();
  }
});

if($('btnQuickD2C')) $('btnQuickD2C').addEventListener('click', () => { Audio.ac(); performShopExchange('d2c1'); });

$('stageAction').addEventListener('click', () => {
  const btn = $('stageAction'); if(btn.disabled) return;
  Audio.ac();
  if(btn.dataset.stageKind === 'vip') craftOrEquipVip(btn.dataset.stageId);
  else if(btn.dataset.stageKind === 'skin') buyOrEquipSkin(btn.dataset.stageId);
  else if(btn.dataset.stageKind === 'ball') buyOrEquipBall(btn.dataset.stageId);
  else if(btn.dataset.stageKind === 'trophy') buyOrEquipTrophy(btn.dataset.stageId);
});

document.querySelectorAll('#shopTabs [data-tab]').forEach(b => b.addEventListener('click', () => {
  Audio.ac(); sfx.tab();
  shopTab = b.dataset.tab;
  if(shopTab === 'vip'){
    applyVipPreview(getVipDef(previewVipId) || VIP_ITEMS[0]);
  } else {
    previewTrophy = shopTab === 'trophies' ? (SHOP.trophy || previewTrophy || TROPHIES_CATALOG[0].id) : SHOP.trophy;
  }
  renderModal();
}));

function openModal(initialTab){
  Audio.ac(); sfx.click();
  if(typeof initialTab === 'string') shopTab = initialTab;
  previewSkin = SHOP.skin; previewBall = SHOP.ball;
  previewTrophy = shopTab === 'trophies' ? (SHOP.trophy || TROPHIES_CATALOG[0].id) : SHOP.trophy;
  if(shopTab === 'vip') applyVipPreview(getVipDef(previewVipId) || VIP_ITEMS[0]);
  lastVipDraw = null;
  shopParts = [];
  modalOpen = true; renderModal(); refreshComUI(); $('modal').hidden = false;
  $('modalClose').focus({ preventScroll: true });
}
function closeModal(){
  sfx.click();
  modalOpen = false; $('modal').hidden = true;
  if(state === 'menu') $('btnShop').focus({ preventScroll: true });
  else if(state === 'over') $('btnRetry').focus({ preventScroll: true });
}

/* ---------- MY CLUB & KIT CUSTOMIZER MODAL ---------- */
let clubModalOpen = false, clubEditTab = 'club', clubT = 0;
let clubParts = [];
const clubSprCache = {};

function activeCustomKit(){
  return clubEditTab === 'nat' ? CUSTOM.natKit : CUSTOM.clubKit;
}

function spawnClubBurst(x, y, col, n){
  for(let i = 0; i < (n || 14); i++){
    const a = Math.random() * 6.283, v = 40 + Math.random() * 95;
    if(clubParts.length >= 60) clubParts.shift();
    clubParts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 0.5, max: 0.5, col, s: 4 + Math.random() * 2.5 });
  }
}

function getClubPreviewSprites(isNat){
  const kit = makeTeamFromCustom(isNat);
  const num = getPlayerShirtNum();
  const key = (isNat ? 'N:' : 'C:') + num + ':' + kit.shirt + ':' + (kit.alt || '') + ':' + (kit.pat || '') + ':' + kit.shorts;
  if(!clubSprCache[key]){
    const keys = Object.keys(clubSprCache);
    if(keys.length > 24) delete clubSprCache[keys[0]];
    clubSprCache[key] = {
      kit,
      frontIdle: buildSprite(POSES.idle, { kit, shirtNum: num }),
      frontFlap: buildSprite(POSES.flap, { kit, shirtNum: num }),
      backStand: buildSprite(BPOSE.stand, { kit, shirtNum: num, head: BACK_HEAD, torso: BACK_TORSO, back: true, noNameBar: true })
    };
  }
  return clubSprCache[key];
}

function updateClubStageLabels(){
  const num = getPlayerShirtNum();
  const pName = getPlayerBackName();
  const isNat = clubEditTab === 'nat';
  const tName = isNat ? (CUSTOM.natName || 'VIETNAM') : (CUSTOM.clubName || 'SOLARIS FC');
  const tCode = isNat ? (CUSTOM.natCode || 'VNM') : (CUSTOM.clubCode || 'SOL');
  if($('clubIdPill')) $('clubIdPill').textContent = '#' + num + ' ' + pName;
  if($('clubStageName')) $('clubStageName').textContent = tName + ' (' + tCode + ')';
  if($('clubStageSub')) $('clubStageSub').textContent = '#' + num + ' ' + pName;
}

function applyClubChange(wearCustomKit){
  saveCustom();
  if(wearCustomKit && SHOP.skin !== 'classic'){
    SHOP.skin = 'classic';
    previewSkin = 'classic';
    saveShop();
  }
  if(TOUR){
    const isNat = isNationalTour(TOUR.def);
    TOUR.me = makeTeamFromCustom(isNat);
    if(MATCH && MATCH.opp && cdist(TOUR.me.shirt, MATCH.opp.shirt) < 110){
      MATCH.opp = generateRandomOpponent(TOUR.me, isNat);
    }
    if(scene){
      scene.me = TOUR.me;
      if(MATCH && MATCH.opp) scene.opp = MATCH.opp;
      updateSceneLabels(scene);
    }
  }
  applyCosmeticChange();
  updateClubStageLabels();
  hud();
}

function renderSwatchRow(elId, prop, curHex){
  const el = $(elId); if(!el) return;
  const norm = String(curHex || '#ffffff').toLowerCase();
  el.innerHTML = KIT_SWATCHES.map(c => `<button type="button" class="sw-dot${c.toLowerCase() === norm ? ' on' : ''}" data-sw-prop="${prop}" data-sw-col="${c}" style="background:${c}" aria-label="${c}"></button>`).join('');
}

function renderClubModal(syncInputs){
  document.querySelectorAll('#clubKitTabs [data-ckit]').forEach(b => {
    b.setAttribute('aria-selected', String(b.dataset.ckit === clubEditTab));
  });
  if(syncInputs){
    if($('inpPlayerName')) $('inpPlayerName').value = CUSTOM.playerName || 'STRIKER';
    if($('inpShirtNum')) $('inpShirtNum').value = String(getPlayerShirtNum());
    if($('inpClubName')) $('inpClubName').value = CUSTOM.clubName || 'SOLARIS FC';
    if($('inpClubCode')) $('inpClubCode').value = CUSTOM.clubCode || 'SOL';
    if($('inpNatName')) $('inpNatName').value = CUSTOM.natName || 'VIETNAM';
    if($('inpNatCode')) $('inpNatCode').value = CUSTOM.natCode || 'VNM';
  }
  const num = getPlayerShirtNum();
  document.querySelectorAll('#numQuick button[data-num]').forEach(b => {
    b.classList.toggle('on', parseInt(b.dataset.num, 10) === num);
  });
  const kit = activeCustomKit();
  const patKey = kit.pat || 'solid';
  document.querySelectorAll('#patGrid [data-pat]').forEach(b => {
    b.classList.toggle('on', b.dataset.pat === patKey);
  });
  renderSwatchRow('swShirt', 'shirt', kit.shirt);
  renderSwatchRow('swAlt', 'alt', kit.alt);
  renderSwatchRow('swShorts', 'shorts', kit.shorts);
  if($('colShirt')) $('colShirt').value = kit.shirt || '#d91e2a';
  if($('colAlt')) $('colAlt').value = kit.alt || '#ffffff';
  if($('colShorts')) $('colShorts').value = kit.shorts || '#ffffff';

  const presets = clubEditTab === 'nat' ? NAT_PRESETS : CLUB_PRESETS;
  if($('presetGrid')){
    $('presetGrid').innerHTML = presets.map(p => `<button type="button" class="preset-btn" data-preset="${p.id}"><span class="preset-sw" style="background:${kitCss(p)}"></span><b>${I18n.t(p.labelKey)}</b></button>`).join('');
  }
  updateClubStageLabels();
}

function updateClubPreview(dt){
  clubT += dt;
  for(const p of clubParts){
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 120 * dt;
  }
  clubParts = clubParts.filter(p => p.life > 0);
}

function renderClubPreview(){
  const c = $('clubPreview'); if(!c) return;
  const g = c.getContext('2d'), cw = c.width, ch = c.height;
  g.clearRect(0, 0, cw, ch);

  // Stadium night backdrop
  const bg = g.createLinearGradient(0, 0, 0, ch);
  bg.addColorStop(0, '#091833'); bg.addColorStop(0.65, '#143366'); bg.addColorStop(1, '#08172b');
  g.fillStyle = bg; g.fillRect(0, 0, cw, ch);

  g.fillStyle = 'rgba(255,255,255,.05)';
  g.fillRect(0, 136, cw, 52);
  for(let i = 0; i < 10; i++){
    const fx = (i * 33 + 18) % cw, fy = 148 + (i % 3) * 13;
    const tw = Math.max(0, Math.sin(clubT * 4.6 + i * 1.9));
    if(tw > 0.74){ g.fillStyle = 'rgba(255,250,220,' + ((tw - 0.74) * 3.2) + ')'; g.beginPath(); g.arc(fx, fy, 2.2, 0, 6.283); g.fill(); }
  }

  // Twin stadium spotlights
  const sw = Math.sin(clubT * 1.1) * 12;
  const spL = g.createLinearGradient(44, 0, 108 + sw, 240);
  spL.addColorStop(0, 'rgba(130,220,255,.28)'); spL.addColorStop(1, 'rgba(130,220,255,0)');
  g.fillStyle = spL; g.beginPath(); g.moveTo(18, 0); g.lineTo(58, 0); g.lineTo(156 + sw, 248); g.lineTo(42 + sw, 248); g.closePath(); g.fill();

  const spR = g.createLinearGradient(cw - 44, 0, 218 - sw, 240);
  spR.addColorStop(0, 'rgba(255,224,110,.26)'); spR.addColorStop(1, 'rgba(255,224,110,0)');
  g.fillStyle = spR; g.beginPath(); g.moveTo(cw - 58, 0); g.lineTo(cw - 18, 0); g.lineTo(278 - sw, 248); g.lineTo(164 - sw, 248); g.closePath(); g.fill();

  // Wide twin turf podium
  const isNat = clubEditTab === 'nat';
  const sprs = getClubPreviewSprites(isNat);
  const podY = 234;
  g.fillStyle = '#071426'; g.beginPath(); g.ellipse(160, podY + 13, 136, 26, 0, 0, 6.283); g.fill();
  const podGr = g.createLinearGradient(24, podY - 22, 296, podY + 22);
  podGr.addColorStop(0, '#1fa84a'); podGr.addColorStop(0.5, '#34d966'); podGr.addColorStop(1, '#148537');
  g.fillStyle = podGr; g.beginPath(); g.ellipse(160, podY, 130, 22, 0, 0, 6.283); g.fill();
  g.strokeStyle = sprs.kit.shirt || '#ffd426';
  g.lineWidth = 3; g.beginPath(); g.ellipse(160, podY, 130, 22, 0, 0, 6.283); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(160, podY - 21); g.lineTo(160, podY + 21); g.stroke();

  // Left: FRONT Striker + juggling ball
  const fx = 92, bounce = Math.abs(Math.sin(clubT * 3.2));
  const fy = 176 - bounce * 13;
  const fSpr = bounce > 0.48 ? sprs.frontFlap : sprs.frontIdle;
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath(); g.ellipse(fx, podY - 2, 28 - bounce * 4, 6.5, 0, 0, 6.283); g.fill();
  g.save(); g.imageSmoothingEnabled = false;
  g.drawImage(fSpr, fx - 48, fy - 58, 96, 118);
  g.restore();

  const bx = 138 + Math.sin(clubT * 2.4) * 6;
  const by = 192 - Math.abs(Math.sin(clubT * 3.2 + 0.55)) * 38;
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(bx, podY + 1, 11, 3.5, 0, 0, 6.283); g.fill();
  g.save(); g.translate(bx, by); g.rotate(clubT * 4.5); ballPix(g, 10.5, SHOP.ball); g.restore();

  // Right: BACK Striker (showing custom Shirt Name + 1..99 pixel number!)
  const rx = 228, rBob = Math.sin(clubT * 2.4) * 2.5;
  const ry = 175 + rBob;
  const bW = 104, bH = 128;
  const bLeft = rx - bW / 2, bTop = ry - 62;
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath(); g.ellipse(rx, podY - 2, 30, 6.8, 0, 0, 6.283); g.fill();
  g.save(); g.imageSmoothingEnabled = false;
  g.drawImage(sprs.backStand, bLeft, bTop, bW, bH);
  g.restore();

  // Crisp back-of-shirt shoulder print + floating nameplate pill above head
  const pName = getPlayerBackName();
  const numCol = sprs.kit.num || '#ffffff';
  const numOutline = lum(numCol) > 0.55 ? 'rgba(10,16,28,.92)' : 'rgba(255,255,255,.9)';
  const shoulderY = bTop + ((13.4 + OY) / CH) * bH;
  g.save();
  g.font = '900 7.5px ' + FONT_U;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 2.2; g.strokeStyle = numOutline;
  g.strokeText(pName.slice(0, 8), rx, shoulderY);
  g.fillStyle = numCol;
  g.fillText(pName.slice(0, 8), rx, shoulderY);

  // Floating nameplate badge above Back Striker so full ≤10-char name is crystal-clear
  const badgeTxt = '#' + getPlayerShirtNum() + ' ' + pName;
  g.font = '800 11px ' + FONT_U;
  const bw = Math.max(68, g.measureText(badgeTxt).width + 16);
  const bx0 = clamp(rx - bw / 2, 158, cw - bw - 6), by0 = bTop - 16;
  g.fillStyle = 'rgba(9,20,42,.88)';
  rr(g, bx0, by0, bw, 19, 9.5); g.fill();
  g.strokeStyle = '#ffd426'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#ffe65c';
  g.fillText(badgeTxt, bx0 + bw / 2, by0 + 10);

  // FRONT / BACK view labels
  g.font = '800 9.5px ' + FONT_U;
  g.fillStyle = 'rgba(9,20,42,.82)';
  rr(g, fx - 32, podY + 8, 64, 15, 7.5); g.fill();
  rr(g, rx - 32, podY + 8, 64, 15, 7.5); g.fill();
  g.fillStyle = '#9be8ff'; g.fillText(I18n.t('frontViewTag'), fx, podY + 16);
  g.fillStyle = '#ffe459'; g.fillText(I18n.t('backViewTag'), rx, podY + 16);
  g.restore();

  // Sparkle particles on color/preset pick
  for(const p of clubParts){
    const k = Math.max(0, p.life / p.max);
    g.globalAlpha = k;
    drawStar4(g, p.x, p.y, p.s * (0.5 + k * 0.6), p.col);
  }
  g.globalAlpha = 1;
}

function normalizeCustomFallbacks(){
  CUSTOM.playerName = String(CUSTOM.playerName || 'STRIKER').trim().toUpperCase().slice(0, 10) || 'STRIKER';
  CUSTOM.shirtNum = clamp(parseInt(CUSTOM.shirtNum, 10) || 10, 1, 99);
  CUSTOM.clubName = String(CUSTOM.clubName || 'SOLARIS FC').trim().toUpperCase().slice(0, 12) || 'SOLARIS FC';
  CUSTOM.clubCode = String(CUSTOM.clubCode || 'SOL').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'SOL';
  CUSTOM.natName = String(CUSTOM.natName || 'VIETNAM').trim().toUpperCase().slice(0, 12) || 'VIETNAM';
  CUSTOM.natCode = String(CUSTOM.natCode || 'VNM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'VNM';
}

function openClubModal(){
  Audio.ac(); sfx.click();
  clubEditTab = (TOUR && isNationalTour(TOUR.def)) ? 'nat' : 'club';
  clubParts = [];
  clubModalOpen = true;
  renderClubModal(true);
  renderClubPreview();
  if($('clubModal')) $('clubModal').hidden = false;
  if($('clubClose')) $('clubClose').focus({ preventScroll: true });
}

function closeClubModal(){
  sfx.click();
  normalizeCustomFallbacks();
  applyClubChange(false);
  clubModalOpen = false;
  if($('clubModal')) $('clubModal').hidden = true;
  if(state === 'menu' && $('btnClub')) $('btnClub').focus({ preventScroll: true });
}

if($('btnClub')) $('btnClub').addEventListener('click', openClubModal);
if($('clubClose')) $('clubClose').addEventListener('click', closeClubModal);
if($('clubModal')) $('clubModal').addEventListener('click', e => { if(e.target === $('clubModal')) closeClubModal(); });
if($('btnClubDone')) $('btnClubDone').addEventListener('click', () => {
  Audio.ac(); sfx.gift();
  normalizeCustomFallbacks();
  applyClubChange(true);
  clubModalOpen = false;
  if($('clubModal')) $('clubModal').hidden = true;
  if(state === 'menu' && $('btnStart')) $('btnStart').focus({ preventScroll: true });
});

document.querySelectorAll('#clubKitTabs [data-ckit]').forEach(b => b.addEventListener('click', () => {
  Audio.ac(); sfx.tab();
  clubEditTab = b.dataset.ckit === 'nat' ? 'nat' : 'club';
  spawnClubBurst(160, 175, '#7fe8ff', 14);
  renderClubModal(false);
}));

function bindUpperInput(elId, maxLen, codeOnly, onVal, fallbackFn){
  const el = $(elId); if(!el) return;
  el.addEventListener('input', () => {
    const pos = el.selectionStart;
    let v = el.value.toUpperCase();
    if(codeOnly) v = v.replace(/[^A-Z0-9]/g, '');
    v = v.slice(0, maxLen);
    if(el.value !== v){
      el.value = v;
      try{ el.setSelectionRange(pos, pos); }catch(err){}
    }
    onVal(v);
    applyClubChange(false);
  });
  el.addEventListener('blur', () => {
    normalizeCustomFallbacks();
    el.value = fallbackFn();
    applyClubChange(false);
  });
}

bindUpperInput('inpPlayerName', 10, false, v => { CUSTOM.playerName = v.trim() || 'STRIKER'; }, () => CUSTOM.playerName);
bindUpperInput('inpClubName', 12, false, v => { CUSTOM.clubName = v.trim() || 'SOLARIS FC'; }, () => CUSTOM.clubName);
bindUpperInput('inpClubCode', 3, true, v => { CUSTOM.clubCode = v || 'SOL'; }, () => CUSTOM.clubCode);
bindUpperInput('inpNatName', 12, false, v => { CUSTOM.natName = v.trim() || 'VIETNAM'; }, () => CUSTOM.natName);
bindUpperInput('inpNatCode', 3, true, v => { CUSTOM.natCode = v || 'VNM'; }, () => CUSTOM.natCode);

function setShirtNumber(n, syncField){
  CUSTOM.shirtNum = clamp(parseInt(n, 10) || 10, 1, 99);
  if(syncField && $('inpShirtNum')) $('inpShirtNum').value = String(CUSTOM.shirtNum);
  document.querySelectorAll('#numQuick button[data-num]').forEach(b => {
    b.classList.toggle('on', parseInt(b.dataset.num, 10) === CUSTOM.shirtNum);
  });
  applyClubChange(false);
}

if($('inpShirtNum')){
  $('inpShirtNum').addEventListener('input', () => {
    const v = parseInt($('inpShirtNum').value, 10);
    if(!isNaN(v)) setShirtNumber(v, false);
  });
  $('inpShirtNum').addEventListener('change', () => setShirtNumber($('inpShirtNum').value, true));
}
if($('btnNumDec')) $('btnNumDec').addEventListener('click', () => { Audio.ac(); sfx.click(); setShirtNumber(getPlayerShirtNum() <= 1 ? 99 : getPlayerShirtNum() - 1, true); spawnClubBurst(228, 175, '#ffd426', 8); });
if($('btnNumInc')) $('btnNumInc').addEventListener('click', () => { Audio.ac(); sfx.click(); setShirtNumber(getPlayerShirtNum() >= 99 ? 1 : getPlayerShirtNum() + 1, true); spawnClubBurst(228, 175, '#ffd426', 8); });
if($('numQuick')) $('numQuick').addEventListener('click', e => {
  const b = e.target.closest('button[data-num]'); if(!b) return;
  Audio.ac(); sfx.click();
  setShirtNumber(b.dataset.num, true);
  spawnClubBurst(228, 175, '#ffd426', 10);
});

if($('patGrid')) $('patGrid').addEventListener('click', e => {
  const b = e.target.closest('button[data-pat]'); if(!b) return;
  Audio.ac(); sfx.click();
  const p = b.dataset.pat;
  activeCustomKit().pat = p === 'solid' ? null : p;
  applyClubChange(true);
  renderClubModal(false);
  spawnClubBurst(160, 172, activeCustomKit().alt || '#ffd426', 14);
});

if($('clubBody')) $('clubBody').addEventListener('click', e => {
  const sw = e.target.closest('button[data-sw-prop]');
  if(sw){
    Audio.ac(); sfx.click();
    const prop = sw.dataset.swProp, col = sw.dataset.swCol;
    activeCustomKit()[prop] = col;
    applyClubChange(true);
    renderClubModal(false);
    spawnClubBurst(160, 172, col, 12);
    return;
  }
  const pr = e.target.closest('button[data-preset]');
  if(pr){
    Audio.ac(); sfx.point();
    const list = clubEditTab === 'nat' ? NAT_PRESETS : CLUB_PRESETS;
    const found = list.find(x => x.id === pr.dataset.preset);
    if(!found) return;
    const k = activeCustomKit();
    k.shirt = found.shirt; k.alt = found.alt; k.shorts = found.shorts; k.pat = found.pat;
    applyClubChange(true);
    renderClubModal(false);
    spawnClubBurst(92, 172, found.shirt, 14);
    spawnClubBurst(228, 172, found.alt || '#ffd426', 14);
  }
});

[['colShirt', 'shirt'], ['colAlt', 'alt'], ['colShorts', 'shorts']].forEach(([elId, prop]) => {
  const el = $(elId); if(!el) return;
  el.addEventListener('input', () => {
    activeCustomKit()[prop] = el.value;
    applyClubChange(true);
    renderSwatchRow(prop === 'shirt' ? 'swShirt' : prop === 'alt' ? 'swAlt' : 'swShorts', prop, el.value);
  });
});

function refreshMuteUI(){
  const m = Audio.isMuted(), label = I18n.t(m ? 'unmuteAria' : 'muteAria');
  const icon = m
    ? '<path d="M2 6h3l4-3v10l-4-3H2z"/><path d="M11 6l4 4m0-4-4 4" stroke="#fff7df" stroke-width="1.6"/>'
    : '<path d="M2 6h3l4-3v10l-4-3H2z"/><path d="M11 5.2a4 4 0 0 1 0 5.6l-.9-.9a2.7 2.7 0 0 0 0-3.8z"/>';
  ['btnMute', 'btnMenuMute'].forEach(id => $(id).setAttribute('aria-label', label));
  $('muteIcon').innerHTML = icon; $('muteIcon2').innerHTML = icon;
}
function toggleMute(){ Audio.setMuted(!Audio.isMuted()); refreshMuteUI(); Audio.ac(); }

$('btnLang').addEventListener('click', () => { Audio.ac(); sfx.click(); I18n.setLang(I18n.getLang() === 'en' ? 'vi' : 'en'); });
$('btnMenuMute').addEventListener('click', () => { toggleMute(); sfx.click(); });
$('btnMenuCoins').addEventListener('click', () => openModal('kits'));
if($('btnMenuDiamonds')) $('btnMenuDiamonds').addEventListener('click', () => openModal('rewards'));
if($('btnShopDiamonds')) $('btnShopDiamonds').addEventListener('click', () => { Audio.ac(); sfx.tab(); shopTab = 'rewards'; renderModal(); });
$('btnShop').addEventListener('click', () => openModal());
$('btnOverShop').addEventListener('click', () => openModal());
$('modalClose').addEventListener('click', closeModal);
$('modal').addEventListener('click', e => { if(e.target === $('modal')) closeModal(); });

document.querySelectorAll('#segCom [data-v]').forEach(b => b.addEventListener('click', () => {
  Audio.ac(); sfx.click();
  Audio.setComMode(b.dataset.v);
  refreshComUI();
}));

I18n.onChange(() => {
  refreshLangUI();
  refreshMuteUI();
  refreshMenuStats();
  if(modalOpen) renderModal();
  if(clubModalOpen) renderClubModal(false);
  if(trophyModalOpen) renderTrophyModal();
  if(vipBoxModalOpen) renderVipBoxModal();
  updateSceneLabels(scene);
  updateSceneLabels(prevScene);
  hud();
  if(state === 'over') renderGameOverUI();
});

function retryWithAd(){
  if(inputLock > 0 || PortalSDK.isAdPlaying()) return;
  if($('btnRetry')) $('btnRetry').blur();
  // If player skips reviving with unopened VIP boxes, auto-open them 1-by-1 first!
  if(state === 'over' && unopenedVipBoxes > 0){
    openVipBoxModal(unopenedVipBoxes, () => PortalSDK.showMidrollAd(() => newGame()));
    return;
  }
  PortalSDK.showMidrollAd(() => newGame());
}

function action(){ Audio.ac(); if(state === 'ready'){ begin(); return; } if(state === 'blackhole'){ bhFlap(); return; } if(state === 'play') flap(); }
cvs.addEventListener('contextmenu', e => e.preventDefault());
cvs.addEventListener('pointerdown', e => {
  if(e.target !== cvs) return;
  e.preventDefault();
  try{ window.focus(); }catch(err){}
  if(document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if(adPaused || state === 'fouled' || spLockT > 0) return;
  if(state === 'setpiece'){ spDown(gamePt(e)); try{ cvs.setPointerCapture(e.pointerId); }catch(err){} return; }
  if(e.pointerType === 'mouse' && e.button !== 0) return;
  action();
});
cvs.addEventListener('pointermove', e => { if(!adPaused && state === 'setpiece') spMove(gamePt(e)); });
cvs.addEventListener('pointerup', e => { if(!adPaused && state === 'setpiece') spUp(gamePt(e)); });
cvs.addEventListener('pointercancel', () => { if(state === 'setpiece') spUp(null); });
window.addEventListener('keyup', e => { if(!adPaused && state === 'setpiece' && spKey(e, false)) e.preventDefault(); });

function bindActionButton(el, fn){
  const stopOnly = e => { e.preventDefault(); e.stopPropagation(); };
  el.addEventListener('touchstart', stopOnly, { passive: false });
  el.addEventListener('mousedown', stopOnly);
  el.addEventListener('click', stopOnly);
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    el.blur();
    if(adPaused || state === 'fouled' || spLockT > 0) return;
    Audio.ac();
    fn();
  });
}
bindActionButton($('btnShoot'), () => { if(state === 'play') triggerActiveShot(); });
bindActionButton($('btnDash'), () => { if(state === 'ready') begin(); dash(); });
$('btnPause').addEventListener('click', () => { $('btnPause').blur(); pause(); });
$('btnStart').addEventListener('click', () => { $('btnStart').blur(); Audio.ac(); newGame(); });
$('btnRetry').addEventListener('click', retryWithAd);
if($('btnReviveSkip')) $('btnReviveSkip').addEventListener('click', () => {
  $('btnReviveSkip').blur();
  if(state !== 'revive' || PortalSDK.isAdPlaying()) return;
  Audio.ac(); sfx.click();
  enterRunSummary();
});
if($('btnReviveDia')) $('btnReviveDia').addEventListener('click', () => {
  $('btnReviveDia').blur();
  if(inputLock > 0 || !run || (run.revives || 0) >= MAX_REVIVES || PortalSDK.isAdPlaying()) return;
  const cost = getReviveCost();
  if((CAREER.diamonds || 0) < cost) return;
  revivePaused = true;
  Audio.ac();
  addDiamonds(-cost);
  performRevive();
});
$('btnRevive').addEventListener('click', () => {
  $('btnRevive').blur();
  if(inputLock > 0 || !run || (run.revives || 0) >= MAX_REVIVES || PortalSDK.isAdPlaying()) return;
  revivePaused = true;
  Audio.ac();
  PortalSDK.showRewardedAd(() => {
    performRevive();
  }, () => {
    revivePaused = false;
  });
});
if($('btnAd2x')) $('btnAd2x').addEventListener('click', () => {
  $('btnAd2x').blur();
  if(!run || PortalSDK.isAdPlaying()) return;
  const canCoins = (run.coins || 0) > 0 && !run.coinsDoubled;
  const unclaimedDia = Math.max(0, (run.diamonds || 0) - (run.diamondsDoubledAmt || 0));
  if(!canCoins && unclaimedDia <= 0) return;
  Audio.ac();
  PortalSDK.showRewardedAd(() => {
    if(canCoins){
      const bonus = run.coins;
      run.coinsDoubled = true;
      addCoins(bonus, null, null, 'run');
    }
    if(unclaimedDia > 0){
      addDiamonds(unclaimedDia, null, null, true);
      run.diamondsDoubledAmt = run.diamonds;
    }
    if(sfx.shardChime) sfx.shardChime(); else if(unclaimedDia > 0 && sfx.diamond) sfx.diamond(); else sfx.gift();
    renderGameOverUI(true);
    refreshMenuStats();
    hud();
  }, () => {});
});
$('btnMenu').addEventListener('click', () => {
  $('btnMenu').blur();
  if(state === 'over' && unopenedVipBoxes > 0){
    openVipBoxModal(unopenedVipBoxes, () => toMenu());
    return;
  }
  toMenu();
});
$('btnResume').addEventListener('click', () => { $('btnResume').blur(); resume(); });
$('btnQuit').addEventListener('click', () => { $('btnQuit').blur(); toMenu(); });
$('btnMute').addEventListener('click', () => { $('btnMute').blur(); toggleMute(); });

/* Capture-phase scroll guard for iframe embeds (Poki / CrazyGames / GD / GamePix) */
window.addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName;
  if(tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
  if(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(e.code)){
    e.preventDefault();
  }
}, { capture: true });

window.addEventListener('keydown', e => {
  if(adPaused) return;
  const k = e.code, jump = k === 'Space' || k === 'ArrowUp' || k === 'KeyW';
  if(vipBoxModalOpen){
    const st = vipBoxState;
    if(k === 'Escape' && st && st.phase === 'opened' && st.curIdx >= st.total){ e.preventDefault(); closeVipBoxModal(); }
    else if((k === 'Space' || k === 'Enter') && !e.repeat && document.activeElement !== $('btnVipDouble') && document.activeElement !== $('btnVipDone')){
      e.preventDefault(); handleVipStageAction();
    }
    return;
  }
  if(trophyModalOpen){ if(k === 'Escape'){ e.preventDefault(); closeTrophyModal(); } return; }
  if(clubModalOpen){ if(k === 'Escape'){ e.preventDefault(); closeClubModal(); } return; }
  if(modalOpen){ if(k === 'Escape'){ e.preventDefault(); closeModal(); } return; }
  const tag = e.target && e.target.tagName;
  if(tag === 'INPUT' || tag === 'TEXTAREA') return;
  if(state === 'menu'){ if((k === 'Enter' || k === 'Space') && (document.activeElement === document.body || document.activeElement === $('btnStart'))){ e.preventDefault(); Audio.ac(); newGame(); } return; }
  if(state === 'revive'){ if(k === 'Escape' && inputLock <= 0){ e.preventDefault(); enterRunSummary(); } return; }
  if(state === 'over'){ if((jump || (k === 'Enter' && (document.activeElement === document.body || document.activeElement === $('btnRetry')))) && inputLock <= 0){ e.preventDefault(); retryWithAd(); } return; }
  if(state === 'paused'){ if(k === 'KeyP' || k === 'Escape' || jump){ e.preventDefault(); resume(); } return; }
  if(state === 'fouled'){ if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); } e.preventDefault(); return; }
  if(state === 'setpiece'){ if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); return; } if(spKey(e, true)) e.preventDefault(); return; }
  if(state === 'blackhole'){ if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); return; } if(jump){ e.preventDefault(); if(!e.repeat) bhFlap(); } return; }
  if(state === 'trophy'){ if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); } if(jump) e.preventDefault(); return; }
  if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); return; }
  if(jump){ e.preventDefault(); if(!e.repeat) action(); return; }
  if(k === 'KeyA'){ e.preventDefault(); if(!e.repeat){ Audio.ac(); triggerActiveShot(); } return; }
  if(k === 'KeyS'){ e.preventDefault(); if(!e.repeat){ Audio.ac(); if(state === 'ready') begin(); dash(); } return; }
});
document.addEventListener('visibilitychange', () => {
  if(document.hidden){
    Audio.setSystemMuted(true);
    PortalSDK.gameplayStop();
    pause();
  } else {
    if(!adPaused) Audio.setSystemMuted(false);
    last = performance.now();
  }
});
window.addEventListener('pagehide', () => {
  Audio.setSystemMuted(true);
  PortalSDK.gameplayStop();
});
window.addEventListener('blur', () => pause());

/* ---------- boot ---------- */
PortalSDK.setHooks({
  onAdStart(){ adPaused = true; Audio.setSystemMuted(true); },
  onAdEnd(){ adPaused = false; if(!document.hidden) Audio.setSystemMuted(false); last = performance.now(); }
});
I18n.applyDOM();
path = buildPath();
(function preview(){
  const me = makeTeamFromCustom(false), opp = generateRandomOpponent(me, false);
  TOUR = null; scene = makeScene(TOURS[TOURS.length - 1], me, opp, 2);
  buildKits(me, opp); weather = makeWeather(scene.fx);
})();
refreshMenuStats();
refreshLangUI();
refreshComUI();
refreshMuteUI();
booted = true; resize();
PortalSDK.init().then(() => PortalSDK.loadingFinished());

let last = performance.now();
function frame(now){
  if(adPaused || document.hidden){
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min((now - last) / 1000, 1 / 30); last = now;
  try{
    update(dt); render();
    if(modalOpen){ updateShopPreview(dt); renderShopPreview(); }
    if(clubModalOpen){ updateClubPreview(dt); renderClubPreview(); }
    if(vipBoxModalOpen){ updateVipBoxStage(dt); renderVipBoxStage(); }
  }catch(err){ console.error(err); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

})();
