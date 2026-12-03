/* Neutral Web Game Portal SDK Adapter
   Supports: Poki, CrazyGames, GameDistribution, GamePix, and safe Standalone/Localhost fallback. */
(function(){
'use strict';
window.SkyStriker = window.SkyStriker || {};

let platform = 'standalone';
let initialized = false;
let loadingDone = false;
let gameplayActive = false;
let adPlaying = false;
let lastMidrollAt = 0;
const MIDROLL_COOLDOWN_MS = 90000;

let hooks = {
  onAdStart: null,
  onAdEnd: null
};

function detectPlatform(){
  try{
    if(typeof window.PokiSDK !== 'undefined' && window.PokiSDK) return 'poki';
    if(typeof window.CrazyGames !== 'undefined' && window.CrazyGames && window.CrazyGames.SDK) return 'crazygames';
    if(typeof window.gdsdk !== 'undefined' && window.gdsdk) return 'gamedistribution';
    if(typeof window.GamePix !== 'undefined' && window.GamePix) return 'gamepix';
  }catch(e){}
  return 'standalone';
}

function setHooks(h){
  hooks = Object.assign(hooks, h || {});
}

function beginAd(){
  if(adPlaying) return;
  adPlaying = true;
  gameplayStop();
  try{ if(typeof hooks.onAdStart === 'function') hooks.onAdStart(); }catch(e){}
}

function endAd(){
  if(!adPlaying) return;
  adPlaying = false;
  try{ if(typeof hooks.onAdEnd === 'function') hooks.onAdEnd(); }catch(e){}
}

function init(){
  if(initialized) return Promise.resolve(platform);
  initialized = true;
  platform = detectPlatform();
  try{
    if(platform === 'poki' && typeof window.PokiSDK.init === 'function'){
      return Promise.resolve(window.PokiSDK.init()).catch(() => {}).then(() => platform);
    }
    if(platform === 'crazygames' && typeof window.CrazyGames.SDK.init === 'function'){
      return Promise.resolve(window.CrazyGames.SDK.init()).catch(() => {}).then(() => platform);
    }
  }catch(e){}
  return Promise.resolve(platform);
}

function loadingFinished(){
  if(loadingDone) return;
  loadingDone = true;
  try{
    if(platform === 'poki' && typeof window.PokiSDK.gameLoadingFinished === 'function'){
      window.PokiSDK.gameLoadingFinished();
    } else if(platform === 'crazygames' && window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.loadingStop === 'function'){
      window.CrazyGames.SDK.game.loadingStop();
    } else if(platform === 'gamepix' && typeof window.GamePix.loaded === 'function'){
      window.GamePix.loaded();
    }
  }catch(e){}
}

function gameplayStart(){
  if(gameplayActive || adPlaying) return;
  gameplayActive = true;
  try{
    if(platform === 'poki' && typeof window.PokiSDK.gameplayStart === 'function'){
      window.PokiSDK.gameplayStart();
    } else if(platform === 'crazygames' && window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.gameplayStart === 'function'){
      window.CrazyGames.SDK.game.gameplayStart();
    }
  }catch(e){}
}

function gameplayStop(){
  if(!gameplayActive) return;
  gameplayActive = false;
  try{
    if(platform === 'poki' && typeof window.PokiSDK.gameplayStop === 'function'){
      window.PokiSDK.gameplayStop();
    } else if(platform === 'crazygames' && window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.gameplayStop === 'function'){
      window.CrazyGames.SDK.game.gameplayStop();
    }
  }catch(e){}
}

function happyTime(){
  try{
    if(platform === 'crazygames' && window.CrazyGames.SDK.game && typeof window.CrazyGames.SDK.game.happytime === 'function'){
      window.CrazyGames.SDK.game.happytime();
    } else if(platform === 'gamepix' && typeof window.GamePix.happyMoment === 'function'){
      window.GamePix.happyMoment();
    }
  }catch(e){}
}

function showMidrollAd(onDone){
  const done = () => { endAd(); if(typeof onDone === 'function') onDone(); };
  if(adPlaying){ if(typeof onDone === 'function') onDone(); return; }
  const now = Date.now();
  if(now - lastMidrollAt < MIDROLL_COOLDOWN_MS){
    if(typeof onDone === 'function') onDone();
    return;
  }
  lastMidrollAt = now;
  beginAd();

  try{
    if(platform === 'poki' && typeof window.PokiSDK.commercialBreak === 'function'){
      Promise.resolve(window.PokiSDK.commercialBreak(() => {})).then(done, done);
      return;
    }
    if(platform === 'crazygames' && window.CrazyGames.SDK.ad && typeof window.CrazyGames.SDK.ad.requestAd === 'function'){
      window.CrazyGames.SDK.ad.requestAd('midgame', {
        adStarted: () => {},
        adFinished: done,
        adError: done
      });
      return;
    }
    if(platform === 'gamedistribution' && typeof window.gdsdk.showAd === 'function'){
      Promise.resolve(window.gdsdk.showAd()).then(done, done);
      return;
    }
    if(platform === 'gamepix' && typeof window.GamePix.interstitialAd === 'function'){
      Promise.resolve(window.GamePix.interstitialAd()).then(done, done);
      return;
    }
  }catch(e){
    done();
    return;
  }

  // Standalone / localhost safe mock
  setTimeout(done, 80);
}

function showRewardedAd(onReward, onSkip){
  let settled = false;
  const finish = granted => {
    if(settled) return;
    settled = true;
    endAd();
    if(granted){ if(typeof onReward === 'function') onReward(); }
    else { if(typeof onSkip === 'function') onSkip(); }
  };

  if(adPlaying){ finish(false); return; }
  beginAd();

  try{
    if(platform === 'poki' && typeof window.PokiSDK.rewardedBreak === 'function'){
      Promise.resolve(window.PokiSDK.rewardedBreak(() => {})).then(ok => finish(!!ok), () => finish(false));
      return;
    }
    if(platform === 'crazygames' && window.CrazyGames.SDK.ad && typeof window.CrazyGames.SDK.ad.requestAd === 'function'){
      window.CrazyGames.SDK.ad.requestAd('rewarded', {
        adStarted: () => {},
        adFinished: () => finish(true),
        adError: () => finish(false)
      });
      return;
    }
    if(platform === 'gamedistribution' && typeof window.gdsdk.showAd === 'function'){
      Promise.resolve(window.gdsdk.showAd('rewarded')).then(() => finish(true), () => finish(false));
      return;
    }
    if(platform === 'gamepix' && typeof window.GamePix.rewardAd === 'function'){
      Promise.resolve(window.GamePix.rewardAd()).then(res => finish(!res || res.success !== false), () => finish(false));
      return;
    }
  }catch(e){
    finish(false);
    return;
  }

  // Standalone / localhost safe mock (grants reward cleanly for testing)
  setTimeout(() => finish(true), 220);
}

function getPlatform(){ return platform; }
function isAdPlaying(){ return adPlaying; }

const api = {
  init,
  loadingFinished,
  gameplayStart,
  gameplayStop,
  happyTime,
  showMidrollAd,
  showRewardedAd,
  setHooks,
  getPlatform,
  isAdPlaying
};

window.SkyStriker.PortalSDK = api;
window.PortalSDK = api;
})();
