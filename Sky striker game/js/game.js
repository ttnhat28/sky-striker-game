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

/* ---------- sizing ---------- */
let scale = 1, dpr = 1, booted = false;
function resize(){
  const aw = app.clientWidth || window.innerWidth, ah = app.clientHeight || window.innerHeight;
  /* fill the window: wide screens see more of the pitch, tall phones keep the 400-ish column */
  W = clamp(Math.round(H * aw / ah), 320, 1140);
  scale = Math.min(aw / W, ah / H); if(!isFinite(scale) || scale <= 0) scale = 1;
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  wrap.style.width = Math.round(W * scale) + 'px'; wrap.style.height = Math.round(H * scale) + 'px';
  wrap.style.setProperty('--u', scale + 'px');
  cvs.width = Math.round(W * scale * dpr); cvs.height = Math.round(H * scale * dpr);
  if(booted) relayout();
}
function relayout(){
  P.x = clamp(Math.round(W * 0.27), 112, 230);
  if(scene) weather = makeWeather(scene.fx);
}
window.addEventListener('resize', resize);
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

/* Tiers rank the trophies from regional leagues up to Star Cup and World Trophy */
const TOURS = [
  { id: 'CST', name: 'Coast League', short: 'Coast League', tier: 0, fmt: 'league', teams: ['SOL'], opps: ['EAG', 'DRG', 'CRN', 'WHT', 'CHK', 'GVL'], skies: ['day', 'sunset', 'night', 'overcast'] },
  { id: 'DPL', name: 'Desert Pro League', short: 'Desert PL', tier: 0, fmt: 'league', teams: ['SUN'], opps: ['BLU', 'TGR', 'OAS', 'MIR', 'SND', 'GLD'], skies: ['haze', 'night', 'sunset', 'haze'] },
  { id: 'NSH', name: 'Nations Shield', short: 'Nations Shield', tier: 1, fmt: 'cup', teams: ['STR'], opps: ['FLM', 'AZR', 'IRN', 'ORN', 'CRZ', 'VLT', 'BRV', 'ALB'], skies: ['night', 'day', 'dusk', 'rain'] },
  { id: 'PXS', name: 'Pixel League', short: 'Pixel League', tier: 1, fmt: 'league', teams: ['ZEB'], opps: ['NER', 'ROS', 'SKY', 'WOL', 'EGC', 'ALP'], skies: ['day', 'night', 'sunset', 'dusk'] },
  { id: 'SLV', name: 'Silver Cup', short: 'Silver Cup', tier: 1, fmt: 'cup', teams: ['RED', 'SOL'], opps: ['AMS', 'SVL', 'YLW', 'PHX', 'WOL', 'LYN', 'SPR'], skies: ['night', 'night', 'overcast', 'rain', 'snow'] },
  { id: 'PRA', name: 'Apex League', short: 'Apex League', tier: 2, fmt: 'league', teams: ['RED'], opps: ['MRN', 'CTY', 'CNN', 'BRG', 'SPR', 'MGP', 'CLV'], skies: ['overcast', 'rain', 'night', 'day', 'snow'] },
  { id: 'CRW', name: 'Crown League', short: 'Crown League', tier: 2, fmt: 'league', teams: ['ROY'], opps: ['CAT', 'MTR', 'SVL', 'BAT', 'BSQ', 'BYR'], skies: ['sunset', 'night', 'day', 'dusk'] },
  { id: 'CON', name: 'Continental Cup', short: 'Continental', tier: 3, fmt: 'cup', teams: ['STR'], opps: ['AZR', 'IRN', 'ALB', 'FLM', 'VLT', 'ORN', 'BRV', 'CRZ'], skies: ['night', 'sunset', 'day', 'dusk'] },
  { id: 'STC', name: 'Star Cup', short: 'Star Cup', tier: 3, fmt: 'cup', teams: ['ROY', 'RED', 'ZEB'], opps: ['CAT', 'KNG', 'ETO', 'MRN', 'CTY', 'NER', 'HNY', 'MTR', 'ROS'], skies: ['night', 'night', 'night', 'rain', 'snow'] },
  { id: 'WTR', name: 'World Trophy', short: 'World Trophy', tier: 4, fmt: 'cup', teams: ['STR'], opps: ['SLT', 'VRS', 'AZR', 'IRN', 'ALB', 'FLM', 'ORN', 'CLN', 'CRZ'], skies: ['night', 'day', 'sunset', 'haze'] }
];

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
const CW = 32, CH = 41, OX = 11, OY = 1;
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
  const hair = opt.hair || BASE.H, skinC = opt.skin || BASE.S;
  const band = cdist(kit.shirt, '#1d3fa0') < 140 || (kit.sleeve && cdist(kit.sleeve, '#1d3fa0') < 140) ? '#f6c33b' : '#1d3fa0';
  const col = (k, x, y) => {
    const lx = x - OX, ly = y - (OY + 11);
    switch(k){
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
const MAX_PARTS = 220;

const SKINS_CATALOG = [
  // Standard & Pro Coin Kits (0 - 200 Coins)
  { id: 'classic', price: 0, currency: 'coin', vfx: false, kit: null },
  { id: 'street', price: 80, currency: 'coin', vfx: false, kit: { shirt: '#1f2933', alt: '#2ee6a6', pat: 'band', num: '#b8ff4d', shorts: '#11161c', socks: '#2ee6a6', sleeve: '#2b3947' }, opt: { boots: '#f4f4f4', hair: '#2a1c14' } },
  { id: 'neon', price: 150, currency: 'coin', vfx: false, kit: { shirt: '#0d1b2a', alt: '#00f5ff', pat: 'vstripes', num: '#00f5ff', shorts: '#0b1320', socks: '#00f5ff', sleeve: '#152a45' }, opt: { boots: '#00f5ff', hair: '#00c2ff' } },
  { id: 'retro', price: 200, currency: 'coin', vfx: false, kit: { shirt: '#0c7c59', alt: '#f6c33b', pat: 'vstripes', num: '#ffffff', shorts: '#ffffff', socks: '#0c7c59', sleeve: '#0c7c59' }, opt: { boots: '#161616', hair: '#3b2416' } },
  // Premium VFX Coin Kits (350 - 1000 Coins)
  { id: 'royal', price: 350, currency: 'coin', vfx: true, kit: { shirt: '#fffdf5', alt: '#f6c33b', pat: 'band', num: '#c99316', shorts: '#fffdf5', socks: '#f6c33b', sleeve: '#fff5d6' }, opt: { boots: '#f6c33b', hair: '#3a2a1e' } },
  { id: 'shadow', price: 500, currency: 'coin', vfx: true, kit: { shirt: '#141418', alt: '#e3202b', pat: 'band', num: '#ff3b44', shorts: '#111114', socks: '#e3202b', sleeve: '#22222a' }, opt: { boots: '#ff3b44', hair: '#111111' } },
  { id: 'inferno', price: 700, currency: 'coin', vfx: true, kit: { shirt: '#d9262f', alt: '#ff9f1c', pat: 'hoops', num: '#fff7df', shorts: '#ff9f1c', socks: '#d9262f', sleeve: '#ff6b1a' }, opt: { boots: '#ffd166', hair: '#ff7a1a' } },
  { id: 'thunder', price: 1000, currency: 'coin', vfx: true, kit: { shirt: '#eef8ff', alt: '#2196ff', pat: 'vstripes', num: '#f6c33b', shorts: '#0b1d3a', socks: '#38c6ff', sleeve: '#f6c33b' }, opt: { boots: '#f6c33b', hair: '#7fe2ff' } },
  // Mythic & Ultra-Rare Diamond Kits
  { id: 'samurai', price: 15, currency: 'dia', vfx: true, rarity: 'dia', kit: { shirt: '#1c1926', alt: '#e3202b', pat: 'band', num: '#ffd166', shorts: '#110f18', socks: '#e3202b', sleeve: '#2d253b' }, opt: { boots: '#ffd166', hair: '#141218', head: SAMURAI_HEAD, backHead: SAMURAI_BACK_HEAD, accent: '#e3202b', crown: '#ffd426' } },
  { id: 'galactic', price: 30, currency: 'dia', vfx: true, rarity: 'goat', kit: { shirt: '#150b30', alt: '#48f5e2', pat: 'vstripes', num: '#ffd426', shorts: '#0d0720', socks: '#ffd426', sleeve: '#7b2cbf' }, opt: { boots: '#48f5e2', hair: '#ffe247', head: GOAT_HEAD, backHead: GOAT_BACK_HEAD, accent: '#48f5e2', crown: '#ffd426' } }
];

const BALLS_CATALOG = [
  { id: 'classic', price: 0, currency: 'coin', trail: 'rgba(255,255,255,.65)', col: '#ffffff' },
  { id: 'fire', price: 150, currency: 'coin', trail: '#ff6b1a', col: '#ff4500' },
  { id: 'volt', price: 250, currency: 'coin', trail: '#38c6ff', col: '#00e5ff' },
  { id: 'frost', price: 350, currency: 'coin', trail: '#8ff3ff', col: '#38d9f5' },
  { id: 'gold', price: 450, currency: 'coin', trail: '#f6c33b', col: '#ffd700' },
  { id: 'plasma', price: 600, currency: 'coin', trail: '#c74bff', col: '#b026ff' },
  { id: 'galaxy', price: 800, currency: 'coin', trail: '#a864ff', col: '#5c24b8' },
  { id: 'diamond', price: 18, currency: 'dia', rarity: 'dia', trail: '#48f5e2', col: '#00e5ff' },
  { id: 'dragon', price: 28, currency: 'dia', rarity: 'goat', trail: '#ff7b00', col: '#ff3b1f' }
];

/* 6 Crisp Pixel-Art Handheld Trophies (held in right hand during flight; hidden during celebrations & skill moves) */
const TROPHIES_CATALOG = [
  {
    id: 'league_cup', price: 180, currency: 'coin', rarity: 'std', scoreBonus: 0, coinBonus: 0.05, glow: '#7fe8ff',
    pal: { G: '#dce8f5', H: '#ffffff', D: '#8fa4bd', A: '#2494ff', B: '#182438', P: '#ffd426' },
    art: [
      '...HHHHHHHH...',
      '..AGGGGGGGGA..',
      '.A.GHGGGGGG.A.',
      'A..GHGGGGGG..A',
      'GG.GHGGGGGG.GG',
      '.GGGHGGGGGGGG.',
      '..GGGGGGGGGD..',
      '...GGGGGGGD...',
      '....DDDDDD....',
      '.....GGGG.....',
      '.....GGGG.....',
      '....GGGGGD....',
      '...BBBBBBBB...',
      '..BPPPPPPPPB..',
      '..BBBBBBBBBB..',
      '..............'
    ]
  },
  {
    id: 'continental_cup', price: 400, currency: 'coin', rarity: 'fx', scoreBonus: 0.08, coinBonus: 0, glow: '#b8e8ff',
    pal: { G: '#e6f0fa', H: '#ffffff', D: '#94acc4', A: '#ffd426', B: '#162033', P: '#48f5e2' },
    art: [
      '....HHHHHH....',
      '.HH.GGGGGG.HH.',
      'H..HGHGGGGH..H',
      'G..GGHGGGGG..G',
      'G..GGHGAGGD..G',
      'GG.GGHGGGGD.GG',
      '.GGGGGGGGGGGD.',
      '..GGGGGGGGGD..',
      '...GGGGGGGD...',
      '....GGGGGD....',
      '.....DDDD.....',
      '....GGGGGD....',
      '...GGGGGGGD...',
      '...BBBBBBBB...',
      '..BPPPPPPPPB..',
      '..............'
    ]
  },
  {
    id: 'golden_boot', price: 650, currency: 'coin', rarity: 'fx', scoreBonus: 0.08, coinBonus: 0.05, glow: '#ffe252',
    pal: { G: '#ffd426', H: '#fffbe0', D: '#b87a00', A: '#ffffff', B: '#1f1610', P: '#ffe459' },
    art: [
      '..HHHH........',
      '..HGGGD.......',
      '..GHGGD.......',
      '..GHAGGD......',
      '..GHAAGGD.....',
      '..GHGGGGGG....',
      '..GHGGGGGGGH..',
      '..GHGGGGGGGGGH',
      '..GGGGGGGGGGGD',
      '..DDDDDDDDDDDD',
      '..GG.GG..GG.GG',
      '.BBBBBBBBBBBB.',
      'BPPPPPPPPPPPPB',
      'BBBBBBBBBBBBBB',
      '..............',
      '..............'
    ]
  },
  {
    id: 'golden_orb', price: 950, currency: 'coin', rarity: 'leg', scoreBonus: 0, coinBonus: 0.12, glow: '#ffd426',
    pal: { G: '#ffd426', H: '#fffbe6', D: '#b57400', A: '#e08b00', B: '#2b2016', P: '#ffe459' },
    art: [
      '....HHHHHH....',
      '..HHGGGGGGHH..',
      '.HGHGGHGGGGGD.',
      '.GHGGHHHGGGGD.',
      'GHGGGAGAGGGGGD',
      'GHGGGGGGGGGGGD',
      'GGGGGGAGGGGGDD',
      '.GGGGGGGGGGDD.',
      '.DGGGGGGGGDDD.',
      '..DDDDDDDDDD..',
      '...DBBGBBBD...',
      '..DBBGGGGDBD..',
      '.DBBGGPPGGDBD.',
      '.BBBBBBBBBBBB.',
      '..............',
      '..............'
    ]
  },
  {
    id: 'global_crown', price: 14, currency: 'dia', rarity: 'dia', scoreBonus: 0.12, coinBonus: 0.10, glow: '#ffcf48',
    pal: { G: '#ffd426', H: '#ffffff', D: '#b57400', A: '#ff2442', E: '#2ee675', C: '#48f5e2', B: '#2a1228', P: '#ffd426' },
    art: [
      '.H..H.HH.H..H.',
      '.GH.GHGGHG.HG.',
      '.GGHGGGGGGHGG.',
      '.GAGAGECGAGAG.',
      '..DDDDDDDDDD..',
      '..GHGGGGGGGD..',
      '...GHGGGGGD...',
      '....GGGGGD....',
      '.....GGGG.....',
      '.....GGGG.....',
      '....GHGGGD....',
      '...BBBBBBBB...',
      '..BPPPPPPPPB..',
      '..BBBBBBBBBB..',
      '..............',
      '..............'
    ]
  },
  {
    id: 'super_cup', price: 25, currency: 'dia', rarity: 'goat', scoreBonus: 0.15, coinBonus: 0.15, glow: '#48f5e2',
    pal: { G: '#ffe047', H: '#ffffff', D: '#c27d00', A: '#48f5e2', B: '#0f283d', P: '#62fff2' },
    art: [
      'H....HHHH....H',
      'HH..HGGGGH..HH',
      'GHH.GHAAHG.HHG',
      'GGHGGHAAHGGHGG',
      '.GGGGAAAAGGGD.',
      '.DGGGGAAAGGDD.',
      '..DDGGGGGGDD..',
      '....GGGGGD....',
      '.....GAAG.....',
      '.....GGGG.....',
      '....GHGGGD....',
      '...BBBBBBBB...',
      '..BPPPPPPPPB..',
      '..BBBBBBBBBB..',
      '..............',
      '..............'
    ]
  }
];

const trophySprCache = {};
function getTrophySprite(id){
  const def = getTrophyDef(id);
  if(!def) return null;
  if(trophySprCache[def.id]) return trophySprCache[def.id];
  const tw = 16, th = 18;
  const grid = []; for(let y = 0; y < th; y++) grid.push(new Array(tw).fill(null));
  def.art.forEach((row, y) => {
    for(let x = 0; x < row.length; x++){
      const ch = row[x];
      if(ch && ch !== '.') grid[y + 1][x + 1] = ch;
    }
  });
  const out = grid.map(r => r.slice());
  for(let y = 0; y < th; y++) for(let x = 0; x < tw; x++){
    if(grid[y][x]) continue;
    if((x > 0 && grid[y][x - 1]) || (x < tw - 1 && grid[y][x + 1]) || (y > 0 && grid[y - 1][x]) || (y < th - 1 && grid[y + 1][x])) out[y][x] = 'O';
  }
  const c = document.createElement('canvas'); c.width = tw; c.height = th;
  const g = c.getContext('2d');
  for(let y = 0; y < th; y++) for(let x = 0; x < tw; x++){
    const k = out[y][x];
    if(!k) continue;
    g.fillStyle = k === 'O' ? '#101522' : (def.pal[k] || '#ffd426');
    g.fillRect(x, y, 1, 1);
  }
  trophySprCache[def.id] = c;
  return c;
}

const UPGRADES = [
  { id: 'turbo', max: 5, costs: [60, 130, 240, 400, 620], vals: [3.0, 3.5, 4.0, 4.5, 5.0, 5.5] },
  { id: 'magnet', max: 5, costs: [50, 110, 210, 350, 540], vals: [0, 60, 95, 130, 165, 200] },
  { id: 'shield', max: 5, costs: [80, 160, 290, 460, 680], vals: [0, 1, 1, 2, 2, 3] },
  { id: 'coins', max: 5, costs: [90, 190, 340, 540, 800], vals: [1.0, 1.2, 1.4, 1.6, 1.8, 2.0] },
  { id: 'headstart', max: 5, costs: [100, 220, 380, 600, 880], vals: [0, 1.4, 2.1, 2.8, 3.5, 4.4] },
  { id: 'shot', max: 5, costs: [80, 170, 310, 500, 750], vals: [0, 1, 2, 3, 4, 5] }
];

const DEF_SHOP = { skins: ['classic'], balls: ['classic'], trophies: [], skin: 'classic', ball: 'classic', trophy: null, upg: { turbo: 0, magnet: 0, shield: 0, coins: 0, headstart: 0, shot: 0 } };
let SHOP = store.get('shop', null);
if(!SHOP || !Array.isArray(SHOP.skins) || !Array.isArray(SHOP.balls) || !SHOP.upg) SHOP = JSON.parse(JSON.stringify(DEF_SHOP));
if(!SHOP.skins.includes('classic')) SHOP.skins.push('classic');
if(!SHOP.balls.includes('classic')) SHOP.balls.push('classic');
if(!Array.isArray(SHOP.trophies)) SHOP.trophies = [];
if(SHOP.trophy && !SHOP.trophies.includes(SHOP.trophy)) SHOP.trophy = null;
['turbo', 'magnet', 'shield', 'coins', 'headstart', 'shot'].forEach(k => { if(typeof SHOP.upg[k] !== 'number') SHOP.upg[k] = 0; });
function saveShop(){ store.set('shop', SHOP); }

function getSkinDef(id){ return SKINS_CATALOG.find(s => s.id === (id || SHOP.skin)) || SKINS_CATALOG[0]; }
function getBallDef(id){ return BALLS_CATALOG.find(b => b.id === (id || SHOP.ball)) || BALLS_CATALOG[0]; }
function getTrophyDef(id){ const key = id !== undefined ? id : SHOP.trophy; return key ? (TROPHIES_CATALOG.find(tr => tr.id === key) || null) : null; }
function getDashDur(){ return UPGRADES[0].vals[clamp(SHOP.upg.turbo || 0, 0, 5)] + (SHOP.skin === 'inferno' ? 1.0 : 0); }
function getPassiveMagnet(){ return UPGRADES[1].vals[clamp(SHOP.upg.magnet || 0, 0, 5)]; }
function getBoltMagnetRange(){
  const base = getPassiveMagnet();
  const buffR = buffs.magnet > 0 ? 160 + base * 0.5 : 0;
  let r = Math.max(base, buffR);
  if(SHOP.skin === 'neon'){
    const voltBase = base > 0 ? base * 1.25 : 75;
    r = Math.max(voltBase, buffR * 1.25);
  }
  return r;
}
function getStartShields(){ return UPGRADES[2].vals[clamp(SHOP.upg.shield || 0, 0, 5)] + (SHOP.skin === 'royal' ? 1 : 0); }
function getMaxShields(){ return Math.max(3, getStartShields(), SHOP.skin === 'samurai' ? 4 : 3); }
function getShieldInv(){ const lv = SHOP.upg.shield || 0; return lv >= 4 ? 1.8 : lv >= 2 ? 1.4 : 1.1; }
function getCoinMult(extraBonus){
  const upg = UPGRADES[3].vals[clamp(SHOP.upg.coins || 0, 0, 5)];
  const tr = getTrophyDef();
  const gearBonus = (SHOP.skin === 'galactic' ? 0.25 : 0) + (tr ? tr.coinBonus : 0) + (extraBonus || 0);
  return upg * (1 + gearBonus);
}
function getScoreGearMult(){
  const tr = getTrophyDef();
  return 1 + (SHOP.ball === 'diamond' ? 0.20 : 0) + (tr ? tr.scoreBonus : 0);
}
function getDiamondSpawnBoost(){
  return (SHOP.skin === 'galactic' ? 0.30 : 0) + (SHOP.ball === 'diamond' ? 0.25 : 0);
}
function getHeadstartDur(){ return UPGRADES[4].vals[clamp(SHOP.upg.headstart || 0, 0, 5)]; }
function getPowerShot(){
  const lv = clamp(SHOP.upg.shot || 0, 0, 5);
  const ballSpd = SHOP.ball === 'fire' ? 1.20 : 1;
  const plasmaHoming = SHOP.ball === 'plasma' ? 0.65 : 0;
  return { lv, speed: (1 + lv * 0.15) * ballSpd, homing: Math.min(0.96, lv * 0.2 + plasmaHoming), bonus: lv };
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
function isNationalTour(def){ return !!(def && (def.id === 'NSH' || def.id === 'CON' || def.id === 'WTR')); }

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
  const oo = { kit: opp, noNum: true, noBand: true, boots: '#151515', hair: pick(HAIRS), skin: pick(SKINS) };
  SPR_OPP = { idle: buildSprite(POSES.idle, oo), flap: buildSprite(POSES.flap, oo), slide: buildSprite(SLIDE, oo) };
  const wallHairs = shuffle(HAIRS), wallSkins = shuffle(SKINS);
  SPR_WALL = [0, 1, 2].map(idx => {
    const wo = {
      kit: opp,
      noNum: true,
      noBand: true,
      boots: idx === 1 ? '#f4f4f4' : '#151515',
      hair: wallHairs[idx % wallHairs.length],
      skin: wallSkins[idx % wallSkins.length]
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
  const gko = { kit: gkKit, noNum: true, noBand: true, boots: '#f6c33b', hair: '#20140e', skin: '#e9b48c' };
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
  S.board = I18n.t('ledBoard', { tour: S.def.short.toUpperCase(), me: S.me.code, opp: S.opp.code, round: S.round.toUpperCase() });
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
  S.fireworks = final || (def.id === 'WTR' && !!S.night);
  if(def.id === 'WTR' && final) S.fx = 'confetti';
  if(def.id === 'DPL' && key !== 'night') S.fx = 'heat';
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
let cardT = 3, fwT = 1, spawnDelay = 0, scroll = 0, standScroll = 0, deathT = 0, inputLock = 0, flash = 0, flashCol = '#fff', dashTextT = 0, shakeT = 0, shakeMag = 0, newBest = false, toastT = 0, switchT = 0, buffTick = 0;
let party = 0, partySpin = 0, foulT = 0, foulKind = 'pen', nextSpAt = 4, foulCD = 0, SP = null, spawned = 0, nextGoalAt = 7, nextDiamondAt = 6, readyMode = 'first', ribbon = null, trophyT = 0, TR = null, popT = 0;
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
let CAREER = store.get('career', { goals: 0, posts: 0, coins: 0, diamonds: 0, ach: [] });
if(!CAREER || typeof CAREER.goals !== 'number') CAREER = { goals: 0, posts: 0, coins: 0, diamonds: 0, ach: [] };
if(typeof CAREER.coins !== 'number') CAREER.coins = 0;
if(typeof CAREER.posts !== 'number') CAREER.posts = 0;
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
function saveCurrencies(){
  CAREER.coins = Math.max(0, Math.floor(CAREER.coins || 0));
  CAREER.diamonds = Math.max(0, Math.floor(CAREER.diamonds || 0));
  store.set('diamonds', CAREER.diamonds);
  store.set('career', CAREER);
}
const off = { y: 120, on: false, warn: 0, t: 10, flag: false };
const P = { x: 112, y: H * 0.42, vy: 0, r: 15, rot: 0, spinT: 0, poseT: 0, inv: 0, flapT: 0, kickT: 0, readyY: H * 0.42 };

function buildPath(){ const out = []; for(let ti = 0; ti <= 4; ti++) out.push(...shuffle(TOURS.filter(x => x.tier === ti))); return out; }
function startTournament(){
  const def = path[tourIdx];
  const me = makeTeamFromCustom(isNationalTour(def));
  TOUR = { def, me, mi: 0 };
  setMatch(0, false);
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
  hud();
}
function newRun(){
  run = {
    goals: 0, normal: 0, pen: 0, fk: 0, bolts: 0, dashes: 0,
    coins: 0, diamonds: 0, revives: 0, revived: false,
    coinsDoubled: false, diamondsDoubledAmt: 0,
    cups: [], matches: 0, bestMatch: 0, closeOut: false, ach: [], newAch: []
  };
}
function addCoins(n, x, y, raw, extraPct){
  if(!n) return 0;
  const mult = raw ? 1 : getCoinMult(extraPct);
  const amt = raw ? n : Math.max(1, mult > 1.001 ? Math.ceil(n * mult - 1e-6) : Math.round(n * mult));
  CAREER.coins = (CAREER.coins || 0) + amt;
  if(run && !raw) run.coins += amt;
  else if(run && raw === 'run') run.coins += amt;
  saveCurrencies();
  if(x != null && y != null) addText(x, y, '+' + amt + ' 🪙', '#ffd700', 15, 1.1);
  return amt;
}
function addDiamonds(n, x, y, trackInRun){
  if(!n) return;
  const amt = Math.round(n);
  CAREER.diamonds = Math.max(0, (CAREER.diamonds || 0) + amt);
  if(run && trackInRun && amt > 0) run.diamonds = (run.diamonds || 0) + amt;
  saveCurrencies();
  if(x != null && y != null) addText(x, y, (amt > 0 ? '+' : '') + amt + ' 💎', '#62fff2', 17, 1.25);
}

/* ---------- achievements ---------- */
const ACH = [
  { id: 'first', test: r => r.goals >= 1 },
  { id: 'hat', test: r => r.bestMatch >= 3 },
  { id: 'pen3', test: r => r.pen >= 3 },
  { id: 'fk', test: r => r.fk >= 1 },
  { id: 'cup1', test: r => r.cups.length >= 1 },
  { id: 'boot', test: r => r.goals >= 15 },
  { id: 'bt', test: r => r.bolts >= 100 },
  { id: 'qbv', test: r => r.cups.length >= 2 || r.goals >= 25 },
  { id: 'dash', test: r => r.dashes >= 25 },
  { id: 'stc', test: r => r.cups.some(c => c.id === 'STC') },
  { id: 'con', test: r => r.cups.some(c => c.id === 'CON') },
  { id: 'dyn', test: r => r.cups.length >= 5 },
  { id: 'goat', test: r => r.cups.some(c => c.id === 'WTR') },
  { id: 'close', test: r => r.closeOut },
  { id: 'k1', test: (r, c) => (c.posts || 0) >= 1000 }
];
const achName = id => I18n.t('ach_' + id + '_name');
const achDesc = id => I18n.t('ach_' + id + '_desc');
const RANK_ORDER = ['goat', 'dyn', 'stc', 'k1', 'con', 'qbv', 'bt', 'dash', 'boot', 'cup1', 'hat', 'pen3', 'fk', 'close', 'first'];
let achQueue = [], achT = 0;

function checkAch(silent){
  if(!run) return;
  for(const a of ACH){
    if(run.ach.includes(a.id)) continue;
    if(a.test(run, CAREER)){
      run.ach.push(a.id);
      const fresh = !CAREER.ach.includes(a.id);
      if(fresh){ CAREER.ach.push(a.id); run.newAch.push(a.id); store.set('career', CAREER); }
      if(!silent) achQueue.push({ a, fresh });
    }
  }
}

function achTick(dt){
  if(achT > 0){ achT -= dt; if(achT <= 0) $('atoast').hidden = true; return; }
  if(achQueue.length && state !== 'over' && state !== 'menu'){
    const q = achQueue.shift();
    $('atoastHead').textContent = I18n.t(q.fresh ? 'achNew' : 'achAgain');
    $('atoastName').textContent = achName(q.a.id);
    const el = $('atoast'); el.hidden = true; void el.offsetWidth; el.hidden = false;
    achT = 2.8; sfx.ach();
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
    for(let i = 0; i < 6; i++){
      const tx = W + 36 + i * 36;
      const ty = clamp(safeCorridorYAt(tx) - Math.sin(i / 5 * Math.PI) * 16, 82, GROUND - 70);
      if(isSafeItemSpot(tx, ty, 26)) items.push({ x: tx, y: ty, kind: 'b', bob: i * 0.7, got: false });
    }
  } },
  { id: 'orange', w: 2, apply(){
    [W + 48, W + 116].forEach((tx, idx) => {
      const ty = clamp(safeCorridorYAt(tx) - (idx ? 14 : 0), 84, GROUND - 72);
      if(isSafeItemSpot(tx, ty, 26)) items.push({ x: tx, y: ty, kind: 'o', bob: idx * 2, got: false });
    });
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
  $('toastIc').innerHTML = ICONS[pk.id];
  $('toastName').textContent = I18n.t('toastMilestone', { name: I18n.t('gift_' + pk.id + '_name') });
  $('toastDesc').textContent = I18n.t('gift_' + pk.id + '_desc');
  const el = $('toast'); el.hidden = true; void el.offsetWidth; el.hidden = false; toastT = 2.4; hud();
}

/* ---------- HUD ---------- */
function show(id){ ['scrMenu', 'scrOver', 'scrPause'].forEach(s => $(s).hidden = (s !== id)); }
const cellsEl = $('cells'); for(let i = 0; i < PPM; i++) cellsEl.appendChild(document.createElement('i'));

function hud(){
  $('score').textContent = score; $('score').classList.toggle('x2', buffs.x2 > 0);
  if(TOUR && MATCH && scene){
    $('tourName').textContent = TOUR.def.short + (season > 1 ? I18n.t('seasonSuffix', { season }) : '');
    $('matchLine').textContent = I18n.t('matchLine', { m: TOUR.mi + 1, total: MPT, round: scene.round });
    [...cellsEl.children].forEach((c, i) => c.classList.toggle('on', i < MATCH.posts));
    $('sbMeC').textContent = TOUR.me.code;
    if($('sbMeP')) $('sbMeP').textContent = '#' + getPlayerShirtNum() + ' ' + getPlayerBackName().slice(0, 7);
    $('sbOpC').textContent = MATCH.opp.code; $('sbG').textContent = MATCH.goals + ' – 0';
    $('sbMe').style.background = kitCss(getPlayerKit(TOUR.me)); $('sbOp').style.background = kitCss(MATCH.opp);
  }
  $('shields').innerHTML = shields ? ('<span class="band">C</span> ×' + shields) : '';
  $('hudCoins').textContent = I18n.t('coinsBadge', { n: CAREER.coins || 0 });
  if($('hudDiamonds')) $('hudDiamonds').textContent = I18n.t('diamondsBadge', { n: CAREER.diamonds || 0 });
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
function addText(x, y, text, col, size, life){ texts.push({ x, y, text, col: col || '#fff7df', size: size || 18, life: life || 0.9, max: life || 0.9 }); }
function pushPart(p, prio){
  if(parts.length >= MAX_PARTS){
    if(!prio) return;
    parts.shift();
  }
  parts.push(p);
}
function burst(x, y, col, n, sp){
  const cap = Math.min(n, 24);
  for(let i = 0; i < cap; i++){
    const a = Math.random() * 6.283, v = (sp || 160) * (0.4 + Math.random());
    pushPart({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.48, max: 0.48, col, s: 3 }, true);
  }
}

/* Continuous ball trail & burst VFX (7 distinct balls, strictly budgeted for 60 FPS) */
function emitBallTrail(x, y, power, ballId){
  const id = ballId || SHOP.ball || 'classic';
  const k = power || 1;
  if(id === 'classic'){
    pushPart({ x, y, vx: -85 * k, vy: (Math.random() - 0.5) * 20, life: 0.2, max: 0.2, col: 'rgba(255,255,255,.55)', s: 2.2 * Math.min(1.6, k), g: 0 });
    return;
  }
  if(id === 'fire'){
    pushPart({ x: x + (Math.random() - 0.5) * 4, y: y + (Math.random() - 0.5) * 4, vx: -60 - Math.random() * 55 * k, vy: -25 - Math.random() * 45, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#ff6b1a' : '#ffd166', s: 3.4 * Math.min(1.6, k), g: -95 });
    if(Math.random() < 0.45 * k) pushPart({ type: 'smoke', x: x - 4, y, vx: -45, vy: -35 - Math.random() * 20, life: 0.42, max: 0.42, col: 'rgba(90,45,35,.45)', s: 5 * Math.min(1.5, k), g: -25 });
    return;
  }
  if(id === 'volt'){
    pushPart({ type: 'bolt', x, y, vx: -50 - Math.random() * 45, vy: (Math.random() - 0.5) * 70, life: 0.22, max: 0.22, col: Math.random() < 0.4 ? '#ffffff' : '#38c6ff', s: 9 * Math.min(1.5, k), g: 0 });
    if(k > 1.2) pushPart({ x, y, vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.5) * 160, life: 0.24, max: 0.24, col: '#9be8ff', s: 2.6, g: 0 });
    return;
  }
  if(id === 'frost'){
    pushPart({ type: 'ice', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -55 - Math.random() * 35, vy: 15 + Math.random() * 35, life: 0.45, max: 0.45, col: Math.random() < 0.5 ? '#c2fbff' : '#38d9f5', s: 3.8 * Math.min(1.4, k), g: 55 });
    if(Math.random() < 0.42 * k) pushPart({ type: 'smoke', x: x - 3, y, vx: -40, vy: 8, life: 0.38, max: 0.38, col: 'rgba(170,245,255,.32)', s: 5.5, g: 10 });
    return;
  }
  if(id === 'gold'){
    pushPart({ type: 'star', x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -60 - Math.random() * 45, vy: (Math.random() - 0.5) * 45, life: 0.4, max: 0.4, col: Math.random() < 0.4 ? '#fff6c2' : '#f6c33b', s: 4.5 * Math.min(1.5, k), g: 18 });
    return;
  }
  if(id === 'plasma'){
    pushPart({ type: 'holo', x, y, vx: -75 * k, vy: 0, life: 0.3, max: 0.3, col: Math.random() < 0.5 ? '#c74bff' : '#00f5ff', s: 7 * Math.min(1.5, k), g: 0 });
    return;
  }
  if(id === 'galaxy'){
    pushPart({ type: 'star', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: -55 - Math.random() * 40, vy: (Math.random() - 0.5) * 40, life: 0.46, max: 0.46, col: pick(['#ffffff', '#c77dff', '#72efdd', '#ffd166']), s: 4 * Math.min(1.5, k), g: 0 });
    if(Math.random() < 0.45 * k) pushPart({ type: 'smoke', x: x - 3, y, vx: -42, vy: (Math.random() - 0.5) * 18, life: 0.4, max: 0.4, col: 'rgba(130,60,220,.38)', s: 6, g: 0 });
    return;
  }
  if(id === 'diamond'){
    pushPart({ type: 'ice', x: x + (Math.random() - 0.5) * 7, y: y + (Math.random() - 0.5) * 7, vx: -55 - Math.random() * 45, vy: (Math.random() - 0.5) * 35, life: 0.44, max: 0.44, col: Math.random() < 0.5 ? '#d4ffff' : '#48f5e2', s: 4.2 * Math.min(1.5, k), g: 12 });
    if(Math.random() < 0.5 * k) pushPart({ type: 'star', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8, vx: -40, vy: (Math.random() - 0.5) * 30, life: 0.36, max: 0.36, col: '#ffffff', s: 4.2, g: 0 });
    return;
  }
  if(id === 'dragon'){
    pushPart({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: -75 - Math.random() * 55 * k, vy: (Math.random() - 0.5) * 50, life: 0.36, max: 0.36, col: pick(['#ff3b1f', '#ff9500', '#fff066']), s: 4.2 * Math.min(1.6, k), g: -45 });
    if(Math.random() < 0.45 * k) pushPart({ type: 'holo', x: x - 4, y, vx: -65 * k, vy: 0, life: 0.28, max: 0.28, col: Math.random() < 0.5 ? '#ff5400' : '#ffd426', s: 7.5 * Math.min(1.5, k), g: 0 });
  }
}

/* Premium skin VFX (Golden Legend, Shadow Striker, Blaze Phoenix, Thunder Emperor, Samurai Striker, Galactic GOAT) */
function emitSkinFlap(){
  const id = SHOP.skin;
  if(id === 'royal'){
    for(let i = 0; i < 4; i++) pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 20, y: P.y + 8 + (Math.random() - 0.5) * 16, vx: -55 - Math.random() * 40, vy: 15 + Math.random() * 35, life: 0.45, max: 0.45, col: '#f6c33b', s: 4.5, g: 25 });
  } else if(id === 'shadow'){
    pushPart({ type: 'ghost', x: P.x, y: P.y, pose: currentPose(), ang: Math.max(-0.4, Math.min(0.75, P.vy / 800)), life: 0.32, max: 0.32, tint: '#e3202b' }, true);
    for(let i = 0; i < 4; i++) pushPart({ x: P.x - 4, y: P.y + 6 + (Math.random() - 0.5) * 18, vx: -70 - Math.random() * 50, vy: (Math.random() - 0.5) * 40, life: 0.3, max: 0.3, col: i % 2 ? '#ff2a3c' : '#141418', s: 3.5, g: 0 });
  } else if(id === 'inferno'){
    for(let i = 0; i < 5; i++) pushPart({ type: 'feather', x: P.x - 4 + (Math.random() - 0.5) * 12, y: P.y + FEET - 4, vx: -75 - Math.random() * 65, vy: 10 + Math.random() * 45, life: 0.42, max: 0.42, col: i % 2 ? '#ff6b1a' : '#ffd166', s: 8, g: -50 });
  } else if(id === 'thunder'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.34, max: 0.34, col: '#38c6ff', s: 46 }, true);
    for(let i = 0; i < 4; i++) pushPart({ type: 'bolt', x: P.x + (Math.random() - 0.5) * 18, y: P.y + 6 + (Math.random() - 0.5) * 18, vx: -60 - Math.random() * 40, vy: (Math.random() - 0.5) * 60, life: 0.24, max: 0.24, col: i % 2 ? '#38c6ff' : '#f6c33b', s: 10, g: 0 });
  } else if(id === 'samurai'){
    pushPart({ type: 'slash', x: P.x + 8, y: P.y + 4, vx: 60, vy: -20, life: 0.3, max: 0.3, col: '#ff4d6d', s: 34, g: 0 }, true);
    for(let i = 0; i < 5; i++) pushPart({ type: 'petal', x: P.x + (Math.random() - 0.5) * 22, y: P.y + 6 + (Math.random() - 0.5) * 18, vx: -65 - Math.random() * 55, vy: -10 + Math.random() * 45, rot: Math.random() * 6.28, life: 0.55, max: 0.55, col: i % 2 ? '#ff8fab' : '#ffe5ec', s: 5.5, g: 35 });
  } else if(id === 'galactic'){
    pushPart({ type: 'shock', x: P.x, y: P.y + FEET - 4, life: 0.36, max: 0.36, col: '#48f5e2', s: 50 }, true);
    for(let i = 0; i < 5; i++) pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 24, y: P.y + (Math.random() - 0.5) * 24, vx: -65 - Math.random() * 45, vy: (Math.random() - 0.5) * 45, life: 0.48, max: 0.48, col: pick(['#48f5e2', '#ffd426', '#d878ff', '#ffffff']), s: 4.8, g: 0 });
  }
}

function emitSkinFlight(dt){
  const id = SHOP.skin;
  if(!getSkinDef(id).vfx) return;
  vfxT -= dt;
  if(vfxT > 0) return;
  if(id === 'royal'){
    vfxT = 0.08;
    pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 24, y: P.y + (Math.random() - 0.5) * 34, vx: -40 - Math.random() * 30, vy: -15 + Math.random() * 20, life: 0.42, max: 0.42, col: Math.random() < 0.4 ? '#fff6c2' : '#f6c33b', s: 3.6, g: 12 });
  } else if(id === 'shadow'){
    vfxT = 0.075;
    pushPart({ type: 'ghost', x: P.x, y: P.y, pose: currentPose(), ang: Math.max(-0.4, Math.min(0.75, P.vy / 800)), life: 0.24, max: 0.24, tint: '#c8102e' });
  } else if(id === 'inferno'){
    vfxT = 0.055;
    pushPart({ type: 'feather', x: P.x - 2 + (Math.random() - 0.5) * 10, y: P.y + FEET - 6, vx: -65 - Math.random() * 40, vy: -10 - Math.random() * 25, life: 0.34, max: 0.34, col: Math.random() < 0.5 ? '#ff5400' : '#ffbd00', s: 6.5, g: -60 });
  } else if(id === 'thunder'){
    vfxT = 0.065;
    pushPart({ type: 'bolt', x: P.x + (Math.random() - 0.5) * 24, y: P.y + (Math.random() - 0.5) * 32, vx: -45, vy: (Math.random() - 0.5) * 35, life: 0.18, max: 0.18, col: Math.random() < 0.35 ? '#f6c33b' : '#5ce1ff', s: 11, g: 0 });
  } else if(id === 'samurai'){
    vfxT = 0.075;
    pushPart({ type: 'petal', x: P.x + (Math.random() - 0.5) * 22, y: P.y + (Math.random() - 0.5) * 32, vx: -52 - Math.random() * 30, vy: 8 + Math.random() * 24, rot: Math.random() * 6.28, life: 0.52, max: 0.52, col: Math.random() < 0.5 ? '#ff8fab' : '#ffd6e0', s: 4.8, g: 22 });
  } else if(id === 'galactic'){
    vfxT = 0.06;
    pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 28, y: P.y + (Math.random() - 0.5) * 36, vx: -48 - Math.random() * 35, vy: (Math.random() - 0.5) * 26, life: 0.46, max: 0.46, col: pick(['#48f5e2', '#ffd426', '#c77dff', '#ffffff']), s: 4.2, g: 0 });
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
  score = 0; scoreFrac = 0; posts = 0; dashMeter = 0; shields = getStartShields(); streak = 0; trophyRevealK = 1; newBest = false; mods = { gap: 0 }; buffs = { magnet: 0, x2: 0, slow: 0 }; lastGift = '';
  skillMove = null; skillTimer = 25 + Math.random() * 5; skillCooldown = 0; dashBannerTxt = '';
  const diaBoost = getDiamondSpawnBoost();
  opps = []; tackle = null; party = 0; SP = null; nextSpAt = 4; foulCD = 0; spawned = 0; nextGoalAt = 5 + ((Math.random() * 3) | 0); nextDiamondAt = Math.max(2, Math.round((4 + ((Math.random() * 4) | 0)) / (1 + diaBoost))); achQueue = []; achT = 0; $('atoast').hidden = true;
  hitSlowT = 0; spLockT = 0; dashCombo = 0; headstartT = 0; P.kickT = 0; shopAd2xCooldown = 0;
  off.on = false; off.warn = 0; off.t = 10; off.flag = false; $('hud').classList.remove('sp', 'cere'); $('toast').hidden = true;
  newRun(); path = buildPath(); tourIdx = 0; season = 1; startTournament();
  toReady('first'); $('hud').hidden = false; show(null); hud(); Audio.ambSet(0.75);
}

function toReady(mode){
  pipes = []; items = []; cards = []; texts = []; opps = []; tackle = null; looseBall = null; ballFx = null; skillMove = null;
  P.y = P.readyY = H * 0.42; P.vy = 0; P.spinT = 0; P.poseT = 0; P.inv = 0; P.rot = 0;
  cardT = 3.5; spawnDelay = 0.6; state = 'ready'; if(mode) readyMode = mode;
}

function begin(){
  state = 'play';
  PortalSDK.gameplayStart();
  if(party > 0){ P.inv = party + 0.2; partySpin = 0; dashTextT = 1.25; sfx.dash('short', 0, 0.22, 1); flash = 0.4; flashCol = '#f6c33b'; }
  else if(readyMode === 'revive'){
    P.inv = Math.max(P.inv, 2.5);
    flash = 0.35; flashCol = '#48f5e2';
    pushPart({ type: 'shock', x: P.x, y: P.y, life: 0.48, max: 0.48, col: '#48f5e2', s: 96 }, true);
  }
  else if(readyMode === 'first' && getHeadstartDur() > 0){
    headstartT = getHeadstartDur();
    P.inv = Math.max(P.inv, headstartT + 0.65);
    P.spinT = SPIN;
    flash = 0.45; flashCol = '#38c6ff'; shake(0.28, 5);
    sfx.dash('short', 0, 0.25, 0.9);
    pushPart({ type: 'shock', x: P.x, y: P.y, life: 0.5, max: 0.5, col: '#38c6ff', s: 110 }, true);
    bigPop = I18n.t('headstartPop'); bigPopT = 1.1;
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
  dashBannerTxt = I18n.t('celeb_' + celebStyle);
  dashMeter = 0; dashCombo = 0; P.vy = -500; P.spinT = SPIN; P.inv = getDashDur(); dashTextT = 1.25; addScore(2); run.dashes++;
  flash = 0.55; flashCol = '#f6c33b'; shake(0.3, 5);
  sfx.dash(Math.random() < 0.2 ? 'high' : pick(['std', 'short', 'std']), 0, 0.5, 0.8);
  if(Math.random() < 0.3) Audio.sayLater(t, 1.3, 'dash');
  parts.push({ type: 'ring', x: P.x, y: P.y, life: 0.6, max: 0.6 });
  for(let i = 0; i < 30; i++) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.15 + Math.random() * 0.5, max: 0.6 });
  for(let i = 0; i < 26; i++){ const a = Math.random() * 6.283, v = 120 + Math.random() * 220; parts.push({ x: P.x, y: P.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, max: 0.7, col: i % 2 ? '#3aa0ff' : '#fff7df', s: 4 }); }
  checkAch(); hud();
}

function smashBonus(x, y, col){
  dashCombo++;
  const pts = Math.min(10, dashCombo * 2);
  addScore(pts);
  addCoins(2);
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
        if(q.laser && !q.laser.broken && Math.abs(x - (q.x + PW / 2)) < 24) return false;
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

function spawnPipe(d){
  const prevP = pipes.length ? pipes[pipes.length - 1] : null;
  const gap = Math.max(118, d.gap + mods.gap), m = 64; spawned++;
  const tier = TOUR ? TOUR.def.tier : 0;
  const isGoal = spawned >= nextGoalAt; let gy;
  if(isGoal){ const lo = 264 + gap / 2, hi = GROUND - m - gap / 2; gy = lo + Math.random() * Math.max(0, hi - lo); nextGoalAt = spawned + 5 + ((Math.random() * 6) | 0); }
  else { gy = m + gap / 2 + Math.random() * (GROUND - 2 * m - gap); if(off.on || off.warn > 0) gy = Math.max(gy, Math.min(GROUND - m - gap / 2, off.y + 45)); }
  const amp = isGoal ? 0 : Math.max(0, Math.min(d.amp, gy - gap / 2 - 34, GROUND - 34 - (gy + gap / 2)));
  const wallCount = Math.random() < 0.58 ? 3 : 2;
  const p = {
    x: W + 10, gy, base: gy, gap, ph: Math.random() * 6.283, amp,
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
    // Football-themed obstacle variations scaling by tournament tier
    const r = Math.random();
    const laserChance = tier >= 2 ? 0.34 : tier >= 1 ? 0.24 : (posts >= 3 ? 0.16 : 0);
    const headerChance = tier >= 1 ? 0.38 : (posts >= 1 ? 0.28 : 0.15);
    if(r < laserChance){
      // Periodic offside laser trap with 0.6s warning telegraph before activating
      const offDur = Math.max(0.9, 1.45 - tier * 0.1);
      p.laser = { state: 'off', timer: 0.4 + Math.random() * 0.8, warnDur: 0.6, onDur: 0.85, offDur, broken: false };
    } else if(r < laserChance + headerChance){
      // Rhythmic jumping header defender on the bottom player wall
      p.header = { ph: Math.random() * 6.283, rate: 2.7 + tier * 0.25, h: Math.min(gap * 0.42, 50 + tier * 5), hit: 0, ox: 0, oy: 0, vx: 0, vy: 0 };
    } else {
      p.wallHop = Math.random() < 0.52;
    }
  }
  pipes.push(p);

  // Place Goal bonus bolt strictly in the wide, VAR-safe half of the goal mouth
  if(isGoal){
    const G = p.goal;
    const z1Lo = G.top + 30, z1Hi = G.line - 28;
    const z2Lo = G.line + 28, z2Hi = G.bot - 30;
    const span1 = z1Hi - z1Lo, span2 = z2Hi - z2Lo;
    const gyGoal = span2 >= span1 ? (z2Lo + z2Hi) * 0.5 : (z1Lo + z1Hi) * 0.5;
    if(Math.max(span1, span2) >= 8){
      items.push({ x: p.x + PW / 2, y: gyGoal, pipe: p, dy: gyGoal - gy, kind: 'o', bob: 1, got: false });
    }
  }

  // Safe parabolic flight-arc item placement through the corridor between prevP and p
  let spawnedDia = false;
  if(prevP){
    const xA = prevP.x + PW + 30, xB = p.x - 30;
    const spanX = xB - xA;
    if(spanX >= 44){
      const wA = safePipeWindow(prevP), wB = safePipeWindow(p);
      const lift = clamp(26 - Math.abs(wB.center - wA.center) * 0.08, 12, 28);
      const arcY = u => clamp(wA.center + (wB.center - wA.center) * u - lift * 4 * u * (1 - u), 80, GROUND - 70);

      // Rare Diamond along the apex of the safe flight arc (boosted by Galactic GOAT & Diamond Orb)
      const diaBoost = getDiamondSpawnBoost();
      if(spawned >= nextDiamondAt && Math.random() < Math.min(0.85, 0.36 * (1 + diaBoost))){
        const dx = xA + spanX * 0.5, dy = arcY(0.5);
        if(isSafeItemSpot(dx, dy, 32)){
          items.push({ x: dx, y: dy, kind: 'd', bob: Math.random() * 6.28, got: false });
          nextDiamondAt = spawned + Math.max(4, Math.round((8 + ((Math.random() * 7) | 0)) / (1 + diaBoost)));
          spawnedDia = true;
        }
      }

      if(!spawnedDia && Math.random() < 0.72){
        const steps = spanX >= 96 && Math.random() < 0.55 ? [0.22, 0.5, 0.78] : (spanX >= 72 ? [0.34, 0.68] : [0.5]);
        steps.forEach((u, idx) => {
          const bx = xA + spanX * u, by = arcY(u);
          if(isSafeItemSpot(bx, by, 30)){
            const isOrange = idx === Math.floor(steps.length / 2) && Math.random() < 0.15;
            items.push({ x: bx, y: by, kind: isOrange ? 'o' : 'b', bob: idx * 0.9 + Math.random() * 2, got: false });
          }
        });
      }
    }
  }

  // Safe center-gap bolt inside p (attached to p so moving gaps carry the bolt safely)
  if(!isGoal && !p.laser && Math.random() < 0.58){
    const wP = safePipeWindow(p);
    const gySafe = wP.center - (p.header ? 4 : 6);
    const targetY = clamp(gySafe, wP.lo, wP.hi);
    if(isSafeItemSpot(p.x + PW / 2, targetY, 28)){
      items.push({ x: p.x + PW / 2, y: targetY, pipe: p, dy: targetY - p.gy, kind: Math.random() < 0.14 ? 'o' : 'b', bob: Math.random() * 6, got: false });
    }
  }

  if(posts >= 3 && !isGoal && !spawnedDia && Math.random() < 0.28){
    opps.push({ x: p.x + PW + (d.spacing - PW) / 2, base: 140 + Math.random() * (GROUND - 280), y: 0, ph: Math.random() * 6.28, amp: 18 + Math.random() * 28, hit: 0, vy: 0 });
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
  flash = 0.8; flashCol = '#ffffff'; shake(0.4, 9); streak = 0; $('toast').hidden = true;
  looseBall = ballFx ? { x: ballFx.x, y: ballFx.y, vx: 120, vy: -260, r: 0 } : { x: P.x + 14, y: P.y + FEET - 5, vx: 120, vy: -260, r: 0 };
  ballFx = null;
  if(MATCH && MATCH.posts === PPM - 1) run.closeOut = true;
  if(score > best){ best = score; newBest = true; store.set('best', best); }
}

function spawnGoalConfetti(cx, cy){
  const meCol = TOUR ? TOUR.me.shirt : '#e01e37';
  const altCol = TOUR ? (TOUR.me.pat ? TOUR.me.alt : TOUR.me.shorts) : '#ffffff';
  const cols = ['#ffd426', '#48f5e2', '#ffffff', '#ff4d6d', '#38c6ff', meCol, altCol];
  for(let i = 0; i < 36; i++){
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
  for(let i = 0; i < 34; i++){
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
  const baseGoalCoins = (kind === 'fk' ? 20 : kind === 'pen' ? 15 : 10) + (SHOP.ball === 'gold' ? 5 : 0);
  const retroBonus = SHOP.skin === 'retro' ? 0.15 : 0;
  addCoins(baseGoalCoins, P.x + 14, P.y - 72, false, retroBonus);
  // Bonus Diamond on every 3-goal streak in a run + Samurai Striker Shield Restore!
  if(run.goals > 0 && run.goals % 3 === 0){
    addDiamonds(1, P.x + 14, P.y - 96, true);
    if(sfx.diamond) sfx.diamond();
    addText(W / 2, 138, I18n.t('diamondStreakPop', { n: 1 }), '#62fff2', 19, 1.4);
    for(let i = 0; i < 8; i++) pushPart({ type: 'star', x: P.x + (Math.random() - 0.5) * 40, y: P.y - 20 + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 80, life: 0.65, max: 0.65, col: i % 2 ? '#ffffff' : '#48f5e2', s: 5.5, g: 30 }, true);
    if(SHOP.skin === 'samurai' && shields < getMaxShields()){
      shields++;
      sfx.shield();
      pushPart({ type: 'slash', x: P.x + 10, y: P.y, vx: 40, vy: -10, life: 0.42, max: 0.42, col: '#ff4d6d', s: 52, g: 0 }, true);
      for(let i = 0; i < 8; i++) pushPart({ type: 'petal', x: P.x + (Math.random() - 0.5) * 34, y: P.y + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 140, vy: -40 - Math.random() * 70, rot: Math.random() * 6.28, life: 0.65, max: 0.65, col: i % 2 ? '#ff8fab' : '#ffffff', s: 6, g: 30 }, true);
      addText(P.x + 18, P.y - 118, I18n.t('samuraiShieldPop'), '#ff8fab', 17, 1.4);
    }
  }
  saveCurrencies(); checkAch(); hud();
}

let bigPop = '', bigPopT = 0;
function scoreGoal(p, isLongShot){
  const ps = getPowerShot();
  const basePts = 5 + (isLongShot ? ps.bonus : 0);
  const earnedPts = addScore(basePts);
  if(SHOP.ball === 'fire' && (isLongShot || (p.goal && p.goal.shot))){
    addScore(2);
    addText(p.x + PW / 2, (p.goal.top + p.goal.bot) / 2 - 36, I18n.t('fireRipBonus'), '#ff8a1f', 17, 1.15);
  }
  countGoal('normal');
  if(isLongShot) PortalSDK.happyTime();
  bigPop = isLongShot ? I18n.t('longShotGoal', { pts: earnedPts }) : I18n.t('goalPop'); bigPopT = 1.3; flash = 0.5; flashCol = '#ffffff'; shake(isLongShot ? 0.34 : 0.25, isLongShot ? 7 : 5);
  sfx.goal(); Audio.goalCall('goal', t);
  for(let i = 0; i < 24; i++) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.2 + Math.random() * 0.5, max: 0.7 });
  const gx = p.x + PW / 2, gyMid = (p.goal.top + p.goal.bot) / 2;
  burst(gx, gyMid, '#f6c33b', 24, 260);
  spawnGoalConfetti(gx, gyMid);
  celebStyle = nextCelebStyle();
  dashBannerTxt = I18n.t('celeb_' + celebStyle);
  celebT = 3; skillMove = null;
  if(P.spinT <= 0 && (celebStyle === 'siuuu' || celebStyle === 'backflip')) P.spinT = SPIN;
  P.inv = Math.max(P.inv, 1.4); dashTextT = 1.35; sfx.dash(pick(['long', 'std']), 0.25, 0.5, 1);
  addText(P.x + 20, P.y - 48, '#' + getPlayerShirtNum() + ' ' + getPlayerBackName() + '!', '#ffe44d', 16, 1.45);
  for(let i = 0; i < 3; i++) setTimeout(spawnFirework, i * 220);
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
  const winCoins = 25 + (SHOP.skin === 'classic' ? 5 : 0);
  run.matches++; addScore(winPts); addCoins(winCoins, W / 2, 260); sfx.fulltime(); Audio.say('win', { a: TOUR.me.name }, true);
  if(TOUR.mi + 1 >= MPT){ tournamentWon(); return; }
  ribbon = { a: I18n.t('winBanner', { g, o }), b: '' };
  setMatch(TOUR.mi + 1, true);
  ribbon.b = I18n.t('nextMatchBanner', { m: TOUR.mi + 1, total: MPT, me: TOUR.me.code, opp: MATCH.opp.code });
  Audio.sayLater(t, 2.6, 'kickoff', { a: TOUR.me.name, b: MATCH.opp.name }, true);
}

function tournamentWon(){
  const def = TOUR.def; run.cups.push({ id: def.id, name: def.name }); addScore(20); addCoins(100);
  const cupDiamonds = 2 + Math.floor((def.tier || 0) / 2);
  addDiamonds(cupDiamonds, null, null, true);
  if(sfx.diamond) sfx.diamond();
  PortalSDK.happyTime();
  state = 'trophy'; trophyT = 0; TR = { s1: false, s2: false, last: false, diaBonus: cupDiamonds, style: nextCelebStyle() }; buildMates(TOUR.me);
  pipes = []; items = []; cards = []; opps = []; tackle = null; texts = []; $('hud').classList.add('cere'); $('toast').hidden = true;
  sfx.trophy(); Audio.sayLater(t, 0.9, 'trophy', { a: TOUR.me.name, t: def.name }, true); Audio.ambSet(1); checkAch();
}

function finishTrophy(){
  tourIdx++; if(tourIdx >= path.length){ season++; path = buildPath(); tourIdx = 0; }
  startTournament(); $('hud').classList.remove('cere'); toReady('newtour'); Audio.ambSet(0.75); hud();
}

function getReviveCost(){
  const used = run ? (run.revives || 0) : 0;
  return REVIVE_COSTS[clamp(used, 0, REVIVE_COSTS.length - 1)];
}

function performRevive(){
  if(!run || (run.revives || 0) >= MAX_REVIVES) return;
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

function renderGameOverUI(){
  if(!run) return;
  $('ovScore').textContent = score; $('ovBest').textContent = best; $('ovMatches').textContent = run.matches;
  $('ovNormal').textContent = run.normal; $('ovPen').textContent = run.pen; $('ovFk').textContent = run.fk;
  const cupSvg = '<svg viewBox="0 0 24 24"><path d="M6 3h12v2h3v2a4 4 0 0 1-4 4h-.4A5 5 0 0 1 13 14v3h3v4H8v-4h3v-3a5 5 0 0 1-3.6-3H7a4 4 0 0 1-4-4V5h3z"/></svg>';
  const cnt = {}; run.cups.forEach(c => { cnt[c.name] = (cnt[c.name] || 0) + 1; });
  const ck = Object.keys(cnt);
  $('ovCups').innerHTML = ck.length ? ck.map(n => `<span class="ach cup">${cupSvg}${n}${cnt[n] > 1 ? ' ×' + cnt[n] : ''}</span>`).join('') : `<span class="empty">${I18n.t('emptyCups')}</span>`;
  $('ovAch').innerHTML = run.ach.length ? run.ach.map(id => `<span class="ach${run.newAch.includes(id) ? ' new' : ''}" title="${achDesc(id)}">${achName(id)}</span>`).join('') : `<span class="empty">${I18n.t('emptyAch')}</span>`;
  $('ovCareer').innerHTML = I18n.t('careerLineHtml', { posts: CAREER.posts || 0, goals: CAREER.goals, ach: CAREER.ach.length, totalAch: ACH.length });
  $('ovCareerBar').style.width = Math.min(100, (CAREER.posts || 0) / 10) + '%';
  const top = RANK_ORDER.find(id => run.ach.includes(id));
  $('ovRank').textContent = top ? achName(top) : rank(score);
  $('ovNew').hidden = !newBest;
  if($('ovWalletCoins')) $('ovWalletCoins').textContent = CAREER.coins || 0;
  if($('ovWalletDiamonds')) $('ovWalletDiamonds').textContent = CAREER.diamonds || 0;
  $('ovCoinsEarned').textContent = I18n.t('coinsEarned', { n: run.coins || 0 });
  if($('ovDiamondsEarned')){
    $('ovDiamondsEarned').textContent = I18n.t('diamondsEarned', { n: run.diamonds || 0 });
  }

  const usedRevives = run.revives || 0;
  const canRevive = usedRevives < MAX_REVIVES;
  const diaCost = getReviveCost();
  const affordDia = (CAREER.diamonds || 0) >= diaCost;
  if($('ovReviveCount')) $('ovReviveCount').textContent = I18n.t('reviveCountLabel', { used: usedRevives, max: MAX_REVIVES });
  if($('ovReviveBtns')) $('ovReviveBtns').hidden = !canRevive;
  if($('ovMaxRevives')){
    $('ovMaxRevives').hidden = canRevive;
    $('ovMaxRevives').textContent = I18n.t('maxRevivesReached');
  }
  if($('btnReviveDia')){
    $('btnReviveDia').hidden = !canRevive;
    $('btnReviveDia').disabled = !canRevive || !affordDia;
    $('btnReviveDia').classList.toggle('cant', !affordDia);
    if($('reviveDiaTxt')) $('reviveDiaTxt').textContent = I18n.t('btnReviveDia', { cost: diaCost });
  }
  $('btnRevive').hidden = !canRevive;
  $('btnRevive').disabled = !canRevive;
  if($('reviveAdTxt')) $('reviveAdTxt').textContent = I18n.t('btnReviveAd');

  const canDoubleCoins = (run.coins || 0) > 0 && !run.coinsDoubled;
  const unclaimedDiamonds = Math.max(0, (run.diamonds || 0) - (run.diamondsDoubledAmt || 0));
  const canDoubleDiamonds = unclaimedDiamonds > 0;
  $('btnDoubleCoins').hidden = !canDoubleCoins;
  if(canDoubleCoins) $('doubleCoinsTxt').textContent = I18n.t('btnDoubleCoins', { n: run.coins });
  if($('btnDoubleDiamonds')){
    $('btnDoubleDiamonds').hidden = !canDoubleDiamonds;
    if(canDoubleDiamonds && $('doubleDiamondsTxt')){
      $('doubleDiamondsTxt').textContent = I18n.t('btnDoubleDiamonds', { n: unclaimedDiamonds });
    }
  }
  $('ovAdActs').hidden = !canDoubleCoins && !canDoubleDiamonds;
}

function gameOverScreen(){
  state = 'over'; inputLock = 0.45; PortalSDK.gameplayStop(); checkAch(true); $('hud').hidden = true;
  renderGameOverUI();
  refreshMenuStats();
  show('scrOver'); const sc = $('scrOver'); sc.scrollTop = 0; setTimeout(() => $('btnRetry').focus({ preventScroll: true }), 60);
}

function rank(s){
  if(s >= 60) return I18n.t('rankStar');
  if(s >= 30) return I18n.t('rankStarter');
  if(s >= 12) return I18n.t('rankSub');
  return I18n.t('rankYouth');
}

function toMenu(){
  SP = null; opps = []; tackle = null; party = 0; $('hud').classList.remove('sp', 'cere'); state = 'menu'; $('hud').hidden = true;
  PortalSDK.gameplayStop();
  refreshMenuStats(); show('scrMenu'); pipes = []; items = []; cards = []; P.y = P.readyY = H * 0.42;
  Audio.ambSet(0.3); Audio.cancelSpeech();
}

let pausedFrom = 'play';
function pause(){
  if(!['play', 'ready', 'setpiece', 'fouled', 'trophy'].includes(state)) return;
  pausedFrom = state; state = 'paused'; show('scrPause');
  PortalSDK.gameplayStop();
  Audio.pauseSpeech(); Audio.ambSet(0.12);
  setTimeout(() => $('btnResume').focus({ preventScroll: true }), 50);
}
function resume(){
  if(state !== 'paused') return;
  state = pausedFrom; show(null); Audio.resumeSpeech(); Audio.ambSet(state === 'trophy' ? 1 : 0.75);
  if(['play', 'ready', 'setpiece', 'fouled', 'trophy'].includes(state)) PortalSDK.gameplayStart();
  if(document.activeElement) document.activeElement.blur();
}

/* ---------- weather ---------- */
function makeWeather(fx){
  const n = Math.round(({ rain: 90, stars: 26, heat: 40, confetti: 70, snow: 60 }[fx] || 0) * Math.max(1, W / 400)), a = [];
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
  for(let i = 0; i < 34; i++){ const a = i / 34 * 6.283, v = 70 + Math.random() * 50; parts.push({ x: fx, y: fy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.1, max: 1.1, col: c, s: 2.5, g: 60, back: true }); }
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
  const sp = state === 'menu' ? 110 : (['dying', 'over', 'setpiece', 'fouled', 'trophy'].includes(state) ? (state === 'trophy' ? 20 : 0) : d.speed * slow * hsMult);
  scroll += sp * dt; standScroll += sp * 0.28 * dt;
  if(shakeT > 0) shakeT -= realDt; if(flash > 0) flash -= realDt * 1.6; if(dashTextT > 0) dashTextT -= realDt; if(inputLock > 0) inputLock -= realDt; if(switchT > 0) switchT -= realDt; if(bigPopT > 0) bigPopT -= realDt;
  if(shopAd2xCooldown > 0) shopAd2xCooldown = Math.max(0, shopAd2xCooldown - realDt);
  if(toastT > 0){ toastT -= realDt; if(toastT <= 0) $('toast').hidden = true; }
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
  if(parts.length > MAX_PARTS) parts.splice(0, parts.length - MAX_PARTS);
  for(const x of texts){ x.life -= realDt; x.y -= 30 * realDt; }
  texts = texts.filter(x => x.life > 0);
  stepWeather(dt, sp);
  const fwFast = party > 0 || (SP && SP.phase === 'celebrate') || state === 'trophy';
  if(scene && (scene.fireworks || fwFast) && state !== 'over' && state !== 'menu'){ fwT -= dt; if(fwT <= 0){ fwT = fwFast ? 0.3 + Math.random() * 0.35 : 0.9 + Math.random() * 1.2; spawnFirework(); } }
  if(looseBall){ const b = looseBall; b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += dt * 12; if(b.y > GROUND + 2){ b.y = GROUND + 2; b.vy = -Math.abs(b.vy) * 0.5; b.vx *= 0.8; } }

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
      partySpin = 0.9; P.spinT = SPIN; addText(P.x + 34, P.y - 52, I18n.t('dashPop'), '#f6c33b', 18, 0.7);
      if(Math.random() < 0.5) Audio.dashVoice(pick(['short', 'high', 'short', 'std', 'long']), 0, 0.2); else Audio.crowdDash(0.1, 0.6);
    }
    if(Math.random() < dt * 14) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.2 + Math.random() * 0.4, max: 0.6 });
    if(party <= 0){ party = 0; addText(W / 2, 170, I18n.t('partyOver'), '#fff7df', 18, 1.2); }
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
        const offPen = SHOP.skin === 'shadow' ? 1 : 2;
        off.flag = true; score = Math.max(0, score - offPen); bump(); hud(); sfx.whistle([[0, 0.25]]); Audio.say('offside');
        addText(P.x + 30, off.y - 12, SHOP.skin === 'shadow' ? 'OFFSIDE! -1' : I18n.t('offsideHit'), '#ffe066', 18, 1.2);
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
  else if(!pipes.length || pipes[pipes.length - 1].x < W + 10 - d.spacing) spawnPipe(d);

  const vx = d.speed * slow * hsMult;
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
          const frostNear = SHOP.ball === 'frost' && ((ballFx && ballFx.p === p) || (p.x - P.x < 300 && p.x > P.x - 36));
          K.chilled = frostNear;
          K.animPh = (K.animPh !== undefined ? K.animPh : K.ph) + dt * K.speed * (frostNear ? 0.75 : 1);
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

    // Periodic offside laser trap (0.6s warning before active)
    if(p.laser && !p.laser.broken){
      const L = p.laser;
      L.timer -= dt;
      if(L.timer <= 0){
        if(L.state === 'off'){ L.state = 'warn'; L.timer = L.warnDur; if(p.x > P.x - 20 && p.x < W + 20) sfx.card(); }
        else if(L.state === 'warn'){ L.state = 'on'; L.timer = L.onDur; }
        else { L.state = 'off'; L.timer = L.offDur; }
      }
      if(L.state === 'on' && bodyHit(p.x + PW / 2 - 5, top, 10, bot - top)){
        if(P.inv > 0){ L.broken = true; smashBonus(p.x + PW / 2, P.y, '#ff4b55'); }
        else { const r = hurt(); if(r === 'dead') return; }
      }
    }

    if(!p.scored && p.x + PW < P.x - 4){
      p.scored = true; posts++; MATCH.posts++; addScore(1); CAREER.posts = (CAREER.posts || 0) + 1; store.set('career', CAREER);
      if(SHOP.skin === 'street' && dashMeter < DASH_MAX) dashMeter = Math.min(DASH_MAX, dashMeter + 0.12);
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
    }
    const dx = P.x - b.x, dy = (P.y + 4) - b.y, dist = Math.hypot(dx, dy);
    const effMag = b.kind === 'd' ? magR : boltMagR;
    if(effMag && dist < effMag && dist > 1){ b.pipe = null; b.x += dx / dist * 420 * dt; b.y += dy / dist * 420 * dt; }
    if(dist < P.r + 14 || Math.hypot(dx, (P.y + HEADC.y) - b.y) < 16){
      b.got = true;
      if(b.kind === 'd'){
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
        const vGain = baseV * (SHOP.skin === 'street' ? 1.10 : 1);
        const was = dashMeter;
        dashMeter = Math.min(DASH_MAX, dashMeter + vGain);
        sfx.zap(o || doubled);
        burst(b.x, b.y, doubled ? '#ffd426' : (o ? '#ff8a1f' : '#3aa0ff'), doubled ? 22 : (o ? 18 : 9), doubled ? 230 : (o ? 200 : 130));
        if(doubled) pushPart({ type: 'shock', x: b.x, y: b.y, life: 0.34, max: 0.34, col: '#5ce1ff', s: 52 }, true);
        const dispV = Number.isInteger(Math.round(vGain * 10) / 10) ? Math.round(vGain) : (Math.round(vGain * 10) / 10);
        addText(b.x, b.y - 18, doubled ? I18n.t('doubleBoltPop', { v: dispV }) : I18n.t('boltGain', { v: dispV }), doubled ? '#ffe44d' : (o ? '#ffb066' : '#8cc8ff'), doubled ? 18 : (o ? 17 : 14), 0.9);
        if(was < DASH_MAX - 1e-4 && dashMeter >= DASH_MAX - 1e-4) addText(P.x, P.y - 56, I18n.t('dashReadyHint'), '#f6c33b', 15, 1.1);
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
        if(SHOP.skin === 'shadow') pts = Math.max(1, Math.floor(pts * 0.5));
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
        sfx.hit(); sfx.whistle(); Audio.crowdOoh(0.15); flash = 0.6; flashCol = '#ffffff'; shake(0.35, 8); $('toast').hidden = true; nextSpAt = posts + 8; $('hud').classList.add('sp'); return;
      }
    }
  }
  chantT -= dt;
  if(!tut.jumpDone && posts >= 3){ tut.fade -= dt; if(tut.fade <= 0){ tut.jumpDone = true; store.set('tutJump', true); } }
  if(chantT <= 0){ chantT = 5 + Math.random() * 5; addText(40 + Math.random() * (W - 80), GROUND - 150 + Math.random() * 80, pick(I18n.list('chants')), 'rgba(255,247,223,.85)', 13, 1.6); }
}

function updateTrophy(dt){
  trophyT += dt;
  if(Math.random() < dt * 22) parts.push({ type: 'flash', x: Math.random() * W, y: GROUND - 185 + Math.random() * 150, life: 0.2 + Math.random() * 0.4, max: 0.6 });
  if(Math.random() < dt * 50) parts.push({ x: Math.random() * W, y: -5, vx: (Math.random() - 0.5) * 40, vy: 40 + Math.random() * 60, life: 4, max: 4, col: pick(['#f6c33b', '#d9262f', '#0f7a3a', '#ffffff', '#1d6fd6', TOUR.me.shirt]), s: 4, g: 20 });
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
  const earnedCoins = addCoins(15);
  addScore(3);
  sfx.perfect();
  Audio.cheer(0, 0.38);
  const sName = I18n.t('skill_' + id);
  addText(P.x + 28, Math.max(66, P.y - 54), I18n.t('skillRewardPop', { name: sName, coins: earnedCoins }), '#ffe44d', 18, 1.55);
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
  // Per-skill live particle effects (zero impact on P.y / jump physics!)
  if(S.id === 'roulette' && Math.random() < dt * 26){
    const a = k * Math.PI * 4;
    pushPart({ type: 'holo', x: P.x + Math.cos(a) * 18, y: P.y + FEET - 6 + Math.sin(a) * 6, vx: -50, vy: 0, life: 0.28, max: 0.28, col: Math.random() < 0.5 ? '#ffe44d' : '#48f5e2', s: 8, g: 0 });
  } else if(S.id === 'rainbow' && Math.random() < dt * 28){
    const rx = P.x + (-14 + k * 32), ry = P.y + (FEET - 4) - Math.sin(k * Math.PI) * 56;
    pushPart({ type: 'star', x: rx, y: ry, vx: -35, vy: 8, life: 0.34, max: 0.34, col: pick(['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#b5179e']), s: 4.2, g: 0 });
  } else if(S.id === 'stepover' && Math.random() < dt * 30){
    pushPart({ type: 'bolt', x: P.x + 12 + (Math.random() - 0.5) * 14, y: P.y + FEET - 5 + (Math.random() - 0.5) * 8, vx: -85, vy: (Math.random() - 0.5) * 30, life: 0.18, max: 0.18, col: '#c7fcff', s: 10, g: 0 });
  } else if(S.id === 'rabona' && Math.random() < dt * 26){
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
          if(p.laser && !p.laser.broken){ p.laser.broken = true; addScore(2); }
        }
      }
    }
  } else if(S.id === 'slide_dribble' && Math.random() < dt * 32){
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
    if(p.laser && !p.laser.broken){
      p.laser.broken = true; addScore(2); smashedAny = true;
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
  if(SHOP.ball === 'dragon'){
    triggerDragonWave(x0, y0, target ? target.x + PW + 190 : x0 + 280);
  }
  if(target){
    const G = target.goal; G.shot = true;
    const dist = Math.max(80, target.x - x0);
    const dur = clamp(dist / (680 * ps.speed), 0.15, 0.5);
    // Aim follows player height, enhanced by Power Shot & Cyber Plasma corner homing
    let ty = clamp(P.y + P.vy * 0.06, G.top + 22, G.bot - 22);
    const isPlasma = SHOP.ball === 'plasma';
    if(ps.homing > 0 && G.gk && !G.gk.hit){
      const mid = (G.top + G.bot) / 2, span = Math.max(18, (G.bot - G.top) / 2 - 28);
      const gkPh = G.gk.animPh !== undefined ? G.gk.animPh : (t * G.gk.speed + G.gk.ph);
      const gkSpd = G.gk.speed * (SHOP.ball === 'frost' ? 0.75 : 1);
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
  if(SHOP.ball === 'dragon') triggerDragonWave(x0, y0, p.x + PW + 180);
  const ty = clamp(P.y + 8, G.top + 26, G.bot - 26);
  ballFx = { ph: 'shot', t: 0, x: x0, y: y0, x0, y0, p, txRel: PW + 14, ty, rot: 0, vx: 0, vy: 0, pierced: false };
  sfx.kick(); Audio.hiss(0.12, 0.12, 'bandpass', 1800, 0, { q: 1 }); addText(P.x + 30, P.y - 50, I18n.t('shootPop'), '#fff7df', 18, 0.6);
}

function ripNet(B, big){
  const G = B.p.goal, cx = B.p.x + B.txRel; G.rip = { x: B.txRel, y: B.ty, t: 0 };
  const n = big ? 30 : 18, bd = getBallDef();
  for(let i = 0; i < n; i++){
    const a = (Math.random() - 0.5) * 2.1, v = 160 + Math.random() * (big ? 340 : 260);
    pushPart({ x: cx, y: B.ty, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.75, max: 0.75, col: i % 3 === 0 ? bd.col : 'rgba(255,255,255,.92)', s: big ? 3.2 : 2.2, g: 500 }, true);
  }
  for(let i = 0; i < (big ? 8 : 4); i++) emitBallTrail(cx, B.ty, 2.4);
  if(big) pushPart({ type: 'shock', x: cx, y: B.ty, life: 0.4, max: 0.4, col: bd.col, s: 90 }, true);
  Audio.hiss(0.35, 0.32, 'highpass', 2200, 0, { rev: 0.25 }); Audio.tone(120, 0.18, 'sine', 0.25, 60); shake(big ? 0.3 : 0.18, big ? 7 : 4); flash = Math.max(flash, big ? 0.45 : 0.25); flashCol = '#ffffff';
}

function stepBallFx(dt){
  const B = ballFx; if(!B) return; B.t += dt; B.rot += dt * 28;
  const cdScale = SHOP.ball === 'volt' ? 0.70 : 1.0;
  const canPierce = SHOP.ball === 'galaxy';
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
    const shotDur = SHOP.ball === 'fire' ? 0.14 : 0.17;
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
    if(SHOP.ball === 'volt' && Math.random() < 0.65) emitBallTrail(B.x, B.y, 1.1);
    if(k >= 1){ ballFx = null; hud(); }
  }
}
function drawBallFx(g){ const B = ballFx; if(!B) return; g.save(); g.translate(B.x, B.y); g.rotate(B.rot); ballPix(g, (B.ph === 'shot' || B.ph === 'activeShot') ? 6.5 : 5.4); g.restore(); }

/* ================= DRAWING ================= */
function rr(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function bigText(g, txt, x, y, size, col, lw){ g.font = size + 'px ' + FONT_D; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = lw || 8; g.strokeStyle = '#0b110d'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y); }
function smallText(g, txt, x, y, size, col){ g.font = '600 ' + size + 'px ' + FONT_U; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(6,19,12,.85)'; g.strokeText(txt, x, y); g.fillStyle = col || '#fff7df'; g.fillText(txt, x, y); }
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
  g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill(); g.lineWidth = 1; g.strokeStyle = '#121212'; g.stroke();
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
  if(P.spinT > 0 || P.poseT > 0 || P.kickT > 0 || headstartT > 0 || dashTextT > 0) return false;
  return true;
}

function drawHandheldTrophy(g, trophyId, x, y, sc, phase){
  const def = getTrophyDef(trophyId);
  const spr = getTrophySprite(trophyId);
  if(!def || !spr) return;
  g.save();
  g.translate(x, y);
  // Subtle radiant shimmer behind trophy
  const pulse = 0.72 + Math.sin(phase * 4.5) * 0.28;
  const rg = g.createRadialGradient(0, -4 * sc, sc, 0, -4 * sc, 11 * sc);
  rg.addColorStop(0, def.rarity === 'goat' ? 'rgba(72,245,226,' + (0.42 * pulse) + ')' : 'rgba(255,228,92,' + (0.36 * pulse) + ')');
  rg.addColorStop(1, 'rgba(255,212,38,0)');
  g.fillStyle = rg;
  g.beginPath(); g.arc(0, -4 * sc, 11 * sc, 0, 6.283); g.fill();

  g.imageSmoothingEnabled = false;
  const w = spr.width * sc, h = spr.height * sc;
  g.drawImage(spr, -w * 0.5, -h * 0.76, w, h);

  // Twinkling light glints on the trophy
  const sp1 = Math.max(0, Math.sin(phase * 5.2));
  const sp2 = Math.max(0, Math.cos(phase * 4.1 + 1.3));
  if(sp1 > 0.15) drawStar4(g, -w * 0.22, -h * 0.62, 2.8 * sc * sp1, '#ffffff');
  if(sp2 > 0.2) drawStar4(g, w * 0.26, -h * 0.42, 2.2 * sc * sp2, def.glow || '#fff6b0');
  g.restore();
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

function drawPlayer(){
  const g = ctx; g.save(); g.translate(P.x, P.y);
  let ang = (state === 'dying' || state === 'fouled') ? P.rot : Math.max(-0.4, Math.min(0.75, P.vy / 800));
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
  // Premium Kit live body auras (Golden Legend, Shadow Striker, Blaze Phoenix, Thunder Emperor, Samurai, Galactic GOAT)
  const skId = SHOP.skin;
  if(skId === 'royal'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 38);
    gl.addColorStop(0, 'rgba(255,244,180,.32)'); gl.addColorStop(0.6, 'rgba(246,195,59,.16)'); gl.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 38, 0, 6.283); g.fill();
  } else if(skId === 'shadow'){
    const gl = g.createRadialGradient(0, 4, 5, 0, 4, 34);
    gl.addColorStop(0, 'rgba(227,32,43,.28)'); gl.addColorStop(0.6, 'rgba(20,20,24,.32)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 4, 34, 0, 6.283); g.fill();
  } else if(skId === 'inferno'){
    const fl = 0.85 + Math.sin(t * 20) * 0.18;
    const gl = g.createRadialGradient(0, FEET - 4, 4, 0, FEET - 4, 32 * fl);
    gl.addColorStop(0, 'rgba(255,220,90,.55)'); gl.addColorStop(0.55, 'rgba(255,95,15,.35)'); gl.addColorStop(1, 'rgba(255,40,0,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, FEET - 4, 32 * fl, 0, 6.283); g.fill();
  } else if(skId === 'thunder'){
    const gl = g.createRadialGradient(0, 2, 6, 0, 2, 40);
    gl.addColorStop(0, 'rgba(92,225,255,.32)'); gl.addColorStop(0.6, 'rgba(246,195,59,.14)'); gl.addColorStop(1, 'rgba(0,140,255,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 40, 0, 6.283); g.fill();
    g.save(); g.strokeStyle = '#7fe8ff'; g.lineWidth = 1.5;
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
    g.strokeStyle = 'rgba(72,245,226,.55)'; g.lineWidth = 1.3;
    g.beginPath(); g.ellipse(0, 2, 33, 12, 0.35, 0, 6.283); g.stroke();
    drawStar4(g, Math.cos(t * 3.2) * 30, Math.sin(t * 3.2) * 11, 3.6, '#ffd426');
    drawStar4(g, -Math.cos(t * 3.2) * 30, -Math.sin(t * 3.2) * 11, 3.2, '#ffffff');
    g.restore();
  }
  // Eyes-free visual feedback: rotating golden aura + flashing "SIUUU READY!" when charged 7/7
  if(dashMeter >= DASH_MAX - 1e-4 && state === 'play' && P.inv <= 0){
    const pulse = 0.55 + Math.sin(t * 9) * 0.45;
    g.save();
    const gl = g.createRadialGradient(0, 2, 10, 0, 2, 42);
    gl.addColorStop(0, 'rgba(246,195,59,.22)'); gl.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(0, 2, 42, 0, 6.283); g.fill();
    g.rotate(t * 2.8);
    g.strokeStyle = 'rgba(246,195,59,' + (0.65 + pulse * 0.3) + ')';
    g.lineWidth = 2.5; g.setLineDash([10, 7]);
    g.beginPath(); g.arc(0, 2, 34, 0, 6.283); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#fff3c4';
    for(let i = 0; i < 4; i++){
      const a = i * Math.PI / 2;
      g.beginPath(); g.arc(Math.cos(a) * 34, 2 + Math.sin(a) * 34, 2.6, 0, 6.283); g.fill();
    }
    g.restore();
    g.save();
    g.globalAlpha = 0.5 + pulse * 0.5;
    g.font = '700 10.5px ' + FONT_U; g.textAlign = 'center'; g.lineJoin = 'round';
    g.lineWidth = 3.5; g.strokeStyle = 'rgba(11,17,13,.9)';
    const readyTxt = I18n.t('siuReadyBadge');
    g.strokeText(readyTxt, 0, -44); g.fillStyle = '#f6c33b'; g.fillText(readyTxt, 0, -44);
    g.restore();
  }
  if(P.inv > 0 && state === 'play'){
    const pulse = 0.55 + Math.sin(t * 20) * 0.2, gr = g.createRadialGradient(0, 0, 8, 0, 0, 48);
    const isCold = celebT > 1.2 && celebStyle === 'arms_crossed';
    gr.addColorStop(0, isCold ? 'rgba(130,248,255,' + (0.52 * pulse) + ')' : 'rgba(58,160,255,' + (0.4 * pulse) + ')');
    gr.addColorStop(0.6, 'rgba(246,195,59,' + (0.25 * pulse) + ')'); gr.addColorStop(1, 'rgba(246,195,59,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 4, 48, 0, 6.283); g.fill();
  }
  // Floating Skill Move live badge right above player while performing trick
  if(skillMove && state === 'play'){
    const u = skillMove.t / skillMove.dur;
    g.save();
    g.globalAlpha = Math.min(1, Math.sin(u * Math.PI) * 2.2);
    smallText(g, '★ ' + I18n.t('skill_' + skillMove.id), 0, -48, 11.5, '#ffe44d');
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

  // Crisp crystal rim & girdle line
  g.strokeStyle = '#e8ffff';
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-crownW, topY);
  g.lineTo(crownW, topY);
  g.lineTo(girdleW, midY);
  g.lineTo(0, botY);
  g.lineTo(-girdleW, midY);
  g.closePath();
  g.stroke();
  g.beginPath(); g.moveTo(-girdleW, midY); g.lineTo(girdleW, midY); g.stroke();

  // Sparkling star glints
  const sp1 = 0.5 + Math.abs(Math.sin(phase * 2.6)) * 0.65;
  const sp2 = 0.4 + Math.abs(Math.cos(phase * 2.1 + 1)) * 0.6;
  drawStar4(g, -crownW * 0.55, topY + 1, r * 0.44 * sp1, '#ffffff');
  drawStar4(g, girdleW * 0.72, midY - 2, r * 0.34 * sp2, '#b8ffff');
  g.restore();
}

function drawBolt(b){
  const g = ctx;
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
  const gl = g.createRadialGradient(0, 0, 2, 0, 0, 22 * s); gl.addColorStop(0, o ? 'rgba(255,138,31,.55)' : 'rgba(58,160,255,.5)'); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.beginPath(); g.arc(0, 0, 22 * s, 0, 6.283); g.fill();
  g.scale(s * fl, s); g.rotate(0.12);
  g.beginPath(); g.moveTo(-1, -12); g.lineTo(7, -12); g.lineTo(2, -3); g.lineTo(7, -3); g.lineTo(-5, 13); g.lineTo(-1, 2); g.lineTo(-7, 2); g.closePath();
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

  // Glowing stadium floodlight bulbs + soft downward light cones
  if(opts.lights && podH >= 14){
    const lampXs = [x + 14, x + PW / 2, x + PW - 14];
    for(let i = 0; i < lampXs.length; i++){
      const lx = lampXs[i], ly = y1 - 8;
      // Soft downward stadium floodlight cone
      const cone = g.createLinearGradient(lx, y1 - 2, lx, y1 + 32);
      cone.addColorStop(0, 'rgba(255,250,218,.22)');
      cone.addColorStop(1, 'rgba(255,250,218,0)');
      g.fillStyle = cone;
      g.beginPath();
      g.moveTo(lx - 5, y1 - 2); g.lineTo(lx + 5, y1 - 2);
      g.lineTo(lx + 14, y1 + 32); g.lineTo(lx - 14, y1 + 32);
      g.closePath(); g.fill();
      // Lamp bezel & bright halogen core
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

    g.save();
    g.translate(px, py);
    if(rot) g.rotate(rot);
    g.scale(-1, 1); // Face left toward the striker
    g.imageSmoothingEnabled = false;
    g.drawImage(spr, -ANX * ws, -ANY * ws, CW * ws, CH * ws);
    g.restore();
  }

  // Pass 3: Upright Aerial Header Defender leaping from the wall toward a suspended cross ball at the gap edge
  if(p.header){
    const Hx = p.header;
    const jump = Hx.hit > 0 ? 0 : Math.max(0, Math.sin(t * Hx.rate + Hx.ph));
    const topEdge = p.gy - p.gap / 2;
    const ballY = bot - 16 - Hx.h - 13 + Math.sin(t * Hx.rate + Hx.ph) * 2.5;
    // Tethered training/cross football hanging from upper stadium gantry (never upside-down people!)
    if(Hx.hit <= 0 && ballY > topEdge + 10){
      g.strokeStyle = 'rgba(220,235,255,.55)'; g.lineWidth = 1.2; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(cx, topEdge); g.lineTo(cx, ballY - 6); g.stroke(); g.setLineDash([]);
      g.save(); g.translate(cx, ballY); g.rotate(jump * 2.5); ballPix(g, 5.2, 'classic'); g.restore();
    }
    const wSpr = SPR_WALL[(p.wallIds ? p.wallIds[headerMidIdx] : 1) % SPR_WALL.length] || SPR_WALL[0];
    const dx = cx + Hx.ox, dy = bot - 16 - jump * Hx.h + Hx.oy;
    const spr = Hx.hit > 0 ? wSpr.ouch : (jump > 0.18 ? wSpr.header : wSpr.guard);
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
        if(K.chilled){
          const fg = g.createRadialGradient(kx, ky, 4, kx, ky, 26);
          fg.addColorStop(0, 'rgba(130,245,255,.38)'); fg.addColorStop(1, 'rgba(56,217,245,0)');
          g.fillStyle = fg; g.beginPath(); g.arc(kx, ky, 26, 0, 6.283); g.fill();
        }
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

  // Periodic offside laser trap across gap
  if(p.laser){
    const L = p.laser, lx = x + PW / 2;
    g.save();
    g.fillStyle = L.broken ? '#444' : '#1b242c';
    rr(g, lx - 9, top - 6, 18, 9, 3); g.fill();
    rr(g, lx - 9, bot - 3, 18, 9, 3); g.fill();
    if(!L.broken){
      const ec = L.state === 'on' ? '#ff2a3c' : L.state === 'warn' ? '#ffd166' : '#556677';
      g.fillStyle = ec; g.beginPath(); g.arc(lx, top + 1, 3.5, 0, 6.283); g.arc(lx, bot - 1, 3.5, 0, 6.283); g.fill();
      if(L.state === 'warn'){
        const blink = Math.floor(t * 16) % 2 === 0;
        g.globalAlpha = blink ? 0.95 : 0.35;
        g.strokeStyle = '#ffd166'; g.lineWidth = 2.5; g.setLineDash([7, 5]);
        g.beginPath(); g.moveTo(lx, top + 3); g.lineTo(lx, bot - 3); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#ffd166'; rr(g, lx - 24, (top + bot) / 2 - 9, 48, 18, 5); g.fill();
        g.font = '700 10px ' + FONT_U; g.textAlign = 'center'; g.fillStyle = '#0b110d'; g.fillText(I18n.t('laserWarn'), lx, (top + bot) / 2 + 3.5);
      } else if(L.state === 'on'){
        g.strokeStyle = 'rgba(255,42,60,.4)'; g.lineWidth = 12;
        g.beginPath(); g.moveTo(lx, top + 3); g.lineTo(lx, bot - 3); g.stroke();
        g.strokeStyle = '#ff2a3c'; g.lineWidth = 5;
        g.beginPath(); g.moveTo(lx, top + 3); g.lineTo(lx, bot - 3); g.stroke();
        g.strokeStyle = '#fff3f4'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(lx, top + 3); g.lineTo(lx, bot - 3); g.stroke();
      }
    }
    g.restore();
  }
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
  const g = ctx; g.save(); g.translate(x, y); g.rotate(rot || 0); g.scale(-1, 1); g.imageSmoothingEnabled = false;
  g.drawImage(SPR_OPP[pose], -ANX * CS, -ANY * CS, CW * CS, CH * CS); g.restore();
}

function drawOffside(g){
  if(!(off.on || off.warn > 0)) return;
  if(off.warn > 0 && Math.floor(off.warn * 8) % 2) return;
  g.save(); g.globalAlpha = off.on ? 0.9 : 0.6; g.strokeStyle = '#ffe066'; g.lineWidth = 2; g.setLineDash([10, 7]); g.beginPath(); g.moveTo(0, off.y); g.lineTo(W, off.y); g.stroke(); g.setLineDash([]);
  g.font = '600 10px ' + FONT_U; g.textAlign = 'left'; g.fillStyle = '#ffe066'; g.fillText(I18n.t('offsideBanner'), 8, off.y - 5);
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

  // Volumetric Floodlight Beams sweeping diagonally across the stands onto the pitch
  g.save();
  for(let i = 0; i < towerXs.length; i++){
    const tw = towerXs[i], tyTop = upperY - 52;
    const sway = Math.sin(t * 0.7 + i * 1.9) * 18;
    const targetX = tw.lx + tw.dir * 135 + sway;
    const beamGr = g.createLinearGradient(tw.lx, tyTop, targetX, GROUND);
    beamGr.addColorStop(0, 'rgba(255,252,230,' + (0.20 * floodBright) + ')');
    beamGr.addColorStop(0.5, 'rgba(205,236,255,' + (0.09 * floodBright) + ')');
    beamGr.addColorStop(1, 'rgba(205,236,255,0)');
    g.fillStyle = beamGr;
    g.beginPath();
    g.moveTo(tw.lx - 18, tyTop);
    g.lineTo(tw.lx + 18, tyTop);
    g.lineTo(targetX + 95, GROUND);
    g.lineTo(targetX - 95, GROUND);
    g.closePath();
    g.fill();
  }
  g.restore();

  // Pitch-side LED Advertising Board with bevel rail
  const by = GROUND - 20;
  g.fillStyle = '#1e2b3c'; g.fillRect(0, by - 2, W, 2);
  g.fillStyle = '#090d12'; g.fillRect(0, by, W, 20);
  g.fillStyle = S.led; g.font = '700 12px ' + FONT_U; g.textBaseline = 'middle'; g.textAlign = 'left';
  const bt = state === 'trophy' ? I18n.t('ledChampions') : (party > 0 || bigPopT > 0) ? I18n.t('ledGoal') : S.board;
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

function drawCup(g, x, y, s){
  g.save(); g.translate(x, y); g.scale(s, s);
  const gr = g.createLinearGradient(-14, 0, 14, 0); gr.addColorStop(0, '#9c6f0c'); gr.addColorStop(0.35, '#fff3c4'); gr.addColorStop(0.6, '#f6c33b'); gr.addColorStop(1, '#9c6f0c');
  g.strokeStyle = gr; g.lineWidth = 3.5; g.beginPath(); g.arc(-13, -14, 6, Math.PI * 0.6, Math.PI * 1.6); g.stroke(); g.beginPath(); g.arc(13, -14, 6, -Math.PI * 0.6, Math.PI * 0.4); g.stroke();
  g.fillStyle = gr; g.beginPath(); g.moveTo(-13, -24); g.lineTo(13, -24); g.quadraticCurveTo(13, -2, 3, 2); g.lineTo(3, 8); g.lineTo(8, 12); g.lineTo(-8, 12); g.lineTo(-3, 8); g.lineTo(-3, 2); g.quadraticCurveTo(-13, -2, -13, -24); g.closePath(); g.fill();
  g.fillStyle = '#1a2a1e'; g.fillRect(-10, 12, 20, 6); g.fillStyle = '#f6c33b'; g.fillRect(-10, 14, 20, 1.5);
  g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(-8, -21, 3, 12); g.restore();
}

function render(){
  const g = ctx; g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  if(SP && (state === 'setpiece' || (state === 'paused' && pausedFrom === 'setpiece'))){ drawSetPiece(g); return; }
  if(state === 'trophy' || (state === 'paused' && pausedFrom === 'trophy')){ drawTrophy(g); return; }
  g.save();
  if(shakeT > 0) g.translate((Math.random() - 0.5) * shakeMag, (Math.random() - 0.5) * shakeMag);
  drawScene(g, scene, true);
  if(switchT > 1.3 && prevScene){ g.globalAlpha = Math.min(1, (switchT - 1.3) / 1.3); drawScene(g, prevScene, false); g.globalAlpha = 1; }
  for(const p of parts) if(p.type === 'flash'){ g.fillStyle = 'rgba(255,255,255,' + Math.min(1, p.life * 4) + ')'; g.beginPath(); g.arc(p.x, p.y, 2.5, 0, 6.283); g.fill(); }
  for(const p of pipes) drawPost(p);
  for(const b of items) drawBolt(b);
  for(const c of cards) drawCard(c);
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
  // Shadow Striker afterimage ghosts behind player
  for(const p of parts){
    if(p.type !== 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    g.save(); g.translate(p.x, p.y); g.rotate(p.ang || 0); g.globalAlpha = k * 0.45;
    g.fillStyle = p.tint || '#c8102e'; g.beginPath(); g.arc(0, 4, 22 * k, 0, 6.283); g.fill();
    g.globalAlpha = k * 0.52;
    drawCharacter(g, p.pose || 'idle', true, true);
    g.restore();
  }
  g.globalAlpha = 1;
  if(state === 'menu') drawMenuPlayer(g);
  else {
    const h = Math.max(0, GROUND - (P.y + FEET)), sw = Math.max(7, 21 - h * 0.032);
    const sa = Math.max(0.1, 0.38 - h * 0.00065);
    g.fillStyle = 'rgba(0,0,0,' + (sa * 0.55) + ')'; g.beginPath(); g.ellipse(P.x + 2, GROUND + 6.5, sw * 1.35, 5.2, 0, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(0,0,0,' + sa + ')'; g.beginPath(); g.ellipse(P.x + 2, GROUND + 6.5, sw, 3.4, 0, 0, 6.283); g.fill();
    drawPlayer();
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
    if(p.type === 'shock'){ const u = 1 - k; g.globalAlpha = k * 0.9; g.strokeStyle = p.col || '#38c6ff'; g.lineWidth = 3.5 * k + 1; g.beginPath(); g.arc(p.x, p.y, 8 + u * (p.s || 50), 0, 6.283); g.stroke(); continue; }
    if(p.type === 'smoke'){ g.globalAlpha = k * 0.7; g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, p.s * (1.5 - k * 0.6), 0, 6.283); g.fill(); continue; }
    if(p.type === 'star'){ g.globalAlpha = k; drawStar4(g, p.x, p.y, p.s * (0.5 + k * 0.6), p.col); continue; }
    if(p.type === 'ice'){ g.globalAlpha = k; g.save(); g.translate(p.x, p.y); g.rotate(k * 3); g.fillStyle = p.col; g.beginPath(); g.moveTo(0, -p.s); g.lineTo(p.s * 0.7, 0); g.lineTo(0, p.s); g.lineTo(-p.s * 0.7, 0); g.closePath(); g.fill(); g.restore(); continue; }
    if(p.type === 'bolt'){ g.globalAlpha = k; g.strokeStyle = p.col; g.lineWidth = 1.6; g.beginPath(); g.moveTo(p.x - p.s * 0.5, p.y - 3); g.lineTo(p.x, p.y + 2); g.lineTo(p.x + p.s * 0.5, p.y - 2); g.stroke(); continue; }
    if(p.type === 'holo'){ const u = 1 - k; g.globalAlpha = k * 0.85; g.strokeStyle = p.col; g.lineWidth = 1.6; g.beginPath(); g.ellipse(p.x, p.y, p.s * (0.6 + u), p.s * (0.28 + u * 0.4), 0.25, 0, 6.283); g.stroke(); continue; }
    if(p.type === 'feather'){ g.globalAlpha = k; g.save(); g.translate(p.x, p.y); g.rotate(-0.45); g.fillStyle = p.col; g.beginPath(); g.ellipse(0, 0, p.s * 0.7, p.s * 0.26, 0, 0, 6.283); g.fill(); g.restore(); continue; }
    if(p.type === 'petal'){ g.globalAlpha = k * 0.92; g.save(); g.translate(p.x, p.y); g.rotate(p.rot || 0); g.fillStyle = p.col; g.beginPath(); g.ellipse(0, 0, p.s * 0.72, p.s * 0.38, 0, 0, 6.283); g.fill(); g.restore(); continue; }
    if(p.type === 'slash'){
      const u = 1 - k;
      g.save(); g.globalAlpha = k * 0.95; g.translate(p.x, p.y);
      g.strokeStyle = p.col || '#ff4d6d'; g.lineWidth = 4.2 * k + 1.2;
      g.beginPath(); g.arc(0, 0, (p.s || 34) * (0.55 + u * 0.55), -1.15, 1.15); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.6 * k;
      g.beginPath(); g.arc(2, 0, (p.s || 34) * (0.55 + u * 0.55), -0.9, 0.9); g.stroke();
      g.restore(); continue;
    }
    if(p.type === 'dwave'){
      const u = 1 - k;
      g.save(); g.globalAlpha = k * 0.92; g.translate(p.x, p.y);
      g.strokeStyle = '#ff5400'; g.lineWidth = 7 * k + 2;
      g.beginPath(); g.arc(0, 0, (p.s || 56) * (0.5 + u * 0.9), -1.05, 1.05); g.stroke();
      g.strokeStyle = '#ffe247'; g.lineWidth = 3.2 * k + 1;
      g.beginPath(); g.arc(3, 0, (p.s || 56) * (0.5 + u * 0.9), -0.85, 0.85); g.stroke();
      g.restore(); continue;
    }
    g.globalAlpha = k; g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalAlpha = 1;
  drawWeatherFront(g);
  g.textAlign = 'center';
  for(const x of texts){ g.globalAlpha = Math.min(1, x.life / x.max * 1.6); g.font = x.size + 'px ' + FONT_D; g.lineWidth = 3; g.strokeStyle = 'rgba(6,19,12,.8)'; g.strokeText(x.text, x.x, x.y); g.fillStyle = x.col; g.fillText(x.text, x.x, x.y); }
  g.globalAlpha = 1;
  g.restore();

  if(dashTextT > 0){
    const k = 1 - dashTextT / 1.35, s = k < 0.2 ? 0.4 + k / 0.2 * 0.75 : 1.15 - Math.min(0.15, (k - 0.2) * 0.4);
    const label = dashBannerTxt || I18n.t('superDashPop');
    const fs = label.length > 12 ? 44 : 62;
    g.save(); g.translate(W / 2, 205); g.rotate(-0.08); g.scale(s, s); g.globalAlpha = Math.min(1, dashTextT * 2.5);
    g.font = fs + 'px ' + FONT_D; g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 11; g.strokeStyle = '#0b110d'; g.strokeText(label, 0, 0);
    g.fillStyle = '#c8102e'; g.fillText(label, 4, 4); g.fillStyle = '#f6c33b'; g.fillText(label, 0, 0); g.restore();
  }
  if(bigPopT > 0){ const k = 1 - bigPopT / 1.3, s = k < 0.15 ? 0.5 + k / 0.15 * 0.6 : 1.1; g.save(); g.translate(W / 2, 300); g.scale(s, s); g.globalAlpha = Math.min(1, bigPopT * 2); bigText(g, bigPop, 0, 0, 54, '#f6c33b', 10); g.restore(); }
  if(switchT > 0 && state === 'play' && ribbon){
    const k = 1 - switchT / 2.6, e = k < 0.15 ? k / 0.15 : (k > 0.85 ? (1 - k) / 0.15 : 1), x = (1 - e) * W * (k < 0.5 ? 1 : -1);
    g.save(); g.translate(x, 0); g.globalAlpha = 0.94;
    g.fillStyle = 'rgba(11,17,13,.85)'; g.beginPath(); g.moveTo(0, 312); g.lineTo(W, 294); g.lineTo(W, 366); g.lineTo(0, 384); g.closePath(); g.fill();
    g.fillStyle = scene.led; g.fillRect(0, 380, W, 3);
    smallText(g, ribbon.a, W / 2, 326, 12, '#9cff8a');
    kitChip(g, TOUR.me, W / 2 - 148, 340, 20, 24); kitChip(g, MATCH.opp, W / 2 + 128, 326, 20, 24);
    g.font = '30px ' + FONT_D; g.textAlign = 'center'; g.fillStyle = scene.led; g.fillText(ribbon.b, W / 2, 362);
    g.restore();
  }
  if(state === 'ready' && TOUR){
    g.save(); g.textAlign = 'center'; const pw2 = Math.min(W - 48, 352), px2 = W / 2 - pw2 / 2;
    const top = readyMode === 'revive'
      ? I18n.t('readyRevive', { used: run ? run.revives : 1, max: MAX_REVIVES })
      : readyMode === 'newtour' ? (season > 1 && tourIdx === 0 ? I18n.t('readySeasonNew', { season }) : I18n.t('readyNewTour'))
      : readyMode === 'first' ? I18n.t('readyFirst')
      : (party > 0 ? I18n.t('readyParty') : I18n.t('readyContinue'));
    g.fillStyle = 'rgba(11,17,13,.62)'; rr(g, px2, 318, pw2, 204, 16); g.fill();
    smallText(g, top, W / 2, 340, 12, '#f6c33b');
    bigText(g, TOUR.def.short.toUpperCase(), W / 2, 378, TOUR.def.short.length > 12 ? 34 : 42, '#fff7df', 8);
    smallText(g, I18n.t('matchLine', { m: TOUR.mi + 1, total: MPT, round: scene.round }).toUpperCase(), W / 2, 401, 12, '#fff7df');
    kitChip(g, TOUR.me, px2 + 46, 414, 30, 36); kitChip(g, MATCH.opp, px2 + pw2 - 76, 414, 30, 36);
    bigText(g, TOUR.me.code + '  vs  ' + MATCH.opp.code, W / 2, 446, 34, '#f6c33b', 7);
    smallText(g, TOUR.me.name + ' – ' + MATCH.opp.name, W / 2, 468, 12, '#fff7df');
    g.globalAlpha = 0.55 + Math.sin(t * 5) * 0.35; smallText(g, I18n.t('tapToKick'), W / 2, 505, 15, '#fff7df');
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
}

/* ---------- progressive onboarding: hints drawn on the canvas, shown only when relevant ---------- */
function drawTutorial(g){
  if(state !== 'ready' && state !== 'play') return;
  if(!tut.jumpDone && run){
    const label = I18n.t('tutJump');
    g.save(); g.globalAlpha = clamp(tut.fade, 0, 1);
    g.font = '700 15px ' + FONT_U; const tw = g.measureText(label).width + 40;
    const cx = clamp(P.x + 70, tw / 2 + 8, W - tw / 2 - 8), cy = H * 0.27 + Math.sin(t * 4) * 3;
    g.fillStyle = 'rgba(11,17,13,.78)'; rr(g, cx - tw / 2, cy - 19, tw, 38, 19); g.fill(); g.strokeStyle = '#f6c33b'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#fff7df'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, cx, cy + 1); g.textBaseline = 'alphabetic';
    const ay = cy + 28 + Math.abs(Math.sin(t * 5)) * 8;
    g.fillStyle = '#f6c33b'; g.beginPath(); g.moveTo(cx - 9, ay); g.lineTo(cx + 9, ay); g.lineTo(cx, ay + 12); g.closePath(); g.fill();
    g.restore();
  }
  if(tut.dashOn && !tut.dashDone && dashMeter >= DASH_MAX){
    const label = I18n.t('tutDash'), bx = 128, by = H - 98 - Math.abs(Math.sin(t * 6)) * 8;
    g.save(); g.font = '700 13px ' + FONT_U; const tw = g.measureText(label).width + 32;
    const cx = clamp(bx, tw / 2 + 10, W - tw / 2 - 10);
    g.fillStyle = 'rgba(11,17,13,.84)'; rr(g, cx - tw / 2, by - 48, tw, 30, 15); g.fill(); g.strokeStyle = '#f6c33b'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#fff7df'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, cx, by - 32); g.textBaseline = 'alphabetic';
    g.fillStyle = '#f6c33b'; g.beginPath(); g.moveTo(bx - 11, by - 14); g.lineTo(bx + 11, by - 14); g.lineTo(bx, by + 4); g.closePath(); g.fill();
    g.restore();
  }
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
  const sl = Math.min(1, k / 0.35); g.save(); g.translate(W / 2, 150); g.scale(0.6 + sl * 0.4, 0.6 + sl * 0.4); bigText(g, I18n.t('championsTitle'), 0, 0, 66, '#f6c33b', 12); g.restore();
  smallText(g, TOUR.def.name.toUpperCase(), W / 2, 184, 15, '#fff7df');
  smallText(g, I18n.t('trophyMeta', { team: TOUR.me.name, n: run.cups.length }) + (TR && TR.diaBonus ? ' · +' + TR.diaBonus + ' 💎' : ''), W / 2, 206, 12, '#9cff8a');
  if(k >= 2.8 && k < 4.4){ const kk = Math.min(1, (k - 2.8) / 0.25), lbl = I18n.t('celeb_' + trStyle); g.save(); g.translate(W / 2, 262); g.rotate(-0.08); g.scale(0.5 + kk * 0.5, 0.5 + kk * 0.5); bigText(g, lbl, 0, 0, lbl.length > 12 ? 42 : 56, '#c8102e', 10); g.restore(); }
  if(k >= 4.6){
    const nx = tourIdx + 1 < path.length ? path[tourIdx + 1] : null; g.globalAlpha = Math.min(1, (k - 4.6) / 0.4);
    smallText(g, nx ? I18n.t('trophyNext', { next: nx.name }) : I18n.t('trophyNextSeason', { season: season + 1 }), W / 2, 248, 13, '#fff7df'); g.globalAlpha = 1;
  }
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
    party = 5 + (SHOP.skin === 'inferno' ? 1 : 0);
    addText(W / 2, 262, I18n.t('spRewardBanner'), '#f6c33b', 18, 2.4);
  }
  else addText(W / 2, 262, I18n.t('spMissed'), '#fff7df', 18, 2);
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
      let reach = (1.5 - (v - 15) / 20 * 0.55 + (pen ? 0 : 0.12)) * (SHOP.ball === 'frost' ? 0.75 : 1);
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
    if(SHOP.ball === 'fire') S.pts += addScore(2);
    countGoal(S.kind === 'pen' ? 'pen' : 'fk'); sfx.goal(); Audio.goalCall(S.kind, t); flash = 0.6; flashCol = '#ffffff'; shake(0.3, 6);
    const gp = pj(b.x, b.y, b.z);
    spawnGoalConfetti(gp.x, gp.y);
  } else if(sh.res === 'save'){
    const dir = Math.sign(sh.tx - S.dive.x) || (Math.random() < 0.5 ? -1 : 1); S.bv = { x: dir * 5, y: 3, z: -6 }; S.msg = I18n.t('spSaveMsg'); sfx.save(); Audio.crowdOoh(); Audio.say('save', null, true);
  } else if(sh.res === 'wall'){
    S.bv = { x: (Math.random() - 0.5) * 5, y: 3, z: -8 }; S.msg = I18n.t('spWallMsg'); sfx.save(); Audio.crowdOoh(); Audio.say('wall', null, true);
  } else if(sh.res === 'post'){
    S.bv = { x: -Math.sign(sh.tx || 1) * 3, y: sh.ty > 2.3 ? -1 : 2, z: -7 }; S.msg = I18n.t(sh.ty > 2.3 ? 'spBarMsg' : 'spPostMsg'); sfx.post(); Audio.crowdOoh(); Audio.say('post', null, true);
  } else {
    S.bv = { x: vx, y: vy, z: vz }; S.msg = I18n.t(sh.res === 'over' ? 'spOverMsg' : 'spWideMsg'); Audio.crowdOoh(); Audio.say('miss', null, true);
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
    const kdDur = SHOP.ball === 'frost' ? 0.56 : 0.42;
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
    if(k > 1.85){ const kk = Math.min(1, (k - 1.85) / 0.25), lbl = I18n.t('celeb_' + stMode); g.save(); g.translate(W / 2, 170); g.rotate(-0.08); g.scale(0.5 + kk * 0.6, 0.5 + kk * 0.6); bigText(g, lbl, 0, 0, lbl.length > 12 ? 48 : 66, '#f6c33b', 12); g.restore(); }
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
  if(S.phase === 'result' || (S.phase === 'celebrate' && S.t < 1.9)){
    const k = Math.min(1, S.t / 0.2); g.save(); g.translate(W / 2, 175); g.scale(0.7 + k * 0.3, 0.7 + k * 0.3); bigText(g, S.msg, 0, 0, S.msg.length > 10 ? 44 : 66, S.msgCol, 9); g.restore();
    if(S.pts) bigText(g, '+' + S.pts, W / 2, 222, 34, '#9cff8a', 6);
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
  $('menuCoins').textContent = CAREER.coins || 0;
  if($('menuDiamonds')) $('menuDiamonds').textContent = CAREER.diamonds || 0;
  $('menuStats').innerHTML = I18n.t('menuBestHtml', { best, coins: CAREER.coins || 0, diamonds: CAREER.diamonds || 0 });
}

/* ---------- Subway Surfers Shop Modal (Live Showcase + 5 Colored Tabs) ---------- */
let modalOpen = false, shopTab = 'kits';
let previewSkin = SHOP.skin, previewBall = SHOP.ball, previewTrophy = SHOP.trophy;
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
    pushShopPart({ type: 'sq', x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 45, vy: -35 - Math.random() * 55, life: 0.42, max: 0.42, col: Math.random() < 0.5 ? '#ff6b1a' : '#ffe247', s: 4.5, g: -70 });
    if(Math.random() < 0.5) pushShopPart({ type: 'smoke', x, y: y - 4, vx: (Math.random() - 0.5) * 24, vy: -40, life: 0.5, max: 0.5, col: 'rgba(120,55,40,.42)', s: 6.5, g: -20 });
  } else if(id === 'volt'){
    pushShopPart({ type: 'bolt', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, life: 0.24, max: 0.24, col: Math.random() < 0.4 ? '#ffffff' : '#38c6ff', s: 12, g: 0 });
  } else if(id === 'frost'){
    pushShopPart({ type: 'ice', x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 35, vy: 20 + Math.random() * 35, life: 0.55, max: 0.55, col: Math.random() < 0.5 ? '#c7fcff' : '#38d9f5', s: 4.8, g: 40 });
    if(Math.random() < 0.45) pushShopPart({ type: 'smoke', x, y, vx: (Math.random() - 0.5) * 25, vy: 12, life: 0.45, max: 0.45, col: 'rgba(170,248,255,.32)', s: 7, g: 5 });
  } else if(id === 'gold'){
    pushShopPart({ type: 'star', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 12, vx: (Math.random() - 0.5) * 40, vy: -20 + Math.random() * 40, life: 0.48, max: 0.48, col: Math.random() < 0.4 ? '#fff8cc' : '#ffd426', s: 5.5, g: 15 });
  } else if(id === 'plasma'){
    pushShopPart({ type: 'holo', x, y, vx: (Math.random() - 0.5) * 22, vy: 12, life: 0.36, max: 0.36, col: Math.random() < 0.5 ? '#c74bff' : '#00f5ff', s: 10, g: 0 });
  } else if(id === 'galaxy'){
    pushShopPart({ type: 'star', x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 42, vy: (Math.random() - 0.5) * 42, life: 0.55, max: 0.55, col: pick(['#ffffff', '#c77dff', '#72efdd', '#ffd166']), s: 4.8, g: 0 });
    if(Math.random() < 0.5) pushShopPart({ type: 'smoke', x, y, vx: (Math.random() - 0.5) * 24, vy: (Math.random() - 0.5) * 24, life: 0.48, max: 0.48, col: 'rgba(140,70,235,.38)', s: 7.5, g: 0 });
  } else if(id === 'diamond'){
    pushShopPart({ type: 'ice', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 12, vx: (Math.random() - 0.5) * 38, vy: (Math.random() - 0.5) * 38, life: 0.5, max: 0.5, col: Math.random() < 0.5 ? '#d8ffff' : '#48f5e2', s: 5, g: 10 });
    if(Math.random() < 0.55) pushShopPart({ type: 'star', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 28, vy: -18, life: 0.42, max: 0.42, col: '#ffffff', s: 5, g: 0 });
  } else if(id === 'dragon'){
    pushShopPart({ type: 'sq', x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 50, vy: -35 - Math.random() * 45, life: 0.44, max: 0.44, col: pick(['#ff3b1f', '#ff9500', '#fff066']), s: 4.8, g: -55 });
    if(Math.random() < 0.5) pushShopPart({ type: 'holo', x, y, vx: (Math.random() - 0.5) * 20, vy: 8, life: 0.34, max: 0.34, col: '#ffd426', s: 10.5, g: 0 });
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
    } else if(previewSkin === 'shadow'){
      pushShopPart({ type: 'ghost', x: px - 14, y: py - 6, skin: previewSkin, life: 0.34, max: 0.34, tint: '#e3202b' });
    } else if(previewSkin === 'samurai'){
      pushShopPart({ type: 'slash', x: px + 16, y: py, life: 0.36, max: 0.36, col: '#ff4d6d', s: 54, g: 0 });
    } else if(previewSkin === 'galactic'){
      pushShopPart({ type: 'shock', x: px, y: pyBase + 46, life: 0.45, max: 0.45, col: '#48f5e2', s: 78, g: 0 });
    }
  }

  // Continuous premium Kit VFX on stage
  shopVfxT -= dt;
  if(shopVfxT <= 0){
    if(previewSkin === 'royal'){
      shopVfxT = 0.08;
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 56, y: py + (Math.random() - 0.5) * 76, vx: (Math.random() - 0.5) * 24, vy: -22 - Math.random() * 25, life: 0.55, max: 0.55, col: Math.random() < 0.45 ? '#fff8cc' : '#ffd426', s: 5.5, g: 0 });
    } else if(previewSkin === 'shadow'){
      shopVfxT = 0.09;
      pushShopPart({ type: 'ghost', x: px + Math.sin(shopT * 4) * 14, y: py + 4, skin: previewSkin, life: 0.26, max: 0.26, tint: '#c8102e' });
      pushShopPart({ type: 'sq', x: px + (Math.random() - 0.5) * 46, y: py + (Math.random() - 0.5) * 60, vx: (Math.random() - 0.5) * 35, vy: -25 - Math.random() * 25, life: 0.38, max: 0.38, col: Math.random() < 0.5 ? '#ff2a3c' : '#141418', s: 4.5, g: 0 });
    } else if(previewSkin === 'inferno'){
      shopVfxT = 0.055;
      pushShopPart({ type: 'feather', x: px + (Math.random() - 0.5) * 44, y: py + 36, vx: (Math.random() - 0.5) * 42, vy: -45 - Math.random() * 50, life: 0.5, max: 0.5, col: Math.random() < 0.5 ? '#ff5e14' : '#ffd426', s: 10, g: -35 });
    } else if(previewSkin === 'thunder'){
      shopVfxT = 0.07;
      pushShopPart({ type: 'bolt', x: px + (Math.random() - 0.5) * 56, y: py + (Math.random() - 0.5) * 74, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life: 0.22, max: 0.22, col: Math.random() < 0.35 ? '#ffd426' : '#5ce1ff', s: 14, g: 0 });
    } else if(previewSkin === 'samurai'){
      shopVfxT = 0.075;
      pushShopPart({ type: 'petal', x: px + (Math.random() - 0.5) * 58, y: py + (Math.random() - 0.5) * 70, vx: (Math.random() - 0.5) * 34, vy: 12 + Math.random() * 28, rot: Math.random() * 6.28, life: 0.65, max: 0.65, col: Math.random() < 0.5 ? '#ff8fab' : '#ffe5ec', s: 6.5, g: 12 });
    } else if(previewSkin === 'galactic'){
      shopVfxT = 0.065;
      pushShopPart({ type: 'star', x: px + (Math.random() - 0.5) * 64, y: py + (Math.random() - 0.5) * 80, vx: (Math.random() - 0.5) * 28, vy: -18 - Math.random() * 22, life: 0.58, max: 0.58, col: pick(['#48f5e2', '#ffd426', '#d878ff', '#ffffff']), s: 5.5, g: 0 });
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
    if(p.type === 'petal') p.rot = (p.rot || 0) + 4 * dt;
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

  // Render shadow ghosts behind character
  for(const p of shopParts){
    if(p.type !== 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    const gs = getShopSprites(p.skin).flap;
    g.save(); g.globalAlpha = k * 0.48;
    g.fillStyle = p.tint || '#c8102e'; g.beginPath(); g.arc(p.x, p.y, 44 * k, 0, 6.283); g.fill();
    g.imageSmoothingEnabled = false;
    g.drawImage(gs, p.x - 52, p.y - 60, 104, 126);
    g.restore();
  }

  // Live in-place Premium Skin Aura behind player
  if(previewSkin === 'royal'){
    const rg = g.createRadialGradient(px, py + 4, 12, px, py + 4, 68);
    rg.addColorStop(0, 'rgba(255,232,120,.65)'); rg.addColorStop(0.55, 'rgba(255,196,38,.25)'); rg.addColorStop(1, 'rgba(255,196,38,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 4, 68, 0, 6.283); g.fill();
  } else if(previewSkin === 'shadow'){
    const rg = g.createRadialGradient(px, py + 6, 10, px, py + 6, 62);
    rg.addColorStop(0, 'rgba(230,25,45,.55)'); rg.addColorStop(0.6, 'rgba(15,15,24,.35)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 6, 62, 0, 6.283); g.fill();
  } else if(previewSkin === 'inferno'){
    const rg = g.createRadialGradient(px, py + 32, 10, px, py + 24, 68);
    rg.addColorStop(0, 'rgba(255,215,90,.72)'); rg.addColorStop(0.55, 'rgba(255,95,20,.34)'); rg.addColorStop(1, 'rgba(255,60,0,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(px, py + 24, 68, 0, 6.283); g.fill();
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

  // Render live showcase particles
  for(const p of shopParts){
    if(p.type === 'ghost') continue;
    const k = Math.max(0, p.life / p.max);
    if(p.type === 'shock'){ const u = 1 - k; g.globalAlpha = k * 0.9; g.strokeStyle = p.col; g.lineWidth = 3.5 * k + 1; g.beginPath(); g.ellipse(p.x, p.y, 14 + u * p.s, (14 + u * p.s) * 0.28, 0, 0, 6.283); g.stroke(); continue; }
    if(p.type === 'smoke'){ g.globalAlpha = k * 0.65; g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, p.s * (1.5 - k * 0.5), 0, 6.283); g.fill(); continue; }
    if(p.type === 'star'){ g.globalAlpha = k; drawStar4(g, p.x, p.y, p.s * (0.5 + k * 0.6), p.col); continue; }
    if(p.type === 'ice'){ g.globalAlpha = k; g.save(); g.translate(p.x, p.y); g.rotate(k * 3); g.fillStyle = p.col; g.beginPath(); g.moveTo(0, -p.s); g.lineTo(p.s * 0.7, 0); g.lineTo(0, p.s); g.lineTo(-p.s * 0.7, 0); g.closePath(); g.fill(); g.restore(); continue; }
    if(p.type === 'bolt'){ g.globalAlpha = k; g.strokeStyle = p.col; g.lineWidth = 2; g.beginPath(); g.moveTo(p.x - p.s * 0.5, p.y - 4); g.lineTo(p.x, p.y + 3); g.lineTo(p.x + p.s * 0.5, p.y - 3); g.stroke(); continue; }
    if(p.type === 'holo'){ const u = 1 - k; g.globalAlpha = k * 0.85; g.strokeStyle = p.col; g.lineWidth = 2; g.beginPath(); g.ellipse(p.x, p.y, p.s * (0.6 + u), p.s * (0.28 + u * 0.4), 0.25, 0, 6.283); g.stroke(); continue; }
    if(p.type === 'feather'){ g.globalAlpha = k; g.save(); g.translate(p.x, p.y); g.rotate(-0.45); g.fillStyle = p.col; g.beginPath(); g.ellipse(0, 0, p.s * 0.7, p.s * 0.28, 0, 0, 6.283); g.fill(); g.restore(); continue; }
    if(p.type === 'petal'){ g.globalAlpha = k * 0.92; g.save(); g.translate(p.x, p.y); g.rotate(p.rot || 0); g.fillStyle = p.col; g.beginPath(); g.ellipse(0, 0, p.s * 0.75, p.s * 0.4, 0, 0, 6.283); g.fill(); g.restore(); continue; }
    if(p.type === 'slash'){
      const u = 1 - k;
      g.save(); g.globalAlpha = k * 0.95; g.translate(p.x, p.y);
      g.strokeStyle = p.col || '#ff4d6d'; g.lineWidth = 4.5 * k + 1.2;
      g.beginPath(); g.arc(0, 0, (p.s || 48) * (0.55 + u * 0.5), -1.1, 1.1); g.stroke();
      g.restore(); continue;
    }
    g.globalAlpha = k; g.fillStyle = p.col; g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
  }
  g.globalAlpha = 1;
}

function applyCosmeticChange(){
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
      const auraCol = id === 'galactic' ? 'rgba(72,245,226,.58)' : id === 'samurai' ? 'rgba(255,120,160,.55)' : id === 'royal' ? 'rgba(255,212,38,.5)' : id === 'shadow' ? 'rgba(230,32,48,.5)' : id === 'inferno' ? 'rgba(255,115,24,.55)' : 'rgba(64,210,255,.55)';
      const gl = g.createRadialGradient(48, 52, 8, 48, 52, 44);
      gl.addColorStop(0, auraCol); gl.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(48, 52, 44, 0, 6.283); g.fill();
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
    drawHandheldTrophy(g, id, c.width / 2, c.height * 0.72, 4.1, 0.85);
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
  if(item.rarity === 'goat') return { cls: 'r-goat', tag: `<span class="vfx-tag goat">${I18n.t('tagGoat')}</span>` };
  if(item.rarity === 'dia' || item.currency === 'dia') return { cls: 'r-dia', tag: `<span class="vfx-tag dia">${I18n.t('tagDia')}</span>` };
  if(item.rarity === 'leg' || item.price >= 650) return { cls: 'r-leg', tag: `<span class="vfx-tag epic">${I18n.t('tagEpic')}</span>` };
  if(item.rarity === 'fx' || item.vfx || item.price >= 350) return { cls: 'r-fx', tag: `<span class="vfx-tag fx">${I18n.t('tagFx')}</span>` };
  return { cls: 'r-std', tag: '' };
}

function refreshStageBar(){
  const skinName = I18n.t('skin_' + previewSkin + '_name');
  const ballName = I18n.t('ball_' + previewBall + '_name');
  const badge = $('stageBadge');
  const act = $('stageAction');
  const perkEl = $('stagePerk');

  if(shopTab === 'balls'){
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
  if($('btnQuickC2D')) $('btnQuickC2D').disabled = coins < DIAMOND_VALUE;
  document.querySelectorAll('#shopTabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === shopTab)));
  if(shopTab === 'trophies' && !previewTrophy) previewTrophy = SHOP.trophy || TROPHIES_CATALOG[0].id;
  refreshStageBar();
  if(shopTab === 'kits'){
    const skinCards = SKINS_CATALOG.map(s => {
      const owned = SHOP.skins.includes(s.id), eq = SHOP.skin === s.id, sel = previewSkin === s.id;
      const rInfo = itemRarityInfo(s);
      const st = getBuyState(s, owned, eq, false);
      return `<div class="shop-item ${rInfo.cls}${eq ? ' eq' : ''}${sel ? ' sel' : ''}" data-preview-skin="${s.id}">${rInfo.tag}<canvas width="96" height="96" data-skin="${s.id}"></canvas><b>${I18n.t('skin_' + s.id + '_name')}</b><small>${I18n.t('skin_' + s.id + '_desc')}</small><span class="perk-line">${I18n.t('skin_' + s.id + '_perk')}</span><button type="button" class="buy-btn ${st.cls}" data-buy-skin="${s.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button></div>`;
    }).join('');
    $('modalBody').innerHTML = `<div class="shop-grid">${skinCards}</div>`;
    drawShopPreviews();
  } else if(shopTab === 'balls'){
    const ballCards = BALLS_CATALOG.map(b => {
      const owned = SHOP.balls.includes(b.id), eq = SHOP.ball === b.id, sel = previewBall === b.id;
      const rInfo = itemRarityInfo(b);
      const st = getBuyState(b, owned, eq, false);
      return `<div class="shop-item ${rInfo.cls}${eq ? ' eq' : ''}${sel ? ' sel' : ''}" data-preview-ball="${b.id}">${rInfo.tag}<canvas width="96" height="96" data-ball="${b.id}"></canvas><b>${I18n.t('ball_' + b.id + '_name')}</b><small>${I18n.t('ball_' + b.id + '_desc')}</small><span class="perk-line">${I18n.t('ball_' + b.id + '_perk')}</span><button type="button" class="buy-btn ${st.cls}" data-buy-ball="${b.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button></div>`;
    }).join('');
    $('modalBody').innerHTML = `<div class="shop-grid">${ballCards}</div>`;
    drawShopPreviews();
  } else if(shopTab === 'trophies'){
    const trophyCards = TROPHIES_CATALOG.map(tr => {
      const owned = SHOP.trophies.includes(tr.id), eq = SHOP.trophy === tr.id, sel = previewTrophy === tr.id;
      const rInfo = itemRarityInfo(tr);
      const st = getBuyState(tr, owned, eq, true);
      return `<div class="shop-item ${rInfo.cls}${eq ? ' eq' : ''}${sel ? ' sel' : ''}" data-preview-trophy="${tr.id}">${rInfo.tag}<canvas width="96" height="96" data-trophy="${tr.id}"></canvas><b>${I18n.t('trophy_' + tr.id + '_name')}</b><small>${I18n.t('trophy_' + tr.id + '_desc')}</small><span class="perk-line">${I18n.t('trophy_' + tr.id + '_perk')}</span><button type="button" class="buy-btn ${st.cls}" data-buy-trophy="${tr.id}"${st.disabled ? ' aria-disabled="true"' : ''}>${st.txt}</button></div>`;
    }).join('');
    $('modalBody').innerHTML = `<div class="shop-grid">${trophyCards}</div>`;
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
    const canD1 = diamonds >= 1, canD5 = diamonds >= 5, canC1 = coins >= DIAMOND_VALUE;
    $('modalBody').innerHTML = `
      <div class="rate-banner">
        <span>${I18n.t('rateInfoDesc')}</span>
        <b>1 💎 = 100 🪙</b>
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
        <div class="upg-row">
          <div class="upg-ic ic-dia"><svg viewBox="0 0 24 24">${DIA_SVG_INLINE}</svg></div>
          <div class="upg-info">
            <b>${I18n.t('exchCoinToDiaTitle')}</b>
            <small>${I18n.t('exchCoinToDiaDesc')}</small>
          </div>
          <button type="button" class="buy-btn ${canC1 ? '' : 'cant'}" data-exch="c2d1"${!canC1 ? ' disabled' : ''}>🪙 100 → 💎 1</button>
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
  } else if(kind === 'c2d1' && (CAREER.coins || 0) >= DIAMOND_VALUE){
    CAREER.coins -= DIAMOND_VALUE; addDiamonds(1);
    if(sfx.diamond) sfx.diamond(); else sfx.gift();
    spawnShopBurst(162, 155, '#48f5e2', 22);
  } else return;
  refreshMenuStats(); hud();
  if(state === 'over') renderGameOverUI();
  if(modalOpen) renderModal();
}

$('modalBody').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if(btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true'){
    Audio.ac();
    const skinId = btn.dataset.buySkin, ballId = btn.dataset.buyBall, trophyId = btn.dataset.buyTrophy, upgId = btn.dataset.buyUpg;
    const exch = btn.dataset.exch, shopAdDia = btn.dataset.shopAdDia;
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
  if(card.dataset.previewSkin){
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
if($('btnQuickC2D')) $('btnQuickC2D').addEventListener('click', () => { Audio.ac(); performShopExchange('c2d1'); });

$('stageAction').addEventListener('click', () => {
  const btn = $('stageAction'); if(btn.disabled) return;
  Audio.ac();
  if(btn.dataset.stageKind === 'skin') buyOrEquipSkin(btn.dataset.stageId);
  else if(btn.dataset.stageKind === 'ball') buyOrEquipBall(btn.dataset.stageId);
  else if(btn.dataset.stageKind === 'trophy') buyOrEquipTrophy(btn.dataset.stageId);
});

document.querySelectorAll('#shopTabs [data-tab]').forEach(b => b.addEventListener('click', () => {
  Audio.ac(); sfx.tab();
  shopTab = b.dataset.tab;
  previewTrophy = shopTab === 'trophies' ? (SHOP.trophy || previewTrophy || TROPHIES_CATALOG[0].id) : SHOP.trophy;
  renderModal();
}));

function openModal(initialTab){
  Audio.ac(); sfx.click();
  if(typeof initialTab === 'string') shopTab = initialTab;
  previewSkin = SHOP.skin; previewBall = SHOP.ball;
  previewTrophy = shopTab === 'trophies' ? (SHOP.trophy || TROPHIES_CATALOG[0].id) : SHOP.trophy;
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
  const shoulderY = bTop + (14.4 / CH) * bH;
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
  updateSceneLabels(scene);
  updateSceneLabels(prevScene);
  hud();
  if(state === 'over') renderGameOverUI();
});

function retryWithAd(){
  if(inputLock > 0 || PortalSDK.isAdPlaying()) return;
  if($('btnRetry')) $('btnRetry').blur();
  PortalSDK.showMidrollAd(() => newGame());
}

function action(){ Audio.ac(); if(state === 'ready'){ begin(); return; } if(state === 'play') flap(); }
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
if($('btnReviveDia')) $('btnReviveDia').addEventListener('click', () => {
  $('btnReviveDia').blur();
  if(inputLock > 0 || !run || (run.revives || 0) >= MAX_REVIVES || PortalSDK.isAdPlaying()) return;
  const cost = getReviveCost();
  if((CAREER.diamonds || 0) < cost) return;
  Audio.ac();
  addDiamonds(-cost);
  performRevive();
});
$('btnRevive').addEventListener('click', () => {
  $('btnRevive').blur();
  if(inputLock > 0 || !run || (run.revives || 0) >= MAX_REVIVES || PortalSDK.isAdPlaying()) return;
  Audio.ac();
  PortalSDK.showRewardedAd(() => {
    performRevive();
  }, () => {});
});
$('btnDoubleCoins').addEventListener('click', () => {
  $('btnDoubleCoins').blur();
  if(!run || (run.coins || 0) <= 0 || run.coinsDoubled || PortalSDK.isAdPlaying()) return;
  Audio.ac();
  PortalSDK.showRewardedAd(() => {
    const bonus = run.coins;
    run.coinsDoubled = true;
    addCoins(bonus, null, null, 'run');
    sfx.gift();
    renderGameOverUI();
    refreshMenuStats();
  }, () => {});
});
if($('btnDoubleDiamonds')) $('btnDoubleDiamonds').addEventListener('click', () => {
  $('btnDoubleDiamonds').blur();
  if(!run || PortalSDK.isAdPlaying()) return;
  const unclaimed = Math.max(0, (run.diamonds || 0) - (run.diamondsDoubledAmt || 0));
  if(unclaimed <= 0) return;
  Audio.ac();
  PortalSDK.showRewardedAd(() => {
    addDiamonds(unclaimed, null, null, true);
    run.diamondsDoubledAmt = run.diamonds;
    if(sfx.diamond) sfx.diamond(); else sfx.gift();
    renderGameOverUI();
    refreshMenuStats();
    hud();
  }, () => {});
});
$('btnMenu').addEventListener('click', () => { $('btnMenu').blur(); toMenu(); });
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
  if(clubModalOpen){ if(k === 'Escape'){ e.preventDefault(); closeClubModal(); } return; }
  if(modalOpen){ if(k === 'Escape'){ e.preventDefault(); closeModal(); } return; }
  const tag = e.target && e.target.tagName;
  if(tag === 'INPUT' || tag === 'TEXTAREA') return;
  if(state === 'menu'){ if((k === 'Enter' || k === 'Space') && (document.activeElement === document.body || document.activeElement === $('btnStart'))){ e.preventDefault(); Audio.ac(); newGame(); } return; }
  if(state === 'over'){ if((jump || (k === 'Enter' && (document.activeElement === document.body || document.activeElement === $('btnRetry')))) && inputLock <= 0){ e.preventDefault(); retryWithAd(); } return; }
  if(state === 'paused'){ if(k === 'KeyP' || k === 'Escape' || jump){ e.preventDefault(); resume(); } return; }
  if(state === 'fouled'){ if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); } e.preventDefault(); return; }
  if(state === 'setpiece'){ if(k === 'KeyP' || k === 'Escape'){ e.preventDefault(); pause(); return; } if(spKey(e, true)) e.preventDefault(); return; }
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
  TOUR = null; scene = makeScene(TOURS[9], me, opp, 2);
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
  }catch(err){ console.error(err); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

})();
