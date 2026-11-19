/**
 * Biometric Authentication Helper
 * Handles Face ID / Touch ID authentication for login
 * Uses capacitor-native-biometric for proven Android/iOS support
 *
 * COMPLETE IMPLEMENTATION FOLLOWING OFFICIAL DOCUMENTATION:
 * https://www.npmjs.com/package/capacitor-native-biometric
 *
 * Features Implemented:
 * 1. isAvailable() - Check if biometric is available
 * 2. verifyIdentity() - Authenticate with biometric
 * 3. setCredentials() - Store credentials securely (per-user for multi-account)
 * 4. getCredentials() - Retrieve stored credentials
 * 5. deleteCredentials() - Delete stored credentials
 * 6. Multi-Account Support - Per-user Keychain entries
 * 7. Replay Protection - Nonce + Secure Enclave P256 signing (iOS)
 */

import { Capacitor } from "@capacitor/core";
import { Device } from "@capacitor/device";
import { NativeBiometric, BiometryType } from "capacitor-native-biometric";
import { Preferences } from "@capacitor/preferences";

// Base server identifier for credential storage
const BASE_SERVER = "com.jackson.app";

/**
 * Get user-specific server string for multi-account support
 * @param {string} userId - User ID or email hash
 * @returns {string} - Server string for Keychain
 */
function getUserServer(userId) {
  if (!userId) return BASE_SERVER;
  // Use first 8 chars of sanitized identifier to keep it short
  const sanitizedId = userId.replace(/[^a-zA-Z0-9]/g, "").substring(0, 8);
  return `${BASE_SERVER}.${sanitizedId}`;
}

/**
 * Generate Secure Enclave key pair for replay protection (iOS only)
 * Returns public key to register with backend
 * @returns {Promise<{success: boolean, publicKey?: string, error?: string}>}
 */
export async function generateSecureEnclaveKey() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "ios") {
    return { success: false, error: "Secure Enclave only available on iOS native" };
  }
  try {
    const result = await NativeBiometric.generateSecureEnclaveKey();
    return { success: true, publicKey: result.publicKey };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Failed to generate Secure Enclave key:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Sign a nonce with Secure Enclave private key (iOS only)
 * Called after successful biometric authentication for replay protection
 * @param {string} nonce - Random nonce from backend
 * @returns {Promise<{success: boolean, signature?: string, error?: string}>}
 */
export async function signNonceWithSecureEnclave(nonce) {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "ios") {
    return { success: false, error: "Secure Enclave only available on iOS native" };
  }
  try {
    const result = await NativeBiometric.signNonce({ nonce });
    return { success: true, signature: result.signature };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Failed to sign nonce:", error);
    return { success: false, error: error.message };
  }
}

/**
 * List all biometric accounts stored on this device
 * @returns {Promise<{success: boolean, accounts?: Array, error?: string}>}
 */
export async function listBiometricAccounts() {
  if (!Capacitor.isNativePlatform()) {
    return { success: false, error: "Not native platform" };
  }
  try {
    const result = await NativeBiometric.listBiometricAccounts();
    return { success: true, accounts: result.accounts || [] };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Failed to list accounts:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Check if biometric authentication is available on this device
 * Following documentation: https://www.npmjs.com/package/capacitor-native-biometric
 * @returns {Promise<{isAvailable: boolean, biometryType: number, biometryTypeName: string, errorCode?: number}>}
 */
export async function checkBiometricAvailability() {

  try {

    // Only available on native platforms
    if (!Capacitor.isNativePlatform()) {
      return {
        isAvailable: false,
        biometryType: BiometryType.NONE,
        biometryTypeName: "none",
        errorCode: -1,
      };
    }


    // Call the plugin's isAvailable method
    const result = await NativeBiometric.isAvailable();


    // Map biometry type to human-readable names
    // BiometryType values: 0=NONE, 1=TOUCH_ID, 2=FACE_ID, 3=FINGERPRINT, 4=FACE_AUTHENTICATION, 5=IRIS_AUTHENTICATION
    const biometryTypeNames = {
      [BiometryType.NONE]: "none",
      [BiometryType.TOUCH_ID]: "touchid",
      [BiometryType.FACE_ID]: "faceid",
      [BiometryType.FINGERPRINT]: "fingerprint",
      [BiometryType.FACE_AUTHENTICATION]: "face",
      [BiometryType.IRIS_AUTHENTICATION]: "iris",
    };

    const biometryTypeName =
      biometryTypeNames[result.biometryType] || "unknown";


    // On Android, the plugin only returns the PRIMARY biometric type
    // If fingerprint (type 3) is returned, face unlock (type 4) might also be available
    // Android's BiometricPrompt will show all available options when verifyIdentity() is called
    // So we should indicate that face unlock might be available even if fingerprint is primary
    const platform = Capacitor.getPlatform();
    let hasFaceUnlock = false;
    let hasFingerprint = false;

    if (platform === "android") {
      // On Android, if fingerprint is detected, face unlock might also be available
      // The plugin only returns the primary type, but Android supports multiple biometrics
      if (result.biometryType === BiometryType.FINGERPRINT) {
        hasFingerprint = true;
        // Face unlock might be available but not detected as primary
        // Android's BiometricPrompt will show all available options when verifyIdentity() is called
      } else if (result.biometryType === BiometryType.FACE_AUTHENTICATION) {
        hasFaceUnlock = true;
      }
    } else if (platform === "ios") {
      if (result.biometryType === BiometryType.FACE_ID) {
        hasFaceUnlock = true;
      } else if (result.biometryType === BiometryType.TOUCH_ID) {
        hasFingerprint = true;
      }
    }

    return {
      isAvailable: result.isAvailable || false,
      biometryType: result.biometryType,
      biometryTypeName,
      errorCode: result.errorCode,
      // Additional info for Android
      hasFaceUnlock:
        platform === "android" && hasFingerprint ? "maybe" : hasFaceUnlock,
      hasFingerprint,
      platform,
    };
  } catch (error) {
    console.error(
      "❌ [BIOMETRIC-LIB] Error checking biometric availability:",
      error,
    );
    return {
      isAvailable: false,
      biometryType: BiometryType.NONE,
      biometryTypeName: "none",
      errorCode: error.code || -1,
      errorMessage: error.message,
    };
  }
}

/**
 * Verify identity using biometric authentication
 * Following documentation: https://www.npmjs.com/package/capacitor-native-biometric
 * @param {Object} options - Authentication options
 * @param {string} options.reason - Reason for authentication
 * @param {string} options.title - Title for prompt
 * @param {string} options.subtitle - Subtitle for prompt
 * @param {string} options.description - Description for prompt
 * @returns {Promise<{success: boolean, error?: string}>}
 */
export async function verifyBiometricIdentity(options = {}) {

  try {
    // Check if biometric is available first
    const availability = await checkBiometricAvailability();

    if (!availability.isAvailable) {
      return {
        success: false,
        error: "Biometric authentication not available on this device",
      };
    }

    const {
      reason = "For easy log in",
      title = "Log in",
      subtitle = "Authenticate to continue",
      description = "Use your biometric to verify your identity",
    } = options;


    // Call verifyIdentity - it resolves on success, rejects on failure
    // Android's BiometricPrompt will show all available authenticators by default
    // Both fingerprint and face unlock will appear if both are enrolled
    // iOS: Set useFallback: false to prevent device passcode fallback (plugin uses LAContext)
    await NativeBiometric.verifyIdentity({
      reason,
      title,
      subtitle,
      description,
      useFallback: false, // Prevent fallback to device passcode on iOS
    });


    return {
      success: true,
      biometryType: availability.biometryType,
      biometryTypeName: availability.biometryTypeName,
    };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Biometric verification failed:", error);
    return {
      success: false,
      error: error.message || "Biometric authentication failed",
      errorCode: error.code,
    };
  }
}

/**
 * Store user credentials securely using native biometric secure storage
 * Following documentation: https://www.npmjs.com/package/capacitor-native-biometric
 * Multi-Account Support: Uses per-user Keychain entries
 * @param {Object} credentials - User credentials
 * @param {string} credentials.username - Username (email or phone)
 * @param {string} credentials.password - Password (or auth token)
 * @param {string} [credentials.userId] - User ID for multi-account support
 * @returns {Promise<{success: boolean, error?: string}>}
 */
export async function setCredentials(credentials) {

  try {
    if (!Capacitor.isNativePlatform()) {
      localStorage.setItem("biometric_username", credentials.username);
      localStorage.setItem("biometric_password", credentials.password);
      return { success: true };
    }

    if (!credentials || typeof credentials !== "object") {
      return { success: false, error: "Invalid credentials object provided" };
    }

    const { username, password, userId } = credentials;

    if (!username || typeof username !== "string" || username.trim().length === 0) {
      return { success: false, error: "Valid username (non-empty string) is required" };
    }

    if (!password || typeof password !== "string" || password.trim().length === 0) {
      return { success: false, error: "Valid password (non-empty string) is required" };
    }

    const passwordString = String(password);
    if (passwordString === "{}" || passwordString === "[object Object]") {
      return { success: false, error: "Password must be a string, not an object" };
    }

    // Multi-account: Use per-user server string
    const server = getUserServer(userId || username);

    await NativeBiometric.setCredentials({
      username: username.trim(),
      password: passwordString,
      server: server,
    });


    // Save username to Preferences for quick lookup (used by hasBiometricCredentials)
    try {
      await Preferences.set({ key: "biometric_username", value: username.trim() });
    } catch (prefError) {
      console.warn("⚠️ [BIOMETRIC-LIB] Failed to save username to Preferences:", prefError);
    }
    
    // Also save to localStorage as fallback
    try {
      localStorage.setItem("biometric_username_backup", username.trim());
    } catch (localError) {
      console.warn("⚠️ [BIOMETRIC-LIB] Failed to save username to localStorage:", localError);
    }

    return { success: true };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Failed to save credentials:", error);
    return { success: false, error: error.message || "Failed to save credentials", errorCode: error.code };
  }
}

/**
 * Retrieves saved credentials from native secure storage (Keychain/Keystore)
 * 
 * Multi-Account Support: Uses per-user Keychain entries
 * @param {string} [userId] - User ID for multi-account support
 * @returns {Promise<{success: boolean, username?: string, password?: string, error?: string}>}
 */
export async function getCredentials(userId) {

  try {
    if (!Capacitor.isNativePlatform()) {
      const username = localStorage.getItem("biometric_username");
      const password = localStorage.getItem("biometric_password");

      if (!username || !password) {
        return { success: false, error: "No credentials found" };
      }

      return { success: true, username, password };
    }

    // Multi-account: Use per-user server string
    const server = getUserServer(userId);

    const credentials = await NativeBiometric.getCredentials({ server });

    return {
      success: true,
      username: credentials.username,
      password: credentials.password,
    };
  } catch (error) {
    const errorMessage = error.message || "";

    const isNoCredentialsError =
      errorMessage.includes("Failed to get credentials") ||
      errorMessage.includes("No credentials found") ||
      errorMessage.includes("not found") ||
      errorMessage.toLowerCase().includes("no credentials");

    if (isNoCredentialsError) {
      return {
        success: false,
        error: "No credentials found",
        errorCode: error.code,
        isNoCredentials: true,
      };
    }

    console.error(
      "❌ [BIOMETRIC-LIB] Failed to retrieve credentials from Keychain:",
      error,
    );
    return {
      success: false,
      error: error.message || "Failed to retrieve credentials",
      errorCode: error.code,
    };
  }
}

/**
 * Delete stored credentials from native biometric secure storage
 * Following documentation: https://www.npmjs.com/package/capacitor-native-biometric
 * Multi-Account Support: Deletes per-user Keychain entry
 * @param {string} [userId] - User ID for multi-account support
 * @returns {Promise<{success: boolean, error?: string}>}
 */
export async function deleteCredentials(userId) {

  try {
    if (!Capacitor.isNativePlatform()) {
      localStorage.removeItem("biometric_username");
      localStorage.removeItem("biometric_password");
      return { success: true };
    }

    // Multi-account: Use per-user server string
    const server = getUserServer(userId);

    await NativeBiometric.deleteCredentials({ server });

    return { success: true };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Failed to delete credentials:", error);
    return {
      success: false,
      error: error.message || "Failed to delete credentials",
    };
  }
}

/**
 * Complete biometric authentication flow for login
 * This is a complete implementation following the documentation
 * Flow: Check availability -> Get nonce -> Verify identity -> Sign nonce (iOS) -> Retrieve credentials
 * @param {Object} options - Authentication options
 * @param {string} [options.userId] - User ID for multi-account support
 * @param {boolean} [options.useReplayProtection] - Whether to use nonce + signature (default: true for iOS)
 * @returns {Promise<{success: boolean, username?: string, password?: string, biometryType?: number, nonce?: string, signature?: string, publicKey?: string, error?: string}>}
 */
export async function authenticateWithBiometric(options = {}) {

  try {
    const { userId } = options;

    // Step 1: Check if biometric is available
    const availability = await checkBiometricAvailability();

    if (!availability.isAvailable) {
      return {
        success: false,
        error: "Biometric authentication not available",
      };
    }


    let nonce, signature, publicKey;

    // Step 2: Replay Protection - Get nonce from backend (if supported)
    const useReplayProtection = options.useReplayProtection !== false && Capacitor.getPlatform() === "ios";
    
    if (useReplayProtection) {
      // Get stored username to request nonce
      const server = getUserServer(userId);
      try {
        const tempCreds = await NativeBiometric.getCredentials({ server });
        
        if (tempCreds?.username) {
          const nonceResult = await requestBiometricNonce(tempCreds.username);
          
          if (nonceResult?.success && nonceResult?.nonce) {
            nonce = nonceResult.nonce;
          }
        }
      } catch (nonceError) {
        console.warn("⚠️ [BIOMETRIC-LIB] Failed to get nonce, continuing without replay protection:", nonceError.message);
      }
    }

    // Step 3: Verify identity with biometric
    const verification = await verifyBiometricIdentity({
      reason: options.reason || "Login to your Jackson account",
      title: options.title || "Biometric Login",
      subtitle: options.subtitle || "Authenticate to continue",
      description: options.description || "Use your biometric to log in",
    });

    if (!verification.success) {
      return {
        success: false,
        error: verification.error || "Biometric verification failed",
      };
    }


    // Step 4: Replay Protection - Sign nonce with Secure Enclave (iOS)
    if (useReplayProtection && nonce) {
      try {
        const signResult = await signNonceWithSecureEnclave(nonce);
        
        if (signResult?.success && signResult?.signature) {
          signature = signResult.signature;
          
          // Get public key for backend verification
          const keyResult = await generateSecureEnclaveKey();
          if (keyResult?.success && keyResult?.publicKey) {
            publicKey = keyResult.publicKey;
          }
        }
      } catch (signError) {
        console.warn("⚠️ [BIOMETRIC-LIB] Failed to sign nonce:", signError.message);
      }
    }

    // Step 5: Retrieve stored credentials
    const credentialsResult = await getCredentials(userId);

    if (!credentialsResult.success) {
      return {
        success: false,
        error: "No saved credentials found. Please login manually first.",
      };
    }


    return {
      success: true,
      username: credentialsResult.username,
      password: credentialsResult.password,
      biometryType: availability.biometryType,
      biometryTypeName: availability.biometryTypeName,
      nonce,
      signature,
      publicKey,
    };
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Authentication flow failed:", error);
    return {
      success: false,
      error: error.message || "Authentication failed",
    };
  }
}

/**
 * Get device ID for biometric tracking
 * @returns {Promise<string>}
 */
export async function getDeviceId() {
  try {
    const deviceInfo = await Device.getId();
    return deviceInfo.identifier || "unknown";
  } catch (error) {
    console.error("❌ [BIOMETRIC-LIB] Error getting device ID:", error);
    return "unknown";
  }
}

/**
 * Check if user has biometric credentials stored
 * This checks if credentials exist WITHOUT requiring biometric authentication
 * Uses Preferences to check if username is stored (survives logout)
 * @returns {Promise<boolean>}
 */
export async function hasBiometricCredentials(userId) {
  try {
    if (!Capacitor.isNativePlatform()) {
      return false; // No Keychain on web
    }

    // Use provided userId or get stored username from Preferences
    let targetUserId = userId;
    
    if (!targetUserId) {
      try {
        const prefResult = await Preferences.get({ key: "biometric_username" });
        const { value: storedUsername } = prefResult;
        if (storedUsername) {
          targetUserId = storedUsername;
        }
      } catch (prefError) {
        console.warn("⚠️ [BIOMETRIC-LIB] Could not get stored username from Preferences:", JSON.stringify(prefError));
        console.warn("⚠️ [BIOMETRIC-LIB] prefError type:", typeof prefError, "stringified:", JSON.stringify(prefError));
        // Fallback to localStorage
        try {
          const localUsername = localStorage.getItem("biometric_username") || localStorage.getItem("biometric_username_backup");
          if (localUsername) {
            targetUserId = localUsername;
          }
        } catch (localError) {
          console.warn("⚠️ [BIOMETRIC-LIB] localStorage fallback also failed:", localError);
        }
      }
    }

    if (!targetUserId) {
      return false;
    }

    // Check Keychain for this user's credentials
    const server = getUserServer(targetUserId);
    try {
      const credentials = await NativeBiometric.getCredentials({ server });
      if (credentials?.username) {
        return true;
      }
    } catch (keychainError) {
    }

    return false;
  } catch (error) {
    console.warn("⚠️ [BIOMETRIC-LIB] Error checking for credentials:", error);
    return false;
  }
}

/**
 * Check if user has biometric enabled locally
 * @returns {boolean}
 */
export function isBiometricEnabledLocally() {
  if (typeof window === "undefined") return false;
  return localStorage.getItem("biometricEnabled") === "true";
}

/**
 * Get stored biometric type
 * @returns {string|null} - "faceid", "touchid", "fingerprint", "face", "iris" or null
 */
export function getBiometricType() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("biometricType");
}

/**
 * Enable biometric locally after successful setup
 * @param {string} type - Biometry type name
 */
export function enableBiometricLocally(type) {
  if (typeof window === "undefined") return;
  localStorage.setItem("biometricEnabled", "true");
  localStorage.setItem("biometricType", type);
  localStorage.setItem("faceVerificationCompleted", "true");
}

/**
 * Disable biometric locally and clear credentials
 * @returns {Promise<{success: boolean}>}
 */
export async function disableBiometricLocally() {
  if (typeof window === "undefined") return { success: false };

  // Clear local storage flags
  localStorage.removeItem("biometricEnabled");
  localStorage.removeItem("biometricType");
  localStorage.removeItem("faceVerificationCompleted");

  // Delete stored credentials
  const result = await deleteCredentials();

  return result;
}
