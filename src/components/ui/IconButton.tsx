import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

type IconButtonVariant = 'ghost' | 'secondary' | 'soft' | 'danger';

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  ghost: 'text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface',
  secondary: 'border border-outline-variant bg-white text-on-surface hover:border-outline hover:bg-surface-container-lowest',
  soft: 'bg-primary-container text-on-primary-container hover:bg-primary-container/70',
  danger: 'text-error hover:bg-error-container',
};

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> & {
  /** Nombre accesible y tooltip (obligatorio: el botón no tiene texto visible). */
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  /** md = 44 px (táctil). sm = 36 px, solo para zonas densas de escritorio. */
  size?: 'sm' | 'md';
};

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  className,
  type = 'button',
  title,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-control transition-colors',
        'disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5',
        size === 'md' ? 'size-11' : 'size-9',
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {icon}
    </button>
  );
}
