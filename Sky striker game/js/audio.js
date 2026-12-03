/* Pure Web Audio API Engine + Synthesized Voice & Stadium Ambience
   Zero external audio files, zero copyrighted clips. */
(function(){
'use strict';
window.SkyStriker = window.SkyStriker || {};

const I18n = window.SkyStriker.I18n;
const pick = a => a[(Math.random() * a.length) | 0];

const store = {
  get(k, d){ try{ const v = localStorage.getItem('skystriker:' + k); return v === null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem('skystriker:' + k, JSON.stringify(v)); }catch(e){} }
};

let AC = null, MASTER = null, REV = null, NOISE = null, AMB = null, SOFT = null;
let muted = store.get('muted', false);
let sysMuted = false;
let ambLevel = 0.35;
const isEffectivelyMuted = () => muted || sysMuted;

function ac(){
  if(!AC){
    try{
      AC = new (window.AudioContext || window.webkitAudioContext)();
      setupAudio();
    }catch(e){ AC = null; }
  }
  if(AC && AC.state === 'suspended' && !sysMuted){
    try{ AC.resume(); }catch(e){}
  }
  return AC;
}

function makeIR(a, dur, decay){
  const len = Math.floor(a.sampleRate * dur);
  const b = a.createBuffer(2, len, a.sampleRate);
  for(let c = 0; c < 2; c++){
    const d = b.getChannelData(c);
    for(let i = 0; i < len; i++){
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * 0.55;
    }
    for(let k = 0; k < 7; k++){
      const at = Math.floor(a.sampleRate * (0.011 + k * 0.019 + Math.random() * 0.01));
      if(at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.05);
    }
  }
  return b;
}

function setupAudio(){
  const a = AC;
  const comp = a.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 5;
  comp.attack.value = 0.003; comp.release.value = 0.25;
  comp.connect(a.destination);

  MASTER = a.createGain();
  MASTER.gain.value = isEffectivelyMuted() ? 0 : 0.9;
  MASTER.connect(comp);

  NOISE = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
  const d = NOISE.getChannelData(0);
  for(let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  REV = a.createConvolver();
  REV.buffer = makeIR(a, 2.4, 2.6);
  REV.connect(MASTER);

  SOFT = new Float32Array(1024);
  for(let i = 0; i < 1024; i++){
    const x = i / 1023 * 2 - 1;
    SOFT[i] = Math.tanh(2.4 * x) / Math.tanh(2.4);
  }
  startAmbience();
}

function out(node, rev){
  node.connect(MASTER);
  if(rev){
    const g = AC.createGain();
    g.gain.value = rev;
    node.connect(g);
    g.connect(REV);
  }
}

function A(){
  if(isEffectivelyMuted()) return null;
  return ac();
}

function tone(f, dur, type, vol, to, delay, rev){
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0);
  const o = a.createOscillator(), g = a.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(f, t0);
  if(to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(vol || 0.06, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); out(g, rev);
  o.start(t0); o.stop(t0 + dur + 0.03);
}

function hiss(dur, vol, ftype, freq, delay, o){
  o = o || {};
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0);
  const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
  s.buffer = NOISE; s.loop = true;
  fl.type = ftype; fl.frequency.setValueAtTime(freq, t0);
  if(o.q) fl.Q.value = o.q;
  if(o.to) fl.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
  const at = Math.min(o.atk || 0.005, dur * 0.5);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + at);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(fl).connect(g); out(g, o.rev);
  s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
}

/* Formant voice synthesizer: two detuned saws + breath through three vowel formants */
const VOW = {
  i:[290,2250,2950], e:[460,1900,2550], a:[760,1250,2600],
  o:[520,900,2450], u:[340,800,2250], h:[500,1500,2500]
};

function vox(o){
  const a = AC, t0 = a.currentTime + (o.t || 0), dur = o.dur, end = t0 + dur, f0 = o.pitch[0][1];
  const src = a.createGain();
  const os = [-7, 8].map(dt => {
    const x = a.createOscillator();
    x.type = 'sawtooth';
    x.detune.value = dt + (o.det || 0);
    x.connect(src);
    return x;
  });
  for(const x of os){
    x.frequency.setValueAtTime(f0, t0);
    for(let k = 1; k < o.pitch.length; k++) x.frequency.linearRampToValueAtTime(o.pitch[k][1], t0 + o.pitch[k][0]);
  }
  const lfo = a.createOscillator(), lg = a.createGain();
  lfo.frequency.value = o.vibHz || 5.6;
  lg.gain.setValueAtTime(0, t0);
  lg.gain.linearRampToValueAtTime(f0 * (o.vib == null ? 0.022 : o.vib), t0 + Math.min(0.35, dur * 0.5));
  lfo.connect(lg);
  for(const x of os) lg.connect(x.frequency);

  const nb = a.createBufferSource(); nb.buffer = NOISE; nb.loop = true;
  const nf = a.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 700;
  const ng = a.createGain(); ng.gain.value = o.breath == null ? 0.16 : o.breath;
  nb.connect(nf).connect(ng).connect(src);

  let pre = src;
  if(o.grit){
    const ws = a.createWaveShaper(); ws.curve = SOFT;
    const dg = a.createGain(); dg.gain.value = o.grit;
    src.connect(dg).connect(ws);
    pre = ws;
  }

  const sum = a.createGain(), fm = o.fmul || 1, amps = [1, 0.6, 0.32], qs = [4.5, 10, 12], fg = o.fgain || 6;
  const fs = [0, 1, 2].map(k => {
    const f = a.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = qs[k];
    const g = a.createGain(); g.gain.value = amps[k] * fg;
    pre.connect(f); f.connect(g); g.connect(sum);
    return f;
  });
  o.vowel.forEach((vv, idx) => {
    const F = VOW[vv[1]];
    fs.forEach((f, k) => {
      if(idx === 0) f.frequency.setValueAtTime(F[k] * fm, t0);
      else f.frequency.linearRampToValueAtTime(F[k] * fm, t0 + vv[0]);
    });
  });

  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.lp || 5500;
  const env = a.createGain(), G = (o.gain || 0.5) * 0.13, atk = o.atk || 0.035, rel = Math.min(o.rel || 0.25, dur * 0.6);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(G, t0 + atk);
  env.gain.setValueAtTime(G, end - rel);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  sum.connect(lp).connect(env);

  let dest = env;
  if(o.pan && a.createStereoPanner){
    const p = a.createStereoPanner(); p.pan.value = o.pan;
    env.connect(p); dest = p;
  }
  out(dest, o.rev || 0);
  for(const x of os){ x.start(t0); x.stop(end + 0.05); }
  lfo.start(t0); lfo.stop(end + 0.05);
  nb.start(t0, Math.random()); nb.stop(end + 0.05);
}

function sib(t, dur, gain, rev){
  const a = AC, t0 = a.currentTime + t;
  const s = a.createBufferSource(), hp = a.createBiquadFilter(), pk = a.createBiquadFilter(), g = a.createGain();
  s.buffer = NOISE; s.loop = true;
  hp.type = 'highpass'; hp.frequency.value = 3600;
  pk.type = 'peaking'; pk.frequency.value = 6800; pk.gain.value = 9; pk.Q.value = 1.2;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.04, dur * 0.4));
  g.gain.setValueAtTime(gain, t0 + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(hp).connect(pk).connect(g); out(g, rev || 0.1);
  s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
}

/* Synthesized Turbo/Dash cheer voice: 5 variations */
const DASHV = {
  std:  {p:1,    f:1,    s:0.12, i:0.46, u:0.78, rev:0.3,  g:0.55},
  long: {p:1,    f:1,    s:0.14, i:0.5,  u:1.7,  rev:0.7,  g:0.55},
  deep: {p:0.62, f:0.86, s:0.16, i:0.55, u:1.05, rev:0.5,  g:0.62},
  high: {p:1.8,  f:1.24, s:0.06, i:0.2,  u:0.4,  rev:0.15, g:0.42},
  short:{p:1.08, f:1.03, s:0.07, i:0.22, u:0.34, rev:0.22, g:0.5}
};

function dashVoice(variant, delay, iDur){
  const a = A(); if(!a) return;
  const V = DASHV[variant] || DASHV.std, t = delay || 0, iD = iDur || V.i;
  sib(t, V.s, 0.3, 0.12);
  const P0 = 232 * V.p, dur = iD + V.u, ts = t + V.s * 0.7;
  vox({
    t: ts, dur,
    pitch: [[0, P0 * 0.95], [0.07, P0 * 1.16], [iD * 0.8, P0 * 1.3], [iD + 0.1, P0 * 1.26], [dur * 0.8, P0 * 1.08], [dur, P0 * 0.9]],
    vowel: [[0, 'i'], [iD - 0.04, 'i'], [iD + 0.1, 'u'], [dur, 'u']],
    gain: V.g, rev: V.rev, fmul: V.f, grit: 2.6, breath: 0.13, rel: Math.min(0.4, V.u * 0.45), vib: 0.02
  });
  if(variant === 'deep'){
    vox({
      t: ts, dur,
      pitch: [[0, P0 * 0.5], [dur, P0 * 0.45]],
      vowel: [[0, 'i'], [iD, 'u'], [dur, 'u']],
      gain: 0.22, rev: 0.4, fmul: 0.8, breath: 0.05
    });
  }
}

/* Crowd & Stadium Synthesis */
const CV = 4, RK = 4, AMBK = 0.45;

function crowdVoices(o){
  const a = A(); if(!a) return;
  for(let k = 0; k < o.n; k++){
    const p0 = o.p0 || 150, p1 = o.p1 || 330, p = p0 + Math.random() * (p1 - p0);
    const j = Math.random() * (o.jit == null ? 0.12 : o.jit);
    const d = o.dur * (0.8 + Math.random() * 0.4);
    vox({
      t: (o.t || 0) + j, dur: d,
      pitch: [[0, p], [d * 0.3, p * (o.up || 1.1)], [d, p * (o.down || 0.85)]],
      vowel: o.vow.map(vv => [vv[0] * d / o.dur, vv[1]]),
      gain: (o.gain || 0.06) * CV, rev: o.rev == null ? 0.8 : o.rev,
      fmul: 0.95 + Math.random() * 0.15, breath: 0.35, vib: 0.035,
      pan: (Math.random() - 0.5) * 1.6, det: (Math.random() - 0.5) * 40,
      atk: o.atk || 0.06, grit: o.grit || 0
    });
  }
}

function crowdDash(delay, amt){
  const a = A(); if(!a) return;
  amt = amt || 1;
  const t = delay || 0;
  hiss(0.24, 0.3 * amt, 'highpass', 3000, t, {atk: 0.03, rev: 0.6});
  crowdVoices({t: t + 0.12, n: Math.round(14 * amt), dur: 0.95, vow: [[0,'i'],[0.2,'i'],[0.36,'u'],[1,'u']], p0:140, p1:340, up:1.14, down:0.88, gain:0.07, jit:0.09, atk:0.04, grit:1.5});
  hiss(1.1, 0.18 * amt * RK, 'bandpass', 700, t + 0.15, {q: 0.6, atk: 0.12, rev: 0.5});
}

function roar(dur, amt, delay){
  const a = A(); if(!a) return;
  const t = delay || 0;
  amt = (amt || 1) * 1.3;
  hiss(dur, 0.28 * amt * RK, 'bandpass', 650, t, {q: 0.6, atk: 0.12, rev: 0.5});
  hiss(dur * 0.9, 0.2 * amt * RK, 'bandpass', 1500, t + 0.03, {q: 0.9, atk: 0.18, rev: 0.5});
  hiss(dur * 0.7, 0.08 * amt * RK, 'highpass', 3500, t + 0.05, {atk: 0.15, rev: 0.3});
  crowdVoices({t, n: Math.round(16 * amt), dur: Math.min(2.6, dur * 0.8), vow: [[0,'o'],[0.35,'a'],[1,'a']], p0:160, p1:360, up:1.25, down:0.9, gain:0.06 * amt, grit:1.8});
  crowdVoices({t: t + 0.9, n: Math.round(10 * amt), dur: 1.6, vow: [[0,'e'],[0.5,'a'],[1,'o']], p0:200, p1:380, up:1.1, down:0.85, gain:0.04 * amt, grit:1.2});
  for(let k = 0; k < 4; k++) fanWhistle(t + 0.3 + Math.random() * 1.8);
  ambBoost(2.4, dur + 1.5);
}

function crowdOoh(delay){
  crowdVoices({t: delay || 0, n: 14, dur: 1.2, vow: [[0,'o'],[0.5,'u'],[1,'u']], p0:170, p1:300, up:1.12, down:0.7, gain:0.06});
  hiss(1.2, 0.12 * RK, 'bandpass', 600, delay || 0, {q: 0.7, atk: 0.12, rev: 0.5});
}

function cheer(delay, amt){
  amt = amt || 0.6;
  crowdVoices({t: delay || 0, n: Math.round(12 * amt), dur: 0.9, vow: [[0,'e'],[0.4,'a'],[1,'a']], p0:180, p1:360, up:1.18, down:0.9, gain:0.12 * amt, grit:1});
  hiss(1, 0.32 * amt * RK, 'bandpass', 900, delay || 0, {q: 0.6, atk: 0.1, rev: 0.4});
}

function fanWhistle(delay){
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
  const f = 2400 + Math.random() * 1200, d = 0.25 + Math.random() * 0.45;
  o.type = 'sine'; o.frequency.setValueAtTime(f, t0);
  o.frequency.linearRampToValueAtTime(f * (Math.random() < 0.5 ? 1.25 : 0.8), t0 + d);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.03, t0 + 0.02);
  g.gain.setValueAtTime(0.03, t0 + d - 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(g); out(g, 0.4); o.start(t0); o.stop(t0 + d + 0.02);
}

function applause(dur, amt, delay){
  const a = A(); if(!a) return;
  amt = amt || 1;
  const n = Math.round(dur * 70 * amt), t0 = a.currentTime + (delay || 0);
  for(let k = 0; k < n; k++){
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    const at = t0 + Math.random() * dur;
    const v = (0.07 + Math.random() * 0.08) * amt * (1 - (at - t0) / dur * 0.6);
    s.buffer = NOISE; f.type = 'bandpass'; f.frequency.value = 1200 + Math.random() * 1600; f.Q.value = 1.4;
    g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
    s.connect(f).connect(g); out(g, 0.35); s.start(at, Math.random() * 1.8, 0.05);
  }
}

function horn(delay){
  const a = A(); if(!a) return;
  [0, 0.55].forEach(d => {
    [233, 277, 349].forEach(f => {
      const t0 = a.currentTime + (delay || 0) + d;
      const o = a.createOscillator(), lp = a.createBiquadFilter(), g = a.createGain();
      o.type = 'sawtooth'; o.frequency.value = f;
      lp.type = 'lowpass'; lp.frequency.value = 1400;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.04);
      g.gain.setValueAtTime(0.06, t0 + 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
      o.connect(lp).connect(g); out(g, 0.5); o.start(t0); o.stop(t0 + 0.55);
    });
  });
}

function drum(heavy, delay){
  const a = A(); if(!a) return;
  const t0 = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(heavy ? 110 : 150, t0);
  o.frequency.exponentialRampToValueAtTime(heavy ? 48 : 70, t0 + 0.22);
  g.gain.setValueAtTime(heavy ? 0.42 : 0.26, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
  o.connect(g); out(g, 0.45); o.start(t0); o.stop(t0 + 0.32);
  hiss(0.05, heavy ? 0.14 : 0.09, 'bandpass', 1800, delay, {q: 1});
}

function clapHit(delay){
  hiss(0.08, 0.26, 'bandpass', 1500, delay, {q: 0.8, rev: 0.5});
  hiss(0.07, 0.13, 'bandpass', 2600, (delay || 0) + 0.01, {q: 1, rev: 0.4});
}

function ole(delay){
  const t = delay || 0;
  const notes = [[0,294,'o',0.28],[0.3,392,'e',0.42],[0.78,330,'o',0.28],[1.08,392,'e',0.42],[1.56,294,'o',0.28],[1.86,392,'e',0.42],[2.34,330,'o',0.28],[2.64,262,'e',0.6]];
  for(const n of notes){
    crowdVoices({t: t + n[0], n: 9, dur: n[3], vow: [[0, n[2]], [1, n[2]]], p0: n[1] * 0.97, p1: n[1] * 1.03, up: 1.01, down: 0.98, gain: 0.05, jit: 0.05, atk: 0.03, rev: 0.7, grit: 1});
    crowdVoices({t: t + n[0], n: 5, dur: n[3], vow: [[0, n[2]], [1, n[2]]], p0: n[1] * 0.485, p1: n[1] * 0.515, up: 1.01, down: 0.98, gain: 0.05, jit: 0.05, atk: 0.03, rev: 0.7, grit: 1});
    clapHit(t + n[0]);
  }
}

function viking(delay){
  const t = delay || 0;
  [0, 1.4, 2.6, 3.6, 4.4, 5.0, 5.5, 5.9, 6.25, 6.55].forEach(d => {
    drum(true, t + d);
    clapHit(t + d + 0.02);
    crowdVoices({t: t + d + 0.03, n: 10, dur: 0.24, vow: [[0,'h'],[0.3,'u'],[1,'u']], p0:105, p1:190, up:1.05, down:0.9, gain:0.08, jit:0.03, atk:0.015, rev:0.7, grit:2});
  });
}

function chantCrowd(delay){
  /* Three-beat stadium vowel chant */
  const t = delay || 0;
  [[0,'o',262,0.3],[0.35,'a',330,0.3],[0.7,'o',294,0.55]].forEach(n => {
    crowdVoices({t: t + n[0], n: 12, dur: n[3], vow: [[0, n[1]], [1, n[1]]], p0: n[2] * 0.96, p1: n[2] * 1.04, up: 1.02, down: 0.95, gain: 0.05, jit: 0.05, atk: 0.03, rev: 0.7, grit: 1.2});
    drum(true, t + n[0]);
  });
}

/* Stadium ambience bed (pure Web Audio) */
function startAmbience(){
  const a = AC;
  const bus = a.createGain(); bus.gain.value = 0;
  const synth = a.createGain(); synth.gain.value = 1; synth.connect(bus);
  const mk = (f, q, g) => {
    const s = a.createBufferSource(); s.buffer = NOISE; s.loop = true;
    const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const gg = a.createGain(); gg.gain.value = g;
    s.connect(bp).connect(gg).connect(synth);
    s.start(0, Math.random() * 1.5);
    return gg;
  };
  const l1 = mk(380, 0.7, 1), l2 = mk(900, 1.1, 0.7), l3 = mk(1900, 1.8, 0.3);
  [[0.13, 0.35, l2], [0.07, 0.25, l1], [0.21, 0.15, l3]].forEach(([f, d, n]) => {
    const lfo = a.createOscillator(); lfo.frequency.value = f;
    const lg = a.createGain(); lg.gain.value = d;
    lfo.connect(lg).connect(n.gain);
    lfo.start();
  });
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
  bus.connect(lp); out(lp, 0.3);
  AMB = { bus, synth };
  ambSet(ambLevel);
}

function ambSet(l){
  ambLevel = l;
  if(!AMB || !AC) return;
  const t = AC.currentTime;
  AMB.bus.gain.cancelScheduledValues(t);
  AMB.bus.gain.setTargetAtTime(AMBK * l, t, 0.6);
}

function ambBoost(mult, dur){
  if(!AMB || !AC) return;
  const t = AC.currentTime, g = AMB.bus.gain;
  g.cancelScheduledValues(t);
  g.setTargetAtTime(AMBK * ambLevel * mult, t, 0.1);
  g.setTargetAtTime(AMBK * ambLevel, t + dur, 0.8);
}

function duckAmb(dur){
  if(!AMB || !AC) return;
  const g = AMB.bus.gain, t0 = AC.currentTime;
  g.cancelScheduledValues(t0);
  g.setTargetAtTime(AMBK * ambLevel * 0.7, t0, 0.15);
  g.setTargetAtTime(AMBK * ambLevel, t0 + dur, 0.6);
}

/* Stadium life during play: drums, chants, cheers, fan whistles */
const AMBS = { drumT: 0, step: 0, on: true, phaseT: 6, chantT: 7, lifeT: 2, pat: 'x.x.xxx.' };
const DRUMPATS = ['x.x.xxx.', 'x..xx..x', 'x.o.x.o.', 'xxx.c.c.', 'x.xcx.xc', 'xoxoxxx.'];

function ambTick(dt, active, partyActive){
  if(!AC || isEffectivelyMuted() || !active) return;
  AMBS.phaseT -= dt;
  if(AMBS.phaseT <= 0){
    AMBS.on = !AMBS.on;
    AMBS.phaseT = AMBS.on ? 9 + Math.random() * 7 : 3 + Math.random() * 4;
    AMBS.pat = pick(DRUMPATS);
  }
  if(AMBS.on){
    AMBS.drumT -= dt;
    while(AMBS.drumT <= 0){
      AMBS.drumT += 0.25;
      const c = AMBS.pat[AMBS.step % AMBS.pat.length];
      if(c === 'x') drum(true);
      else if(c === 'o') drum(false);
      else if(c === 'c') clapHit();
      AMBS.step++;
    }
  }
  AMBS.lifeT -= dt;
  if(AMBS.lifeT <= 0){
    AMBS.lifeT = 2 + Math.random() * 3;
    const r = Math.random();
    if(r < 0.45) cheer(0, 0.35 + Math.random() * 0.3);
    else if(r < 0.75) fanWhistle();
    else { fanWhistle(); fanWhistle(0.3); }
  }
  AMBS.chantT -= dt;
  if(AMBS.chantT <= 0 && !partyActive){
    AMBS.chantT = 9 + Math.random() * 9;
    const r = Math.random();
    if(r < 0.3) ole();
    else if(r < 0.55) viking();
    else if(r < 0.8) chantCrowd();
    else crowdDash(0, 0.8);
  }
}

/* ---------- Commentator (Synthesized Goal Scream + Browser SpeechSynthesis) ---------- */
const savedCom = store.get('com', 'on');
const COM = {
  mode: savedCom === 'off' ? 'off' : 'on',
  voices: [],
  last: 0,
  ok: typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined',
  queue: []
};
if(COM.ok){
  const lv = () => { try{ COM.voices = speechSynthesis.getVoices() || []; }catch(e){} };
  lv();
  try{ speechSynthesis.addEventListener('voiceschanged', lv); }catch(e){}
}

const X = (txt, r, p) => [txt, r || 1.3, p || 1.55];
const LINES = {
  goal: [
    ['en', [X('GOAL!', 1.15, 1.9), X('GOAL!', 1.15, 2), X('What a finish!', 1.3, 1.7)]],
    ['en', [X('He scores!', 1.3, 1.8), X('Oh, what a strike!', 1.3, 1.9), X('Unbelievable!', 1.3, 1.8)]],
    ['vi', [X('Vào!', 1.4, 1.8), X('Vào!', 1.4, 1.9), X('Vào rồi!', 1.25, 1.9), X('Một bàn thắng tuyệt đẹp!', 1.25, 1.6)]],
    ['vi', [X('Lưới rung lên rồi!', 1.3, 1.8), X('Quá đẳng cấp!', 1.3, 1.7)]]
  ],
  pen: [
    ['en', [X('GOAL!', 1.15, 1.9), X('He sends the keeper the wrong way!', 1.3, 1.7)]],
    ['vi', [X('Vào!', 1.4, 1.9), X('Lạnh lùng trên chấm phạt đền!', 1.3, 1.7)]]
  ],
  fk: [
    ['en', [X('Oh, that is magnificent!', 1.3, 1.8), X('What a free kick!', 1.3, 1.9)]],
    ['vi', [X('Ôi!', 1.3, 1.9), X('Siêu phẩm!', 1.3, 1.9), X('Siêu phẩm sút phạt!', 1.3, 1.8)]]
  ],
  save: [
    ['en', [X('Saved!', 1.2, 1.7), X('What a stop by the keeper!', 1.3, 1.6)]],
    ['vi', [X('Ôi!', 1.3, 1.7), X('Thủ môn cản phá xuất sắc!', 1.3, 1.6)]]
  ],
  wall: [
    ['en', [X('Blocked by the wall!', 1.3, 1.6)]],
    ['vi', [X('Trúng hàng rào!', 1.3, 1.6)]]
  ],
  miss: [
    ['en', [X('Oh, just wide!', 1.3, 1.6)]],
    ['en', [X('Over the bar!', 1.3, 1.6)]],
    ['vi', [X('Ôi không!', 1.3, 1.7), X('Bóng đi chệch khung thành!', 1.3, 1.5)]]
  ],
  post: [
    ['en', [X('Off the woodwork!', 1.3, 1.7)]],
    ['vi', [X('Dội cột!', 1.3, 1.8), X('Thật đáng tiếc!', 1.3, 1.6)]]
  ],
  penalty: [
    ['en', [X('Penalty!', 1.2, 1.8), X('The referee points to the spot!', 1.3, 1.6)]],
    ['vi', [X('Phạt đền!', 1.3, 1.8), X('Trọng tài chỉ tay vào chấm mười một mét!', 1.3, 1.6)]]
  ],
  freekick: [
    ['en', [X('Free kick!', 1.2, 1.7), X('In a dangerous position!', 1.3, 1.6)]],
    ['vi', [X('Phạt trực tiếp!', 1.3, 1.7), X('Vị trí này rất nguy hiểm!', 1.3, 1.6)]]
  ],
  foul: [
    ['en', [X('Foul!', 1.2, 1.6)]],
    ['vi', [X('Phạm lỗi!', 1.3, 1.6)]],
    ['vi', [X('Ối! Va chạm mạnh!', 1.3, 1.6)]]
  ],
  offside: [
    ['en', [X('Offside!', 1.2, 1.6)]],
    ['vi', [X('Việt vị!', 1.3, 1.6)]]
  ],
  var: [
    ['en', [X('VAR says no!', 1.3, 1.6), X('It is offside!', 1.3, 1.5)]],
    ['vi', [X('VAR vào cuộc!', 1.3, 1.6), X('Không công nhận bàn thắng!', 1.3, 1.5)]]
  ],
  kickoff: [
    ['en', [X('We are under way!', 1.3, 1.6), X('{a} against {b}!', 1.3, 1.6)]],
    ['vi', [X('Trận đấu bắt đầu!', 1.3, 1.6), X('{a} gặp {b}!', 1.3, 1.6)]]
  ],
  win: [
    ['en', [X('Full time!', 1.2, 1.7), X('Victory for {a}!', 1.3, 1.7)]],
    ['vi', [X('Hết giờ!', 1.3, 1.7), X('{a} giành chiến thắng!', 1.3, 1.7)]]
  ],
  trophy: [
    ['en', [X('Champions!', 1.15, 1.9), X('{a} are the champions of {t}!', 1.3, 1.8)]],
    ['vi', [X('Vô địch!', 1.2, 1.9), X('Vô địch!', 1.2, 2), X('{a} đã vô địch {t}!', 1.3, 1.8)]]
  ],
  death: [
    ['en', [X('It is all over!', 1.25, 1.5)]],
    ['vi', [X('Ôi không!', 1.25, 1.6), X('Trận đấu kết thúc!', 1.25, 1.4)]]
  ],
  dash: [
    ['en', [X('SIUUU!', 1.2, 1.9), X('Unstoppable burst of power!', 1.3, 1.7)]],
    ['vi', [X('SIUUU!', 1.2, 1.9), X('Pha bứt phá ngoạn mục!', 1.3, 1.7)]]
  ]
};

function findVoice(lang){
  const m = COM.voices.filter(x => (x.lang || '').toLowerCase().replace('_', '-').startsWith(lang));
  if(!m.length) return null;
  return m.find(x => /natural|neural|google|premium|enhanced/i.test(x.name)) || m[0];
}

function pickLine(key){
  const activeLang = I18n ? I18n.getLang() : 'en';
  const all = LINES[key] || [];
  let L = all.filter(l => l[0] === activeLang);
  if(!L.length) L = all.filter(l => l[0] === 'en');
  if(!L.length) return null;
  const haveV = COM.voices.length > 0;
  if(haveV && !findVoice(activeLang)){
    const fallback = all.filter(l => l[0] === 'en');
    if(fallback.length && findVoice('en')) return pick(fallback);
  }
  return pick(L);
}

function say(key, vars, prio, line){
  if(isEffectivelyMuted() || COM.mode === 'off' || !COM.ok) return;
  const now = performance.now();
  try{
    if(!prio && (now - COM.last < 3000 || speechSynthesis.speaking)) return;
  }catch(e){ return; }
  const l = line || pickLine(key);
  if(!l) return;
  const v = findVoice(l[0]);
  try{
    if(prio) speechSynthesis.cancel();
    for(const seg of l[1]){
      let txt = seg[0];
      if(vars) for(const k in vars) txt = txt.split('{' + k + '}').join(vars[k]);
      const u = new SpeechSynthesisUtterance(txt);
      if(v){ u.voice = v; u.lang = v.lang; }
      else u.lang = l[0] === 'vi' ? 'vi-VN' : 'en-GB';
      u.rate = seg[1];
      u.pitch = Math.min(2, seg[2]);
      u.volume = 1;
      speechSynthesis.speak(u);
    }
    COM.last = now;
    duckAmb(2.5);
  }catch(e){}
}

function sayLater(gameTime, delay, key, vars, prio){
  COM.queue.push({ at: gameTime + delay, key, vars, prio });
}

function goalScream(lang){
  const a = A(); if(!a) return;
  const vi = lang === 'vi', d = 2.1;
  hiss(0.06, 0.25, 'lowpass', vi ? 900 : 400, 0, {});
  const base = vi ? 200 : 185;
  [0, 1].forEach(k => vox({
    t: 0.04, dur: d,
    pitch: [[0, base * (1 + k * 0.004)], [0.18, base * 1.32], [1.3, base * 1.42], [1.75, base * 1.35], [d, base * 1.05]],
    vowel: vi ? [[0,'a'],[0.35,'a'],[0.6,'o'],[1.7,'o'],[d,'u']] : [[0,'o'],[1.6,'o'],[1.85,'u'],[d,'u']],
    gain: 0.32, rev: 0.32, fmul: 1.02 + k * 0.03, grit: 3.2, breath: 0.12, vib: 0.035, vibHz: 6.2, rel: 0.35, det: k ? 14 : 0
  }));
}

function goalCall(kind, gameTime){
  if(isEffectivelyMuted() || COM.mode === 'off') return;
  const activeLang = I18n ? I18n.getLang() : 'en';
  if(!COM.ok){ goalScream(activeLang); return; }
  const key = kind === 'pen' ? 'pen' : kind === 'fk' ? 'fk' : 'goal';
  const l = pickLine(key);
  goalScream(l ? l[0] : activeLang);
  if(!l) return;
  try{ speechSynthesis.cancel(); }catch(e){}
  COM.queue.push({ at: (gameTime || 0) + 1.6, key, vars: null, prio: true, line: l });
}

function tick(gameTime, allowSpeech){
  for(let i = COM.queue.length - 1; i >= 0; i--){
    const q = COM.queue[i];
    if(gameTime >= q.at){
      COM.queue.splice(i, 1);
      if(allowSpeech) say(q.key, q.vars, q.prio, q.line);
    }
  }
}

function setMuted(m){
  muted = !!m;
  store.set('muted', muted);
  if(MASTER && AC) MASTER.gain.setTargetAtTime(isEffectivelyMuted() ? 0 : 0.9, AC.currentTime, 0.05);
  if(isEffectivelyMuted()) cancelSpeech();
}

function setSystemMuted(m){
  sysMuted = !!m;
  if(sysMuted){
    cancelSpeech();
    if(MASTER && AC){
      try{
        MASTER.gain.cancelScheduledValues(AC.currentTime);
        MASTER.gain.setValueAtTime(0, AC.currentTime);
      }catch(e){}
    }
    if(AC && AC.state === 'running'){
      try{ AC.suspend().catch(() => {}); }catch(e){}
    }
  } else {
    if(AC && AC.state === 'suspended'){
      try{ AC.resume().catch(() => {}); }catch(e){}
    }
    if(MASTER && AC){
      try{ MASTER.gain.setTargetAtTime(muted ? 0 : 0.9, AC.currentTime, 0.05); }catch(e){}
    }
  }
}

function isMuted(){ return muted; }

function setComMode(mode){
  COM.mode = mode === 'off' ? 'off' : 'on';
  store.set('com', COM.mode);
  if(COM.mode === 'off') cancelSpeech();
}

function getComMode(){ return COM.mode; }
function cancelSpeech(){ COM.queue.length = 0; try{ speechSynthesis.cancel(); }catch(e){} }
function pauseSpeech(){ try{ speechSynthesis.pause(); }catch(e){} }
function resumeSpeech(){ try{ speechSynthesis.resume(); }catch(e){} }

const sfx = {
  flap(){ hiss(0.16, 0.07, 'bandpass', 900, 0, {q: 0.7, to: 2400}); tone(190, 0.06, 'sine', 0.06, 120); },
  zap(orange){
    if(orange){
      [880, 1320, 1760].forEach((f, i) => tone(f, 0.09, 'square', 0.035, f * 1.5, i * 0.045));
      hiss(0.18, 0.08, 'highpass', 5000, 0, {rev: 0.2});
    } else {
      tone(1400, 0.08, 'square', 0.035, 2600);
      hiss(0.08, 0.05, 'highpass', 6000);
    }
  },
  point(){ tone(660, 0.05, 'triangle', 0.04); },
  perfect(){ tone(1046, 0.05, 'triangle', 0.05); tone(1568, 0.09, 'triangle', 0.05, null, 0.05); },
  gift(){ [659, 880, 1175].forEach((f, i) => tone(f, 0.1, 'square', 0.05, null, i * 0.07)); hiss(0.25, 0.05, 'highpass', 5000, 0.1); },
  ach(){ [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.14, 'triangle', 0.06, null, i * 0.08, 0.3)); },
  hit(){ hiss(0.3, 0.35, 'lowpass', 900); tone(160, 0.25, 'sawtooth', 0.08, 60); },
  shield(){ tone(300, 0.15, 'square', 0.06, 900); hiss(0.15, 0.15, 'highpass', 2000); },
  whistle(pat){
    const a = A(); if(!a) return;
    (pat || [[0, 0.14], [0.2, 0.14], [0.42, 0.5]]).forEach(([d, len]) => {
      const t0 = a.currentTime + 0.05 + d;
      const o = a.createOscillator(), l = a.createOscillator(), lg = a.createGain(), g = a.createGain();
      o.type = 'sine'; o.frequency.value = 2900;
      l.frequency.value = 34; lg.gain.value = 160;
      l.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.02);
      g.gain.setValueAtTime(0.07, t0 + len - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      o.connect(g); out(g, 0.25);
      o.start(t0); l.start(t0); o.stop(t0 + len + 0.02); l.stop(t0 + len + 0.02);
    });
  },
  dash(variant, delay, iDur, crowd){
    const v = variant || pick(['std', 'std', 'short', 'high', 'deep', 'long']);
    dashVoice(v, delay, iDur);
    if(crowd !== 0){
      const V = DASHV[v];
      crowdDash((delay || 0) + V.s + (iDur || V.i) - 0.05, crowd || 0.7);
    }
  },
  goal(){ roar(3.4, 1); if(Math.random() < 0.6) horn(0.3); applause(2.5, 0.8, 0.8); },
  kick(){ tone(140, 0.12, 'sine', 0.3, 55); hiss(0.07, 0.25, 'lowpass', 1800); },
  save(){ tone(180, 0.15, 'square', 0.08, 90); hiss(0.25, 0.12, 'lowpass', 900); },
  post(){ tone(1800, 0.5, 'triangle', 0.09, 1700, 0, 0.3); tone(2450, 0.35, 'sine', 0.05); },
  card(){ tone(220, 0.08, 'square', 0.04, 180); },
  fulltime(){ this.whistle([[0, 0.22], [0.32, 0.22], [0.64, 0.6]]); applause(2.4, 0.9, 0.5); },
  trophy(){ roar(6, 1.25); horn(0.2); horn(2.6); applause(5.5, 1.1, 0.4); },
  pop(){ hiss(0.5, 0.1, 'lowpass', 500, 0, {rev: 0.6}); tone(80, 0.25, 'sine', 0.08, 38); },
  diamond(){
    [1318.5, 1760, 2093, 2637].forEach((f, i) => {
      tone(f, 0.16, 'sine', 0.065, f * 1.02, i * 0.045, 0.35);
      tone(f * 1.5, 0.11, 'triangle', 0.03, null, i * 0.045 + 0.015, 0.25);
    });
    hiss(0.18, 0.045, 'highpass', 6500, 0.02, { rev: 0.3 });
  },
  revive(){
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 0.14, 'triangle', 0.06, f * 1.04, i * 0.055, 0.3));
    hiss(0.22, 0.06, 'bandpass', 2400, 0, { q: 1.2, rev: 0.25 });
  },
  click(){ tone(560, 0.045, 'triangle', 0.055, 880); tone(920, 0.03, 'sine', 0.03, 1240, 0.015); },
  tab(){ tone(440, 0.05, 'triangle', 0.05, 680); tone(760, 0.04, 'sine', 0.035, 980, 0.02); }
};

window.SkyStriker.Audio = {
  ac, isMuted, setMuted, setSystemMuted, getComMode, setComMode,
  ambSet, ambBoost, ambTick, tick,
  tone, hiss, dashVoice, crowdDash, roar, crowdOoh, cheer, horn,
  say, sayLater, goalCall, cancelSpeech, pauseSpeech, resumeSpeech,
  sfx
};
})();
