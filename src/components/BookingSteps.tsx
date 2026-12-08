import { Check } from 'lucide-react';
import { cn } from '../lib/utils';

const STEPS = ['Fecha y hora', 'Tus datos', 'Listo'] as const;

export function BookingSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol aria-label="Pasos de la reserva" className="mb-6 grid grid-cols-3 gap-2">
      {STEPS.map((label, index) => {
        const step = index + 1;
        const state = step < current ? 'done' : step === current ? 'current' : 'upcoming';

        return (
          <li key={label} aria-current={state === 'current' ? 'step' : undefined} className="flex flex-col gap-2">
            <span
              aria-hidden="true"
              className={cn('h-1 rounded-full transition-colors', state === 'upcoming' ? 'bg-outline-variant' : 'bg-primary')}
            />
            <span
              className={cn(
                'flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide',
                state === 'upcoming' ? 'text-on-surface-variant' : 'text-primary',
              )}
            >
              {state === 'done' ? <Check className="size-3.5" aria-hidden="true" /> : <span aria-hidden="true">{step}.</span>}
              {label}
              {state === 'done' && <span className="sr-only">(completado)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
