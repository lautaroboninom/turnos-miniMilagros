import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Sheet } from './Sheet';

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** danger: acciones destructivas (el foco inicial queda en "Cancelar"). */
  tone?: 'primary' | 'danger';
};

type ConfirmRequest = ConfirmOptions & {
  resolve: (confirmed: boolean) => void;
};

type ConfirmFunction = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFunction | null>(null);

/** Reemplaza a window.confirm con un diálogo propio: `if (await confirm({...})) { ... }`. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const requestRef = useRef<ConfirmRequest | null>(null);

  const confirm = useCallback<ConfirmFunction>((options) => new Promise<boolean>((resolve) => {
    // Si había otra pregunta abierta, se responde "no".
    requestRef.current?.resolve(false);
    const nextRequest = { ...options, resolve };
    requestRef.current = nextRequest;
    setRequest(nextRequest);
  }), []);

  const settle = (confirmed: boolean) => {
    const current = requestRef.current;
    requestRef.current = null;
    setRequest(null);
    current?.resolve(confirmed);
  };

  const isDanger = request?.tone === 'danger';

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Sheet
        open={request !== null}
        onClose={() => settle(false)}
        title={request?.title ?? ''}
        size="sm"
        hideClose
        footer={request && (
          <>
            <Button
              variant="secondary"
              onClick={() => settle(false)}
              data-autofocus={isDanger ? true : undefined}
            >
              {request.cancelLabel ?? 'Cancelar'}
            </Button>
            <Button
              variant={isDanger ? 'destructive' : 'primary'}
              onClick={() => settle(true)}
              data-autofocus={isDanger ? undefined : true}
            >
              {request.confirmLabel ?? 'Aceptar'}
            </Button>
          </>
        )}
      >
        {request?.description ? (
          <div className="text-sm leading-relaxed text-on-surface-variant">{request.description}</div>
        ) : null}
      </Sheet>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm tiene que usarse dentro de ConfirmProvider.');
  return confirm;
}
