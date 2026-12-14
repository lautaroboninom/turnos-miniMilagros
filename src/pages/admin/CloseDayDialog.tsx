import { useState } from 'react';
import { Button, Field, Input, Sheet } from '../../components/ui';
import { isValidTimeValue, type TimeRange } from '../../lib/availability';
import { formatDateKeyLong } from '../../lib/dates';
import { cn } from '../../lib/utils';

type CloseMode = 'day' | 'range';

const MODE_OPTIONS = [
  { id: 'day', label: 'Todo el día' },
  { id: 'range', label: 'Solo un horario' },
] as const satisfies readonly { id: CloseMode; label: string }[];

type CloseDayDialogProps = {
  open: boolean;
  onClose: () => void;
  dateKey: string;
  /** A quién se le cierra (null = todo el estudio). */
  employeeName: string | null;
  /** Horario de atención: un horario que queda todo afuera no cerraría nada. */
  availabilityWindow: TimeRange;
  /** Turnos activos que quedan adentro del cierre (de todo el día si `range` es null). */
  countActiveAppointments: (range: TimeRange | null) => number;
  /** `range` null = el día entero. */
  onConfirm: (range: TimeRange | null) => void;
};

/** Pregunta si se cierra el día entero o solo un horario. */
export default function CloseDayDialog({
  open,
  onClose,
  dateKey,
  employeeName,
  availabilityWindow,
  countActiveAppointments,
  onConfirm,
}: CloseDayDialogProps) {
  const [mode, setMode] = useState<CloseMode>('day');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');

  const isRange = mode === 'range';
  const rangeComplete = isValidTimeValue(startTime) && isValidTimeValue(endTime);
  const rangeError = !isRange || !rangeComplete
    ? ''
    : startTime >= endTime
      ? 'La hora «Hasta» tiene que ser más tarde que «Desde».'
      : endTime <= availabilityWindow.startTime || startTime >= availabilityWindow.endTime
        ? `Ese horario queda fuera del horario de atención (${availabilityWindow.startTime} a ${availabilityWindow.endTime}).`
        : '';
  const range = isRange && rangeComplete && !rangeError ? { startTime, endTime } : null;
  const canConfirm = !isRange || range !== null;
  const activeCount = isRange ? (range ? countActiveAppointments(range) : 0) : countActiveAppointments(null);
  const dateLabel = formatDateKeyLong(dateKey);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={employeeName ? `¿Cerrar el ${dateLabel} para ${employeeName}?` : `¿Cerrar el ${dateLabel}?`}
      size="sm"
      hideClose
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button data-autofocus disabled={!canConfirm} onClick={() => onConfirm(range)}>
            {isRange ? 'Cerrar horario' : 'Cerrar día'}
          </Button>
        </>
      )}
    >
      <div className="space-y-4 text-sm leading-relaxed text-on-surface-variant">
        <div
          role="group"
          aria-label="Qué cerrar"
          className="grid grid-cols-2 rounded-control border border-outline-variant bg-white p-0.5"
        >
          {MODE_OPTIONS.map((option) => {
            const selected = option.id === mode;

            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setMode(option.id)}
                className={cn(
                  'min-h-[2.375rem] rounded-[0.625rem] px-3 text-sm font-medium transition-colors',
                  selected
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface',
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {isRange && (
          <div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Desde">
                <Input
                  type="time"
                  step={900}
                  aria-invalid={rangeError ? true : undefined}
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                />
              </Field>
              <Field label="Hasta">
                <Input
                  type="time"
                  step={900}
                  aria-invalid={rangeError ? true : undefined}
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                />
              </Field>
            </div>
            {rangeError && <p className="mt-2 text-xs font-medium text-error">{rangeError}</p>}
          </div>
        )}

        <p>
          La web no va a ofrecer turnos{employeeName ? ` con ${employeeName}` : ''} {isRange ? 'en ese horario' : 'ese día'}.
          {' '}Desde el panel vas a poder seguir cargando turnos, y lo podés reabrir cuando quieras.
        </p>
        {activeCount > 0 && (
          <p className="font-medium text-on-surface">
            {isRange ? 'En ese horario ya hay' : 'Ese día ya tiene'}{' '}
            {activeCount === 1
              ? '1 turno activo: no se cancela solo. Avisale a la clienta o reprogramalo.'
              : `${activeCount} turnos activos: no se cancelan solos. Avisales a las clientas o reprogramalos.`}
          </p>
        )}
      </div>
    </Sheet>
  );
}
