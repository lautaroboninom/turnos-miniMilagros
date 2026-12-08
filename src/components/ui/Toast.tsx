import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, X, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

type ToastTone = 'success' | 'error' | 'info';

type ToastAction = {
  label: string;
  onClick: () => void;
};

type ToastOptions = {
  action?: ToastAction;
};

type ToastItem = {
  id: number;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
};

type ToastApi = {
  success: (message: string, options?: ToastOptions) => void;
  error: (message: string, options?: ToastOptions) => void;
  info: (message: string, options?: ToastOptions) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

const DURATION_MS: Record<ToastTone, number> = {
  success: 3500,
  info: 4000,
  error: 7000,
};

const TONES: Record<ToastTone, { className: string; iconClassName: string; Icon: LucideIcon }> = {
  success: { className: 'bg-[#3a2f2f] text-white', iconClassName: 'text-[#9fd8b8]', Icon: CircleCheck },
  info: { className: 'bg-[#3a2f2f] text-white', iconClassName: 'text-primary-container', Icon: Info },
  error: { className: 'bg-error text-white', iconClassName: 'text-white', Icon: CircleAlert },
};

const MAX_VISIBLE_TOASTS = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const show = useCallback((tone: ToastTone, message: string, options: ToastOptions = {}) => {
    const id = nextIdRef.current;
    nextIdRef.current += 1;

    setToasts((current) => [...current, { id, tone, message, action: options.action }].slice(-MAX_VISIBLE_TOASTS));
    const duration = DURATION_MS[tone] + (options.action ? 2500 : 0);
    timersRef.current.set(id, window.setTimeout(() => dismiss(id), duration));
  }, [dismiss]);

  useEffect(() => () => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current.clear();
  }, []);

  const api = useMemo<ToastApi>(() => ({
    success: (message, options) => show('success', message, options),
    error: (message, options) => show('error', message, options),
    info: (message, options) => show('info', message, options),
  }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="region"
        aria-label="Avisos"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
      >
        {toasts.map((toast) => {
          const { className, iconClassName, Icon } = TONES[toast.tone];

          return (
            <div
              key={toast.id}
              className={cn(
                'pointer-events-auto flex w-full max-w-sm animate-toast-in items-center gap-3 rounded-control py-2.5 pl-4 pr-2 text-sm shadow-raised',
                className,
              )}
            >
              <Icon className={cn('size-4 shrink-0', iconClassName)} aria-hidden="true" />
              <p className="min-w-0 flex-1 leading-snug">{toast.message}</p>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action?.onClick();
                    dismiss(toast.id);
                  }}
                  className="min-h-9 shrink-0 rounded-lg px-2.5 text-sm font-semibold text-primary-container underline-offset-2 hover:underline"
                >
                  {toast.action.label}
                </button>
              )}
              <button
                type="button"
                aria-label="Cerrar aviso"
                onClick={() => dismiss(toast.id)}
                className="flex size-9 shrink-0 items-center justify-center rounded-lg opacity-70 transition-opacity hover:opacity-100"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error('useToast tiene que usarse dentro de ToastProvider.');
  return toast;
}
