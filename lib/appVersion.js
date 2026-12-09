// Single source for the version label shown in the app.
// Builds set NEXT_PUBLIC_APP_VERSION (.env, inlined by Next at build time).
// FALLBACK_VERSION is only used when that variable is missing.
const FALLBACK_VERSION = "V0.1.1";

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || FALLBACK_VERSION;
