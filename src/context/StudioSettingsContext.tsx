import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, logFirestoreError, OperationType } from '../firebase';
import { DEFAULT_STUDIO_SETTINGS, normalizeStudioSettings } from '../lib/studioSettings';
import type { StudioSettings } from '../types';

export type StudioSettingsStatus = 'loading' | 'ready' | 'error';

type StudioSettingsContextValue = {
  settings: StudioSettings;
  status: StudioSettingsStatus;
  retry: () => void;
};

const StudioSettingsContext = createContext<StudioSettingsContextValue | null>(null);

/** Un único listener de settings/global para todas las páginas públicas. */
export function StudioSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_STUDIO_SETTINGS);
  const [status, setStatus] = useState<StudioSettingsStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const unsubscribe = onSnapshot(doc(db, 'settings', 'global'), (snapshot) => {
      setSettings(normalizeStudioSettings(snapshot.exists() ? (snapshot.data() as StudioSettings) : null));
      setStatus('ready');
    }, (error) => {
      logFirestoreError(error, OperationType.GET, 'settings/global');
      // Si ya se habían cargado, se siguen usando los últimos valores.
      setStatus((current) => (current === 'ready' ? current : 'error'));
    });

    return () => unsubscribe();
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus((current) => (current === 'error' ? 'loading' : current));
    setAttempt((value) => value + 1);
  }, []);

  const value = useMemo(() => ({ settings, status, retry }), [settings, status, retry]);

  return <StudioSettingsContext.Provider value={value}>{children}</StudioSettingsContext.Provider>;
}

export function useStudioSettings() {
  const context = useContext(StudioSettingsContext);
  if (!context) throw new Error('useStudioSettings tiene que usarse dentro de StudioSettingsProvider.');
  return context;
}
