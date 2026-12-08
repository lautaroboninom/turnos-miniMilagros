/**
 * Firebase solo para el panel: Auth (login) y Storage (imágenes).
 * Se carga junto con la ruta /admin.
 */
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import { firebaseApp, setCurrentUserIdProvider } from './firebase';
import { ADMIN_ACCESS_ERROR_CODE, ADMIN_ACCESS_ERROR_MESSAGE, isAdminEmail, normalizeEmail } from './lib/adminAuth';

export const auth = getAuth(firebaseApp);
export const storage = getStorage(firebaseApp);

setCurrentUserIdProvider(() => auth.currentUser?.uid ?? null);

const GOOGLE_REDIRECT_PENDING_KEY = 'mini-milagros-admin-google-redirect';

const buildAdminAccessError = () => {
  const error = new Error(ADMIN_ACCESS_ERROR_MESSAGE) as Error & { code: string };
  error.code = ADMIN_ACCESS_ERROR_CODE;
  return error;
};

const setGoogleRedirectPending = () => {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, '1');
};

const clearGoogleRedirectPending = () => {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
};

export const hasPendingGoogleRedirectLogin = () => {
  if (typeof window === 'undefined') return false;
  return window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === '1';
};

const shouldPreferGoogleRedirect = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  const userAgent = navigator.userAgent || '';
  const isMobileDevice = /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(userAgent);
  const isInAppBrowser = /(FBAN|FBAV|Instagram|Line|TikTok|; wv\)|WebView)/i.test(userAgent);
  const isStandaloneApp = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;

  return isMobileDevice || isInAppBrowser || isStandaloneApp;
};

const shouldFallbackGooglePopupToRedirect = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment';
};

const startGoogleRedirectLogin = async (provider: GoogleAuthProvider) => {
  setGoogleRedirectPending();
  await signInWithRedirect(auth, provider);
  return { redirected: true as const };
};

const ensureAdminAccess = async <T extends { user: { email: string | null } }>(result: T) => {
  if (isAdminEmail(result.user.email)) {
    return result;
  }

  await signOut(auth);
  throw buildAdminAccessError();
};

export const loginWithEmail = async (email: string, pass: string) => {
  const result = await signInWithEmailAndPassword(auth, normalizeEmail(email), pass);
  return await ensureAdminAccess(result);
};

export const loginWithGoogle = async () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  if (shouldPreferGoogleRedirect()) {
    return await startGoogleRedirectLogin(provider);
  }

  try {
    const result = await signInWithPopup(auth, provider);
    await ensureAdminAccess(result);
    return { redirected: false as const };
  } catch (error) {
    if (shouldFallbackGooglePopupToRedirect(error)) {
      return await startGoogleRedirectLogin(provider);
    }

    console.error('Login err', error);
    throw error;
  }
};

export const completeGoogleRedirectLogin = async () => {
  if (!hasPendingGoogleRedirectLogin()) {
    return false;
  }

  try {
    const result = await getRedirectResult(auth);
    if (!result) {
      return false;
    }

    await ensureAdminAccess(result);
    return true;
  } finally {
    clearGoogleRedirectPending();
  }
};

export const logout = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error('Logout err', error);
    throw error;
  }
};
