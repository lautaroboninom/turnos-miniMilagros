import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './Button';

type FileButtonProps = {
  accept: string;
  onFile: (file: File) => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
};

/** Botón que abre el selector de archivos (el input queda oculto pero accesible por teclado). */
export function FileButton({
  accept,
  onFile,
  disabled = false,
  loading = false,
  variant = 'secondary',
  size = 'md',
  block,
  icon,
  className,
  children,
}: FileButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <label
      aria-disabled={isDisabled || undefined}
      className={cn(
        buttonClasses({ variant, size, block }),
        'cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary',
        isDisabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <input
        type="file"
        accept={accept}
        disabled={isDisabled}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Permite volver a elegir el mismo archivo.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      {loading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : icon}
      <span>{children}</span>
    </label>
  );
}
