import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { doc, updateDoc } from 'firebase/firestore';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  StickyNote,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  buttonClasses,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Notice,
  Select,
  useConfirm,
  useToast,
} from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { useAppointmentContacts, type AppointmentContact } from '../../hooks/useAppointmentContacts';
import { findOverlappingAppointment, isBusinessDay, isValidTimeValue } from '../../lib/availability';
import {
  formatDateKeyLong,
  formatMonthLong,
  getMonthGridDateKeys,
  getMonthPrefix,
  getTodayDateKey,
  isValidDateKey,
  parseDateKey,
  shiftDateKey,
  shiftDateKeyByMonths,
} from '../../lib/dates';
import { getEmployeeIdWithFallback, resolveEmployeeName } from '../../lib/employees';
import { capitalize, formatCurrency, formatDuration } from '../../lib/format';
import { cn } from '../../lib/utils';
import { buildClientMessage, buildWhatsAppWebUrl } from '../../lib/whatsapp';
import type { Appointment, StudioSettings } from '../../types';
import AppointmentEditor, { type AppointmentSavedResult } from './AppointmentEditor';
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_TONES, pluralize } from './constants';
import MonthCalendar from './MonthCalendar';
import { AdminSectionHeader, ListSkeleton, useEditorState } from './shared';

const STRIP_DAYS = 14;
const PENDING_PREVIEW_COUNT = 3;
const ALL_EMPLOYEES = 'todas';

type CalendarView = 'day' | 'month';

const VIEW_OPTIONS = [
  { id: 'day', label: 'Día', icon: List },
  { id: 'month', label: 'Mes', icon: CalendarDays },
] as const satisfies readonly { id: CalendarView; label: string; icon: typeof List }[];

/** La vista elegida con el selector se recuerda en este dispositivo. */
const VIEW_STORAGE_KEY = 'minimilagros:turnos-vista';

const readStoredView = (): CalendarView => {
  try {
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === 'month' ? 'month' : 'day';
  } catch {
    return 'day';
  }
};

const storeView = (view: CalendarView) => {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Sin almacenamiento (modo privado): la vista se elige de nuevo al volver.
  }
};

const TIME_COLUMN_CLASSES: Record<Appointment['status'], string> = {
  pending: 'bg-pending-container text-pending',
  confirmed: 'bg-confirmed-container text-confirmed',
  cancelled: 'bg-cancelled-container text-cancelled',
};

const STATUS_SUCCESS_MESSAGES: Record<Appointment['status'], string> = {
  pending: 'El turno quedó pendiente.',
  confirmed: 'Turno confirmado.',
  cancelled: 'Turno cancelado.',
};

const sortByDateAndTime = (a: Appointment, b: Appointment) => (
  a.date.localeCompare(b.date)
  || a.startTime.localeCompare(b.startTime)
  || a.clientFirstName.localeCompare(b.clientFirstName, 'es')
);

/** "mié 9/12" */
const formatDateKeyCompact = (dateKey: string) => (
  isValidDateKey(dateKey) ? format(parseDateKey(dateKey), 'EEE d/M', { locale: es }).replace('.', '') : dateKey
);

type DayStats = { active: number; pending: number };

type PeriodStats = DayStats & { confirmedTotal: number };

/** "5 turnos · 2 pendientes · $ 30.000 confirmados" */
const summarizePeriod = ({ active, pending, confirmedTotal }: PeriodStats) => (
  active === 0
    ? 'Sin turnos activos'
    : [
      pluralize(active, 'turno', 'turnos'),
      pending > 0 ? pluralize(pending, 'pendiente', 'pendientes') : '',
      confirmedTotal > 0 ? `${formatCurrency(confirmedTotal)} confirmados` : '',
    ].filter(Boolean).join(' · ')
);

type EditorTarget = { appointment: Appointment | null; date: string };

type AppointmentsTabProps = {
  data: AdminData;
  settings: StudioSettings;
};

export default function AppointmentsTab({ data, settings }: AppointmentsTabProps) {
  const { appointments, appointmentsLoadedSince, ensureAppointmentsSince, employees } = data;
  const confirm = useConfirm();
  const toast = useToast();
  const editor = useEditorState<EditorTarget>();
  const stripRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const scrollToCalendarRef = useRef(false);
  const [view, setView] = useState<CalendarView>(readStoredView);
  const [selectedDate, setSelectedDate] = useState(getTodayDateKey);
  const [employeeFilter, setEmployeeFilter] = useState(ALL_EMPLOYEES);
  const [showAllPending, setShowAllPending] = useState(false);
  const [updating, setUpdating] = useState<{ id: string; status: Appointment['status'] } | null>(null);
  const [actionError, setActionError] = useState('');

  const todayKey = getTodayDateKey();
  const isToday = selectedDate === todayKey;
  const isMonthView = view === 'month';
  const monthPrefix = getMonthPrefix(selectedDate);
  const hasManyEmployees = employees.length > 1;
  const activeFilter = hasManyEmployees && employees.some((employee) => employee.id === employeeFilter)
    ? employeeFilter
    : ALL_EMPLOYEES;

  const visibleAppointments = useMemo(() => (
    activeFilter === ALL_EMPLOYEES
      ? appointments
      : appointments.filter((appointment) => getEmployeeIdWithFallback(appointment) === activeFilter)
  ), [appointments, activeFilter]);

  const dayAppointments = useMemo(() => (
    visibleAppointments
      .filter((appointment) => appointment.date === selectedDate)
      .sort(sortByDateAndTime)
  ), [visibleAppointments, selectedDate]);

  const upcomingPending = useMemo(() => (
    visibleAppointments
      .filter((appointment) => appointment.status === 'pending' && appointment.date >= todayKey)
      .sort(sortByDateAndTime)
  ), [visibleAppointments, todayKey]);

  const statsByDate = useMemo(() => {
    const stats = new Map<string, DayStats>();
    visibleAppointments.forEach((appointment) => {
      if (appointment.status === 'cancelled') return;
      const current = stats.get(appointment.date) ?? { active: 0, pending: 0 };
      current.active += 1;
      if (appointment.status === 'pending') current.pending += 1;
      stats.set(appointment.date, current);
    });
    return stats;
  }, [visibleAppointments]);

  // La tira arranca hoy; si se mira otra fecha fuera de las dos semanas, se centra en esa fecha.
  const stripDateKeys = useMemo(() => {
    const lastStripKey = shiftDateKey(todayKey, STRIP_DAYS - 1);
    const startKey = selectedDate >= todayKey && selectedDate <= lastStripKey ? todayKey : shiftDateKey(selectedDate, -3);
    return Array.from({ length: STRIP_DAYS }, (_, index) => shiftDateKey(startKey, index));
  }, [selectedDate, todayKey]);

  // Primer día de la grilla del mes (puede ser del mes anterior).
  const monthGridStartKey = useMemo(() => getMonthGridDateKeys(`${monthPrefix}-01`)[0], [monthPrefix]);

  // Si se mira una fecha anterior a lo cargado, el panel trae también esos turnos.
  const rangeStartKey = isMonthView ? monthGridStartKey : stripDateKeys[0];
  useEffect(() => {
    ensureAppointmentsSince(rangeStartKey);
  }, [ensureAppointmentsSince, rangeStartKey]);
  const appointmentsLoaded = appointmentsLoadedSince !== null && rangeStartKey >= appointmentsLoadedSince;

  const visiblePending = showAllPending ? upcomingPending : upcomingPending.slice(0, PENDING_PREVIEW_COUNT);
  const contacts = useAppointmentContacts(
    [...(isMonthView ? [] : dayAppointments), ...visiblePending].map((appointment) => appointment.id),
  );

  const dayStats = statsByDate.get(selectedDate) ?? { active: 0, pending: 0 };
  const daySummary = summarizePeriod({
    ...dayStats,
    confirmedTotal: dayAppointments
      .filter((appointment) => appointment.status === 'confirmed')
      .reduce((total, appointment) => total + (Number(appointment.price) || 0), 0),
  });

  const monthSummary = useMemo(() => {
    const stats: PeriodStats = { active: 0, pending: 0, confirmedTotal: 0 };
    visibleAppointments.forEach((appointment) => {
      if (appointment.status === 'cancelled' || getMonthPrefix(appointment.date) !== monthPrefix) return;
      stats.active += 1;
      if (appointment.status === 'pending') stats.pending += 1;
      if (appointment.status === 'confirmed') stats.confirmedTotal += Number(appointment.price) || 0;
    });
    return summarizePeriod(stats);
  }, [visibleAppointments, monthPrefix]);

  // Mantener visible el día elegido dentro de la tira (sin mover la página).
  useEffect(() => {
    const strip = stripRef.current;
    const selectedButton = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !selectedButton) return;

    strip.scrollTo({
      left: selectedButton.offsetLeft - strip.clientWidth / 2 + selectedButton.clientWidth / 2,
      behavior: 'smooth',
    });
  }, [selectedDate, stripDateKeys, view]);

  // Al abrir un día desde el mes, si la página quedó más abajo, volver al encabezado del día.
  useEffect(() => {
    if (!scrollToCalendarRef.current || isMonthView) return;
    scrollToCalendarRef.current = false;

    const calendar = calendarRef.current;
    const headerHeight = document.querySelector('header')?.getBoundingClientRect().height ?? 0;
    if (calendar && calendar.getBoundingClientRect().top < headerHeight) {
      calendar.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [isMonthView]);

  const changeDate = (nextDate: string) => {
    setSelectedDate(isValidDateKey(nextDate) ? nextDate : getTodayDateKey());
    setActionError('');
  };

  const chooseView = (nextView: CalendarView) => {
    setView(nextView);
    storeView(nextView);
  };

  /** Muestra la agenda de ese día (sin cambiar la vista que se recuerda). */
  const openDay = (dateKey: string) => {
    changeDate(dateKey);
    if (isMonthView) {
      scrollToCalendarRef.current = true;
      setView('day');
    }
  };

  const changeStatus = async (appointment: Appointment, status: Appointment['status']) => {
    if (updating) return;
    setActionError('');

    if (status !== 'cancelled') {
      if (!isValidTimeValue(appointment.startTime) || !isValidTimeValue(appointment.endTime)) {
        setActionError('El turno tiene un horario inválido. Editalo antes de cambiar el estado.');
        return;
      }

      const overlapping = findOverlappingAppointment(appointments, {
        date: appointment.date,
        employeeId: getEmployeeIdWithFallback(appointment),
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        excludeId: appointment.id,
      });

      if (overlapping) {
        setActionError(
          `No se puede cambiar el estado: se superpone con el turno de ${overlapping.clientFirstName} ${overlapping.clientLastName} (${overlapping.startTime} a ${overlapping.endTime}).`,
        );
        return;
      }
    } else {
      const proceed = await confirm({
        title: `¿Cancelar el turno de ${appointment.clientFirstName}?`,
        description: `${appointment.serviceName}, ${capitalize(formatDateKeyLong(appointment.date))} a las ${appointment.startTime} hs. El horario vuelve a quedar libre para reservar.`,
        confirmLabel: 'Cancelar turno',
        cancelLabel: 'Volver',
        tone: 'danger',
      });
      if (!proceed) return;
    }

    try {
      setUpdating({ id: appointment.id, status });
      await updateDoc(doc(db, 'appointments', appointment.id), { status });
      toast.success(
        appointment.status === 'cancelled' && status !== 'cancelled'
          ? 'Turno reactivado.'
          : STATUS_SUCCESS_MESSAGES[status],
      );
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `appointments/${appointment.id}`);
      setActionError(getFirestoreErrorMessage(error, 'No se pudo cambiar el estado del turno. Intentá de nuevo.'));
    } finally {
      setUpdating(null);
    }
  };

  const handleSaved = ({ date, created, contactError }: AppointmentSavedResult) => {
    editor.close();
    changeDate(date);
    toast.success(created ? 'Turno creado.' : 'Turno actualizado.');
    if (contactError) toast.error(contactError);
  };

  const buildClientWhatsAppUrl = (appointment: Appointment, contact: AppointmentContact | undefined) => {
    if (!contact?.clientPhone) return null;

    return buildWhatsAppWebUrl(contact.clientPhone, buildClientMessage({
      clientFirstName: appointment.clientFirstName,
      serviceName: appointment.serviceName,
      dateLabel: formatDateKeyLong(appointment.date),
      startTime: appointment.startTime,
      status: appointment.status,
      depositAmount: appointment.depositAmount,
      depositAlias: settings.depositAlias,
    }));
  };

  const renderWhatsAppLink = (appointment: Appointment, compact: boolean) => {
    const url = buildClientWhatsAppUrl(appointment, contacts[appointment.id]);
    if (!url) return null;

    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`WhatsApp a ${appointment.clientFirstName} ${appointment.clientLastName} (${formatDateKeyCompact(appointment.date)}, ${appointment.startTime})`}
        title="Escribirle por WhatsApp"
        className={buttonClasses({
          variant: 'ghost',
          size: compact ? 'sm' : 'md',
          className: compact ? 'px-2.5' : 'max-sm:px-3',
        })}
      >
        <MessageCircle aria-hidden="true" />
        {!compact && <span className="max-sm:sr-only">WhatsApp</span>}
      </a>
    );
  };

  return (
    <div>
      <AdminSectionHeader
        title="Turnos"
        description={isMonthView
          ? 'Tocá un día para ver sus turnos y confirmarlos o editarlos.'
          : 'Confirmá, cancelá o editá los turnos de cada día.'}
        actions={(
          <>
            <div
              role="group"
              aria-label="Vista del calendario"
              className="inline-flex rounded-control border border-outline-variant bg-white p-0.5"
            >
              {VIEW_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = option.id === view;

                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => chooseView(option.id)}
                    className={cn(
                      'inline-flex min-h-[2.375rem] items-center gap-1.5 rounded-[0.625rem] px-3 text-sm font-medium transition-colors [&_svg]:size-4',
                      selected
                        ? 'bg-primary-container text-on-primary-container'
                        : 'text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface',
                    )}
                  >
                    <Icon aria-hidden="true" />
                    {option.label}
                  </button>
                );
              })}
            </div>
            <Button icon={<Plus />} onClick={() => editor.open({ appointment: null, date: selectedDate })}>
              Nuevo turno
            </Button>
          </>
        )}
      />

      {upcomingPending.length > 0 && (
        <Card as="section" padding="none" className="mb-5 overflow-hidden border-pending/30" aria-labelledby="pendientes-titulo">
          <div className="flex items-center gap-2 bg-pending-container px-4 py-3">
            <Clock aria-hidden="true" className="size-4 text-pending" />
            <h2 id="pendientes-titulo" className="font-medium text-on-surface">Pendientes de confirmar</h2>
            <Badge tone="pending" className="ml-auto bg-white">{upcomingPending.length}</Badge>
          </div>
          <ul className="divide-y divide-outline-variant">
            {visiblePending.map((appointment) => {
              const isConfirming = updating?.id === appointment.id && updating.status === 'confirmed';

              return (
                <li key={appointment.id} className="flex items-center gap-2 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => openDay(appointment.date)}
                    className="min-w-0 flex-1 rounded-control py-1 text-left hover:text-primary"
                    title="Ver el día"
                  >
                    <span className="block text-xs font-medium uppercase tracking-wide text-pending">
                      {appointment.date === todayKey ? 'Hoy' : formatDateKeyCompact(appointment.date)} · {appointment.startTime}
                    </span>
                    <span className="block truncate text-sm font-medium text-on-surface">
                      {appointment.clientFirstName} {appointment.clientLastName}
                      <span className="font-normal text-on-surface-variant"> · {appointment.serviceName}</span>
                    </span>
                  </button>
                  {renderWhatsAppLink(appointment, true)}
                  <Button
                    size="sm"
                    loading={isConfirming}
                    disabled={updating !== null}
                    onClick={() => void changeStatus(appointment, 'confirmed')}
                    aria-label={`Confirmar el turno de ${appointment.clientFirstName} ${appointment.clientLastName} (${formatDateKeyCompact(appointment.date)}, ${appointment.startTime})`}
                  >
                    Confirmar
                  </Button>
                </li>
              );
            })}
          </ul>
          {upcomingPending.length > PENDING_PREVIEW_COUNT && (
            <div className="border-t border-outline-variant px-2 py-1.5 text-center">
              <Button variant="ghost" size="sm" onClick={() => setShowAllPending((current) => !current)}>
                {showAllPending ? 'Ver menos' : `Ver los ${upcomingPending.length}`}
              </Button>
            </div>
          )}
        </Card>
      )}

      {isMonthView ? (
        <Card padding="none" className="mb-5 overflow-hidden">
          <div className="flex items-center gap-2 p-3 sm:p-4">
            <IconButton
              label="Mes anterior"
              icon={<ChevronLeft />}
              variant="secondary"
              onClick={() => changeDate(shiftDateKeyByMonths(selectedDate, -1))}
            />
            <div className="min-w-0 flex-1 text-center" aria-live="polite">
              <p className="text-balance font-serif text-lg leading-tight text-primary">
                {capitalize(formatMonthLong(selectedDate))}
              </p>
              <p className="text-xs text-on-surface-variant">{appointmentsLoaded ? monthSummary : 'Cargando turnos…'}</p>
            </div>
            <IconButton
              label="Mes siguiente"
              icon={<ChevronRight />}
              variant="secondary"
              onClick={() => changeDate(shiftDateKeyByMonths(selectedDate, 1))}
            />
          </div>

          <MonthCalendar
            selectedDate={selectedDate}
            todayKey={todayKey}
            appointments={visibleAppointments}
            loaded={appointmentsLoaded}
            onOpenDay={openDay}
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant p-3 sm:p-4">
            <Button variant={isToday ? 'soft' : 'secondary'} disabled={isToday} onClick={() => changeDate(todayKey)}>
              Hoy
            </Button>
            {hasManyEmployees && (
              <Field label="Ver turnos de" hideLabel className="min-w-0 flex-1 sm:w-56 sm:flex-none">
                <Select value={activeFilter} onChange={(event) => setEmployeeFilter(event.target.value)}>
                  <option value={ALL_EMPLOYEES}>Todas las empleadas</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.name}</option>
                  ))}
                </Select>
              </Field>
            )}
            <div className="flex items-center gap-3 text-xs text-on-surface-variant sm:ml-auto">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-[0.2rem] border border-pending/30 bg-pending-container" />
                Pendiente
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-[0.2rem] border border-confirmed/30 bg-confirmed-container" />
                Confirmado
              </span>
            </div>
          </div>
        </Card>
      ) : (
        <div ref={calendarRef} className="scroll-mt-20 md:scroll-mt-32">
          <Card padding="none" className="mb-5 overflow-hidden">
            <div className="flex items-center gap-2 p-3 sm:p-4">
              <IconButton
                label="Día anterior"
                icon={<ChevronLeft />}
                variant="secondary"
                onClick={() => changeDate(shiftDateKey(selectedDate, -1))}
              />
              <div className="min-w-0 flex-1 text-center" aria-live="polite">
                <p className="text-balance font-serif text-lg leading-tight text-primary">
                  {isToday ? 'Hoy, ' : ''}{isToday ? formatDateKeyLong(selectedDate) : capitalize(formatDateKeyLong(selectedDate))}
                </p>
                <p className="text-xs text-on-surface-variant">{appointmentsLoaded ? daySummary : 'Cargando turnos…'}</p>
              </div>
              <IconButton
                label="Día siguiente"
                icon={<ChevronRight />}
                variant="secondary"
                onClick={() => changeDate(shiftDateKey(selectedDate, 1))}
              />
            </div>

            <div
              ref={stripRef}
              className="no-scrollbar flex gap-1.5 overflow-x-auto border-t border-outline-variant px-3 py-3 sm:px-4"
            >
              {stripDateKeys.map((dateKey) => {
                const date = parseDateKey(dateKey);
                const stats = statsByDate.get(dateKey);
                const isSelected = dateKey === selectedDate;
                const isClosed = !isBusinessDay(date);
                const isDayToday = dateKey === todayKey;
                const countLabel = stats ? pluralize(stats.active, 'turno', 'turnos') : 'sin turnos';
                const pendingLabel = stats?.pending ? `, ${pluralize(stats.pending, 'pendiente', 'pendientes')}` : '';

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => changeDate(dateKey)}
                    aria-pressed={isSelected}
                    aria-label={`${capitalize(formatDateKeyLong(dateKey))}${isDayToday ? ' (hoy)' : ''}: ${countLabel}${pendingLabel}`}
                    className={cn(
                      'relative flex min-h-16 min-w-[3.25rem] shrink-0 flex-col items-center justify-center rounded-control border px-1.5 py-1.5 transition-colors',
                      isSelected
                        ? 'border-primary bg-primary text-on-primary shadow-sm'
                        : isClosed
                          ? 'border-transparent bg-surface-container-lowest text-on-surface-variant/60 hover:border-outline-variant'
                          : 'border-outline-variant bg-white text-on-surface hover:border-primary-dim',
                    )}
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-wide">
                      {isDayToday ? 'Hoy' : format(date, 'EEE', { locale: es }).replace('.', '')}
                    </span>
                    <span className="font-serif text-lg leading-tight">{format(date, 'd')}</span>
                    <span
                      className={cn(
                        'mt-0.5 min-w-5 rounded-full px-1 text-[11px] font-semibold leading-4',
                        !stats && 'opacity-0',
                        stats && (isSelected ? 'bg-white/25' : 'bg-primary-container text-on-primary-container'),
                      )}
                      aria-hidden="true"
                    >
                      {stats?.active ?? 0}
                    </span>
                    {stats?.pending ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute right-1 top-1 size-2 rounded-full',
                          isSelected ? 'bg-white' : 'bg-pending',
                        )}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end gap-2 border-t border-outline-variant p-3 sm:p-4">
              <Button variant={isToday ? 'soft' : 'secondary'} disabled={isToday} onClick={() => changeDate(todayKey)}>
                Hoy
              </Button>
              <Field label="Ir a una fecha" hideLabel className="min-w-0 flex-1">
                <Input type="date" value={selectedDate} onChange={(event) => changeDate(event.target.value)} />
              </Field>
              {hasManyEmployees && (
                <Field label="Ver turnos de" hideLabel className="w-full sm:w-56">
                  <Select value={activeFilter} onChange={(event) => setEmployeeFilter(event.target.value)}>
                    <option value={ALL_EMPLOYEES}>Todas las empleadas</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>{employee.name}</option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
          </Card>
        </div>
      )}

      {actionError && <Notice tone="error" className="mb-4">{actionError}</Notice>}

      {isMonthView ? null : !appointmentsLoaded ? (
        <ListSkeleton rows={3} />
      ) : dayAppointments.length === 0 ? (
        <EmptyState
          icon={<CalendarDays />}
          title="No hay turnos para este día"
          description={isToday ? 'Las reservas nuevas aparecen acá al instante.' : 'Elegí otro día en la tira o cargá un turno.'}
          action={(
            <Button variant="secondary" icon={<Plus />} onClick={() => editor.open({ appointment: null, date: selectedDate })}>
              Nuevo turno
            </Button>
          )}
        />
      ) : (
        <ul className="space-y-3">
          {dayAppointments.map((appointment) => {
            const updatingStatus = updating?.id === appointment.id ? updating.status : null;
            const isCancelled = appointment.status === 'cancelled';
            const clientName = `${appointment.clientFirstName} ${appointment.clientLastName}`.trim();
            const notes = contacts[appointment.id]?.notes;

            return (
              <Card as="li" key={appointment.id} padding="none" className="overflow-hidden">
                <div className="flex">
                  <div
                    className={cn(
                      'flex w-[4.5rem] shrink-0 flex-col items-center px-2 py-4 text-center',
                      TIME_COLUMN_CLASSES[appointment.status],
                    )}
                  >
                    <span className="text-lg font-semibold leading-tight">{appointment.startTime}</span>
                    <span className="text-xs opacity-80">{appointment.endTime}</span>
                  </div>
                  <div className="min-w-0 flex-1 px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <p className={cn('font-medium text-on-surface', isCancelled && 'line-through decoration-1')}>
                        {clientName}
                      </p>
                      <Badge tone={APPOINTMENT_STATUS_TONES[appointment.status]}>
                        {APPOINTMENT_STATUS_LABELS[appointment.status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-on-surface">
                      {appointment.serviceName}
                      <span className="text-on-surface-variant"> · {formatDuration(appointment.durationMinutes)}</span>
                    </p>
                    <p className="text-sm text-on-surface-variant">
                      Atiende {resolveEmployeeName(employees, appointment)} · {formatCurrency(appointment.price)}
                      {appointment.depositAmount > 0 ? ` · Seña ${formatCurrency(appointment.depositAmount)}` : ''}
                    </p>
                    {notes && (
                      <p className="mt-2 flex gap-1.5 text-xs text-on-surface-variant">
                        <StickyNote aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        <span className="sr-only">Notas: </span>
                        <span className="line-clamp-2 whitespace-pre-line">{notes}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex gap-2 border-t border-outline-variant px-3 py-2">
                  {appointment.status === 'pending' && (
                    <Button
                      className="flex-1 sm:flex-none"
                      icon={<Check className="max-sm:hidden" />}
                      loading={updatingStatus === 'confirmed'}
                      disabled={updating !== null}
                      onClick={() => void changeStatus(appointment, 'confirmed')}
                    >
                      Confirmar
                    </Button>
                  )}
                  {appointment.status !== 'cancelled' && (
                    <Button
                      variant="secondary"
                      className="flex-1 sm:flex-none"
                      icon={<X className="max-sm:hidden" />}
                      loading={updatingStatus === 'cancelled'}
                      disabled={updating !== null}
                      onClick={() => void changeStatus(appointment, 'cancelled')}
                    >
                      Cancelar
                    </Button>
                  )}
                  {isCancelled && (
                    <Button
                      variant="secondary"
                      className="flex-1 sm:flex-none"
                      icon={<RotateCcw className="max-sm:hidden" />}
                      loading={updatingStatus === 'confirmed'}
                      disabled={updating !== null}
                      onClick={() => void changeStatus(appointment, 'confirmed')}
                    >
                      Reactivar
                    </Button>
                  )}
                  <div className="flex gap-1 sm:ml-auto">
                    {renderWhatsAppLink(appointment, false)}
                    <Button
                      variant="ghost"
                      className="max-sm:px-3"
                      icon={<Pencil />}
                      aria-label={`Editar el turno de las ${appointment.startTime} (${clientName})`}
                      onClick={() => editor.open({ appointment, date: appointment.date })}
                    >
                      <span className="max-sm:sr-only">Editar</span>
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </ul>
      )}

      {editor.state && (
        <AppointmentEditor
          key={editor.state.key}
          open={editor.state.open}
          onClose={editor.close}
          appointment={editor.state.value.appointment}
          initialDate={editor.state.value.date}
          data={data}
          settings={settings}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
