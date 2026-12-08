import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  /** Oculta el texto en pantalla (sigue disponible para lectores de pantalla). */
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
};

export function Switch({ checked, onChange, label, description, hideLabel = false, disabled = false, className }: SwitchProps) {
  const id = useId();
  const descriptionId = description ? `${id}-descripcion` : undefined;

  return (
    <div className={cn('flex items-center justify-between gap-4', className)}>
      <div className={cn('min-w-0', hideLabel && 'sr-only')}>
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium text-on-surface">{label}</label>
        {description && <p id={descriptionId} className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          // El pseudo-elemento agranda la zona táctil a 44 px sin cambiar el diseño.
          'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors after:absolute after:-inset-2 after:content-[""]',
          'disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-primary' : 'bg-outline',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block size-5 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </button>
    </div>
  );
}
