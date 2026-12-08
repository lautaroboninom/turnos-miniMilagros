import {
  createContext,
  useContext,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

type FieldContextValue = {
  id: string;
  describedBy?: string;
  invalid: boolean;
};

const FieldContext = createContext<FieldContextValue | null>(null);

type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Oculta la etiqueta en pantalla (sigue disponible para lectores de pantalla). */
  hideLabel?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
};

/** Etiqueta + control + ayuda/error. Los controles de este archivo toman el id y la descripción solos. */
export function Field({ label, hint, error, hideLabel = false, id: providedId, className, children }: FieldProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const hintId = hint ? `${id}-ayuda` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider value={{ id, describedBy, invalid: Boolean(error) }}>
      <div className={className}>
        <label
          htmlFor={id}
          className={cn('mb-1.5 block text-sm font-medium text-on-surface', hideLabel && 'sr-only')}
        >
          {label}
        </label>
        {children}
        {hint && <p id={hintId} className="mt-1.5 text-xs leading-relaxed text-on-surface-variant">{hint}</p>}
        {error && <p id={errorId} className="mt-1.5 text-xs font-medium text-error">{error}</p>}
      </div>
    </FieldContext.Provider>
  );
}

/** text-base (16 px) evita que iOS haga zoom al enfocar el campo. */
export const controlClasses = cn(
  'w-full rounded-control border border-outline-variant bg-white text-base text-on-surface transition-colors',
  'placeholder:text-on-surface-variant/70 hover:border-outline',
  'focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15',
  'disabled:cursor-not-allowed disabled:bg-surface-container-lowest disabled:opacity-70',
  'aria-[invalid=true]:border-error',
);

const useFieldProps = (
  id: string | undefined,
  describedBy: string | undefined,
  invalid: boolean | 'true' | 'false' | 'grammar' | 'spelling' | undefined,
) => {
  const field = useContext(FieldContext);

  return {
    id: id ?? field?.id,
    'aria-describedby': describedBy ?? field?.describedBy,
    'aria-invalid': invalid ?? (field?.invalid ? true : undefined),
  };
};

export function Input({
  className,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const fieldProps = useFieldProps(id, describedBy, invalid);
  return <input {...fieldProps} className={cn(controlClasses, 'h-11 px-3.5', className)} {...props} />;
}

export function Select({
  className,
  id,
  children,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const fieldProps = useFieldProps(id, describedBy, invalid);

  return (
    <div className="relative">
      <select {...fieldProps} className={cn(controlClasses, 'h-11 appearance-none pl-3.5 pr-10', className)} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant"
      />
    </div>
  );
}

export function Textarea({
  className,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const fieldProps = useFieldProps(id, describedBy, invalid);
  return <textarea {...fieldProps} className={cn(controlClasses, 'min-h-24 px-3.5 py-2.5', className)} {...props} />;
}
