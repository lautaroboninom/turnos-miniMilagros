import { useCallback, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, CloudUpload, LoaderCircle, RotateCw, TriangleAlert } from 'lucide-react';
import { Button, Card, Notice, Skeleton } from '../../components/ui';
import type { SettingsAutosave, SettingsAutosaveStatus } from '../../hooks/useSettingsAutosave';
import { cn } from '../../lib/utils';

/** Título de cada pestaña del panel. */
export function AdminSectionHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-serif text-2xl leading-tight text-primary">{title}</h1>
        {description && <p className="mt-1 text-sm leading-relaxed text-on-surface-variant">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const INDICATOR: Record<SettingsAutosaveStatus, { text: string; icon: ReactNode; className: string }> = {
  loading: { text: 'Cargando…', icon: <LoaderCircle className="animate-spin" />, className: 'text-on-surface-variant' },
  idle: { text: 'Se guarda solo', icon: <CloudUpload />, className: 'text-on-surface-variant' },
  pending: { text: 'Sin guardar', icon: <span className="size-2 rounded-full bg-warning" />, className: 'text-on-surface-variant' },
  saving: { text: 'Guardando…', icon: <LoaderCircle className="animate-spin" />, className: 'text-on-surface-variant' },
  saved: { text: 'Guardado', icon: <CircleCheck />, className: 'text-success' },
  invalid: { text: 'Revisá datos', icon: <TriangleAlert />, className: 'text-warning' },
  error: { text: 'No se guardó', icon: <CircleAlert />, className: 'text-error' },
};

/** Estado del autoguardado de Ajustes y Compartir, para el encabezado del panel. */
export function AutosaveIndicator({
  autosave,
  visible,
  className,
}: {
  autosave: SettingsAutosave;
  visible: boolean;
  className?: string;
}) {
  const indicator = INDICATOR[autosave.status];

  return (
    <div role="status" aria-live="polite" className={cn('flex items-center gap-1', className)}>
      {visible && (
        <>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium [&_svg]:size-4 [&_svg]:shrink-0',
              indicator.className,
            )}
          >
            <span aria-hidden="true" className="inline-flex size-4 items-center justify-center">{indicator.icon}</span>
            {indicator.text}
          </span>
          {autosave.status === 'error' && autosave.loaded && (
            <Button variant="ghost" size="sm" onClick={autosave.retry} icon={<RotateCw />} className="text-error">
              Reintentar
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Aviso dentro de Ajustes y Compartir cuando no se puede guardar. */
export function AutosaveNotice({ autosave, className }: { autosave: SettingsAutosave; className?: string }) {
  if (autosave.status === 'invalid') {
    return (
      <Notice tone="warning" title="Revisá estos datos para que se guarden los cambios" className={className}>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {autosave.issues.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      </Notice>
    );
  }

  if (autosave.status === 'error') {
    return (
      <Notice
        tone="error"
        title={autosave.loaded ? 'No se pudieron guardar los cambios' : 'No se pudieron cargar los ajustes'}
        action={(
          <Button variant="secondary" size="sm" onClick={autosave.retry} icon={<RotateCw />}>
            Reintentar
          </Button>
        )}
        className={className}
      >
        {autosave.errorMessage}
      </Notice>
    );
  }

  return null;
}

/** Filas de carga para las listas del panel. */
export function ListSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <Card key={index} padding="sm" className="flex items-center gap-4">
          <Skeleton className="size-12 shrink-0 rounded-control" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </Card>
      ))}
    </div>
  );
}

/**
 * Estado de un editor en ventana (Sheet).
 * Cada vez que se abre se arma de nuevo (`key`), así no quedan cambios de una edición anterior;
 * al cerrar queda montado para que el foco vuelva al botón que lo abrió.
 */
export function useEditorState<T>() {
  const [state, setState] = useState<{ value: T; key: number; open: boolean } | null>(null);
  const counterRef = useRef(0);

  const open = useCallback((value: T) => {
    counterRef.current += 1;
    setState({ value, key: counterRef.current, open: true });
  }, []);

  const close = useCallback(() => {
    setState((current) => (current ? { ...current, open: false } : current));
  }, []);

  return {
    state,
    isOpen: state?.open ?? false,
    open,
    close,
  };
}
