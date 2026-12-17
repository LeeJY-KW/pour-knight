// Google Play Games (Android app only): sign-in, achievements, leaderboards and cloud save.
// Native side: android/.../PlayGamesPlugin.java. Does nothing on the website, and nothing in the
// app until the project id is set in android/app/src/main/res/values/games-ids.xml.
const PGS = {
  // Play Console > Play Games Services > Achievements: paste each achievement id here.
  // Empty ids are skipped, so the game works while these are being set up.
  ACH: {
    w1: '', boss1: '', w10: '', clearN: '', clearH: '', clearX: '', evolve: '', balls500: '',
    hit1k: '', rich: '', collector: '', phoenix: '', flawless: '', k1000: '', k10000: '', night10: '',
  },
  // Leaderboards (one per difficulty): score = waves cleared in the best run, 20 = full clear.
  BOARD: { normal: '', hard: '', nightmare: '' },
  SAVE_NAME: 'pourknight_progress',
  SAVE_DELAY_MS: 8000,

  available: false, signedIn: false, name: '',
  ready: false,      // cloud save checked against this device; uploads allowed
  conflict: null,    // cloud progress waiting for the player's choice
  saveTimer: 0, saving: false,
};

// progress that follows the Google account; sound settings, 2x speed, the purchase flag and an
// unfinished run stay on the device
const CLOUD_KEYS = ['gems', 'up', 'best', 'runs', 'kills', 'bosses', 'ach', 'costume', 'owned', 'bestByDiff', 'clears', 'diff'];

function playGames() { return typeof isApp === 'function' && isApp() && window.Capacitor.Plugins ? window.Capacitor.Plugins.PlayGames : null; }
const escHTML = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function pgsOn() { return PGS.available && PGS.signedIn; }

function cloudPick(m) {
  const o = {};
  for (const k of CLOUD_KEYS) if (m[k] !== undefined) o[k] = m[k];
  return o;
}
function cloudHash(m) {
  const s = JSON.stringify(cloudPick(m));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36) + '.' + s.length;
}
function hasProgress(m) { return (m.runs || 0) > 0 || (m.gems || 0) > 0 || Object.keys(m.ach || {}).length > 0; }

async function initPlayGames() {
  const P = playGames();
  if (!P) return;
  try { PGS.available = !!(await P.isAvailable()).available; } catch (e) { PGS.available = false; }
  if (!PGS.available) return;
  try { applyPgsStatus(await P.status()); } catch (e) { /* not signed in */ }
  if (PGS.signedIn) await onPgsSignedIn(false);
  refreshPgsUI();
  // push pending progress when the app goes to the background
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushCloudSave(); });
}

function applyPgsStatus(st) {
  PGS.signedIn = !!(st && st.signedIn);
  PGS.name = (st && st.name) || '';
}

async function signInPlayGames() {
  const P = playGames();
  if (!P || !PGS.available) return;
  try { applyPgsStatus(await P.signIn()); } catch (e) { PGS.signedIn = false; }
  if (PGS.signedIn) {
    toast(`Google Play 게임에 로그인했어요${PGS.name ? ': ' + PGS.name : ''}`, '#73eff7');
    await onPgsSignedIn(true);
  } else {
    toast('로그인하지 못했어요. 잠시 후 다시 시도해 주세요.', '#ef7d57');
  }
  refreshPgsUI();
}

async function onPgsSignedIn() {
  // achievements and records earned before signing in (or offline) catch up here
  for (const id of Object.keys(META.ach || {})) pgsUnlock(id);
  for (const d of Object.keys(PGS.BOARD)) pgsScore(d, bestClearedWaves(d));
  await cloudSyncOnLogin();
}

function bestClearedWaves(d) {
  if ((META.clears || {})[d]) return RUN_WAVES;
  return Math.max(0, ((META.bestByDiff || {})[d] || 0) - 1);
}

function pgsUnlock(id) {
  const P = playGames(), pid = PGS.ACH[id];
  if (!P || !pgsOn() || !pid) return;
  P.unlockAchievement({ id: pid }).catch(() => {});
}

function pgsScore(diff, wavesCleared) {
  const P = playGames(), pid = PGS.BOARD[diff];
  if (!P || !pgsOn() || !pid || !(wavesCleared > 0)) return;
  P.submitScore({ id: pid, score: wavesCleared }).catch(() => {});
}

// called from endRun
function pgsRunEnded() {
  if (!S) return;
  pgsScore(S.diff || 'normal', S.victory ? RUN_WAVES : Math.max(0, S.wave - 1));
}

async function pgsShow(what) {
  const P = playGames();
  if (!P || !pgsOn()) return;
  try { await (what === 'board' ? P.showLeaderboards() : P.showAchievements()); }
  catch (e) { toast('Google Play 게임 화면을 열지 못했어요.', '#ef7d57'); }
}

// ---- cloud save: 3-way check against the copy this device last synced (META.cloudBase)
async function cloudSyncOnLogin() {
  const P = playGames();
  if (!P) return;
  let cloud = null;
  try {
    const r = await P.loadSave({ name: PGS.SAVE_NAME });
    if (r && r.data) cloud = JSON.parse(r.data);
  } catch (e) { return; } // offline: try again next launch, keep playing on local data
  PGS.ready = true;
  const local = cloudHash(META);
  if (!cloud || !hasProgress(cloud)) { flushCloudSave(true); return; }
  const remote = cloudHash(cloud);
  if (remote === local) { META.cloudBase = local; saveMeta(); return; }
  if (remote === META.cloudBase) { flushCloudSave(true); return; }              // only this device moved on
  if (local === META.cloudBase || !hasProgress(META)) { adoptCloud(cloud, true); return; } // only the cloud moved on
  // both changed (played on two devices): let the player pick
  PGS.conflict = cloud;
  if (!S) showCloudChoice();
}

function adoptCloud(cloud, announce) {
  Object.assign(META, cloudPick(cloud));
  if (!META.owned) META.owned = { teal: 1 };
  if (!META.bestByDiff) META.bestByDiff = {};
  if (!META.clears) META.clears = {};
  if (!META.ach) META.ach = {};
  if (!META.up) META.up = {};
  if (!DIFFS[META.diff] || !diffUnlocked(META.diff)) META.diff = 'normal';
  if (!COSTUMES.some(c => c.id === META.costume) || !META.owned[META.costume]) META.costume = 'teal';
  META.cloudBase = cloudHash(META);
  PGS.conflict = null;
  saveMeta();
  if (announce) toast('클라우드에 저장된 진행 상황을 불러왔어요.', '#73eff7');
  if (!S) showTitle();
}

function scheduleCloudSave() {
  if (!PGS.ready || !pgsOn() || PGS.conflict) return;
  if (META.cloudBase === cloudHash(META)) return;
  clearTimeout(PGS.saveTimer);
  PGS.saveTimer = setTimeout(() => flushCloudSave(), PGS.SAVE_DELAY_MS);
}

async function flushCloudSave(force) {
  const P = playGames();
  clearTimeout(PGS.saveTimer);
  if (!P || !PGS.ready || !pgsOn() || PGS.conflict || PGS.saving) return;
  const hash = cloudHash(META);
  if (!force && META.cloudBase === hash) return;
  PGS.saving = true;
  try {
    await P.writeSave({
      name: PGS.SAVE_NAME,
      data: JSON.stringify(cloudPick(META)),
      description: `최고 WAVE ${META.best || 0} · 보석 ${META.gems}`,
    });
    META.cloudBase = hash;
    saveMeta();
  } catch (e) { /* offline: retried on the next save or launch */ }
  PGS.saving = false;
  if (META.cloudBase !== cloudHash(META)) scheduleCloudSave(); // progress made while uploading
}

// ---- UI
function progressSummary(m) {
  const cleared = Object.keys(m.clears || {}).filter(k => m.clears[k]).map(k => DIFFS[k] ? DIFFS[k].name : k);
  return `<div>최고 WAVE <b>${m.best || 0}</b> · 플레이 ${m.runs || 0}회</div>
    <div>${gemI()} ${m.gems || 0} · 업적 ${Object.keys(m.ach || {}).length}/${ACHS.length}</div>
    <div>클리어: ${cleared.length ? cleared.join(', ') : '없음'}</div>`;
}

function showCloudChoice() {
  const cloud = PGS.conflict;
  if (!cloud) return;
  showOverlay(`
    <div class="panel" data-cloud-choice>
      <h2>저장 데이터 선택</h2>
      <p>다른 기기에서 플레이한 기록이 클라우드에 있어요. 어느 쪽으로 이어서 할까요?</p>
      <div class="howto cloud-pick"><div><b>클라우드</b></div>${progressSummary(cloud)}</div>
      <div class="howto cloud-pick"><div><b>이 기기</b></div>${progressSummary(META)}</div>
      <button class="btn blue" data-act="cloudUseCloud">클라우드 불러오기</button>
      <button class="btn" data-act="cloudKeepLocal">이 기기 유지</button>
      <p class="stats">고르지 않은 쪽 기록은 사라져요</p>
    </div>`);
}

function keepLocalOverCloud() {
  PGS.conflict = null;
  flushCloudSave(true);
  toast('이 기기의 진행 상황을 클라우드에 저장했어요.', '#73eff7');
  showTitle();
}

// a choice that came up mid-run is shown on the way back to the title
function maybeShowCloudChoice() { if (PGS.conflict && !S) showCloudChoice(); }

function playGamesHTML() {
  if (!playGames() || !PGS.available) return '';
  if (!PGS.signedIn) {
    return `<div class="pgs-box"><p class="stats">로그인하면 업적과 순위표를 쓰고, 진행 상황이 클라우드에 저장돼요.</p>
      <button class="btn blue" data-act="pgsSignIn">Google Play 게임 로그인</button></div>`;
  }
  return `<div class="pgs-box"><p class="stats">Google Play 게임${PGS.name ? ': <b>' + escHTML(PGS.name) + '</b>' : ''} · 클라우드 저장 중</p>
    <button class="btn small" data-act="pgsAch">Play 업적</button>
    <button class="btn small" data-act="pgsBoard">순위표</button></div>`;
}

function refreshPgsUI() {
  if (typeof overlay === 'undefined' || overlay.classList.contains('hidden')) return;
  if (overlay.querySelector('[data-records-screen]')) showRecords(false);
}
