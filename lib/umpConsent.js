/**
 * Google UMP (User Messaging Platform) consent – JS bridge.
 * Uses native UmpConsent plugin on Android; for iOS, returns true and relies on
 * AppLovin MAX SDK's built-in consent handling via AdMob mediation.
 * See: https://developers.google.com/admob/android/privacy
 *
 * If the consent form never appears: this is NOT an app error – it is AdMob/Google (mob) side.
 * Configure an AdMob message for your app ID in Privacy & messaging.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

let UmpConsent = null;

// Only register UmpConsent on Android where it's available
const isAndroid = Capacitor.getPlatform() === 'android';
if (isAndroid) {
  try {
    UmpConsent = registerPlugin('UmpConsent');
  } catch (e) {
    console.warn('[AdMob/UMP] UmpConsent plugin not available:', e);
  }
}

const MOB_SIDE_DEBUG_MSG = '[AdMob/UMP] If consent form did not appear: NOT an app bug – AdMob console → Privacy & messaging → add message for your app ID.';

/**
 * Returns whether the app can request ads (user consent obtained or not required).
 * - Android: Uses native UmpConsent plugin
 * - iOS: Returns true, relies on AppLovin MAX SDK's built-in consent handling
 * @returns {Promise<boolean>}
 */
export const canRequestAds = async () => {
  const platform = Capacitor.getPlatform();

  // iOS: AppLovin MAX SDK handles consent internally via AdMob mediation
  if (platform === 'ios') {
    return true;
  }

  // Web: No UMP needed
  if (!Capacitor.isNativePlatform()) {
    return true;
  }

  // Android: Use native UmpConsent plugin
  try {
    const result = await UmpConsent?.canRequestAds();
    return result?.value === true;
  } catch (e) {
    console.warn('[AdMob/UMP] canRequestAds failed (may be mob side config):', e);
    // On Android error, return true to allow ads (better UX than blocking)
    return true;
  }
};

/**
 * Shows the Google privacy options form (e.g. for "Privacy settings" / "Manage ad choices" in app settings).
 * Required when the privacy message is configured to need an in-app entry point.
 */
export const showPrivacyOptionsForm = async () => {
  const platform = Capacitor.getPlatform();

  // iOS: AppLovin MAX handles this internally
  if (platform === 'ios') {
    return;
  }

  // Web: No-op
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  // Android: Show native form
  try {
    await UmpConsent?.showPrivacyOptionsForm();
  } catch (e) {
    console.warn('[AdMob/UMP] showPrivacyOptionsForm failed:', e);
  }
};
