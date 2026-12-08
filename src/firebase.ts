import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';
import type { Appointment } from './types';
import { ADMIN_ACCESS_ERROR_CODE, ADMIN_ACCESS_ERROR_MESSAGE, isAdminEmail, normalizeEmail } from './lib/adminAuth';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

const APPOINTMENTS_COLLECTION = 'appointments';
export const APPOINTMENT_PRIVATE_COLLECTION = 'appointmentPrivate';
const GOOGLE_REDIRECT_PENDING_KEY = 'mini-milagros-admin-google-redirect';

type PendingAppointmentPayload = Omit<Appointment, 'id'> & {
  status: 'pending';
};

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string) => {
  let timeoutId: number | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error(timeoutMessage));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId != null) {
      window.clearTimeout(timeoutId);
    }
  }
};

const toFirestoreValue = (value: unknown): Record<string, unknown> => {
  if (value === null) {
    return { nullValue: null };
  }

  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value.map((entry) => toFirestoreValue(entry)),
      },
    };
  }

  switch (typeof value) {
    case 'string':
      return { stringValue: value };
    case 'number':
      return Number.isInteger(value)
        ? { integerValue: String(value) }
        : { doubleValue: value };
    case 'boolean':
      return { booleanValue: value };
    case 'object':
      return {
        mapValue: {
          fields: Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, toFirestoreValue(entry)]),
          ),
        },
      };
    default:
      throw new Error(`Unsupported Firestore value type: ${typeof value}`);
  }
};

export const createAppointmentId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `appt-${crypto.randomUUID().replace(/-/g, '')}`;
  }

  return `appt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Crea el documento por REST (sin depender del SDK, que a veces no termina de escribir
 * antes de salir hacia WhatsApp). `currentDocument.exists=false` evita pisar uno existente.
 */
const createDocumentWithRest = async (collectionPath: string, documentId: string, data: Record<string, unknown>) => {
  const endpoint = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${collectionPath}/${documentId}?currentDocument.exists=false&key=${firebaseConfig.apiKey}`;
  const response = await fetch(endpoint, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: Object.fromEntries(
        Object.entries(data).map(([key, value]) => [key, toFirestoreValue(value)]),
      ),
    }),
    keepalive: true,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`firestore-rest-error:${response.status}:${errorText}`);
  }
};

const appointmentExists = async (appointmentId: string) => {
  try {
    const snapshot = await withTimeout(
      getDoc(doc(db, APPOINTMENTS_COLLECTION, appointmentId)),
      5000,
      'firestore-exists-timeout',
    );
    return snapshot.exists();
  } catch {
    return false;
  }
};

/**
 * Guarda una reserva pública pendiente. Si la respuesta no llega a tiempo, verifica
 * si el turno quedó guardado igual antes de informar un error (evita reservas duplicadas).
 */
export const savePublicPendingAppointment = async (
  appointment: PendingAppointmentPayload,
  { id = createAppointmentId(), timeoutMs = 8000 }: { id?: string; timeoutMs?: number } = {},
) => {
  try {
    await withTimeout(
      createDocumentWithRest(APPOINTMENTS_COLLECTION, id, appointment),
      timeoutMs,
      'firestore-rest-timeout',
    );
  } catch (error) {
    if (await appointmentExists(id)) {
      return { id };
    }

    throw error;
  }

  return { id };
};

/**
 * Guarda el teléfono de la clienta en `appointmentPrivate` (sin lectura pública).
 * Nunca lanza: si falla, la reserva sigue siendo válida y el estudio la contacta por WhatsApp.
 */
export const savePublicAppointmentContact = async (
  appointmentId: string,
  clientPhone: string,
  { timeoutMs = 4000 }: { timeoutMs?: number } = {},
) => {
  try {
    await withTimeout(
      createDocumentWithRest(APPOINTMENT_PRIVATE_COLLECTION, appointmentId, {
        clientPhone,
        createdAt: new Date().toISOString(),
      }),
      timeoutMs,
      'firestore-rest-timeout',
    );
    return true;
  } catch (error) {
    console.warn('No se pudo guardar el teléfono de la reserva', error);
    return false;
  }
};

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

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

const getErrorCode = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
};

/** Mensaje entendible para mostrar en pantalla a partir de un error de Firestore. */
export const getFirestoreErrorMessage = (error: unknown, fallback = 'Ocurrió un error. Intentá de nuevo.') => {
  const code = getErrorCode(error);

  if (code === 'permission-denied') {
    return 'No tenés permisos para hacer esto. Si recién se actualizó la app, revisá que estén publicadas las reglas nuevas de Firestore.';
  }

  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'No hay conexión con el servidor. Revisá internet e intentá de nuevo.';
  }

  if (code === 'failed-precondition') {
    return 'Falta configurar un índice en Firestore para esta consulta.';
  }

  return fallback;
};

/** Registra el error con contexto en la consola, sin cortar la ejecución. */
export function logFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  console.error('Firestore Error:', {
    error: error instanceof Error ? error.message : String(error),
    code: getErrorCode(error),
    operationType,
    path,
    userId: auth.currentUser?.uid ?? null,
  });
}
