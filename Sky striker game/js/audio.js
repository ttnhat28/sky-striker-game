/* Professional Web Audio Engine for Sky Striker
   - Loads real MP3 assets from assets/audio/ (zero embedded Base64)
   - Broadcast EQ + Stadium Reverb processing for voice clips
   - Smooth 2-3s Audio Ducking on crowd ambience when voices speak
   - Clean, ear-friendly acoustic fallbacks if any MP3 is missing (zero harsh formant voices)
   - Portal-ready lifecycle: first-gesture unlock + auto-mute on tab hide, pause, and PortalSDK ads */
(function(){
'use strict';
window.SkyStriker = window.SkyStriker || {};

const pick = a => a[(Math.random() * a.length) | 0];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const store = {
  get(k, d){ try{ const v = localStorage.getItem('skystriker:' + k); return v === null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem('skystriker:' + k, JSON.stringify(v)); }catch(e){} }
};

/* ---------- Asset Manifest (assets/audio/*.mp3) ---------- */
const AUDIO_BASE = 'assets/audio/';
const ASSETS = {
  crowd_loop:     { file: 'crowd_loop.mp3',     loop: true,  voice: false, gain: 0.90, rev: 0.12 },
  goal_roar:      { file: 'goal_roar.mp3',      loop: false, voice: false, gain: 0.95, rev: 0.18 },
  siuuu:          { file: 'siuuu.mp3',          loop: false, voice: true,  gain: 1.00, rev: 0.34, duck: 2.4 },
  kick:           { file: 'kick.mp3',           loop: false, voice: false, gain: 0.92, rev: 0.14 },
  net_rip:        { file: 'net_rip.mp3',        loop: false, voice: false, gain: 0.95, rev: 0.22 },
  whistle:        { file: 'whistle.mp3',        loop: false, voice: false, gain: 0.80, rev: 0.24 },
  comment_goal_1: { file: 'comment_goal_1.mp3', loop: false, voice: true,  gain: 1.00, rev: 0.22, duck: 2.8 },
  comment_goal_2: { file: 'comment_goal_2.mp3', loop: false, voice: true,  gain: 1.00, rev: 0.22, duck: 2.8 },
  comment_skill:  { file: 'comment_skill.mp3',  loop: false, voice: true,  gain: 0.96, rev: 0.20, duck: 2.3 }
};
const ASSET_KEYS = Object.keys(ASSETS);

/* ---------- Core Audio Graph & State ---------- */
let AC = null;
let MASTER = null;
let SFX_BUS = null;
let VOICE_IN = null;
let VOICE_REV_IN = null;
let REV = null;
let NOISE = null;
let PINK = null;
let AMB = null;

const MASTER_VOL = 0.92;
let ambLevel = 0.35;
let ambBoostFactor = 1;
let ambBoostUntil = 0;
let duckUntil = 0;
let lastGoalCallAt = 0;
let lastGoalClip = '';
let lastSkillCallAt = 0;
let activeCommentNode = null;
let activeSiuNode = null;

const buffers = Object.create(null);   // key -> AudioBuffer
const status = Object.create(null);    // key -> 'idle' | 'loading' | 'ready' | 'missing'
const loadPromises = Object.create(null);

const muteFlags = {
  user: !!store.get('muted', false),
  sys: false,
  hidden: typeof document !== 'undefined' ? !!document.hidden : false,
  paused: false
};

const savedCom = store.get('com', 'on');
const COM = {
  mode: savedCom === 'off' ? 'off' : 'on',
  last: 0,
  queue: []
};

function isPortalAdActive(){
  try{
    const sdk = (window.SkyStriker && window.SkyStriker.PortalSDK) || window.PortalSDK;
    return !!(sdk && typeof sdk.isAdPlaying === 'function' && sdk.isAdPlaying());
  }catch(e){ return false; }
}

function isAudioBlockedBySystem(){
  return muteFlags.sys || muteFlags.hidden || muteFlags.paused || isPortalAdActive();
}

function isEffectivelyMuted(){
  return muteFlags.user || isAudioBlockedBySystem();
}

/* ---------- Impulse Response & Noise Buffers ---------- */
function makeStadiumIR(ctx, dur, decay){
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * dur));
  const buf = ctx.createBuffer(2, len, sr);
  for(let c = 0; c < 2; c++){
    const ch = buf.getChannelData(c);
    let lp = 0;
    for(let i = 0; i < len; i++){
      const t = i / len;
      const white = Math.random() * 2 - 1;
      // Progressive high-frequency air damping over reverb tail
      const damp = 0.25 + 0.55 * (1 - t);
      lp = lp + damp * (white - lp);
      const env = Math.pow(1 - t, decay) * Math.min(1, i / (sr * 0.015));
      ch[i] = lp * env * 0.48;
    }
    // Subtle early stadium stand reflections
    const taps = [0.018, 0.031, 0.047, 0.068, 0.095, 0.128];
    for(let k = 0; k < taps.length; k++){
      const at = Math.floor(sr * (taps[k] + (c ? 0.004 : 0) + Math.random() * 0.006));
      if(at < len) ch[at] += (k % 2 ? -1 : 1) * (0.28 - k * 0.035);
    }
  }
  return buf;
}

function makeNoiseBuffers(ctx){
  const sr = ctx.sampleRate;
  const len = sr * 2;
  NOISE = ctx.createBuffer(1, len, sr);
  const w = NOISE.getChannelData(0);
  for(let i = 0; i < len; i++) w[i] = Math.random() * 2 - 1;

  // Paul Kellet pink-noise approximation for warm, non-fatiguing stadium air
  PINK = ctx.createBuffer(2, sr * 3, sr);
  for(let c = 0; c < 2; c++){
    const d = PINK.getChannelData(c);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for(let i = 0; i < d.length; i++){
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
  }
}

/* ---------- Web Audio Graph Setup ---------- */
function setupAudio(){
  const a = AC;

  // Master limiter/compressor prevents clipping when goal roar + commentary + SFX stack
  const masterComp = a.createDynamicsCompressor();
  masterComp.threshold.value = -10;
  masterComp.knee.value = 12;
  masterComp.ratio.value = 4;
  masterComp.attack.value = 0.004;
  masterComp.release.value = 0.22;
  masterComp.connect(a.destination);

  MASTER = a.createGain();
  MASTER.gain.value = isEffectivelyMuted() ? 0 : MASTER_VOL;
  MASTER.connect(masterComp);

  makeNoiseBuffers(a);

  // Shared Stadium Convolver Reverb
  REV = a.createConvolver();
  REV.buffer = makeStadiumIR(a, 2.1, 2.7);
  const revOut = a.createGain();
  revOut.gain.value = 0.72;
  REV.connect(revOut);
  revOut.connect(MASTER);

  // Clean SFX Bus
  SFX_BUS = a.createGain();
  SFX_BUS.gain.value = 1;
  SFX_BUS.connect(MASTER);

  // Broadcast EQ + Compression Chain for Voice Clips (siuuu.mp3, comment_*.mp3)
  // Makes even phone-recorded voices sound crisp, balanced, and blended into the stadium
  VOICE_IN = a.createGain();
  VOICE_IN.gain.value = 1;

  const hp = a.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 110;
  hp.Q.value = 0.7;

  const warmth = a.createBiquadFilter();
  warmth.type = 'lowshelf';
  warmth.frequency.value = 210;
  warmth.gain.value = 1.6;

  const deMud = a.createBiquadFilter();
  deMud.type = 'peaking';
  deMud.frequency.value = 420;
  deMud.Q.value = 1.2;
  deMud.gain.value = -2.4;

  const presence = a.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3100;
  presence.Q.value = 1.1;
  presence.gain.value = 3.6;

  const air = a.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 8000;
  air.gain.value = 1.4;

  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 11500;
  lp.Q.value = 0.7;

  const voiceComp = a.createDynamicsCompressor();
  voiceComp.threshold.value = -18;
  voiceComp.knee.value = 8;
  voiceComp.ratio.value = 4;
  voiceComp.attack.value = 0.008;
  voiceComp.release.value = 0.16;

  const voiceDry = a.createGain();
  voiceDry.gain.value = 1.22;

  VOICE_IN.connect(hp);
  hp.connect(warmth);
  warmth.connect(deMud);
  deMud.connect(presence);
  presence.connect(air);
  air.connect(lp);
  lp.connect(voiceComp);
  voiceComp.connect(voiceDry);
  voiceDry.connect(MASTER);

  // Voice Stadium Reverb Send (post-EQ & post-compressor, pre-delayed + band-limited)
  VOICE_REV_IN = a.createGain();
  VOICE_REV_IN.gain.value = 0.24;

  const preDelay = a.createDelay(0.1);
  preDelay.delayTime.value = 0.028;

  const revHP = a.createBiquadFilter();
  revHP.type = 'highpass';
  revHP.frequency.value = 260;

  const revLP = a.createBiquadFilter();
  revLP.type = 'lowpass';
  revLP.frequency.value = 3600;

  voiceComp.connect(VOICE_REV_IN);
  VOICE_REV_IN.connect(preDelay);
  preDelay.connect(revHP);
  revHP.connect(revLP);
  revLP.connect(REV);

  startAmbience();
  preloadAll();
}

function ac(){
  if(!AC){
    try{
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if(Ctx){
        AC = new Ctx();
        setupAudio();
      }
    }catch(e){ AC = null; }
  }
  if(AC){
    if(isAudioBlockedBySystem()){
      if(AC.state === 'running'){
        try{ AC.suspend().catch(() => {}); }catch(e){}
      }
    } else if(AC.state === 'suspended'){
      try{ AC.resume().catch(() => {}); }catch(e){}
    }
  }
  return AC;
}

function A(){
  if(isEffectivelyMuted()) return null;
  const ctx = ac();
  if(!ctx) return null;
  return ctx;
}

function out(node, rev){
  if(!AC || !SFX_BUS) return;
  node.connect(SFX_BUS);
  if(rev && REV){
    const g = AC.createGain();
    g.gain.value = rev;
    node.connect(g);
    g.connect(REV);
  }
}

/* ---------- Asset Loader & Decoder (Silent Fallback on Missing Files) ---------- */
function decodeBuffer(ctx, arrayBuf){
  return new Promise(resolve => {
    let settled = false;
    const done = buf => { if(!settled){ settled = true; resolve(buf || null); } };
    try{
      const p = ctx.decodeAudioData(arrayBuf, done, () => done(null));
      if(p && typeof p.then === 'function') p.then(done, () => done(null));
    }catch(e){ done(null); }
  });
}

const IS_FILE_PROTO = !!(window.location && window.location.protocol === 'file:');

function loadAsset(key){
  const def = ASSETS[key];
  if(!def) return Promise.resolve(null);
  if(IS_FILE_PROTO){
    status[key] = 'missing';
    return Promise.resolve(null);
  }
  if(status[key] === 'ready') return Promise.resolve(buffers[key]);
  if(status[key] === 'missing') return Promise.resolve(null);
  if(loadPromises[key]) return loadPromises[key];

  status[key] = 'loading';
  const url = AUDIO_BASE + def.file;

  loadPromises[key] = (async () => {
    try{
      if(typeof fetch !== 'function'){
        status[key] = 'missing';
        return null;
      }
      const res = await fetch(url, { cache: 'force-cache' }).catch(() => null);
      if(!res || !res.ok){
        status[key] = 'missing';
        return null;
      }
      const ct = (res.headers && res.headers.get('content-type')) || '';
      if(/text\/html|application\/json/i.test(ct)){
        status[key] = 'missing';
        return null;
      }
      const ab = await res.arrayBuffer().catch(() => null);
      if(!ab || ab.byteLength < 64){
        status[key] = 'missing';
        return null;
      }
      if(!AC){
        status[key] = 'idle';
        return null;
      }
      const decoded = await decodeBuffer(AC, ab);
      if(!decoded){
        status[key] = 'missing';
        return null;
      }
      buffers[key] = decoded;
      status[key] = 'ready';
      if(key === 'crowd_loop') attachCrowdLoopBuffer(decoded);
      return decoded;
    }catch(e){
      status[key] = 'missing';
      return null;
    }finally{
      delete loadPromises[key];
    }
  })();

  return loadPromises[key];
}

function preloadAll(){
  if(!AC || IS_FILE_PROTO) return;
  for(let i = 0; i < ASSET_KEYS.length; i++){
    const k = ASSET_KEYS[i];
    if(!status[k] || status[k] === 'idle') loadAsset(k);
  }
}

/* ---------- Buffer Playback (SFX & Processed Voice) ---------- */
function stopNodeSmooth(ref, fadeSec){
  if(!ref || !AC) return;
  const f = fadeSec || 0.06;
  try{
    const now = AC.currentTime;
    ref.gain.gain.cancelScheduledValues(now);
    ref.gain.gain.setValueAtTime(Math.max(0.0001, ref.gain.gain.value), now);
    ref.gain.gain.exponentialRampToValueAtTime(0.0001, now + f);
    ref.src.stop(now + f + 0.02);
  }catch(e){}
}

function playBuffer(key, opts){
  const a = A();
  const buf = buffers[key];
  if(!a || !buf) return null;
  const def = ASSETS[key] || {};
  opts = opts || {};

  const delay = Math.max(0, opts.delay || 0);
  const t0 = a.currentTime + delay;
  const vol = (opts.vol == null ? 1 : opts.vol) * (def.gain == null ? 1 : def.gain);
  const rev = opts.rev == null ? (def.rev || 0) : opts.rev;
  const isVoice = opts.voice != null ? opts.voice : !!def.voice;

  const src = a.createBufferSource();
  src.buffer = buf;
  if(opts.rate) src.playbackRate.setValueAtTime(opts.rate, t0);

  const g = a.createGain();
  const fadeIn = 0.008;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(0.001, vol), t0 + fadeIn);

  let maxDur = buf.duration / (opts.rate || 1);
  if(opts.duration && opts.duration < maxDur){
    maxDur = opts.duration;
    const fadeOut = Math.min(0.04, maxDur * 0.3);
    g.gain.setValueAtTime(Math.max(0.001, vol), t0 + Math.max(fadeIn, maxDur - fadeOut));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + maxDur);
  }

  src.connect(g);

  if(isVoice && VOICE_IN){
    // Route through Broadcast EQ + Compressor + post-EQ Stadium Reverb
    g.connect(VOICE_IN);
    if(VOICE_REV_IN && rev > 0){
      try{
        VOICE_REV_IN.gain.setTargetAtTime(clamp(rev, 0.12, 0.45), t0, 0.02);
      }catch(e){}
    }
    const duckDur = opts.duck != null ? opts.duck : clamp(def.duck || maxDur, 2.0, 3.0);
    if(duckDur > 0) duckAmb(duckDur, delay);
  } else {
    out(g, rev);
  }

  src.onended = () => { try{ src.disconnect(); g.disconnect(); }catch(e){} };

  const handle = { src, gain: g, key, endAt: t0 + maxDur };
  try{
    if(opts.duration && opts.duration < buf.duration){
      src.start(t0, opts.offset || 0, opts.duration + 0.03);
    } else {
      src.start(t0, opts.offset || 0);
    }
  }catch(e){ return null; }

  return handle;
}

/* ---------- Stadium Ambience Bed (crowd_loop.mp3 + Smooth Fallback + Ducking) ---------- */
function startAmbience(){
  const a = AC;
  if(!a || AMB) return;

  // Two-stage gain architecture:
  // [sources] -> levelGain (ambSet + ambBoost) -> duckGain (audio ducking) -> MASTER (+ light reverb)
  const levelGain = a.createGain();
  levelGain.gain.value = 0;

  const duckGain = a.createGain();
  duckGain.gain.value = 1;

  levelGain.connect(duckGain);
  duckGain.connect(MASTER);

  // Subtle stadium reverb send tapped AFTER levelGain & duckGain so it scales & ducks cleanly
  const ambRev = a.createGain();
  ambRev.gain.value = 0.12;
  duckGain.connect(ambRev);
  ambRev.connect(REV);

  const fileGain = a.createGain();
  fileGain.gain.value = 0;
  fileGain.connect(levelGain);

  // Clean, warm fallback stadium air bed (active only if crowd_loop.mp3 is missing or still loading)
  const fbGain = a.createGain();
  fbGain.gain.value = 1;
  const fbLP = a.createBiquadFilter();
  fbLP.type = 'lowpass';
  fbLP.frequency.value = 1400;
  fbLP.Q.value = 0.5;
  fbGain.connect(fbLP);
  fbLP.connect(levelGain);

  const fbNodes = [];
  const mkBand = (freq, q, gainVal, lfoHz, lfoDepth) => {
    const s = a.createBufferSource();
    s.buffer = PINK;
    s.loop = true;
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const gg = a.createGain();
    gg.gain.value = gainVal;
    s.connect(bp);
    bp.connect(gg);
    gg.connect(fbGain);
    s.start(0, Math.random() * 2.2);

    const lfo = a.createOscillator();
    lfo.frequency.value = lfoHz;
    const lg = a.createGain();
    lg.gain.value = lfoDepth;
    lfo.connect(lg);
    lg.connect(gg.gain);
    lfo.start();
    fbNodes.push(s, lfo);
  };
  mkBand(290, 0.65, 0.52, 0.08, 0.12);
  mkBand(680, 0.90, 0.34, 0.14, 0.10);
  mkBand(1250, 1.30, 0.14, 0.19, 0.05);

  AMB = {
    levelGain,
    duckGain,
    fileGain,
    fbGain,
    fbNodes,
    fileSrc: null,
    usingFile: false
  };

  if(buffers.crowd_loop){
    attachCrowdLoopBuffer(buffers.crowd_loop);
  }
  applyAmbLevel(0.45);
}

function attachCrowdLoopBuffer(buf){
  if(!AC || !AMB || !buf || AMB.usingFile) return;
  try{
    const a = AC;
    const t = a.currentTime;
    const src = a.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(AMB.fileGain);
    src.start(t, 0);

    AMB.fileSrc = src;
    AMB.usingFile = true;

    // Crossfade smoothly from fallback stadium air to real crowd_loop.mp3
    AMB.fileGain.gain.cancelScheduledValues(t);
    AMB.fileGain.gain.setValueAtTime(AMB.fileGain.gain.value, t);
    AMB.fileGain.gain.linearRampToValueAtTime(ASSETS.crowd_loop.gain, t + 0.65);

    AMB.fbGain.gain.cancelScheduledValues(t);
    AMB.fbGain.gain.setValueAtTime(AMB.fbGain.gain.value, t);
    AMB.fbGain.gain.linearRampToValueAtTime(0.0001, t + 0.65);

    // Stop fallback noise oscillators on the Web Audio clock once crossfade completes
    const oldNodes = AMB.fbNodes;
    AMB.fbNodes = [];
    for(let i = 0; i < oldNodes.length; i++){
      try{ oldNodes[i].stop(t + 0.72); }catch(e){}
    }

    applyAmbLevel(0.4);
  }catch(e){}
}

function getAmbTargetGain(){
  // Slightly different scaling for real crowd_loop vs warm fallback so both sit nicely in the mix
  const baseScale = (AMB && AMB.usingFile) ? 0.56 : 0.42;
  const boost = (AC && AC.currentTime < ambBoostUntil) ? ambBoostFactor : 1;
  return clamp(baseScale * ambLevel * boost, 0, 1.25);
}

function applyAmbLevel(tau){
  if(!AMB || !AC) return;
  const t = AC.currentTime;
  const target = getAmbTargetGain();
  AMB.levelGain.gain.cancelScheduledValues(t);
  AMB.levelGain.gain.setTargetAtTime(target, t, tau || 0.45);
}

function ambSet(l){
  ambLevel = clamp(Number(l) || 0, 0, 1.2);
  if(!AMB || !AC) return;
  const t = AC.currentTime;
  if(t >= ambBoostUntil){
    ambBoostFactor = 1;
    applyAmbLevel(0.5);
  } else {
    const baseScale = AMB.usingFile ? 0.56 : 0.42;
    const rest = clamp(baseScale * ambLevel, 0, 1.0);
    AMB.levelGain.gain.cancelScheduledValues(ambBoostUntil);
    AMB.levelGain.gain.setTargetAtTime(rest, ambBoostUntil, 0.85);
  }
}

function ambBoost(mult, dur){
  if(!AMB || !AC) return;
  const t = AC.currentTime;
  const m = clamp(mult || 1.5, 1, 2.2);
  const d = clamp(dur || 3.5, 0.6, 8);
  ambBoostFactor = Math.max(ambBoostFactor, m);
  ambBoostUntil = Math.max(ambBoostUntil, t + d);

  const g = AMB.levelGain.gain;
  const peak = getAmbTargetGain();
  const baseScale = AMB.usingFile ? 0.56 : 0.42;
  const rest = clamp(baseScale * ambLevel, 0, 1.0);

  g.cancelScheduledValues(t);
  g.setTargetAtTime(peak, t, 0.14);
  g.setTargetAtTime(rest, ambBoostUntil, 0.85);
}

function duckAmb(dur, delay){
  if(!AMB || !AC) return;
  const d = clamp(dur || 2.5, 2.0, 3.0);
  const t0 = AC.currentTime + Math.max(0, delay || 0);
  const releaseAt = Math.max(duckUntil, t0 + d);
  duckUntil = releaseAt;

  const g = AMB.duckGain.gain;
  g.cancelScheduledValues(t0);
  g.setTargetAtTime(0.38, t0, 0.08);
  g.setTargetAtTime(1.0, releaseAt, 0.55);
}

/* ---------- Clean Primitive Synthesizers (UI & Soft Acoustic Fallbacks) ---------- */
function tone(f, dur, type, vol, to, delay, rev){
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0);
  const o = a.createOscillator(), g = a.createGain();
  o.type = type || 'triangle';
  o.frequency.setValueAtTime(f, t0);
  if(to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  const v = vol || 0.05;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(v, t0 + Math.min(0.008, dur * 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); out(g, rev);
  o.start(t0); o.stop(t0 + dur + 0.03);
}

function hiss(dur, vol, ftype, freq, delay, o){
  o = o || {};
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0);
  const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
  s.buffer = o.pink ? PINK : NOISE;
  s.loop = true;
  fl.type = ftype || 'bandpass';
  fl.frequency.setValueAtTime(freq, t0);
  if(o.q) fl.Q.value = o.q;
  if(o.to) fl.frequency.exponentialRampToValueAtTime(Math.max(40, o.to), t0 + dur);
  const at = Math.min(o.atk || 0.008, dur * 0.45);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + at);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(fl); fl.connect(g); out(g, o.rev);
  s.start(t0, Math.random() * 1.4); s.stop(t0 + dur + 0.05);
}

/* ---------- Clean Acoustic Fallbacks (Zero Harsh Robotic Voices) ---------- */
function fallbackKick(delay){
  const t = delay || 0;
  // Punchy leather ball strike: tight sub-thump + mid body + short crisp slap
  tone(165, 0.13, 'sine', 0.34, 46, t, 0.08);
  tone(310, 0.055, 'triangle', 0.14, 92, t, 0.05);
  hiss(0.045, 0.18, 'bandpass', 1400, t, { q: 1.1, to: 520, atk: 0.003, rev: 0.1 });
}

function fallbackNetRip(big, delay){
  const t = delay || 0;
  const m = big ? 1.15 : 0.9;
  // Crisp nylon net swish + elastic frame snap
  hiss(0.24, 0.24 * m, 'bandpass', 2600, t, { q: 0.85, to: 850, atk: 0.006, rev: 0.24 });
  hiss(0.16, 0.12 * m, 'highpass', 3800, t + 0.02, { atk: 0.008, rev: 0.18 });
  tone(125, 0.14, 'sine', 0.20 * m, 52, t, 0.14);
}

function fallbackWhistle(pat){
  const a = A(); if(!a) return;
  const seq = pat || [[0, 0.14], [0.2, 0.14], [0.42, 0.45]];
  seq.forEach(([d, len]) => {
    const t0 = a.currentTime + 0.03 + d;
    const o = a.createOscillator(), l = a.createOscillator(), lg = a.createGain(), g = a.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(2820, t0);
    o.frequency.linearRampToValueAtTime(2920, t0 + Math.min(0.06, len * 0.4));
    l.frequency.value = 30;
    lg.gain.value = 115;
    l.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.058, t0 + 0.02);
    g.gain.setValueAtTime(0.058, t0 + Math.max(0.03, len - 0.03));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g); out(g, 0.26);
    o.start(t0); l.start(t0);
    o.stop(t0 + len + 0.03); l.stop(t0 + len + 0.03);
    hiss(len * 0.9, 0.018, 'bandpass', 4200, 0.03 + d, { q: 2.2, atk: 0.015, rev: 0.18 });
  });
}

function fallbackSiuuu(delay){
  const t = delay || 0;
  // Clean heroic turbo whoosh + bright uplifting chord (replaces old sawtooth voice)
  hiss(0.42, 0.16, 'bandpass', 700, t, { pink: true, q: 0.8, to: 2600, atk: 0.04, rev: 0.32 });
  [392, 523.25, 659.25, 783.99].forEach((f, i) => {
    tone(f, 0.34, 'triangle', 0.055, f * 1.03, t + i * 0.045, 0.34);
  });
  tone(1046.5, 0.42, 'sine', 0.045, 1174.66, t + 0.18, 0.4);
  duckAmb(2.1, t);
}

function fallbackGoalRoar(dur, amt, delay){
  const t = delay || 0;
  const d = dur || 3.2;
  const m = clamp(amt || 1, 0.4, 1.4);
  // Warm expansive stadium swell (pink noise bands + soft applause + clean brass chord)
  hiss(d, 0.28 * m, 'bandpass', 420, t, { pink: true, q: 0.65, to: 680, atk: 0.16, rev: 0.42 });
  hiss(d * 0.9, 0.20 * m, 'bandpass', 1150, t + 0.04, { pink: true, q: 0.85, to: 1650, atk: 0.22, rev: 0.38 });
  hiss(d * 0.65, 0.07 * m, 'bandpass', 2400, t + 0.08, { pink: true, q: 1.1, atk: 0.2, rev: 0.3 });
  applause(Math.min(2.6, d * 0.8), 0.75 * m, t + 0.25);
  ambBoost(1.75, d + 1.2);
}

function fallbackGoalComment(delay){
  const t = delay || 0;
  // Warm broadcast-style celebratory triad stinger (pleasant, zero harshness)
  [[523.25, 0], [659.25, 0.09], [783.99, 0.18], [1046.5, 0.28]].forEach(([f, d]) => {
    tone(f, 0.36, 'triangle', 0.055, null, t + d, 0.32);
    tone(f * 0.5, 0.32, 'sine', 0.035, null, t + d, 0.26);
  });
  duckAmb(2.0, t);
}

function fallbackSkillComment(delay){
  const t = delay || 0;
  // Crisp pentatonic flair shimmer
  [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => {
    tone(f, 0.18, 'sine', 0.045, f * 1.015, t + i * 0.045, 0.28);
  });
}

/* ---------- Crowd & Stadium Helpers (Clean & Ear-Friendly) ---------- */
function applause(dur, amt, delay){
  const a = A(); if(!a) return;
  amt = clamp(amt || 0.8, 0.2, 1.3);
  const n = Math.min(90, Math.round((dur || 1.8) * 32 * amt));
  const t0 = a.currentTime + (delay || 0);
  for(let k = 0; k < n; k++){
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    const at = t0 + Math.random() * dur;
    const v = (0.035 + Math.random() * 0.04) * amt * (1 - (at - t0) / dur * 0.55);
    s.buffer = PINK;
    f.type = 'bandpass';
    f.frequency.value = 1100 + Math.random() * 1400;
    f.Q.value = 1.2;
    g.gain.setValueAtTime(v, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
    s.connect(f); f.connect(g); out(g, 0.28);
    s.start(at, Math.random() * 2.2, 0.05);
  }
}

function drum(heavy, delay){
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0);
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(heavy ? 102 : 138, t0);
  o.frequency.exponentialRampToValueAtTime(heavy ? 46 : 68, t0 + 0.2);
  const scale = (AMB && AMB.usingFile) ? 0.45 : 0.72;
  g.gain.setValueAtTime((heavy ? 0.24 : 0.14) * scale, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
  o.connect(g); out(g, 0.35);
  o.start(t0); o.stop(t0 + 0.3);
}

function clapHit(delay){
  const scale = (AMB && AMB.usingFile) ? 0.45 : 0.75;
  hiss(0.07, 0.13 * scale, 'bandpass', 1450, delay, { pink: true, q: 0.9, rev: 0.38 });
}

function roar(dur, amt, delay){
  const t = delay || 0;
  const m = clamp(amt || 1, 0.4, 1.35);
  ambBoost(1.65 + (m - 1) * 0.35, (dur || 3.4) + 1.0);
  if(buffers.goal_roar){
    playBuffer('goal_roar', { delay: t, vol: clamp(m, 0.6, 1.15) });
    return;
  }
  fallbackGoalRoar(dur || 3.4, m, t);
}

function cheer(delay, amt){
  const t = delay || 0;
  const m = clamp(amt || 0.55, 0.2, 1.1);
  // Subtle warm crowd swell (no harsh formant voices)
  hiss(0.95, 0.16 * m, 'bandpass', 760, t, { pink: true, q: 0.75, to: 1150, atk: 0.12, rev: 0.35 });
  hiss(0.75, 0.08 * m, 'bandpass', 1550, t + 0.05, { pink: true, q: 1.0, atk: 0.14, rev: 0.3 });
  if(m >= 0.55) ambBoost(1.22, 1.4);
}

function crowdOoh(delay){
  const t = delay || 0;
  // Gentle descending stadium sigh/murmur
  hiss(1.05, 0.15, 'bandpass', 620, t, { pink: true, q: 0.9, to: 320, atk: 0.12, rev: 0.38 });
  tone(260, 0.45, 'sine', 0.028, 175, t + 0.04, 0.35);
}

function crowdDash(delay, amt){
  const t = delay || 0;
  const m = clamp(amt || 0.75, 0.25, 1.2);
  hiss(0.85, 0.15 * m, 'bandpass', 680, t, { pink: true, q: 0.75, to: 1120, atk: 0.1, rev: 0.35 });
  ambBoost(1.28, 1.6);
}

function horn(delay){
  const a = A(); if(!a) return;
  const tBase = a.currentTime + (delay || 0);
  // Warm filtered stadium brass horn (clean triangle + soft lowpass, no harsh buzz)
  [0, 0.48].forEach(d => {
    [233.08, 293.66, 349.23].forEach(f => {
      const t0 = tBase + d;
      const o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.036, t0 + 0.04);
      g.gain.setValueAtTime(0.036, t0 + 0.34);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.44);
      o.connect(lp); lp.connect(g); out(g, 0.42);
      o.start(t0); o.stop(t0 + 0.48);
    });
  });
}

function dashVoice(variant, delay){
  const a = A(); if(!a) return;
  let t = delay || 0;
  // If a goal commentary just fired moments ago, stagger SIUUU slightly so voices don't clash
  if(a.currentTime - lastGoalCallAt < 0.45 && t < 0.75){
    t = Math.max(t, 0.85);
  }
  if(buffers.siuuu){
    stopNodeSmooth(activeSiuNode, 0.05);
    const rateMap = { std: 1.0, long: 0.96, deep: 0.91, high: 1.08, short: 1.06 };
    const rate = rateMap[variant] || 1.0;
    activeSiuNode = playBuffer('siuuu', { delay: t, rate, duck: 2.5 });
    return;
  }
  fallbackSiuuu(t);
}

/* ---------- Subtle Stadium Life Tick (Drums & Climax Support) ---------- */
const AMBS = { drumT: 0, step: 0, on: false, phaseT: 5, pat: 'x.x.xxx.' };
const DRUMPATS = ['x.x.xxx.', 'x..xx..x', 'x.o.x.o.', 'xxx.c.c.', 'x.xcx.xc'];

function ambTick(dt, active, partyActive){
  if(!AC || isEffectivelyMuted() || !active) return;

  // Lift stadium crowd energy gently during party/climax mode
  if(partyActive && AC.currentTime >= ambBoostUntil - 0.2){
    ambBoost(1.38, 1.5);
  }

  // Gentle background stadium drum rhythm (very subtle when real crowd_loop.mp3 is playing)
  AMBS.phaseT -= dt;
  if(AMBS.phaseT <= 0){
    AMBS.on = !AMBS.on;
    AMBS.phaseT = AMBS.on ? (6 + Math.random() * 6) : (5 + Math.random() * 6);
    AMBS.pat = pick(DRUMPATS);
  }
  if(AMBS.on){
    AMBS.drumT -= dt;
    while(AMBS.drumT <= 0){
      AMBS.drumT += 0.28;
      const c = AMBS.pat[AMBS.step % AMBS.pat.length];
      if(c === 'x') drum(true);
      else if(c === 'o') drum(false);
      else if(c === 'c') clapHit();
      AMBS.step++;
    }
  }
}

/* ---------- Real-Audio Commentator System ---------- */
function pickGoalCommentKey(){
  const avail = ['comment_goal_1', 'comment_goal_2'].filter(k => !!buffers[k]);
  if(!avail.length) return null;
  if(avail.length === 1) return avail[0];
  const alt = avail.filter(k => k !== lastGoalClip);
  const chosen = pick(alt.length ? alt : avail);
  lastGoalClip = chosen;
  return chosen;
}

function playGoalComment(delay){
  if(isEffectivelyMuted() || COM.mode === 'off') return;
  const a = A(); if(!a) return;
  const t = delay || 0;
  lastGoalCallAt = a.currentTime + t;
  COM.last = performance.now();

  const key = pickGoalCommentKey();
  if(key){
    stopNodeSmooth(activeCommentNode, 0.07);
    activeCommentNode = playBuffer(key, { delay: t, duck: 2.8 });
    return;
  }
  fallbackGoalComment(t);
}

function skillCall(delay){
  if(isEffectivelyMuted() || COM.mode === 'off') return;
  const a = A(); if(!a) return;
  const now = performance.now();
  if(now - lastSkillCallAt < 2800) return;
  lastSkillCallAt = now;
  COM.last = now;
  const t = delay || 0;

  if(buffers.comment_skill){
    stopNodeSmooth(activeCommentNode, 0.07);
    activeCommentNode = playBuffer('comment_skill', { delay: t, duck: 2.4 });
    return;
  }
  fallbackSkillComment(t);
}

function say(key, vars, prio){
  if(isEffectivelyMuted() || COM.mode === 'off') return;
  if(key === 'goal' || key === 'pen' || key === 'fk'){
    playGoalComment(0.04);
    return;
  }
  if(key === 'skill'){
    skillCall(0.05);
    return;
  }
  // Other commentary keys no longer use robotic browser SpeechSynthesis;
  // give subtle, clean stadium atmosphere accents where appropriate
  const now = performance.now();
  if(!prio && now - COM.last < 3000) return;
  COM.last = now;
  if(key === 'trophy'){
    ambBoost(1.85, 5.0);
  } else if(key === 'win'){
    applause(2.0, 0.7, 0.15);
  }
}

function sayLater(gameTime, delay, key, vars, prio){
  COM.queue.push({ at: (gameTime || 0) + (delay || 0), key, vars, prio });
}

function goalCall(kind){
  if(isEffectivelyMuted() || COM.mode === 'off') return;
  playGoalComment(0.06);
}

function tick(gameTime, allowSpeech){
  for(let i = COM.queue.length - 1; i >= 0; i--){
    const q = COM.queue[i];
    if(gameTime >= q.at){
      COM.queue.splice(i, 1);
      if(allowSpeech) say(q.key, q.vars, q.prio);
    }
  }
}

function stopActiveVoices(){
  COM.queue.length = 0;
  stopNodeSmooth(activeCommentNode, 0.05);
  stopNodeSmooth(activeSiuNode, 0.05);
  activeCommentNode = null;
  activeSiuNode = null;
}

/* ---------- Portal Lifecycle, Mute, Pause & First-Gesture Unlock ---------- */
function syncAudioState(){
  if(!AC) return;
  const blocked = isAudioBlockedBySystem();
  const silent = isEffectivelyMuted();
  const now = AC.currentTime;

  if(blocked){
    stopActiveVoices();
    if(MASTER){
      try{
        MASTER.gain.cancelScheduledValues(now);
        MASTER.gain.setValueAtTime(0, now);
      }catch(e){}
    }
    if(AC.state === 'running'){
      try{ AC.suspend().catch(() => {}); }catch(e){}
    }
  } else {
    if(AC.state === 'suspended'){
      try{ AC.resume().catch(() => {}); }catch(e){}
    }
    if(MASTER){
      try{
        MASTER.gain.cancelScheduledValues(now);
        MASTER.gain.setTargetAtTime(silent ? 0 : MASTER_VOL, now, 0.045);
      }catch(e){}
    }
  }
}

function setMuted(m){
  muteFlags.user = !!m;
  store.set('muted', muteFlags.user);
  if(muteFlags.user) stopActiveVoices();
  syncAudioState();
}

function setSystemMuted(m){
  muteFlags.sys = !!m;
  syncAudioState();
}

function setPaused(p){
  muteFlags.paused = !!p;
  syncAudioState();
}

function isMuted(){ return muteFlags.user; }

function setComMode(mode){
  COM.mode = mode === 'off' ? 'off' : 'on';
  store.set('com', COM.mode);
  if(COM.mode === 'off') stopActiveVoices();
}

function getComMode(){ return COM.mode; }
function cancelSpeech(){ muteFlags.paused = false; stopActiveVoices(); syncAudioState(); }
function pauseSpeech(){ setPaused(true); }
function resumeSpeech(){ setPaused(false); }

/* Auto-unlock AudioContext on first user touch / click / keypress */
(function bindPortalAudioLifecycle(){
  if(typeof window === 'undefined' || typeof document === 'undefined') return;

  const UNLOCK_EVENTS = ['pointerdown', 'touchstart', 'mousedown', 'keydown', 'click'];
  let unlocked = false;

  function onFirstGesture(){
    const ctx = ac();
    if(ctx && ctx.state === 'running'){
      unlocked = true;
      for(let i = 0; i < UNLOCK_EVENTS.length; i++){
        window.removeEventListener(UNLOCK_EVENTS[i], onFirstGesture, true);
      }
    } else if(ctx && !isAudioBlockedBySystem()){
      try{
        ctx.resume().then(() => {
          if(AC && AC.state === 'running' && !unlocked){
            unlocked = true;
            for(let i = 0; i < UNLOCK_EVENTS.length; i++){
              window.removeEventListener(UNLOCK_EVENTS[i], onFirstGesture, true);
            }
          }
        }).catch(() => {});
      }catch(e){}
    }
  }

  for(let i = 0; i < UNLOCK_EVENTS.length; i++){
    window.addEventListener(UNLOCK_EVENTS[i], onFirstGesture, { capture: true, passive: true });
  }

  document.addEventListener('visibilitychange', () => {
    muteFlags.hidden = !!document.hidden;
    syncAudioState();
  });

  window.addEventListener('pagehide', () => {
    muteFlags.hidden = true;
    syncAudioState();
  });

  window.addEventListener('pageshow', () => {
    muteFlags.hidden = !!document.hidden;
    syncAudioState();
  });
})();

/* ---------- Sound Effects API ---------- */
const sfx = {
  flap(){
    hiss(0.14, 0.06, 'bandpass', 920, 0, { pink: true, q: 0.75, to: 2200 });
    tone(195, 0.055, 'sine', 0.055, 125);
  },
  zap(orange){
    if(orange){
      [880, 1320, 1760].forEach((f, i) => tone(f, 0.085, 'triangle', 0.04, f * 1.4, i * 0.042));
      hiss(0.16, 0.06, 'highpass', 4800, 0, { rev: 0.18 });
    } else {
      tone(1320, 0.075, 'triangle', 0.038, 2200);
      hiss(0.07, 0.04, 'highpass', 5400);
    }
  },
  point(){ tone(660, 0.05, 'triangle', 0.042); },
  perfect(){ tone(1046.5, 0.055, 'triangle', 0.05); tone(1568, 0.095, 'triangle', 0.05, null, 0.05, 0.18); },
  gift(){ [659.25, 880, 1174.66].forEach((f, i) => tone(f, 0.1, 'triangle', 0.055, null, i * 0.065, 0.18)); hiss(0.2, 0.04, 'highpass', 5200, 0.08); },
  ach(){ [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.15, 'triangle', 0.06, null, i * 0.075, 0.28)); },
  hit(){ hiss(0.26, 0.26, 'lowpass', 850, 0, { pink: true }); tone(155, 0.22, 'triangle', 0.12, 54); },
  shield(){ tone(320, 0.14, 'triangle', 0.065, 880); hiss(0.14, 0.1, 'highpass', 2200); },

  whistle(pat){
    const a = A(); if(!a) return;
    if(buffers.whistle){
      const buf = buffers.whistle;
      if(pat && pat.length > 1 && buf.duration <= 0.9){
        pat.forEach(([d, len]) => {
          playBuffer('whistle', { delay: 0.02 + d, duration: Math.min(buf.duration, Math.max(0.14, len + 0.05)) });
        });
      } else if(pat && pat.length === 1){
        playBuffer('whistle', { delay: 0.02 + (pat[0][0] || 0), duration: Math.min(buf.duration, Math.max(0.28, (pat[0][1] || 0.35) + 0.12)) });
      } else {
        playBuffer('whistle', { delay: 0.02 });
      }
      return;
    }
    fallbackWhistle(pat);
  },

  dash(variant, delay, iDur, crowd){
    const v = variant || pick(['std', 'std', 'short', 'high', 'deep', 'long']);
    dashVoice(v, delay);
    if(crowd !== 0){
      crowdDash((delay || 0) + 0.18, crowd || 0.7);
    }
  },

  goal(){
    roar(3.4, 1);
    if(!buffers.goal_roar && Math.random() < 0.5) horn(0.28);
  },

  kick(){
    if(buffers.kick){
      playBuffer('kick', { rate: 0.96 + Math.random() * 0.08 });
      return;
    }
    fallbackKick(0);
  },

  netRip(big){
    if(buffers.net_rip){
      playBuffer('net_rip', { vol: big ? 1.08 : 0.88, rate: big ? 0.96 : 1.04 });
      return;
    }
    fallbackNetRip(!!big, 0);
  },

  skill(){
    skillCall(0.04);
  },

  save(){ tone(175, 0.14, 'triangle', 0.1, 82); hiss(0.2, 0.12, 'lowpass', 950, 0, { pink: true }); },
  post(){ tone(1760, 0.45, 'triangle', 0.085, 1680, 0, 0.3); tone(2420, 0.32, 'sine', 0.045, null, 0, 0.25); },
  card(){ tone(240, 0.075, 'triangle', 0.045, 185); },
  fulltime(){
    this.whistle([[0, 0.22], [0.32, 0.22], [0.64, 0.55]]);
    applause(2.2, 0.8, 0.5);
  },
  trophy(){
    roar(5.6, 1.2);
    horn(0.22);
    applause(4.2, 0.95, 0.45);
  },
  pop(){ hiss(0.42, 0.08, 'lowpass', 520, 0, { pink: true, rev: 0.45 }); tone(82, 0.22, 'sine', 0.075, 40); },
  diamond(){
    [1318.5, 1760, 2093, 2637].forEach((f, i) => {
      tone(f, 0.16, 'sine', 0.06, f * 1.02, i * 0.045, 0.32);
      tone(f * 1.5, 0.11, 'triangle', 0.028, null, i * 0.045 + 0.015, 0.24);
    });
    hiss(0.16, 0.04, 'highpass', 6500, 0.02, { rev: 0.28 });
  },
  revive(){
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 0.14, 'triangle', 0.058, f * 1.03, i * 0.055, 0.28));
    hiss(0.2, 0.05, 'bandpass', 2400, 0, { q: 1.2, rev: 0.24 });
  },
  click(){ tone(560, 0.045, 'triangle', 0.05, 880); tone(920, 0.03, 'sine', 0.028, 1240, 0.015); },
  tab(){ tone(440, 0.05, 'triangle', 0.048, 680); tone(760, 0.04, 'sine', 0.032, 980, 0.02); },
  warpIn(){
    // Deep gravitational vortex suction -> hyperdrive Warp Speed whoosh (~0.95s)
    hiss(0.85, 0.2, 'bandpass', 240, 0, { pink: true, q: 1.5, to: 3200, atk: 0.08, rev: 0.48 });
    tone(220, 0.65, 'sine', 0.16, 56, 0, 0.42);
    tone(440, 0.62, 'triangle', 0.08, 1520, 0.08, 0.46);
    tone(780, 0.45, 'sine', 0.06, 2200, 0.32, 0.45);
    hiss(0.36, 0.16, 'highpass', 1800, 0.56, { atk: 0.02, rev: 0.38 });
  },
  warpOut(){
    // Explosive luminous White Hole shockwave burst & celestial chime
    tone(135, 0.24, 'sine', 0.24, 46, 0, 0.34);
    hiss(0.6, 0.18, 'bandpass', 2400, 0, { pink: true, q: 0.85, to: 380, atk: 0.02, rev: 0.46 });
    [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
      tone(f, 0.3, 'sine', 0.06, f * 1.015, i * 0.04, 0.42);
    });
  },
  energyRing(){
    // Crisp ascending sci-fi power-ring chime
    [659.25, 880, 1174.66, 1567.98].forEach((f, i) => {
      tone(f, 0.18, 'triangle', 0.065, f * 1.04, i * 0.038, 0.34);
    });
    hiss(0.18, 0.05, 'bandpass', 3200, 0.02, { q: 1.2, rev: 0.28 });
  },
  bossOverload(){
    // Boss overload rumble -> celebratory cosmic boom
    tone(180, 0.38, 'sawtooth', 0.075, 58, 0, 0.36);
    hiss(0.42, 0.16, 'lowpass', 1100, 0.05, { pink: true, rev: 0.42 });
    [523.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      tone(f, 0.26, 'triangle', 0.055, f * 1.02, 0.12 + i * 0.04, 0.38);
    });
  },
  alienWarn(){
    tone(1180, 0.075, 'triangle', 0.045, 1380, 0, 0.14);
    tone(1180, 0.075, 'triangle', 0.04, 1380, 0.12, 0.14);
  },
  alienLaser(){
    tone(960, 0.22, 'triangle', 0.09, 240, 0, 0.28);
    tone(480, 0.26, 'sine', 0.08, 120, 0.02, 0.24);
    hiss(0.24, 0.11, 'bandpass', 2400, 0, { q: 1.2, to: 720, rev: 0.24 });
  },
  shardChime(){
    // Mythic rare drop chime: rich sub-boom + sparkling ascending gold-crystal arpeggio
    tone(185, 0.16, 'sine', 0.16, 82, 0, 0.22);
    [1046.5, 1318.5, 1567.98, 2093, 2637, 3135.96].forEach((f, i) => {
      tone(f, 0.26, 'sine', 0.075, f * 1.012, i * 0.036, 0.46);
      tone(f * 1.5, 0.16, 'triangle', 0.034, null, i * 0.036 + 0.014, 0.36);
    });
    hiss(0.22, 0.048, 'highpass', 5800, 0.02, { rev: 0.38 });
  },
  bhClimax(){
    // Subtle escalating hyper-escape alarm pulse for the final 5 seconds
    tone(330, 0.16, 'triangle', 0.065, 520, 0, 0.24);
    tone(520, 0.20, 'sine', 0.06, 780, 0.14, 0.28);
    hiss(0.28, 0.08, 'bandpass', 1400, 0.04, { q: 1.4, to: 2800, rev: 0.3 });
  },
  vipDrop(){
    // Juicy bouncy landing thump when the next VIP Box lands on pedestal
    tone(190, 0.14, 'sine', 0.22, 68, 0, 0.16);
    tone(420, 0.09, 'triangle', 0.07, 560, 0.03, 0.18);
  },
  vipCharge(){
    // 0.55s escalating shake & glow tension riser
    hiss(0.55, 0.11, 'bandpass', 520, 0, { pink: true, q: 1.5, to: 2600, atk: 0.1, rev: 0.32 });
    [0, 0.13, 0.24, 0.33, 0.40, 0.46, 0.51].forEach((d, i) => {
      const f = 380 + i * 115;
      tone(f, 0.07, 'triangle', 0.045 + i * 0.006, f * 1.15, d, 0.22);
    });
  },
  vipBurst(){
    // Dramatic lid pop + sparkling celebratory chord explosion
    tone(150, 0.18, 'sine', 0.28, 52, 0, 0.25);
    hiss(0.28, 0.14, 'highpass', 2800, 0, { atk: 0.005, rev: 0.38 });
    [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
      tone(f, 0.32, 'triangle', 0.058, f * 1.015, i * 0.035, 0.42);
      tone(f * 2, 0.18, 'sine', 0.024, null, i * 0.035 + 0.02, 0.36);
    });
  }
};

window.SkyStriker.Audio = {
  ASSETS,
  ac, preloadAll,
  isMuted, setMuted, setSystemMuted, setPaused,
  getComMode, setComMode,
  ambSet, ambBoost, duckAmb, ambTick, tick,
  tone, hiss, dashVoice, crowdDash, roar, crowdOoh, cheer, horn,
  say, sayLater, goalCall, skillCall, cancelSpeech, pauseSpeech, resumeSpeech,
  sfx
};
})();
