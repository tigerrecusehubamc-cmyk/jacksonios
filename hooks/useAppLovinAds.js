"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { appLovinPlugin, APPLOVIN_CONFIG } from "@/lib/applovinPlugin";
import { canRequestAds, showPrivacyOptionsForm } from "@/lib/umpConsent";
import { Capacitor } from "@capacitor/core";
import {
  getAppLovinHealth,
  getAppLovinConfig,
  trackAppLovinAdLoad,
  trackAppLovinAdDisplay,
  trackAppLovinAdComplete,
  trackAppLovinAdFailure,
  getAppLovinAdStats,
} from "@/lib/api";

const describeAdFailure = (failure) => {
  const code = failure?.errorCode ?? failure?.code;
  const rawMessage = failure?.error || failure?.message;
  const knownMessages = {
    "204": "No rewarded ad is available for this device right now",
    "-1": "The rewarded-ad request failed before reaching an ad network",
  };
  const message = rawMessage && rawMessage !== "Failed to load ad"
    ? rawMessage
    : knownMessages[String(code)] || "Failed to load rewarded ad";

  return code !== undefined && code !== null && String(code) !== ""
    ? `${message} (MAX ${code})`
    : message;
};

/**
 * Custom hook for AppLovin MAX rewarded ads integration
 * Handles SDK initialization, ad loading, displaying, and tracking
 *
 * @returns {Object} Ad state and control functions
 */
export const useAppLovinAds = ({ enabled = true } = {}) => {
  const { token, user } = useAuth();


  // State
  const [isInitialized, setIsInitialized] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAdReady, setIsAdReady] = useState(false);
  const [isShowingAd, setIsShowingAd] = useState(false);
  const [error, setError] = useState(null);
  const [sdkConfig, setSdkConfig] = useState(null);
  const [adStats, setAdStats] = useState(null);
  const [lastReward, setLastReward] = useState(null);

  // Refs for tracking
  const currentAdRecordIdRef = useRef(null);
  const initializationAttemptedRef = useRef(false);
  const preloadInFlightRef = useRef(false);
  const listenerCleanupRef = useRef(null);
  const surfaceAdErrorsRef = useRef(false);

  // Get platform-specific ad unit ID
  const getPlatformAdUnitId = useCallback(() => {
    const platform = Capacitor.getPlatform();
    if (platform === 'ios') {
      return APPLOVIN_CONFIG.AD_UNIT_ID.IOS_REWARDED;
    }
    return APPLOVIN_CONFIG.AD_UNIT_ID.ANDROID_REWARDED;
  }, []);

  const normalizeRevenue = useCallback((rev) => {
    // Backend expects: { amount: number, currency: string }
    if (rev && typeof rev === "object") {
      const amount =
        typeof rev.amount === "number"
          ? rev.amount
          : typeof rev.value === "number"
            ? rev.value
            : undefined;
      if (typeof amount === "number") {
        return { amount, currency: rev.currency || "USD" };
      }
    }
    if (typeof rev === "number") return { amount: rev, currency: "USD" };
    return { amount: 0, currency: "USD" };
  }, []);

  /**
   * Set up event listeners for ad events
   */
  const setupListeners = useCallback(() => {
    listenerCleanupRef.current?.();

    // Ad loaded
    const unsubscribeLoad = appLovinPlugin.addLoadListener((adInfo) => {
      setIsAdReady(true);
      setIsLoading(false);
    });

    // Ad displayed
    const unsubscribeDisplay = appLovinPlugin.addDisplayListener((adInfo) => {
      setIsShowingAd(true);
    });

    // Ad completed
    const unsubscribeComplete = appLovinPlugin.addCompleteListener((result) => {
      setIsShowingAd(false);
      setIsAdReady(false);
      setLastReward(result.reward);
    });

    // Ad failed
    const unsubscribeFail = appLovinPlugin.addFailListener((error) => {
      console.error("[useAppLovinAds] ❌ Ad failed event received:", error);
      console.error("[useAppLovinAds] 🐛 Error details:", {
        type: error?.type,
        error: error?.error,
        errorCode: error?.errorCode,
        fullError: error,
      });
      setIsLoading(false);
      setIsShowingAd(false);
      if (surfaceAdErrorsRef.current) {
        setError(describeAdFailure(error));
      }
    });

    listenerCleanupRef.current = () => {
      unsubscribeLoad?.();
      unsubscribeDisplay?.();
      unsubscribeComplete?.();
      unsubscribeFail?.();
      listenerCleanupRef.current = null;
    };
  }, []);

  /**
   * Initialize the AppLovin MAX SDK
   */
  const initializeSDK = useCallback(async (options = {}) => {
    const { silent = false } = options;
    if (!enabled) return false;

    if (initializationAttemptedRef.current || isInitialized) {
      return isInitialized;
    }

    initializationAttemptedRef.current = true;
    setIsLoading(true);
    setError(null);

    try {
      // Wait up to five seconds for UMP consent before requesting ads.
      let consented = await canRequestAds();
      for (let i = 0; i < 10 && !consented; i++) {
        await new Promise((r) => setTimeout(r, 500));
        consented = await canRequestAds();
      }
      if (!consented) {
        console.warn(
          "[useAppLovinAds] ⚠️ UMP consent not yet ready; initializing anyway (consent may complete later)",
        );
      }

      // Skip the backend health check to speed up ad initialization.

      // Use SDK configuration from environment variables
      // Backend returns "rewarded" as adUnitId (placement name),
      // but the actual AppLovin Ad Unit ID is different
      let config = {
        sdkKey: APPLOVIN_CONFIG.SDK_KEY || "",
        adUnitId: getPlatformAdUnitId(), // Use platform-specific ad unit ID
        placement: "rewarded",
      };


      // Set SDK config for display
      setSdkConfig({
        sdkKey: config.sdkKey,
        adUnitId: config.adUnitId,
        placement: config.placement,
        actualAdUnitId: config.adUnitId,
      });

      // Initialize the plugin

      const success = await appLovinPlugin.initialize(config);

      if (success) {
        setIsInitialized(true);

        // Set up listeners
        setupListeners();

        // FIX 1: Preload first ad immediately after SDK init (fire and forget)
        // Big apps (TikTok, Candy Crush, etc.) always preload on launch so the
        // ad is cached and shows INSTANTLY when user clicks — no spinner, no wait.
        const _preloadPlatformInfo = appLovinPlugin.getPlatformInfo();
        if (token) {
          trackAppLovinAdLoad(
            {
              adUnitId: "rewarded",
              placement: "rewarded",
              platform: _preloadPlatformInfo.platform,
              deviceType: _preloadPlatformInfo.deviceType,
              appVersion: "1.0.0",
              sdkVersion: "11.0.0",
            },
            token,
          )
            .then((resp) => {
              if (resp?.success && resp?.data?.adRecordId) {
                currentAdRecordIdRef.current = resp.data.adRecordId;
              }
            })
            .catch(() => {});
        }
        appLovinPlugin.loadAd().catch((err) => {
          console.warn(
            "[useAppLovinAds] ⚠️ Background preload failed:",
            err?.message,
          );
        });

        return true;
      } else {
        console.error(
          "[useAppLovinAds] ❌ Plugin initialization returned false",
        );
        throw new Error("Failed to initialize AppLovin SDK");
      }
    } catch (err) {
      console.error("[useAppLovinAds] ❌ Initialization error:", err);
      console.error("[useAppLovinAds] 🐛 Error stack:", err?.stack);
      initializationAttemptedRef.current = false;
      if (!silent) {
        setError(err.message || "Failed to initialize ad SDK");
      }
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [token, isInitialized, setupListeners, enabled]);

  /**
   * Load a rewarded ad
   */
  const loadAd = useCallback(async (options = {}) => {
    const { silent = false } = options;
    if (!enabled) return false;
    surfaceAdErrorsRef.current = !silent;

    if (!isInitialized && !initializationAttemptedRef.current) {
      await initializeSDK();
    }

    setIsLoading(true);
    setError(null);

    try {
      const platformInfo = appLovinPlugin.getPlatformInfo();

      // Track ad load with backend
      // Send "rewarded" as adUnitId to backend (that's what it expects)
      if (token) {
        const loadTrackingData = {
          adUnitId: "rewarded", // Backend expects placement name, not actual ad unit ID
          placement: "rewarded",
          platform: platformInfo.platform,
          deviceType: platformInfo.deviceType,
          appVersion: "1.0.0",
          sdkVersion: "11.0.0",
        };

        // FIX 2: Fire backend tracking WITHOUT awaiting — start native ad load immediately
        // Before: backend call blocked the ad request, adding 300ms–2s delay every load
        trackAppLovinAdLoad(loadTrackingData, token)
          .then((loadResponse) => {
            if (loadResponse?.success && loadResponse?.data?.adRecordId) {
              currentAdRecordIdRef.current = loadResponse.data.adRecordId;
            }
          })
          .catch((backendError) => {
            console.error(
              "[useAppLovinAds] ❌ Backend load tracking failed:",
              backendError?.message,
            );
          });
      } else {
        console.warn(
          "[useAppLovinAds] ⚠️ No auth token, skipping backend tracking",
        );
      }

      // FIX 3: If the background preload already loaded an ad, skip the native load entirely
      // This prevents a double-load glitch when user clicks before preload finishes
      if (appLovinPlugin.isAdReady()) {
        setIsAdReady(true);
        return true;
      }

      // Load ad via plugin
      await appLovinPlugin.loadAd();
      setIsAdReady(true);

      return true;
    } catch (err) {
      console.error("[useAppLovinAds] ❌ Load error:", err);
      console.error("[useAppLovinAds] 🐛 Error details:", {
        message: err?.message,
        stack: err?.stack,
        name: err?.name,
      });
      if (!silent) {
        setError(describeAdFailure(err));
      }
      setIsAdReady(false);

      // Track failure
      if (token) {
        await trackAppLovinAdFailure(
          {
            adRecordId: currentAdRecordIdRef.current,
            adUnitId: "rewarded", // Backend expects placement name
            error: err.message || "Failed to load ad",
            errorCode: "LOAD_ERROR",
          },
          token,
        ).catch((trackError) => {
          console.error(
            "[useAppLovinAds] ❌ Failed to track load failure:",
            trackError,
          );
        });
      }

      return false;
    } finally {
      surfaceAdErrorsRef.current = false;
      setIsLoading(false);
    }
  }, [isInitialized, token, initializeSDK, enabled]);

  /**
   * Preload next ad (debounced, single source of truth)
   */
  const preloadNextAd = useCallback(async () => {

    // Avoid duplicate preloads from multiple places (component + plugin + hook)
    if (preloadInFlightRef.current) {
      return;
    }
    preloadInFlightRef.current = true;

    try {
      await loadAd({ silent: true });
    } catch (err) {
      console.error("[useAppLovinAds] ❌ Preload failed:", err);
    } finally {
      preloadInFlightRef.current = false;
    }
  }, [loadAd]);

  /**
   * Show the rewarded ad
   * @param {Object} options - Options for showing the ad
   * @param {Function} options.onReward - Callback when reward is earned
   * @param {Function} options.onError - Callback when error occurs
   * @returns {Promise<Object>} Reward result or null
   */
  const showAd = useCallback(
    async (options = {}) => {
      if (!enabled) return null;
      const { onReward, onError } = options;


      // Avoid React state race: after loadAd() resolves, isAdReady state may not be updated yet.
      // Use plugin readiness as the source of truth on native.
      const pluginReady = appLovinPlugin.isAdReady?.() === true;
      if (!isAdReady && !pluginReady) {
        const errorMsg = "No ad ready to show. Please wait for ad to load.";
        console.error("[useAppLovinAds] ❌ Ad not ready:", errorMsg);
        setError(errorMsg);
        onError?.(errorMsg);
        return null;
      }
      if (!isAdReady && pluginReady) {
        setIsAdReady(true);
      }

      setIsShowingAd(true);
      setError(null);

      try {
        // Track ad display with backend
        // FIX 4: Fire display tracking WITHOUT awaiting — show ad IMMEDIATELY
        if (token && currentAdRecordIdRef.current) {
          trackAppLovinAdDisplay(currentAdRecordIdRef.current, token)
            .catch((displayError) => {
              console.error(
                "[useAppLovinAds] ❌ Backend display tracking failed:",
                displayError?.message,
              );
            });
        }

        // Show ad via plugin — now fires INSTANTLY after user clicks
        const result = await appLovinPlugin.showAd("rewarded");


        // Track completion with backend
        if (token && currentAdRecordIdRef.current) {
          const platformInfo = appLovinPlugin.getPlatformInfo();

          try {
            const normalizedRevenue = normalizeRevenue(result?.adInfo?.revenue);
            // Prepare completion payload
            const completionPayload = {
              adRecordId: currentAdRecordIdRef.current,
              reward: {
                amount: result.reward?.amount || 100,
                currency: result.reward?.currency || "coins",
              },
              adNetwork: result.adInfo?.adNetwork || "mock_network",
              networkName: result.adInfo?.networkName || "Mock Network",
              revenue: normalizedRevenue,
              metadata: {
                platform: platformInfo.platform,
                country: "US",
                deviceType: platformInfo.deviceType,
                appVersion: "1.0.0",
                sdkVersion: "11.0.0",
              },
            };


            const completionResponse = await trackAppLovinAdComplete(
              completionPayload,
              token,
            );


            // Update reward with backend response if available
            if (completionResponse?.success && completionResponse?.data) {
              const backendReward = {
                coins:
                  completionResponse.data.coinsAwarded ||
                  result.reward?.amount ||
                  100,
                xp: completionResponse.data.xpAwarded || 5,
                ...completionResponse.data,
              };
              setLastReward(backendReward);
              onReward?.(backendReward);

              // Refresh stats
              fetchAdStats();

              // Preload next ad
              preloadNextAd();

              return backendReward;
            } else {
              console.warn(
                "[useAppLovinAds] ⚠️ Backend completion response invalid, using fallback",
              );
            }
          } catch (completeError) {
            console.error(
              "[useAppLovinAds] ❌ Backend completion tracking failed:",
              completeError,
            );
            console.error("[useAppLovinAds] 🐛 Completion error details:", {
              message: completeError?.message,
              response: completeError?.response,
              status: completeError?.response?.status,
              data: completeError?.response?.data,
            });
            // Continue with fallback reward
          }
        } else {
          console.warn("[useAppLovinAds] ⚠️ Cannot track completion:", {
            hasToken: !!token,
            hasAdRecordId: !!currentAdRecordIdRef.current,
          });
        }

        // Fallback reward
        const reward = {
          coins: result.reward?.amount || 100,
          xp: 5,
          success: true,
        };
        setLastReward(reward);
        onReward?.(reward);

        // Preload next ad
        preloadNextAd();

        return reward;
      } catch (err) {
        console.error("[useAppLovinAds] ❌ Show error:", err);
        console.error("[useAppLovinAds] 🐛 Error details:", {
          message: err?.message,
          stack: err?.stack,
          name: err?.name,
        });
        setError(err.message || "Failed to show ad");
        onError?.(err.message || "Failed to show ad");

        // Track failure
        if (token && currentAdRecordIdRef.current) {
          await trackAppLovinAdFailure(
            {
              adRecordId: currentAdRecordIdRef.current,
              adUnitId: "rewarded", // Backend expects placement name
              error: err.message || "Failed to display ad",
              errorCode: "DISPLAY_ERROR",
            },
            token,
          ).catch((trackError) => {
            console.error(
              "[useAppLovinAds] ❌ Failed to track display failure:",
              trackError,
            );
          });
        }

        // Preload next ad
        preloadNextAd();

        return null;
      } finally {
        setIsShowingAd(false);
        currentAdRecordIdRef.current = null;
      }
    },
    [isAdReady, token, preloadNextAd, normalizeRevenue, enabled],
  );

  /**
   * Fetch user's ad statistics
   */
  const fetchAdStats = useCallback(async () => {
    if (!token) return null;

    try {
      const response = await getAppLovinAdStats(token);
      if (response?.success && response?.data) {
        setAdStats(response.data);
        return response.data;
      }
    } catch (err) {
      console.error("[useAppLovinAds] Failed to fetch stats:", err);
    }
    return null;
  }, [token]);

  /**
   * Clear error state
   */
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  /**
   * Reset and reinitialize
   */
  const reset = useCallback(async () => {
    appLovinPlugin.destroy();
    initializationAttemptedRef.current = false;
    currentAdRecordIdRef.current = null;
    setIsInitialized(false);
    setIsLoading(false);
    setIsAdReady(false);
    setIsShowingAd(false);
    setError(null);
    setLastReward(null);

    return initializeSDK();
  }, [initializeSDK]);

  // Initialize SDK on mount when token is available.
  // initializeSDK is omitted from dependencies to avoid reinitialization.
  // ref guard inside the function already prevents repeated calls, and including the
  // callback reference would cause the effect to re-run every time initializeSDK is
  // recreated (e.g. when sdkConfig or token changes), bypassing the ref guard.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {

    if (!enabled) {
      listenerCleanupRef.current?.();
      setError(null);
      return;
    }

    if (token && !isInitialized && !initializationAttemptedRef.current) {
      initializeSDK({ silent: true });
    }
  }, [token, isInitialized, enabled]);

  // Fetch stats when initialized
  useEffect(() => {

    if (isInitialized && token) {
      fetchAdStats();
    }
  }, [isInitialized, token, fetchAdStats]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      listenerCleanupRef.current?.();
    };
  }, []);


  return {
    // State
    isInitialized,
    isLoading,
    isAdReady,
    isShowingAd,
    error,
    sdkConfig,
    adStats,
    lastReward,

    // Functions
    initializeSDK,
    loadAd,
    showAd,
    fetchAdStats,
    clearError,
    reset,

    // Platform info
    platformInfo: appLovinPlugin.getPlatformInfo(),

    // Ad consent (Google UMP) – use in Settings for "Manage ad choices" / "Privacy options"
    showPrivacyOptionsForm,

    // Opens AppLovin Mediation Debugger — shows which networks are active/verified
    // Only works on real device after APK build (not in browser)
    showMediationDebugger: () => appLovinPlugin.showMediationDebugger(),
  };
};
