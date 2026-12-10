import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../firebase';
import type { StudioSettings } from '../types';
import {
  buildSettingsDocument,
  DEFAULT_STUDIO_SETTINGS,
  getSettingsIssues,
  getSettingsKey,
  normalizeStudioSettings,
} from '../lib/studioSettings';

export const SETTINGS_AUTOSAVE_DELAY_MS = 1000;

export type SettingsAutosaveStatus =
  | 'loading'
  | 'idle'
  | 'pending'
  | 'saving'
  | 'saved'
  | 'invalid'
  | 'error';

/** Resultado de guardar ya un cambio puntual; `errorMessage` viene vacío si se guardó. */
export type SettingsCommitResult = { saved: boolean; errorMessage: string };

const settingsRef = () => doc(db, 'settings', 'global');

/**
 * Borrador local de settings/global que se guarda solo, ~1 s después del último cambio.
 * - No guarda mientras haya errores de validación.
 * - Un guardado a la vez; si hay cambios durante el guardado, se encolan (gana el último).
 * - Los cambios que llegan de otro dispositivo solo reemplazan el borrador si no hay cambios locales.
 */
export function useSettingsAutosave(enabled: boolean) {
  const [draft, setDraftState] = useState<StudioSettings>(DEFAULT_STUDIO_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [listenAttempt, setListenAttempt] = useState(0);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const loadedRef = useRef(false);
  const savedKeyRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const saveErrorRef = useRef('');

  const markLoaded = (value: boolean) => {
    loadedRef.current = value;
    setLoaded(value);
  };

  const markSavedKey = (key: string | null) => {
    savedKeyRef.current = key;
    setSavedKey(key);
  };

  const markSaving = (value: boolean) => {
    savingRef.current = value;
    setSaving(value);
  };

  const issues = useMemo(() => getSettingsIssues(draft), [draft]);
  const draftKey = useMemo(() => getSettingsKey(draft), [draft]);
  const hasErrors = issues.errors.length > 0;

  useEffect(() => {
    if (!enabled) {
      markLoaded(false);
      markSavedKey(null);
      setDraftState(DEFAULT_STUDIO_SETTINGS);
      setFailedKey(null);
      setSaveError('');
      setLoadError('');
      return undefined;
    }

    const unsubscribe = onSnapshot(settingsRef(), (snapshot) => {
      // Durante un guardado propio se ignoran los ecos locales (y una posible reversión).
      if (savingRef.current || snapshot.metadata.hasPendingWrites) return;

      const incoming = normalizeStudioSettings(
        snapshot.exists() ? (snapshot.data() as StudioSettings) : null,
      );
      const incomingKey = getSettingsKey(incoming);

      if (!loadedRef.current) {
        markSavedKey(incomingKey);
        setDraftState(incoming);
        setLoadError('');
        markLoaded(true);
        return;
      }

      if (incomingKey === savedKeyRef.current) return;

      const draftIsClean = getSettingsKey(draftRef.current) === savedKeyRef.current;
      markSavedKey(incomingKey);
      if (draftIsClean) setDraftState(incoming);
    }, (error) => {
      logFirestoreError(error, OperationType.GET, 'settings/global');
      setLoadError(getFirestoreErrorMessage(error, 'No se pudieron cargar los ajustes.'));
    });

    return () => unsubscribe();
  }, [enabled, listenAttempt]);

  const save = useCallback(async (): Promise<void> => {
    if (!loadedRef.current) return;

    if (savingRef.current) {
      queuedRef.current = true;
      return;
    }

    const current = draftRef.current;
    if (getSettingsIssues(current).errors.length > 0) return;

    const key = getSettingsKey(current);
    if (key === savedKeyRef.current) return;

    const previousKey = savedKeyRef.current;
    markSaving(true);
    markSavedKey(key);
    setFailedKey(null);
    setSaveError('');
    saveErrorRef.current = '';

    try {
      await setDoc(settingsRef(), buildSettingsDocument(current));
      setLastSavedAt(Date.now());
    } catch (error) {
      const message = getFirestoreErrorMessage(error, 'No se pudieron guardar los cambios. Revisá la conexión.');
      markSavedKey(previousKey);
      setFailedKey(key);
      setSaveError(message);
      saveErrorRef.current = message;
      logFirestoreError(error, OperationType.WRITE, 'settings/global');
    } finally {
      markSaving(false);

      if (queuedRef.current) {
        queuedRef.current = false;
        void saveRef.current();
      }
    }
  }, []);

  const saveRef = useRef(save);
  saveRef.current = save;

  // Guardado diferido después del último cambio.
  useEffect(() => {
    if (!enabled || !loaded || hasErrors) return undefined;
    if (savedKey === null || draftKey === savedKey) return undefined;
    // Ya falló con este mismo contenido: se espera "Reintentar" o un cambio nuevo.
    if (draftKey === failedKey) return undefined;

    const timer = window.setTimeout(() => {
      void saveRef.current();
    }, SETTINGS_AUTOSAVE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [enabled, loaded, hasErrors, draftKey, savedKey, failedKey]);

  const hasUnsavedChanges = loaded && savedKey !== null && (draftKey !== savedKey || saving);

  /** Lee el estado actual desde refs (sirve justo después de un `await flush()`). */
  const isDirty = useCallback(() => (
    loadedRef.current
    && savedKeyRef.current !== null
    && (savingRef.current || getSettingsKey(draftRef.current) !== savedKeyRef.current)
  ), []);

  // Guardar enseguida al ocultar la página y avisar si se cierra con cambios pendientes.
  useEffect(() => {
    if (!enabled) return undefined;

    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') void saveRef.current();
    };
    const flushOnPageHide = () => {
      void saveRef.current();
    };
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      event.preventDefault();
      event.returnValue = '';
    };

    document.addEventListener('visibilitychange', flushOnHide);
    window.addEventListener('pagehide', flushOnPageHide);
    window.addEventListener('beforeunload', warnBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', flushOnHide);
      window.removeEventListener('pagehide', flushOnPageHide);
      window.removeEventListener('beforeunload', warnBeforeUnload);
    };
  }, [enabled, isDirty]);

  // Al salir del panel (navegación interna) se guarda lo pendiente.
  useEffect(() => () => {
    void saveRef.current();
  }, []);

  const updateDraft = useCallback((updater: (previous: StudioSettings) => StudioSettings) => {
    setDraftState((previous) => updater(previous));
  }, []);

  /**
   * Aplica un cambio puntual y lo guarda ya, sin la demora del autoguardado
   * (ej.: cerrar un día desde Turnos). Avisa si quedó guardado o por qué no.
   */
  const commitDraft = useCallback(async (
    updater: (previous: StudioSettings) => StudioSettings,
  ): Promise<SettingsCommitResult> => {
    if (!loadedRef.current) {
      return { saved: false, errorMessage: 'Los ajustes todavía se están cargando. Probá de nuevo en un momento.' };
    }

    const next = updater(draftRef.current);
    draftRef.current = next;
    setDraftState(next);

    await saveRef.current();
    // Si había otro guardado en curso, este quedó en cola: se espera a que termine.
    while (savingRef.current || queuedRef.current) {
      await new Promise((resolve) => { window.setTimeout(resolve, 100); });
    }

    if (getSettingsKey(draftRef.current) === savedKeyRef.current) return { saved: true, errorMessage: '' };

    return {
      saved: false,
      errorMessage: getSettingsIssues(draftRef.current).errors.length > 0
        ? 'Hay datos para revisar en Ajustes. Corregilos y probá de nuevo.'
        : saveErrorRef.current || 'No se pudieron guardar los cambios. Revisá la conexión.',
    };
  }, []);

  const retry = useCallback(() => {
    if (!loadedRef.current) {
      // Falló la carga inicial: se vuelve a escuchar el documento.
      setLoadError('');
      setListenAttempt((attempt) => attempt + 1);
      return;
    }

    setFailedKey(null);
    void saveRef.current();
  }, []);

  /** Guarda ya lo pendiente (si no hay errores) y espera a que termine. */
  const flush = useCallback(() => saveRef.current(), []);

  const status: SettingsAutosaveStatus = !loaded
    ? (loadError ? 'error' : 'loading')
    : hasErrors
      ? 'invalid'
      : saving
        ? 'saving'
        : failedKey !== null && draftKey === failedKey
          ? 'error'
          : draftKey !== savedKey
            ? 'pending'
            : lastSavedAt !== null
              ? 'saved'
              : 'idle';

  return {
    draft,
    updateDraft,
    commitDraft,
    loaded,
    status,
    errorMessage: loadError || saveError,
    issues,
    hasUnsavedChanges,
    isDirty,
    retry,
    flush,
  };
}

export type SettingsAutosave = ReturnType<typeof useSettingsAutosave>;
