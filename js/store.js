// Premium pack (Android app only): unlocks 2x speed and removes all ads. One-time purchase
// through Google Play Billing (@capgo/native-purchases). On the website 2x speed stays free.
const PREMIUM = {
  ID: 'speed_pack',  // must match the one-time product id created in Play Console (price 1,200 KRW)
  price: '₩1,200',   // replaced by the store's localized price once loaded
  billing: false,
};

function purchases() { return isApp() && window.Capacitor.Plugins ? window.Capacitor.Plugins.NativePurchases : null; }
function premiumOwned() { return !!(META && META.premium); }
function speedUnlocked() { return !isApp() || premiumOwned(); }

// Google reports a finished purchase as purchaseState "1" (pending is "2")
const isOwnedPurchase = p => p && p.productIdentifier === PREMIUM.ID &&
  (p.purchaseState === undefined || String(p.purchaseState) === '1');

async function initStore() {
  const P = purchases();
  if (!P) return;
  try {
    const r = await P.isBillingSupported();
    PREMIUM.billing = !!(r && r.isBillingSupported);
  } catch (e) { PREMIUM.billing = false; }
  if (!PREMIUM.billing) return;
  // a purchase that was pending (e.g. paid later at a store) unlocks as soon as it completes
  P.addListener('transactionUpdated', t => { if (isOwnedPurchase(t)) setPremium(true, true); });
  try {
    const { products } = await P.getProducts({ productIdentifiers: [PREMIUM.ID], productType: 'inapp' });
    if (products && products[0] && products[0].priceString) PREMIUM.price = products[0].priceString;
  } catch (e) { /* keep the default price label */ }
  await syncPremium(false);
  refreshPremiumUI();
}

// ask Google Play what this account owns; returns true/false, or null if the store couldn't answer
async function syncPremium(announce) {
  const P = purchases();
  if (!P) return null;
  try {
    const { purchases: list } = await P.getPurchases({ productType: 'inapp' });
    const owned = (list || []).some(isOwnedPurchase);
    setPremium(owned, announce);
    return owned;
  } catch (e) {
    return null; // offline etc.: keep whatever we knew
  }
}

function setPremium(owned, announce) {
  const was = premiumOwned();
  META.premium = owned;
  if (!owned && META.speed === 2) META.speed = 1;
  saveMeta();
  if (owned) {
    removeAdsForPremium();
    if (announce && !was) {
      toast('구매해 주셔서 감사합니다! 2배속이 열리고 광고가 사라졌어요.', '#ffcd75');
      SFX.play('achieve');
    }
  }
  refreshPremiumUI();
}

async function buyPremium() {
  const P = purchases();
  if (!P || !PREMIUM.billing) { toast('지금은 결제를 사용할 수 없어요.', '#ef7d57'); return; }
  try {
    const t = await P.purchaseProduct({ productIdentifier: PREMIUM.ID, productType: 'inapp', quantity: 1 });
    if (t && String(t.purchaseState) === '2') {
      toast('결제가 처리 중이에요. 완료되면 자동으로 열려요.', '#73eff7');
      return;
    }
    setPremium(true, true);
  } catch (e) {
    const code = String((e && (e.code || e.message)) || '');
    if (code.includes('ITEM_ALREADY_OWNED')) setPremium(true, true);
    else if (!code.includes('USER_CANCELED') && !code.toLowerCase().includes('cancel')) toast('결제를 완료하지 못했어요. 잠시 후 다시 시도해 주세요.', '#ef7d57');
  }
}

async function restorePremium() {
  const P = purchases();
  if (!P) return;
  try { await P.restorePurchases(); } catch (e) { /* fall through to the query */ }
  const owned = await syncPremium(true);
  if (owned === false) toast('복원할 구매 내역이 없어요.', '#94b0c2');
  else if (owned === null) toast('구매 내역을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', '#ef7d57');
}

// re-render whichever menu is open so buttons and prices stay current
function refreshPremiumUI() {
  if (typeof overlay === 'undefined' || overlay.classList.contains('hidden')) return;
  if (overlay.querySelector('[data-premium-screen]')) showPremium(premiumFrom, false);
  else if (!S && overlay.querySelector('.logo')) showTitle();
}
