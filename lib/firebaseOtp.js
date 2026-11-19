import { auth } from "./firebase";
import { Capacitor } from "@capacitor/core";
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
} from "firebase/auth";

let confirmationResult = null;
let recaptchaVerifier = null;
let nativeVerificationId = null;
let phoneCodeSentListener = null;
let phoneVerificationCompletedListener = null;
let phoneVerificationFailedListener = null;


const warnOtp = (message, data = {}) => {
  console.warn(`[🔐 FIREBASE-OTP] ${message}`, data);
};

const errorOtp = (message, data = {}) => {
  console.error(`[🔐 FIREBASE-OTP] ${message}`, data);
};

const getFirebaseConfig = () => ({
  hasApiKey: !!process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  hasAuthDomain: !!process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  hasProjectId: !!process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  hasAppId: !!process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  hasMessagingSenderId: !!process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
});


const clearWebSession = () => {
  if (recaptchaVerifier) {
    try {
      recaptchaVerifier.clear();
    } catch (err) {
      warnOtp("Failed to clear previous reCAPTCHA verifier", {
        error: err?.message,
      });
    }
    recaptchaVerifier = null;
  }
  confirmationResult = null;
};

const clearNativeListeners = async () => {
  if (phoneCodeSentListener) {
    await phoneCodeSentListener.remove();
    phoneCodeSentListener = null;
  }
  if (phoneVerificationCompletedListener) {
    await phoneVerificationCompletedListener.remove();
    phoneVerificationCompletedListener = null;
  }
  if (phoneVerificationFailedListener) {
    await phoneVerificationFailedListener.remove();
    phoneVerificationFailedListener = null;
  }
  nativeVerificationId = null;
};

export const sendFirebaseOtp = async (phoneNumber) => {
  const isNative = Capacitor.isNativePlatform();
  const platform = Capacitor.getPlatform();


  if (!phoneNumber) {
    throw new Error("Phone number is required to send OTP.");
  }

  if (!auth) {
    const config = getFirebaseConfig();
    errorOtp("Firebase auth unavailable", { platform, ...config });
    throw new Error(
      "Firebase configuration is incomplete. Set NEXT_PUBLIC_FIREBASE_* variables before using OTP.",
    );
  }

  if (isNative) {
    try {

      const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");

      if (FirebaseAuthentication?.signInWithPhoneNumber) {
        await clearNativeListeners();

        phoneCodeSentListener = await FirebaseAuthentication.addListener("phoneCodeSent", async (event) => {
          nativeVerificationId = event.verificationId || null;
        });

        phoneVerificationCompletedListener = await FirebaseAuthentication.addListener("phoneVerificationCompleted", async (event) => {
          nativeVerificationId = null;
          await clearNativeListeners();
        });

        phoneVerificationFailedListener = await FirebaseAuthentication.addListener("phoneVerificationFailed", async (event) => {
          nativeVerificationId = null;
          await clearNativeListeners();
        });

        await FirebaseAuthentication.signInWithPhoneNumber({
          phoneNumber,
        });

        return true;
      }

      warnOtp("Native Firebase Authentication not available, falling back to web SDK", {
        platform,
        hasNativePlugin: !!FirebaseAuthentication,
      });
    } catch (err) {
      warnOtp("Native Firebase OTP failed, falling back to web SDK", {
        error: err?.message,
        code: err?.code,
        platform,
      });
    }
  }

  try {
    if (typeof window === "undefined") {
      throw new Error("Firebase OTP web fallback requires a browser environment.");
    }

    const containerId = "recaptcha-container";
    const container = document.getElementById(containerId);

    if (!container) {
      throw new Error("Missing #recaptcha-container element for Firebase OTP.");
    }

    clearWebSession();

    recaptchaVerifier = new RecaptchaVerifier(auth, containerId, {
      size: "normal",
      callback: (token) => {
      },
      "expired-callback": () => {
        warnOtp("reCAPTCHA expired");
      },
    });

    await recaptchaVerifier.render();

    confirmationResult = await signInWithPhoneNumber(
      auth,
      phoneNumber,
      recaptchaVerifier,
    );


    return true;
  } catch (error) {
    errorOtp("OTP send failed", {
      phoneNumber,
      code: error?.code,
      message: error?.message,
      platform,
      isNative,
    });
    throw error;
  }
};

export const verifyFirebaseOtp = async (otp) => {
  const isNative = Capacitor.isNativePlatform();
  const platform = Capacitor.getPlatform();


  if (!otp) {
    throw new Error("OTP code is required.");
  }

  if (!auth) {
    const config = getFirebaseConfig();
    errorOtp("Firebase auth unavailable for verify", { platform, ...config });
    throw new Error(
      "Firebase configuration is incomplete. Set NEXT_PUBLIC_FIREBASE_* variables before verifying OTP.",
    );
  }

  if (isNative) {
    try {
      const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");

      if (!nativeVerificationId) {
        throw new Error("No OTP session found. Please resend OTP.");
      }

      if (!FirebaseAuthentication?.confirmVerificationCode) {
        throw new Error(
          "Native Firebase OTP plugin is not available on this build.",
        );
      }


      const result = await FirebaseAuthentication.confirmVerificationCode({
        verificationId: nativeVerificationId,
        verificationCode: otp,
      });

      const idTokenResult = await FirebaseAuthentication.getIdToken();
      const idToken = idTokenResult?.token || null;


      await clearNativeListeners();
      return idToken;
    } catch (error) {
      errorOtp("Native Firebase OTP verify failed", {
        code: error?.code,
        message: error?.message,
        platform,
        hasNativePlugin: !!error,
      });
      throw error;
    }
  }

  try {
    if (!confirmationResult) {
      throw new Error("No OTP session found. Please resend OTP.");
    }


    const result = await confirmationResult.confirm(otp);
    const token = await result.user.getIdToken();


    clearWebSession();
    return token;
  } catch (error) {
    errorOtp("Web Firebase OTP verify failed", {
      code: error?.code,
      message: error?.message,
      platform,
    });
    throw error;
  }
};

export const resetFirebaseOtpState = () => {
  clearNativeListeners();
  clearWebSession();
};
