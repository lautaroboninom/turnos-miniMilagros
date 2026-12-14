import { Fragment, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { format } from 'date-fns';
import { isBusinessDay, type TimeRange } from '../../lib/availability';
import { formatDateKeyLong, getMonthGridWeeks, getMonthPrefix, parseDateKey } from '../../lib/dates';
import { capitalize, formatTimeCompact, formatTimeRangeCompact, formatTimeRangesLong } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Appointment } from '../../types';
import { pluralize } from './constants';

const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Turnos que se ven en cada día; si hay más, el último lugar dice "+N". */
const MAX_ENTRIES_PER_DAY = 4;

const DETAIL_PANEL_ID = 'mes-detalle-dia';
const DETAIL_HEADING_ID = 'mes-detalle-dia-titulo';

type ActiveStatus = Exclude<Appointment['status'], 'cancelled'>;

const ENTRY_CLASSES: Record<ActiveStatus, string> = {
  pending: 'bg-pending-container text-pending',
  confirmed: 'bg-confirmed-container text-confirmed',
};

const byTimeAndName = (a: Appointment, b: Appointment) => (
  a.startTime.localeCompare(b.startTime) || a.clientFirstName.localeCompare(b.clientFirstName, 'es')
);

type MonthCalendarProps = {
  /** Define el mes que se muestra en la grilla. */
  selectedDate: string;
  /** Día cuyo detalle está desplegado debajo de su renglón, o `null` si está cerrado. */
  expandedDate: string | null;
  todayKey: string;
  /** Turnos ya filtrados por empleada. Los cancelados no se muestran en las celdas (liberan el horario). */
  appointments: Appointment[];
  /** Fechas (YYYY-MM-DD) cerradas desde el panel para la agenda que se mira. */
  closedDates: ReadonlySet<string>;
  /** Horarios cerrados (sin cerrar el día entero) por fecha, para la agenda que se mira. */
  closedRanges: ReadonlyMap<string, readonly TimeRange[]>;
  loaded: boolean;
  onToggleDay: (dateKey: string) => void;
  renderDayDetail: (dateKey: string, headingId: string) => ReactNode;
};

/** Grilla del mes, de lunes a domingo, con resumen desplegable debajo del renglón elegido. */
export default function MonthCalendar({
  selectedDate,
  expandedDate,
  todayKey,
  appointments,
  closedDates,
  closedRanges,
  loaded,
  onToggleDay,
  renderDayDetail,
}: MonthCalendarProps) {
  const detailRef = useRef<HTMLElement>(null);
  const monthPrefix = getMonthPrefix(selectedDate);
  const weeks = useMemo(() => getMonthGridWeeks(`${monthPrefix}-01`), [monthPrefix]);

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

  useEffect(() => {
    if (!expandedDate) return;
    detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [expandedDate]);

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

      {weeks.map((week) => {
        const expandedColumnIndex = expandedDate && getMonthPrefix(expandedDate) === monthPrefix
          ? week.indexOf(expandedDate)
          : -1;
        const isWeekExpanded = expandedColumnIndex !== -1 && expandedDate !== null;

        return (
          <Fragment key={week[0]}>
            <div className="grid grid-cols-7 gap-px border-t border-outline-variant bg-outline-variant">
              {week.map((dateKey) => {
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
                const isExpanded = dateKey === expandedDate;
                const isDayOff = closedDates.has(dateKey);
                const isClosed = isDayOff || !isBusinessDay(date);
                const dayClosedRanges = isDayOff ? [] : closedRanges.get(dateKey) ?? [];
                const closureLabel = isDayOff
                  ? ', cerrado'
                  : dayClosedRanges.length > 0 ? `, cerrado ${formatTimeRangesLong(dayClosedRanges)}` : '';
                const countLabel = !loaded
                  ? ''
                  : `: ${dayAppointments.length > 0 ? pluralize(dayAppointments.length, 'turno', 'turnos') : 'sin turnos'}${
                    pendingCount > 0 ? `, ${pluralize(pendingCount, 'pendiente', 'pendientes')}` : ''
                  }`;

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => onToggleDay(dateKey)}
                    aria-expanded={isExpanded}
                    aria-controls={isExpanded ? DETAIL_PANEL_ID : undefined}
                    aria-current={isToday ? 'date' : undefined}
                    aria-label={`${capitalize(formatDateKeyLong(dateKey))}${isToday ? ' (hoy)' : ''}${closureLabel}${countLabel}. ${
                      isExpanded ? 'Ocultar turnos del día' : 'Ver turnos del día'
                    }`}
                    className={cn(
                      'flex min-h-[5.5rem] min-w-0 flex-col gap-0.5 p-0.5 text-left transition-colors sm:min-h-28 sm:p-1.5',
                      'hover:bg-surface-container-highest focus-visible:relative focus-visible:z-10 focus-visible:-outline-offset-2',
                      isExpanded
                        ? 'bg-primary-container/25 ring-1 ring-inset ring-primary/60'
                        : isClosed
                          ? 'bg-surface-container-lowest'
                          : 'bg-white',
                    )}
                  >
                    <span className="flex justify-end">
                      <span
                        className={cn(
                          'inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold',
                          isToday
                            ? 'bg-primary text-on-primary'
                            : isExpanded
                              ? 'text-primary'
                              : isClosed
                                ? 'text-on-surface-variant/60'
                                : 'text-on-surface',
                        )}
                      >
                        {dayNumber}
                      </span>
                    </span>

                    {(isDayOff || dayClosedRanges.length > 0) && (
                      <span
                        aria-hidden="true"
                        className="rounded-[0.3rem] bg-warning-container px-0.5 text-center text-[10px] font-semibold leading-tight text-warning sm:px-1 sm:text-[11px]"
                      >
                        Cerrado
                        {dayClosedRanges.map((range, index) => (
                          <Fragment key={range.startTime}>
                            {index > 0 ? ',' : ''}{' '}
                            <span className="whitespace-nowrap">{formatTimeRangeCompact(range.startTime, range.endTime)}</span>
                          </Fragment>
                        ))}
                      </span>
                    )}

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

            {isWeekExpanded && (
              <section
                id={DETAIL_PANEL_ID}
                ref={detailRef}
                aria-labelledby={DETAIL_HEADING_ID}
                className="relative z-10 border-t border-primary-dim bg-surface-container-lowest"
              >
                <div aria-hidden="true" className="pointer-events-none grid grid-cols-7">
                  <span
                    style={{ gridColumnStart: expandedColumnIndex + 1 }}
                    className="flex justify-center"
                  >
                    <span className="-mt-[5px] size-2 rotate-45 border-l border-t border-primary-dim bg-surface-container-lowest" />
                  </span>
                </div>
                <div key={expandedDate} className="animate-day-expand px-2.5 pb-2.5 pt-1 sm:px-3.5 sm:pb-3">
                  {renderDayDetail(expandedDate, DETAIL_HEADING_ID)}
                </div>
              </section>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
