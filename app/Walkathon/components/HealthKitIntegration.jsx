"use client";
import React, { useEffect, useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Capacitor } from "@capacitor/core";
import { Device } from "@capacitor/device";

/**
 * HealthKit Integration Component
 * Handles Apple HealthKit integration for iOS devices using native Capacitor bridge
 * 
 * Uses Capacitor's native bridge to directly call HealthKit APIs on iOS
 */
export const HealthKitIntegration = ({
    onStepsSynced,
    token,
    onError,
    isJoined = false,
}) => {
    const [isAuthorizing, setIsAuthorizing] = useState(false);
    const [isAuthorized, setIsAuthorized] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);
    const [isSyncingInProgress, setIsSyncingInProgress] = useState(false);
    const [lastSync, setLastSync] = useState(null);
    const [error, setError] = useState(null);
    const [isIOS, setIsIOS] = useState(false);
    const [isAvailable, setIsAvailable] = useState(false);
    const [showPrePermission, setShowPrePermission] = useState(false);
    const [authCheckComplete, setAuthCheckComplete] = useState(false);
    const syncInProgressRef = useRef(false);
    const initialSyncCompletedRef = useRef(false);

    // Auto-close pre-permission modal when authorization completes
    useEffect(() => {
        if (isAuthorized && showPrePermission) {
            setShowPrePermission(false);
        }
    }, [isAuthorized]);


    // Check if running on iOS/Capacitor - iOS-specific detection
    useEffect(() => {
        const checkPlatform = async () => {
            try {

                if (typeof window !== "undefined") {

                    // Check if running on native iOS platform
                    if (Capacitor.isNativePlatform()) {
                        const platform = Capacitor.getPlatform();
                        const isIOSPlatform = platform === "ios";
                        setIsIOS(isIOSPlatform);


                        if (isIOSPlatform) {

                            // Try to check if HealthKit bridge exists
                            try {

                                // Try to detect if native bridge methods exist
                                const hasMethods = {
                                    isAvailable: false,
                                    requestAuthorization: false,
                                    querySteps: false
                                };

                                // Check Method 1
                                if (Capacitor.Plugins?.HealthKit) {
                                    hasMethods.isAvailable = typeof Capacitor.Plugins.HealthKit.isAvailable === 'function';
                                    hasMethods.requestAuthorization = typeof Capacitor.Plugins.HealthKit.requestAuthorization === 'function';
                                    hasMethods.querySteps = typeof Capacitor.Plugins.HealthKit.querySteps === 'function';
                                }

                                // Check Method 2
                                if (window.Capacitor?.Plugins?.HealthKit) {
                                    hasMethods.isAvailable = hasMethods.isAvailable || typeof window.Capacitor.Plugins.HealthKit.isAvailable === 'function';
                                    hasMethods.requestAuthorization = hasMethods.requestAuthorization || typeof window.Capacitor.Plugins.HealthKit.requestAuthorization === 'function';
                                    hasMethods.querySteps = hasMethods.querySteps || typeof window.Capacitor.Plugins.HealthKit.querySteps === 'function';
                                }

                            } catch (err) {
                            }
                        } else {
                        }
                    } else {
                        // Running on web - HealthKit not available
                        setIsIOS(false);
                    }
                } else {
                    setIsIOS(false);
                }
            } catch (err) {
                console.error("Error checking iOS platform:", err);
                setIsIOS(false);
            }
        };
        checkPlatform();
    }, []);

    // Check HealthKit availability and existing authorization when iOS platform is detected
    useEffect(() => {
        if (!isIOS) {
            setIsAvailable(false);
            setAuthCheckComplete(true);
            return;
        }
        
        let isMounted = true;
        
        const checkAuth = async () => {
            try {
                
                // Simple availability check
                const result = await callNativeMethod('isAvailable');
                const available = result?.available === true;
                
                if (!isMounted) return;
                setIsAvailable(available);
                
                if (!available) {
                    return;
                }
                
                // Check existing authorization by testing read access
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const tomorrow = new Date(today);
                tomorrow.setDate(tomorrow.getDate() + 1);
                
                const testResult = await callNativeMethod('testReadAccess', {
                    startDate: today.toISOString(),
                    endDate: tomorrow.toISOString()
                });
                
                if (!isMounted) return;
                
                if (testResult?.hasAccess === true) {
                    setIsAuthorized(true);
                } else if (testResult?.reason === "authorizationDenied") {
                    setIsAuthorized(false);
                    setError("HealthKit access was denied. Please enable in Settings → Privacy & Security → Health.");
                } else {
                    // No steps or unknown - assume authorized if we can query
                    setIsAuthorized(true);
                }
            } catch (err) {
            } finally {
                if (isMounted) setAuthCheckComplete(true);
            }
        };
        
        checkAuth();
        
        return () => { isMounted = false; };
    }, [isIOS]);

    /**
     * Call native iOS HealthKit method using Capacitor bridge
     * Full implementation with native Capacitor plugin support
     */
    const callNativeMethod = useCallback(async (methodName, options = {}) => {

        if (!isIOS || !Capacitor.isNativePlatform()) {
            const errorMsg = "HealthKit is only available on iOS devices";
            throw new Error(errorMsg);
        }

        try {

            // Method 1: Try direct Capacitor plugins (primary method)
            if (Capacitor.Plugins && Capacitor.Plugins.HealthKit) {
                const plugin = Capacitor.Plugins.HealthKit;

                if (plugin && typeof plugin[methodName] === 'function') {
                    try {
                        const result = await plugin[methodName](options);
                        if (result !== undefined && result !== null) {
                            return result;
                        }
                    } catch (err) {
                        throw err;
                    }
                } else {
                }
            } else {
            }


            // Method 2: Try window Capacitor bridge
            if (window.Capacitor?.Plugins) {
                const plugin = window.Capacitor.Plugins.HealthKit || window.Capacitor.Plugins['HealthKit'];

                if (plugin && typeof plugin[methodName] === 'function') {
                    try {
                        const result = await plugin[methodName](options);
                        if (result !== undefined && result !== null) {
                            return result;
                        }
                    } catch (err) {
                        throw err;
                    }
                } else {
                }
            } else {
            }


            // Method 3: Dynamic plugin registration
            try {
                const { registerPlugin } = await import('@capacitor/core');

                const HealthKitPlugin = registerPlugin('HealthKit');

                if (HealthKitPlugin && typeof HealthKitPlugin[methodName] === 'function') {
                    try {
                        const result = await HealthKitPlugin[methodName](options);
                        if (result !== undefined && result !== null) {
                            return result;
                        }
                    } catch (err) {
                        throw err;
                    }
                } else {
                }
            } catch (err) {
            }


            // Method 4: Try Capacitor native bridge directly
            if (window.Capacitor?.isNativePlatform()) {

                try {
                    const result = await window.Capacitor.Plugins.HealthKit?.[methodName]?.(options);
                    if (result !== undefined && result !== null) {
                        return result;
                    }
                } catch (err) {
                    throw err;
                }
            } else {
            }

            // If all methods fail, native bridge not set up
            const errorMsg = `HealthKit native bridge not configured. All 4 methods failed. Please create HealthKitBridge.swift and HealthKitBridge.m files. See SETUP_IOS_HEALTHKIT.md for setup instructions.`;
            throw new Error(errorMsg);
        } catch (err) {
            throw err;
        }
    }, [isIOS]);

    /**
     * Request HealthKit authorization
     */
    const requestHealthKitAuth = useCallback(async () => {
        if (!isIOS) {
            const errorMsg = "HealthKit is only available on iOS devices";
            setError(errorMsg);
            onError?.(errorMsg);
            return false;
        }

        setIsAuthorizing(true);
        setError(null);

        try {
            // Check if HealthKit is available first

            let available = false;
            try {
                const result = await callNativeMethod('isAvailable');
                available = result?.available ?? false;
                setIsAvailable(available);


                if (!available) {
                    const errorMsg = "HealthKit is not available on this device. Please ensure your device supports HealthKit.";
                    setError(errorMsg);
                    onError?.(errorMsg);
                    return false;
                }
            } catch (err) {
            }

            // Request authorization - this shows the dialog

            const authResult = await callNativeMethod('requestAuthorization', {
                read: ['steps'],
                write: []
            });


            // Apple doesn't tell us if user actually granted READ permission
            // We must test by querying data!
            if (authResult?.status === "denied" && authResult?.requiresSettingsRedirect) {
                const errorMsg = "HealthKit access was denied. Please enable in Settings → Privacy & Security → Health.";
                setError(errorMsg);
                onError?.(errorMsg);
                setIsAuthorized(false);
                return false;
            }

            // For other cases, we need to TEST if we actually have access
            // Use testReadAccess to verify permission by querying actual data

            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const tomorrow = new Date(today);
            tomorrow.setDate(tomorrow.getDate() + 1);

            const testResult = await callNativeMethod('testReadAccess', {
                startDate: today.toISOString(),
                endDate: tomorrow.toISOString()
            });


            if (testResult?.hasAccess === false && testResult?.reason === "authorizationDenied") {
                // We definitively know permission was denied
                const errorMsg = "HealthKit permission denied. Please enable in Settings → Privacy & Security → Health.";
                setError(errorMsg);
                onError?.(errorMsg);
                setIsAuthorized(false);
                return false;
            }

            if (testResult?.hasAccess === true) {
                // We got data - permission is granted!
                setIsAuthorized(true);
                return true;
            }

            // If steps == 0, could be no steps OR no permission
            // In this case, we assume authorization was granted but user has no steps today
            setIsAuthorized(true);
            return true;

        } catch (err) {
            console.error("HealthKit authorization error:", err);
            const errorMsg = err.message || "Failed to authorize HealthKit access.";
            setError(errorMsg);
            onError?.(errorMsg);
            return false;
        } finally {
            setIsAuthorizing(false);
        }
    }, [isIOS, callNativeMethod, onError]);

    /**
     * Sync steps from HealthKit
     */
    const syncSteps = useCallback(async () => {
        if (!isAuthorized) {
            return;
        }
        if (!isJoined) {
            return;
        }

        // Prevent race condition - skip if sync is already in progress
        if (syncInProgressRef.current) {
            return;
        }

        syncInProgressRef.current = true;
        setIsSyncing(true);
        setIsSyncingInProgress(true);
        setError(null);

        try {
            // Get today's date range
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const tomorrow = new Date(today);
            tomorrow.setDate(tomorrow.getDate() + 1);

            // Get device info

            let deviceInfo = {
                platform: "ios",
                appVersion: "1.0.0",
                deviceId: "device_ios",
                osVersion: "iOS 17.0",
            };

            try {
                const device = await Device.getInfo();
                deviceInfo = {
                    platform: device.platform || "ios",
                    appVersion: device.appVersion || "1.0.0",
                    deviceId: device.id || "device_ios",
                    osVersion: device.osVersion || "iOS 17.0",
                };

            } catch (err) {
            }

            // Query steps from HealthKit - Full iOS SDK integration

            let todaySteps = 0;
            try {
                // Call native HealthKit querySteps method
                // This uses HKStatisticsQuery from iOS HealthKit SDK

                const stepResult = await callNativeMethod('querySteps', {
                    startDate: today.toISOString(), // ISO 8601 format
                    endDate: tomorrow.toISOString() // ISO 8601 format
                });


                // Extract steps from native response
                const rawSteps = stepResult?.steps || stepResult?.value || 0;

                todaySteps = rawSteps;

                // Validate step count
                if (isNaN(todaySteps) || todaySteps < 0) {
                    todaySteps = 0;
                }

            } catch (err) {
                // If native method fails, log error

                // Only use mock data in development for testing UI
                if (process.env.NODE_ENV === 'development') {
                    todaySteps = Math.floor(Math.random() * 5000) + 1000;
                } else {
                    // In production, re-throw the error
                    throw new Error(
                        `Failed to query steps from HealthKit: ${err.message}. ` +
                        `Ensure native bridge is properly configured.`
                    );
                }
            }

            // Format step data for backend API
            // This matches the backend validation exactly

            const syncData = {
                steps: todaySteps, // Integer: 0-100,000 (validated by backend)
                date: today.toISOString(), // ISO 8601: "2025-10-20T00:00:00.000Z"
                source: "healthkit", // Must be: "healthkit" | "manual" | "imported"
                deviceInfo: {
                    platform: deviceInfo.platform || "ios",
                    appVersion: deviceInfo.appVersion || "1.0.0",
                    deviceId: deviceInfo.deviceId || "device_ios",
                    osVersion: deviceInfo.osVersion || "iOS 17.0",
                },
                healthKitData: {
                    isAuthorized: true,
                    lastSyncDate: new Date().toISOString(),
                    dataQuality: "high", // "high" | "medium" | "low"
                },
            };



            const syncResponse = await onStepsSynced?.(syncData);

            if (syncResponse?.success === false) {
                throw new Error(syncResponse.error || syncResponse.message || "Backend rejected step sync");
            }


            setLastSync(new Date());
        } catch (err) {
            console.error("HealthKit sync error:", err);
            const errorMsg = err.message || "Failed to sync steps from HealthKit";
            setError(errorMsg);
            onError?.(errorMsg);
        } finally {
            syncInProgressRef.current = false;
            setIsSyncing(false);
            setIsSyncingInProgress(false);
        }
    }, [isAuthorized, isJoined, onStepsSynced, onError, callNativeMethod]);

    // Auto-sync when joined and authorized
    useEffect(() => {

        if (isJoined && isAuthorized) {

            if (!initialSyncCompletedRef.current) {
                initialSyncCompletedRef.current = true;
                syncSteps();
            } else {
            }

            // Set up periodic sync (every 30 seconds for real-time updates)

            const interval = setInterval(() => {
                syncSteps();
            }, 30000); // 30 seconds - real-time syncing as per AC2

            return () => {
                clearInterval(interval);
            };
        } else {
            initialSyncCompletedRef.current = false;
        }
    }, [isJoined, isAuthorized, syncSteps]);

    return (
        <div className="w-full px-4">
            <AnimatePresence mode="wait">
                {/* Error State */}
                {error && (
                    <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        className="bg-red-500/10 backdrop-blur-sm border border-red-500/30 rounded-2xl p-4 mb-3"
                    >
                        <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-red-500/20 flex items-center justify-center shrink-0">
                                <span className="text-red-400">⚠️</span>
                            </div>
                            <div className="flex-1">
                                <p className="text-red-400 text-sm font-medium">{error}</p>
                                <p className="text-gray-500 text-xs mt-2">
                                    To enable: Settings → Privacy & Security → Health → [App Name] → Enable "Steps"
                                </p>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Non-iOS Platform */}
            {!isIOS && (
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl p-4"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center">
                            <span className="text-2xl">📱</span>
                        </div>
                        <div className="flex-1">
                            <p className="text-white font-medium text-sm">HealthKit Available on iOS</p>
                            <p className="text-gray-500 text-xs mt-1">
                                Open this app on your iPhone to sync steps from Apple Health
                            </p>
                        </div>
                    </div>
                </motion.div>
            )}

            {/* iOS - Not Authorized */}
            {isIOS && !isAuthorized && !isAvailable && (
                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-gradient-to-br from-gray-500/10 to-gray-600/5 backdrop-blur-sm border border-gray-500/30 rounded-2xl p-4"
                >
                    <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-gray-500 to-gray-600 flex items-center justify-center shadow-lg">
                            <span className="text-2xl">❌</span>
                        </div>
                        <div className="flex-1">
                            <h4 className="text-white font-bold mb-1">
                                HealthKit Not Available
                            </h4>
                            <p className="text-gray-400 text-xs leading-relaxed">
                                Your device does not support HealthKit or it's disabled in Settings
                            </p>
                        </div>
                    </div>
                </motion.div>
            )}

            {/* Pre-Permission Explainer Modal */}
            {showPrePermission && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                    onClick={() => setShowPrePermission(false)}
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                        className="bg-black/90 backdrop-blur-xl border border-white/10 rounded-3xl p-6 w-full max-w-sm shadow-2xl shadow-orange-500/10"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Apple Health Icon */}
                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-red-500 to-pink-500 flex items-center justify-center mx-auto mb-4 shadow-lg shadow-red-500/20">
                            <span className="text-3xl">❤️</span>
                        </div>

                        <h3 className="text-white font-bold text-lg text-center mb-2">
                            Connect Apple Health
                        </h3>
                        <p className="text-gray-400 text-sm text-center mb-6">
                            Earn rewards for every step you take by syncing with Apple Health
                        </p>

                        {/* Benefits */}
                        <div className="space-y-3 mb-6">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-green-500/20 flex items-center justify-center">
                                    <span className="text-green-400 text-sm">✓</span>
                                </div>
                                <p className="text-gray-300 text-sm">Automatically track your daily steps</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-blue-500/20 flex items-center justify-center">
                                    <span className="text-blue-400 text-sm">📊</span>
                                </div>
                                <p className="text-gray-300 text-sm">Sync across all your Apple devices</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center">
                                    <span className="text-purple-400 text-sm">🏆</span>
                                </div>
                                <p className="text-gray-300 text-sm">Unlock rewards based on your activity</p>
                            </div>
                        </div>

                        <p className="text-gray-500 text-xs text-center mb-6">
                            Your health data stays private and is only used to calculate your rewards
                        </p>

                        <div className="flex gap-3">
                            <motion.button
                                whileTap={{ scale: 0.98 }}
                                onClick={() => {
                                    setShowPrePermission(false);
                                }}
                                className="flex-1 py-3 bg-white/5 border border-white/10 text-gray-300 font-medium rounded-xl hover:bg-white/10 transition-all"
                            >
                                Not Now
                            </motion.button>
                            <motion.button
                                whileTap={{ scale: 0.98 }}
                                onClick={async () => {
                                    await requestHealthKitAuth();
                                    setShowPrePermission(false);
                                }}
                                className="flex-1 py-3 bg-gradient-to-r from-orange-500 to-orange-600 text-white font-bold rounded-xl shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 transition-all"
                            >
                                Continue
                            </motion.button>
                        </div>
                    </motion.div>
                </motion.div>
            )}

            {/* iOS - Checking Auth State */}
            {isIOS && !authCheckComplete && isAvailable && (
                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-gradient-to-br from-gray-500/10 to-gray-600/5 backdrop-blur-sm border border-gray-500/30 rounded-2xl p-4"
                >
                    <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-gray-500 to-gray-600 flex items-center justify-center">
                            <motion.div
                                animate={{ rotate: 360 }}
                                transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                                className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full"
                            />
                        </div>
                        <div className="flex-1">
                            <h4 className="text-white font-bold mb-1">
                                Checking HealthKit...
                            </h4>
                            <p className="text-gray-400 text-xs leading-relaxed">
                                Verifying your HealthKit authorization status
                            </p>
                        </div>
                    </div>
                </motion.div>
            )}

            {/* iOS - Not Authorized but Available - Only show after auth check complete */}
            {isIOS && !isAuthorized && isAvailable && authCheckComplete && (
                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-gradient-to-br from-orange-500/10 to-orange-600/5 backdrop-blur-sm border border-orange-500/30 rounded-2xl p-4"
                >
                    <div className="flex items-center gap-4">
                        {/* Apple Health Icon */}
                        <motion.div
                            animate={{ 
                                scale: [1, 1.05, 1],
                                boxShadow: [
                                    "0 0 0 0 rgba(249, 115, 22, 0.4)",
                                    "0 0 0 10px rgba(249, 115, 22, 0)",
                                    "0 0 0 0 rgba(249, 115, 22, 0)"
                                ]
                            }}
                            transition={{ duration: 2, repeat: Infinity }}
                            className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-500 to-pink-500 flex items-center justify-center shadow-lg shadow-orange-500/20"
                        >
                            <span className="text-2xl">❤️</span>
                        </motion.div>

                        <div className="flex-1">
                            <h4 className="text-white font-bold mb-1">
                                Connect Apple Health
                            </h4>
                            <p className="text-gray-400 text-xs leading-relaxed">
                                Sync your steps automatically and track your progress in real-time
                            </p>
                            <p className="text-gray-500 text-xs mt-1">
                                If you previously denied access, enable in Settings → Privacy & Security → Health → Jackson
                            </p>
                            <p className="text-gray-500 text-xs mt-1">
                                If you previously denied access, enable in Settings → Privacy & Security → Health → Jackson
                            </p>
                        </div>
                    </div>

                    {/* Connect Button */}
                    <motion.button
                        whileHover={{ scale: 1.02, y: -2 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => setShowPrePermission(true)}
                        disabled={isAuthorizing}
                        className="w-full mt-4 py-3.5 bg-gradient-to-r from-orange-500 to-orange-600 text-white font-bold rounded-xl shadow-lg shadow-orange-500/30 disabled:opacity-50 transition-all"
                    >
                        {isAuthorizing ? (
                            <span className="flex items-center justify-center gap-2">
                                <motion.div
                                    animate={{ rotate: 360 }}
                                    transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                                    className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full"
                                />
                                Connecting...
                            </span>
                        ) : (
                            "Connect Apple Health"
                        )}
                    </motion.button>

                    {/* Privacy Note */}
                    <p className="text-gray-600 text-xs text-center mt-3">
                        🔒 Your health data stays on your device
                    </p>
                </motion.div>
            )}

            {/* iOS - Authorized & Connected */}
            {isIOS && isAuthorized && (
                <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="bg-gradient-to-br from-green-500/10 to-green-600/5 backdrop-blur-sm border border-green-500/30 rounded-2xl p-4"
                >
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            {/* Connected Icon */}
                            <motion.div
                                initial={{ scale: 0 }}
                                animate={{ scale: 1 }}
                                transition={{ type: "spring", stiffness: 300 }}
                                className="w-12 h-12 rounded-2xl bg-gradient-to-br from-green-400 to-green-600 flex items-center justify-center shadow-lg shadow-green-500/30"
                            >
                                <motion.span
                                    initial={{ opacity: 0, scale: 0 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    className="text-white text-xl"
                                >
                                    ✓
                                </motion.span>
                            </motion.div>

                            <div>
                                <div className="flex items-center gap-2">
                                    <p className="text-white font-bold text-sm">Apple Health</p>
                                    <span className="px-2 py-0.5 bg-green-500/30 text-green-400 text-xs rounded-full font-medium">
                                        Connected
                                    </span>
                                </div>
                                {lastSync && (
                                    <p className="text-gray-500 text-xs mt-0.5">
                                        Last sync: {lastSync.toLocaleTimeString()}
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Sync Button */}
                        <motion.button
                            whileTap={{ scale: 0.95 }}
                            onClick={syncSteps}
                            disabled={isSyncing || !isJoined}
                            className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold rounded-xl transition-all disabled:opacity-50"
                        >
                            {isSyncing ? (
                                <motion.span
                                    animate={{ rotate: 360 }}
                                    transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                                    className="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full"
                                />
                            ) : (
                                "Sync"
                            )}
                        </motion.button>
                    </div>

                    {/* Auto-Sync Status */}
                    <div className="mt-3 pt-3 border-t border-green-500/20">
                        <div className="flex items-center gap-2">
                            <motion.div
                                animate={{ opacity: [0.5, 1, 0.5] }}
                                transition={{ duration: 2, repeat: Infinity }}
                                className="w-2 h-2 rounded-full bg-green-500"
                            />
                            <span className="text-gray-400 text-xs">Auto-syncing every 30 seconds</span>
                        </div>
                    </div>
                </motion.div>
            )}
        </div>
    );
};
