// Ads for the Android app build only (Capacitor + @capacitor-community/admob).
// On the website there is no Capacitor bridge, so nothing here runs and the game stays ad-free.
// Bottom banner while playing for free; an interstitial at some run ends; buying the premium
// pack (store.js) removes both and leaves a logo strip where the banner was.
const ADS = {
  // Google's official TEST ids, safe while developing.
  // Before release: put your own AdMob unit ids here and set TESTING to false.
  BANNER_ID: 'ca-app-pub-3940256099942544/6300978111',
  INTERSTITIAL_ID: 'ca-app-pub-3940256099942544/1033173712',
  TESTING: true,
  RESERVE: 56, // bottom strip height until the banner reports its real height

  // interstitial pacing: at most every 2nd finished run, at least 3 minutes apart,
  // never in a player's first 3 runs ever, and not within 3 minutes of opening the app
  EVERY_N_RUNS: 2,
  MIN_GAP_SEC: 180,
  SKIP_FIRST_RUNS: 3,
};

function isApp() {
  const cap = window.Capacitor;
  return !!(cap && cap.isNativePlatform && cap.isNativePlatform());
}
function adMob() { return isApp() && window.Capacitor.Plugins ? window.Capacitor.Plugins.AdMob : null; }

const adState = { started: false, interstitialReady: false, runsSinceAd: 0, lastAdAt: Date.now() };

// strip at the bottom of the app: the banner covers it, and after the premium purchase it shows the logo
function updateAdBar() {
  if (!isApp()) return;
  let bar = document.getElementById('adbar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'adbar';
    const logo = textImage('POUR KNIGHT', '#ffcd75', 1);
    const img = document.createElement('img');
    img.className = 'pix';
    img.alt = 'Pour Knight';
    img.src = logo.toDataURL();
    bar.appendChild(img);
    document.body.appendChild(bar);
  }
  bar.style.height = (window.AD_HEIGHT || ADS.RESERVE) + 'px';
}

async function initAds() {
  if (!isApp() || adState.started) return;
  adState.started = true;
  window.AD_HEIGHT = ADS.RESERVE; // keep the game above the bottom strip from the start
  updateAdBar();
  resize();
  const A = adMob();
  if (!A) return;
  try {
    await A.initialize({ initializeForTesting: ADS.TESTING });
    // consent form for regions that require it (EEA/UK); skipped elsewhere
    try {
      const info = await A.requestConsentInfo();
      if (info && info.isConsentFormAvailable && info.status === 'REQUIRED') await A.showConsentForm();
    } catch (e) { /* not needed outside regulated regions */ }
    A.addListener('bannerAdSizeChanged', size => {
      if (premiumOwned()) return; // keep the logo strip at its size once ads are gone
      window.AD_HEIGHT = size && size.height ? size.height : ADS.RESERVE;
      updateAdBar();
      resize();
    });
    A.addListener('interstitialAdDismissed', () => { muteForAd(false); prepareInterstitial(); });
    A.addListener('interstitialAdFailedToShow', () => { muteForAd(false); prepareInterstitial(); });
    if (!premiumOwned()) {
      await A.showBanner({ adId: ADS.BANNER_ID, adSize: 'ADAPTIVE_BANNER', position: 'BOTTOM_CENTER', margin: 0, isTesting: ADS.TESTING });
      prepareInterstitial();
    }
  } catch (e) {
    console.warn('Ads not shown:', e);
  }
}

async function prepareInterstitial() {
  const A = adMob();
  if (!A || premiumOwned()) return;
  try {
    await A.prepareInterstitial({ adId: ADS.INTERSTITIAL_ID, isTesting: ADS.TESTING });
    adState.interstitialReady = true;
  } catch (e) {
    adState.interstitialReady = false;
  }
}

// game audio keeps running behind a full-screen ad, so silence it while the ad is up
function muteForAd(on) {
  if (!SFX.ac) return;
  const t = SFX.ac.currentTime;
  if (SFX.musicGain) SFX.musicGain.gain.setTargetAtTime(on ? 0 : (MUSIC.enabled ? MUSIC.volume : 0), t, 0.05);
  if (SFX.sfxGain) SFX.sfxGain.gain.setTargetAtTime(on || SFX.muted ? 0 : 1, t, 0.05);
}

// called when a run ends (game over or victory), after the result screen is up
function onRunEnded() {
  if (!isApp() || premiumOwned()) return;
  adState.runsSinceAd++;
  const gapSec = (Date.now() - adState.lastAdAt) / 1000;
  if (adState.runsSinceAd < ADS.EVERY_N_RUNS) return;
  if (gapSec < ADS.MIN_GAP_SEC) return;
  if ((META.runs || 0) <= ADS.SKIP_FIRST_RUNS) return;
  if (!adState.interstitialReady) { prepareInterstitial(); return; }
  adState.runsSinceAd = 0;
  adState.lastAdAt = Date.now();
  adState.interstitialReady = false;
  // let the player see the result for a moment first
  setTimeout(async () => {
    try {
      muteForAd(true);
      await adMob().showInterstitial();
    } catch (e) {
      muteForAd(false);
      prepareInterstitial();
    }
  }, 900);
}

// premium bought: take the banner away for good and keep the logo strip in its place
async function removeAdsForPremium() {
  const A = adMob();
  adState.interstitialReady = false;
  if (A) { try { await A.removeBanner(); } catch (e) { /* already gone */ } }
  updateAdBar();
  resize();
}
