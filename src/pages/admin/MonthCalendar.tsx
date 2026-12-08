import { useMemo } from 'react';
import { format } from 'date-fns';
import { isBusinessDay } from '../../lib/availability';
import { formatDateKeyLong, getMonthGridDateKeys, getMonthPrefix, parseDateKey } from '../../lib/dates';
import { capitalize, formatTimeCompact } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Appointment } from '../../types';
import { pluralize } from './constants';

const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Turnos que se ven en cada día; si hay más, el último lugar dice "+N". */
const MAX_ENTRIES_PER_DAY = 4;

type ActiveStatus = Exclude<Appointment['status'], 'cancelled'>;

const ENTRY_CLASSES: Record<ActiveStatus, string> = {
  pending: 'bg-pending-container text-pending',
  confirmed: 'bg-confirmed-container text-confirmed',
};

const byTimeAndName = (a: Appointment, b: Appointment) => (
  a.startTime.localeCompare(b.startTime) || a.clientFirstName.localeCompare(b.clientFirstName, 'es')
);

type MonthCalendarProps = {
  /** Día elegido: define el mes que se muestra y queda marcado en la grilla. */
  selectedDate: string;
  todayKey: string;
  /** Turnos ya filtrados por empleada. Los cancelados no se muestran (liberan el horario). */
  appointments: Appointment[];
  loaded: boolean;
  onOpenDay: (dateKey: string) => void;
};

/** Grilla del mes, de lunes a domingo, con el nombre y la hora de cada turno. */
export default function MonthCalendar({ selectedDate, todayKey, appointments, loaded, onOpenDay }: MonthCalendarProps) {
  const monthPrefix = getMonthPrefix(selectedDate);
  const dateKeys = useMemo(() => getMonthGridDateKeys(`${monthPrefix}-01`), [monthPrefix]);

  const appointmentsByDate = useMemo(() => {
    const grouped = new Map<string, Appointment[]>();
    appointments.forEach((appointment) => {
      if (appointment.status === 'cancelled' || getMonthPrefix(appointment.date) !== monthPrefix) return;
      const dayAppointments = grouped.get(appointment.date) ?? [];
      dayAppointments.push(appointment);
      grouped.set(appointment.date, dayAppointments);
    });
    grouped.forEach((dayAppointments) => dayAppointments.sort(byTimeAndName));
    return grouped;
  }, [appointments, monthPrefix]);

  return (
    <div>
      <div
        aria-hidden="true"
        className="grid grid-cols-7 border-t border-outline-variant bg-surface-container-lowest"
      >
        {WEEKDAY_LABELS.map((label) => (
          <span
            key={label}
            className="py-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant sm:text-[11px]"
          >
            {label}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-px border-t border-outline-variant bg-outline-variant">
        {dateKeys.map((dateKey) => {
          const date = parseDateKey(dateKey);
          const dayNumber = format(date, 'd');

          if (getMonthPrefix(dateKey) !== monthPrefix) {
            return (
              <div
                key={dateKey}
                aria-hidden="true"
                className="min-h-[5.5rem] bg-surface-container-lowest p-1 text-right text-xs text-on-surface-variant/35 sm:min-h-28 sm:p-1.5"
              >
                <span className="inline-flex size-6 items-center justify-center">{dayNumber}</span>
              </div>
            );
          }

          const dayAppointments = loaded ? appointmentsByDate.get(dateKey) ?? [] : [];
          const pendingCount = dayAppointments.filter((appointment) => appointment.status === 'pending').length;
          const overflow = dayAppointments.length > MAX_ENTRIES_PER_DAY;
          const shownAppointments = overflow
            ? dayAppointments.slice(0, MAX_ENTRIES_PER_DAY - 1)
            : dayAppointments;
          const isToday = dateKey === todayKey;
          const isSelected = dateKey === selectedDate;
          const isClosed = !isBusinessDay(date);
          const countLabel = !loaded
            ? ''
            : `: ${dayAppointments.length > 0 ? pluralize(dayAppointments.length, 'turno', 'turnos') : 'sin turnos'}${
              pendingCount > 0 ? `, ${pluralize(pendingCount, 'pendiente', 'pendientes')}` : ''
            }`;

          return (
            <button
              key={dateKey}
              type="button"
              onClick={() => onOpenDay(dateKey)}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${capitalize(formatDateKeyLong(dateKey))}${isToday ? ' (hoy)' : ''}${countLabel}. Ver el día`}
              className={cn(
                'flex min-h-[5.5rem] min-w-0 flex-col gap-0.5 p-0.5 text-left transition-colors sm:min-h-28 sm:p-1.5',
                'hover:bg-surface-container-highest focus-visible:relative focus-visible:z-10 focus-visible:-outline-offset-2',
                isClosed ? 'bg-surface-container-lowest' : 'bg-white',
                isSelected && 'ring-2 ring-inset ring-primary-dim',
              )}
            >
              <span className="flex justify-end">
                <span
                  className={cn(
                    'inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold',
                    isToday
                      ? 'bg-primary text-on-primary'
                      : isClosed
                        ? 'text-on-surface-variant/60'
                        : 'text-on-surface',
                  )}
                >
                  {dayNumber}
                </span>
              </span>

              {dayAppointments.length > 0 && (
                <span aria-hidden="true" className="flex min-w-0 flex-col gap-0.5">
                  {shownAppointments.map((appointment) => (
                    <span
                      key={appointment.id}
                      className={cn(
                        'hyphens-auto rounded-[0.3rem] px-0.5 text-[11px] leading-tight sm:px-1 sm:text-xs',
                        ENTRY_CLASSES[appointment.status as ActiveStatus],
                      )}
                    >
                      {appointment.clientFirstName.trim() || 'Sin nombre'}{' '}
                      <span className="whitespace-nowrap font-semibold">{formatTimeCompact(appointment.startTime)}</span>
                    </span>
                  ))}
                  {overflow && (
                    <span className="px-0.5 text-[11px] font-semibold leading-tight text-on-surface-variant sm:px-1 sm:text-xs">
                      +{dayAppointments.length - shownAppointments.length} más
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
