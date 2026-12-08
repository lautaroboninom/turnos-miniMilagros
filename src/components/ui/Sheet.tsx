import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { IconButton } from './IconButton';

const SIZE_CLASSES = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
} as const;

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof SIZE_CLASSES;
  /** Oculta la cruz de cerrar (Escape y tocar afuera siguen cerrando). */
  hideClose?: boolean;
};

/**
 * Ventana modal: panel inferior en el celular y diálogo centrado en pantallas grandes.
 * Usa <dialog> nativo: atrapa el foco, cierra con Escape y devuelve el foco al cerrar.
 * Para elegir qué recibe el foco al abrir, marcá el elemento con `data-autofocus`.
 */
export function Sheet({ open, onClose, title, description, children, footer, size = 'md', hideClose = false }: SheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openRef = useRef(open);
  openRef.current = open;
  const pointerDownOnBackdropRef = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => () => {
    if (dialogRef.current?.open) dialogRef.current.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onCloseRef.current();
      }}
      onClose={() => {
        // El navegador puede cerrarlo por su cuenta (por ejemplo, Escape dos veces seguidas).
        // Si ya se volvió a abrir (otra pregunta seguida), el evento es del cierre anterior.
        if (openRef.current && !dialogRef.current?.open) onCloseRef.current();
      }}
      onPointerDown={(event) => {
        pointerDownOnBackdropRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pointerDownOnBackdropRef.current) onCloseRef.current();
        pointerDownOnBackdropRef.current = false;
      }}
      className={cn(
        'mx-0 mb-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-card bg-white p-0 text-on-surface shadow-raised open:animate-sheet-up',
        'sm:mx-auto sm:mb-auto sm:max-h-[min(88dvh,820px)] sm:w-[calc(100%-2rem)] sm:rounded-card sm:open:animate-dialog-in',
        SIZE_CLASSES[size],
      )}
    >
      {open && (
        <div className="flex max-h-[inherit] flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-5 py-4">
            <div className="min-w-0 flex-1 pt-1.5">
              <h2 id={titleId} className="font-serif text-xl leading-tight text-primary">{title}</h2>
              {description && <p id={descriptionId} className="mt-1 text-sm leading-relaxed text-on-surface-variant">{description}</p>}
            </div>
            {!hideClose && (
              <IconButton
                label="Cerrar"
                icon={<X />}
                onClick={() => onCloseRef.current()}
                className="-mr-2"
              />
            )}
          </header>
          {children && <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>}
          {footer && (
            <footer className="flex flex-col-reverse gap-2 border-t border-outline-variant bg-surface-container-lowest px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:flex-row sm:items-center sm:justify-end sm:pb-4">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}
