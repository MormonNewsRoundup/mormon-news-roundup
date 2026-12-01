/** Web has no AdMob interstitial. The native file is the one that loads an ad. */

export function interstitialIsLoaded(): boolean {
  return false;
}

export async function preloadInterstitial(): Promise<void> {}

export async function showPreloadedInterstitial(): Promise<boolean> {
  return false;
}
