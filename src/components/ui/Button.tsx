import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary shadow-sm hover:bg-primary/90',
  secondary: 'border border-outline-variant bg-white text-on-surface hover:border-outline hover:bg-surface-container-lowest',
  soft: 'bg-primary-container text-on-primary-container hover:bg-primary-container/70',
  ghost: 'text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface',
  danger: 'text-error hover:bg-error-container',
  destructive: 'bg-error text-white shadow-sm hover:bg-error/90',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-9 gap-1.5 px-3 text-[13px] [&_svg]:size-4',
  md: 'min-h-11 gap-2 px-4 text-sm [&_svg]:size-4',
  lg: 'min-h-12 gap-2 px-6 text-[15px] [&_svg]:size-5',
};

export type ButtonStyleOptions = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  className?: string;
};

/** Clases de botón para usar también en links (`<a>` o `<Link>`). */
export const buttonClasses = ({
  variant = 'primary',
  size = 'md',
  block = false,
  className,
}: ButtonStyleOptions = {}) => cn(
  'inline-flex select-none items-center justify-center rounded-control font-medium no-underline transition-colors',
  'disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
  VARIANT_CLASSES[variant],
  SIZE_CLASSES[size],
  block && 'w-full',
  className,
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonStyleOptions & {
  /** Muestra un indicador de carga y deshabilita el botón. */
  loading?: boolean;
  icon?: ReactNode;
  iconAfter?: ReactNode;
};

export function Button({
  variant,
  size,
  block,
  loading = false,
  icon,
  iconAfter,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, block, className })}
      {...props}
    >
      {loading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : icon}
      {children}
      {!loading && iconAfter}
    </button>
  );
}
