// Boot, resize, input, main loop.
canvas = document.getElementById('game');
ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

// status bar / navigation bar / notch areas the page draws under (edge-to-edge app, iPhone)
function safeInsets() {
  let p = document.getElementById('safe-probe');
  if (!p) {
    p = document.createElement('div');
    p.id = 'safe-probe';
    p.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
    document.body.appendChild(p);
  }
  const cs = getComputedStyle(p);
  return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
}

function resize() {
  const wrap = document.getElementById('wrap');
  // keep clear of the system bars, and in the app build of the banner ad at the bottom
  const inset = safeInsets();
  const availH = window.innerHeight - inset.top - inset.bottom - (window.AD_HEIGHT || 0);
  let s = Math.min(window.innerWidth / W, availH / H);
  if (s >= 2) s = Math.floor(s * 4) / 4; // keep pixels fairly even on big screens
  const ww = Math.floor(W * s), hh = Math.floor(H * s);
  wrap.style.width = ww + 'px';
  wrap.style.height = hh + 'px';
  wrap.style.top = (inset.top + availH / 2) + 'px';
  // UI unit stays relative to a 216-wide layout so menus keep their size
  document.documentElement.style.setProperty('--u', (ww / 216) + 'px');
}

// ---- input
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
const inRect = (p, r) => p.x >= r.x - 2 && p.x <= r.x + r.w + 2 && p.y >= r.y - 2 && p.y <= r.y + r.h + 2;

canvas.addEventListener('pointerdown', e => {
  SFX.init();
  const p = toGame(e);
  if (S && (S.state === 'play' || S.state === 'cleared') && !S.paused) {
    if (inRect(p, BTN_PAUSE)) { if (S.state === 'play') { SFX.play('click'); pauseGame(); } return; }
    if (inRect(p, BTN_SPEED)) {
      SFX.play('click');
      if (!speedUnlocked()) { if (S.state === 'play') { pauseGame(); showPremium('pause'); } return; } // app: 2x is part of the premium pack
      META.speed = META.speed === 1 ? 2 : 1; saveMeta();
      return;
    }
  }
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  input.down = true;
  world.cupTX = p.x;
  e.preventDefault();
});
canvas.addEventListener('pointermove', e => {
  if (input.down || e.pointerType === 'mouse') world.cupTX = toGame(e).x;
});
const release = () => { input.down = false; };
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { input.down = false; input.keyPour = false; pauseGame(); }
});

window.addEventListener('keydown', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.keyL = true;
  else if (e.code === 'ArrowRight' || e.code === 'KeyD') input.keyR = true;
  else if (e.code === 'Space') { input.keyPour = true; SFX.init(); e.preventDefault(); }
  else if (e.code === 'KeyM') { SFX.init(); MUSIC.setEnabled(!MUSIC.enabled); META.music = MUSIC.enabled; saveMeta(); }
  else if (e.code === 'KeyN') { SFX.setMuted(!SFX.muted); META.muted = SFX.muted; saveMeta(); }
  else if (e.code === 'KeyP' || e.code === 'Escape') pauseGame();
});
window.addEventListener('keyup', e => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.keyL = false;
  else if (e.code === 'ArrowRight' || e.code === 'KeyD') input.keyR = false;
  else if (e.code === 'Space') input.keyPour = false;
});

// ---- loop
let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;
  const fast = S && !S.paused && (S.state === 'play' || S.state === 'cleared') && speedUnlocked() ? META.speed : 1;
  for (let i = 0; i < fast; i++) update(dt);
  render();
  MUSIC.set(desiredTrack());
  MUSIC.duck(!!(S && S.paused));
  requestAnimationFrame(frame);
}

loadMeta();
SFX.muted = !!META.muted;
MUSIC.enabled = META.music !== false;
// browsers only allow audio after a user gesture: unlock on the first tap/click anywhere
window.addEventListener('pointerdown', () => SFX.init(), { once: false, capture: true });
buildSprites();
world.layoutIdx = 0;
resetWorld(1);
resize();
window.addEventListener('resize', resize);
showTitle();
requestAnimationFrame(frame);
// Android app only: ads, the premium pack and Google Play Games (no-ops on the website)
initAds();
initStore();
initPlayGames();
