import { AdEventType, InterstitialAd } from 'react-native-google-mobile-ads';

import { adsSession, interstitialAdUnitId } from '@/lib/mobileAds';

/**
 * Native-only. Web resolves interstitialPresenter.web.ts instead.
 * The ad is loaded ahead of the story-close break and shown only if that load finished.
 */

let current: InterstitialAd | null = null;
let loaded = false;
let loading = false;
let showing = false;

export function interstitialIsLoaded(): boolean {
  return loaded && current?.loaded === true;
}

export async function preloadInterstitial(): Promise<void> {
  if (loaded || loading || showing) return;
  const unitId = interstitialAdUnitId();
  if (!unitId) return;
  let session;
  try {
    session = await adsSession();
  } catch {
    return;
  }
  loading = true;
  const ad = InterstitialAd.createForAdRequest(unitId, {
    requestNonPersonalizedAdsOnly: session.nonPersonalized,
  });
  current = ad;
  ad.addAdEventListener(AdEventType.LOADED, () => {
    if (current !== ad) return;
    loaded = true;
    loading = false;
  });
  ad.addAdEventListener(AdEventType.ERROR, () => {
    if (current !== ad) return;
    loaded = false;
    loading = false;
    current = null;
  });
  ad.addAdEventListener(AdEventType.CLOSED, () => {
    if (current === ad) {
      loaded = false;
      loading = false;
      showing = false;
      current = null;
    }
    void preloadInterstitial();
  });
  ad.load();
}

/** Resolves false when nothing is ready. Does not wait for a new load. */
export async function showPreloadedInterstitial(): Promise<boolean> {
  const ad = current;
  if (!ad || !ad.loaded || showing) return false;
  showing = true;
  try {
    await ad.show();
    return true;
  } catch {
    showing = false;
    loaded = false;
    loading = false;
    if (current === ad) current = null;
    return false;
  }
}
