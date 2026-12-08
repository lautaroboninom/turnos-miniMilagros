import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';
import SharePoster from './SharePoster';

/** Tamaño de diseño de la placa: se escala entero para que se vea igual en cualquier pantalla. */
const POSTER_WIDTH = 360;
const POSTER_HEIGHT = 640;
const CONTROLS_HIDE_DELAY_MS = 2500;

type SharePosterFullscreenProps = Omit<ComponentProps<typeof SharePoster>, 'className'> & {
  onClose: () => void;
};

const getFitScale = () => Math.min(window.innerWidth / POSTER_WIDTH, window.innerHeight / POSTER_HEIGHT);

/**
 * La placa sola, ocupando toda la pantalla, para sacar una captura limpia.
 * Usa pantalla completa real donde el navegador lo permite (Android, computadora);
 * en iPhone queda como capa fija sobre la página.
 */
export default function SharePosterFullscreen({ onClose, ...posterProps }: SharePosterFullscreenProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [scale, setScale] = useState(getFitScale);
  const [controlsVisible, setControlsVisible] = useState(true);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const updateScale = () => setScale(getFitScale());
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);

    // Pantalla completa real: si la persona sale con el gesto o la tecla del sistema, se cierra también.
    let enteredFullscreen = false;
    const overlay = overlayRef.current;
    if (overlay && typeof overlay.requestFullscreen === 'function') {
      overlay.requestFullscreen({ navigationUI: 'hide' })
        .then(() => {
          enteredFullscreen = true;
        })
        .catch(() => undefined);
    }
    const handleFullscreenChange = () => {
      if (enteredFullscreen && !document.fullscreenElement) onCloseRef.current();
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      previousFocus?.focus({ preventScroll: true });
    };
  }, []);

  // Los controles se esconden solos para que no salgan en la captura.
  useEffect(() => {
    if (!controlsVisible) return undefined;
    const timeoutId = window.setTimeout(() => setControlsVisible(false), CONTROLS_HIDE_DELAY_MS);
    return () => window.clearTimeout(timeoutId);
  }, [controlsVisible]);

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label="Placa en pantalla completa"
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-black"
      onClick={() => setControlsVisible((visible) => !visible)}
    >
      <div style={{ width: POSTER_WIDTH * scale, height: POSTER_HEIGHT * scale }}>
        <div style={{ width: POSTER_WIDTH, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <SharePoster {...posterProps} className="shadow-none" />
        </div>
      </div>

      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4 transition-opacity duration-300',
          'pt-[max(1rem,env(safe-area-inset-top))]',
          controlsVisible ? 'opacity-100' : 'opacity-0',
        )}
      >
        <p className="rounded-full bg-black/60 px-3 py-1.5 text-xs text-white">
          Sacá la captura. Tocá para ver los controles.
        </p>
        <button
          ref={closeButtonRef}
          type="button"
          aria-label="Salir de pantalla completa"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-full bg-black/60 text-white',
            controlsVisible ? 'pointer-events-auto' : 'pointer-events-none',
          )}
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
