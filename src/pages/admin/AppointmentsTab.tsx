import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { doc, updateDoc } from 'firebase/firestore';
import {
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  StickyNote,
  Wallet,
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
  Skeleton,
  useConfirm,
  useToast,
} from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { useAppointmentContacts, type AppointmentContact } from '../../hooks/useAppointmentContacts';
import type { SettingsAutosave } from '../../hooks/useSettingsAutosave';
import { getAppointmentServiceNames } from '../../lib/appointmentServices';
import {
  findOverlappingAppointment,
  isBusinessDay,
  isValidTimeValue,
  timeRangesOverlap,
  type ClosedTimeRange,
  type TimeRange,
} from '../../lib/availability';
import {
  closeDay,
  getClosedDatesForEmployee,
  getClosedRangesForEmployee,
  getClosuresByDate,
  MAX_CLOSED_DAYS,
  reopenClosures,
} from '../../lib/closedDays';
import {
  calculateBillingOverview,
  getRecordedDepositAmount,
  hasRecordedDeposit,
  hasRecordedServicePayment,
} from '../../lib/billing';
import {
  formatDateKeyLong,
  formatMonthLong,
  getMonthDateRange,
  getMonthGridDateKeys,
  getMonthPrefix,
  getTodayDateKey,
  getWeekDateRange,
  isValidDateKey,
  parseDateKey,
  shiftDateKey,
  shiftDateKeyByMonths,
} from '../../lib/dates';
import { getEmployeeIdWithFallback, resolveEmployeeName } from '../../lib/employees';
import { capitalize, formatCurrency, formatTimeRangesLong, joinWithAnd } from '../../lib/format';
import { getAvailabilityWindow } from '../../lib/studioSettings';
import { centerInScroller, cn } from '../../lib/utils';
import { buildClientMessage, buildWhatsAppWebUrl } from '../../lib/whatsapp';
import type { Appointment, ClosedDay } from '../../types';
import AppointmentEditor, { type AppointmentSavedResult } from './AppointmentEditor';
import BillingSummaryCard from './BillingSummaryCard';
import CloseDayDialog from './CloseDayDialog';
import { pluralize } from './constants';
import DayAppointmentList from './DayAppointmentList';
import MonthCalendar from './MonthCalendar';
import PaymentEditor, { type PaymentEditorMode } from './PaymentEditor';
import { AdminSectionHeader, ListSkeleton, useEditorState } from './shared';

const STRIP_DAYS = 14;
const PENDING_PREVIEW_COUNT = 3;
const ALL_EMPLOYEES = 'todas';

type CalendarView = 'day' | 'month';

const VIEW_OPTIONS = [
  { id: 'day', label: 'Día', icon: List },
  { id: 'month', label: 'Mes', icon: CalendarDays },
] as const satisfies readonly { id: CalendarView; label: string; icon: typeof List }[];

const COMPACT_TIME_CLASSES: Record<Appointment['status'], string> = {
  pending: 'bg-pending-container text-pending',
  confirmed: 'bg-confirmed-container text-confirmed',
  cancelled: 'bg-cancelled-container text-cancelled line-through',
};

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

type PeriodStats = DayStats & { projectedTotal: number; realTotal: number };

/** "5 turnos · 2 pendientes · $ 30.000 proyectados · $ 15.000 cobrados" */
const summarizePeriod = ({ active, pending, projectedTotal, realTotal }: PeriodStats) => (
  active === 0 && realTotal === 0
    ? 'Sin turnos activos'
    : [
      active > 0 ? pluralize(active, 'turno', 'turnos') : 'Sin turnos activos',
      pending > 0 ? pluralize(pending, 'pendiente', 'pendientes') : '',
      projectedTotal > 0 ? `${formatCurrency(projectedTotal)} proyectados` : '',
      realTotal > 0 ? `${formatCurrency(realTotal)} cobrados` : '',
    ].filter(Boolean).join(' · ')
);

type EditorTarget = { appointment: Appointment | null; date: string };

type PaymentEditorTarget = { appointment: Appointment; mode: PaymentEditorMode };

/** Aviso de un cierre: el día entero o un horario. */
type ClosureNotice = {
  key: string;
  title: string;
  description: string;
  /** Cierres que deshace "Reabrir". */
  closures: ClosedDay[];
  /** Empleadas que no atienden (null = todo el estudio). */
  closedEmployeeIds: string[] | null;
  /** Horario cerrado (null = el día entero). */
  range: TimeRange | null;
};

/** Día y agenda que se cierran desde el diálogo. */
type CloseDayTarget = {
  dateKey: string;
  /** null = todo el estudio. */
  employeeId: string | null;
  employeeName: string | null;
};

type AppointmentsTabProps = {
  data: AdminData;
  autosave: SettingsAutosave;
};

export default function AppointmentsTab({ data, autosave }: AppointmentsTabProps) {
  const { draft: settings, commitDraft, updateDraft, loaded: settingsLoaded } = autosave;
  const {
    appointments,
    appointmentsLoadedSince,
    billingByAppointment,
    billingLoadedSince,
    ensureAppointmentsSince,
    employees,
  } = data;
  const confirm = useConfirm();
  const toast = useToast();
  const editor = useEditorState<EditorTarget>();
  const paymentEditor = useEditorState<PaymentEditorTarget>();
  const closeDayDialog = useEditorState<CloseDayTarget>();
  const stripRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const scrollToCalendarRef = useRef(false);
  const [view, setView] = useState<CalendarView>(readStoredView);
  const [selectedDate, setSelectedDate] = useState(getTodayDateKey);
  const [expandedMonthDate, setExpandedMonthDate] = useState<string | null>(null);
  const [employeeFilter, setEmployeeFilter] = useState(ALL_EMPLOYEES);
  const [showAllPending, setShowAllPending] = useState(false);
  const [updating, setUpdating] = useState<{ id: string; status: Appointment['status'] } | null>(null);
  const [closureSaving, setClosureSaving] = useState(false);
  const [actionError, setActionError] = useState('');

  const todayKey = getTodayDateKey();
  const isToday = selectedDate === todayKey;
  const isMonthView = view === 'month';
  const monthPrefix = getMonthPrefix(selectedDate);
  const activeExpandedDate = isMonthView && expandedMonthDate && getMonthPrefix(expandedMonthDate) === monthPrefix
    ? expandedMonthDate
    : null;
  const detailDate = isMonthView ? activeExpandedDate : selectedDate;
  const isTodayExpandedInMonth = isToday && activeExpandedDate === todayKey;

  const hasManyEmployees = employees.length > 1;
  const activeFilter = hasManyEmployees && employees.some((employee) => employee.id === employeeFilter)
    ? employeeFilter
    : ALL_EMPLOYEES;

  const visibleAppointments = useMemo(() => (
    activeFilter === ALL_EMPLOYEES
      ? appointments
      : appointments.filter((appointment) => getEmployeeIdWithFallback(appointment) === activeFilter)
  ), [appointments, activeFilter]);

  const detailAppointments = useMemo(() => (
    detailDate === null
      ? []
      : visibleAppointments
        .filter((appointment) => appointment.date === detailDate)
        .sort(sortByDateAndTime)
  ), [visibleAppointments, detailDate]);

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

  // Para calcular semana (desde el lunes) y mes completos, el panel trae desde la fecha más antigua necesaria.
  const requiredStartKey = useMemo(() => {
    const candidates = [
      isMonthView ? monthGridStartKey : stripDateKeys[0],
      getMonthDateRange(selectedDate).start,
    ];
    if (detailDate) {
      candidates.push(getWeekDateRange(detailDate).start);
    }
    return candidates.sort()[0];
  }, [isMonthView, monthGridStartKey, stripDateKeys, selectedDate, detailDate]);

  useEffect(() => {
    ensureAppointmentsSince(requiredStartKey);
  }, [ensureAppointmentsSince, requiredStartKey]);
  const appointmentsLoaded = appointmentsLoadedSince !== null && requiredStartKey >= appointmentsLoadedSince;
  const billingLoaded = appointmentsLoaded && billingLoadedSince !== null && requiredStartKey >= billingLoadedSince;

  const visiblePending = showAllPending ? upcomingPending : upcomingPending.slice(0, PENDING_PREVIEW_COUNT);
  const rawContacts = useAppointmentContacts(
    [...detailAppointments, ...visiblePending].map((appointment) => appointment.id),
  );
  const contacts = useMemo(
    () => ({ ...rawContacts, ...billingByAppointment }),
    [rawContacts, billingByAppointment],
  );

  const billingOverview = useMemo(() => calculateBillingOverview({
    dayDateKey: detailDate,
    monthDateKey: selectedDate,
    appointments: visibleAppointments,
    billingById: contacts,
  }), [detailDate, selectedDate, visibleAppointments, contacts]);

  const filteredEmployeeName = useMemo(() => (
    activeFilter === ALL_EMPLOYEES
      ? null
      : employees.find((employee) => employee.id === activeFilter)?.name ?? null
  ), [activeFilter, employees]);

  // Días y horarios cerrados. Mirando a una sola empleada, cuentan los del estudio y los de ella;
  // mirando a todas, solo los de todo el estudio.
  const closureEmployeeId = activeFilter === ALL_EMPLOYEES ? null : activeFilter;
  const closuresByDate = useMemo(() => getClosuresByDate(settings.closedDays), [settings.closedDays]);
  const closedDateKeys = useMemo(
    () => new Set(getClosedDatesForEmployee(settings.closedDays, closureEmployeeId)),
    [settings.closedDays, closureEmployeeId],
  );
  const closedRangesByDate = useMemo(() => {
    const rangesByDate = new Map<string, ClosedTimeRange[]>();
    getClosedRangesForEmployee(settings.closedDays, closureEmployeeId).forEach((range) => {
      rangesByDate.set(range.date, [...(rangesByDate.get(range.date) ?? []), range]);
    });
    return rangesByDate;
  }, [settings.closedDays, closureEmployeeId]);

  /** Un aviso por cierre de ese día, cada uno con lo que reabre su botón. */
  const describeClosures = (dateKey: string): ClosureNotice[] => {
    const closure = closuresByDate.get(dateKey);
    if (!closure) return [];

    if (closure.studio) {
      return [{
        key: 'estudio',
        title: 'Día cerrado',
        description: 'La web no ofrece turnos este día.',
        closures: [{ date: dateKey }],
        closedEmployeeIds: null,
        range: null,
      }];
    }

    const notices: ClosureNotice[] = [];

    // Empleadas que no atienden en todo el día (mirando a una sola, solo ella).
    const dayOffEmployees = employees.filter((employee) => (
      closure.employeeIds.includes(employee.id)
      && (closureEmployeeId === null || employee.id === closureEmployeeId)
    ));
    if (dayOffEmployees.length > 0) {
      notices.push({
        key: 'empleadas',
        title: `${joinWithAnd(dayOffEmployees.map((employee) => employee.name))} no ${dayOffEmployees.length === 1 ? 'atiende' : 'atienden'} este día`,
        description: 'La web no ofrece sus turnos este día.',
        closures: dayOffEmployees.map((employee) => ({ date: dateKey, employeeId: employee.id })),
        closedEmployeeIds: dayOffEmployees.map((employee) => employee.id),
        range: null,
      });
    }

    closure.ranges.forEach((entry) => {
      const range = { startTime: entry.startTime, endTime: entry.endTime };
      const rangeLabel = formatTimeRangesLong([range]);

      if (!entry.employeeId) {
        notices.push({
          key: `estudio-${range.startTime}`,
          title: `Cerrado ${rangeLabel}`,
          description: 'La web no ofrece turnos en ese horario.',
          closures: [entry],
          closedEmployeeIds: null,
          range,
        });
        return;
      }

      if (closureEmployeeId !== null && entry.employeeId !== closureEmployeeId) return;
      const employee = employees.find((candidate) => candidate.id === entry.employeeId);
      if (!employee) return;

      notices.push({
        key: `${employee.id}-${range.startTime}`,
        title: `${employee.name} no atiende ${rangeLabel}`,
        description: 'La web no ofrece sus turnos en ese horario.',
        closures: [entry],
        closedEmployeeIds: [employee.id],
        range,
      });
    });

    return notices;
  };

  /** Turnos activos de ese día (en la agenda que se mira) que caen en el cierre. */
  const countActiveAppointments = (
    dateKey: string,
    range: TimeRange | null,
    employeeIds: string[] | null = null,
  ) => visibleAppointments.filter((appointment) => (
    appointment.date === dateKey
    && appointment.status !== 'cancelled'
    && (employeeIds === null || employeeIds.includes(getEmployeeIdWithFallback(appointment)))
    && (range === null || timeRangesOverlap(appointment, range))
  )).length;

  /** Se puede cerrar desde hoy en adelante, si se atiende ese día y todavía no está cerrado. */
  const canCloseDay = (dateKey: string) => (
    settingsLoaded
    && dateKey >= todayKey
    && isBusinessDay(parseDateKey(dateKey))
    && !closedDateKeys.has(dateKey)
  );

  const detailStats = detailDate ? (statsByDate.get(detailDate) ?? { active: 0, pending: 0 }) : { active: 0, pending: 0 };
  const detailSummary = summarizePeriod({
    ...detailStats,
    projectedTotal: billingOverview.day?.projectedTotal ?? 0,
    realTotal: billingOverview.day?.realTotal ?? 0,
  });

  const monthSummary = useMemo(() => {
    let active = 0;
    let pending = 0;
    visibleAppointments.forEach((appointment) => {
      if (appointment.status === 'cancelled' || getMonthPrefix(appointment.date) !== monthPrefix) return;
      active += 1;
      if (appointment.status === 'pending') pending += 1;
    });
    return summarizePeriod({
      active,
      pending,
      projectedTotal: billingOverview.month.projectedTotal,
      realTotal: billingOverview.month.realTotal,
    });
  }, [visibleAppointments, monthPrefix, billingOverview.month.projectedTotal, billingOverview.month.realTotal]);

  // Mantener visible el día elegido dentro de la tira (sin mover la página).
  useEffect(() => {
    const strip = stripRef.current;
    const selectedButton = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !selectedButton) return;

    centerInScroller(strip, selectedButton);
  }, [selectedDate, stripDateKeys, view]);

  // Al saltar desde un día del mes a la vista Día, si la página quedó más abajo, volver al encabezado del día.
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

  const changeMonth = (amount: number) => {
    changeDate(shiftDateKeyByMonths(selectedDate, amount));
    setExpandedMonthDate(null);
  };

  const chooseView = (nextView: CalendarView) => {
    setView(nextView);
    storeView(nextView);
    setActionError('');
  };

  /** Despliega u oculta el resumen de turnos de ese día debajo de su renglón. */
  const toggleMonthDay = (dateKey: string) => {
    setActionError('');
    if (activeExpandedDate === dateKey) {
      setExpandedMonthDate(null);
      return;
    }
    setSelectedDate(dateKey);
    setExpandedMonthDate(dateKey);
  };

  const closeMonthDay = () => {
    setExpandedMonthDate(null);
    setActionError('');
  };

  /** Muestra ese día respetando la vista activa (en Mes lo despliega en su renglón; en Día lo selecciona). */
  const openDay = (dateKey: string) => {
    changeDate(dateKey);
    if (isMonthView) {
      setExpandedMonthDate(dateKey);
    }
  };

  /** Abre la vista detallada por día en esa fecha (sin pisar la vista preferida guardada). */
  const openDayView = (dateKey: string) => {
    changeDate(dateKey);
    scrollToCalendarRef.current = true;
    setView('day');
  };

  const validateCanActivate = (appointment: Appointment) => {
    if (!isValidTimeValue(appointment.startTime) || !isValidTimeValue(appointment.endTime)) {
      setActionError('El turno tiene un horario inválido. Editalo antes de cambiar el estado.');
      return false;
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
      return false;
    }

    return true;
  };

  const changeStatus = async (appointment: Appointment, status: Appointment['status']) => {
    if (updating) return;
    setActionError('');

    if (status !== 'cancelled') {
      if (!validateCanActivate(appointment)) return;

      // Si es una reserva pendiente con seña sugerida y todavía no tiene seña registrada,
      // ofrecemos confirmarla registrando (o no) la seña en un paso.
      if (
        status === 'confirmed'
        && appointment.status === 'pending'
        && appointment.depositAmount > 0
        && !hasRecordedDeposit(contacts[appointment.id])
      ) {
        paymentEditor.open({ appointment, mode: 'confirm-deposit' });
        return;
      }
    } else {
      const contact = contacts[appointment.id];
      const depositNote = hasRecordedDeposit(contact)
        ? ` Tiene una seña cobrada de ${formatCurrency(getRecordedDepositAmount(contact))} (si la devolviste, podés quitarla desde Editar seña).`
        : '';
      const proceed = await confirm({
        title: `¿Cancelar el turno de ${appointment.clientFirstName}?`,
        description: `${appointment.serviceName}, ${capitalize(formatDateKeyLong(appointment.date))} a las ${appointment.startTime} hs. El horario vuelve a quedar libre para reservar.${depositNote}`,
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

  /** Guarda ya la lista de días cerrados; si no se puede, el calendario vuelve a como estaba. */
  const saveClosedDays = async (change: (closedDays: ClosedDay[]) => ClosedDay[], successMessage: string) => {
    if (closureSaving) return;
    setActionError('');

    if (change(settings.closedDays ?? []).length > MAX_CLOSED_DAYS) {
      setActionError('Ya hay demasiados días cerrados guardados. Reabrí alguno que no haga falta y probá de nuevo.');
      return;
    }

    setClosureSaving(true);
    let previous: ClosedDay[] = [];

    try {
      const result = await commitDraft((draft) => {
        previous = draft.closedDays ?? [];
        return { ...draft, closedDays: change(previous) };
      });

      if (result.saved) {
        toast.success(successMessage);
        return;
      }

      updateDraft((draft) => ({ ...draft, closedDays: previous }));
      setActionError(result.errorMessage);
    } finally {
      setClosureSaving(false);
    }
  };

  /** Pregunta si se cierra el día entero o solo un horario (para la agenda que se mira). */
  const handleCloseDay = (dateKey: string) => {
    if (closureSaving) return;
    setActionError('');
    closeDayDialog.open({
      dateKey,
      employeeId: closureEmployeeId,
      employeeName: closureEmployeeId ? filteredEmployeeName : null,
    });
  };

  const confirmCloseDay = async ({ dateKey, employeeId }: CloseDayTarget, range: TimeRange | null) => {
    closeDayDialog.close();
    await saveClosedDays(
      (closedDays) => closeDay(closedDays, dateKey, employeeId, todayKey, range),
      range
        ? `Horario cerrado: la web ya no ofrece turnos ${formatTimeRangesLong([range])}.`
        : 'Día cerrado: la web ya no ofrece turnos.',
    );
  };

  const handleReopen = (notice: ClosureNotice) => saveClosedDays(
    (closedDays) => reopenClosures(closedDays, notice.closures),
    notice.range
      ? 'Horario reabierto: la web vuelve a ofrecer esos turnos.'
      : 'Día reabierto: la web vuelve a ofrecer turnos.',
  );

  const handlePaymentSaved = ({ message, warning }: { message: string; warning?: string }) => {
    paymentEditor.close();
    toast.success(message);
    if (warning) toast.error(warning);
  };

  const handleSaved = ({ date, created, contactError }: AppointmentSavedResult) => {
    editor.close();
    changeDate(date);
    if (isMonthView) setExpandedMonthDate(date);
    toast.success(created ? 'Turno creado.' : 'Turno actualizado.');
    if (contactError) toast.error(contactError);
  };

  const buildClientWhatsAppUrl = (appointment: Appointment, contact: AppointmentContact | undefined) => {
    if (!contact?.clientPhone) return null;

    return buildWhatsAppWebUrl(contact.clientPhone, buildClientMessage({
      clientFirstName: appointment.clientFirstName,
      serviceName: appointment.serviceName,
      serviceNames: getAppointmentServiceNames(appointment),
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

  /** Recordatorio de los turnos que quedaron adentro de un cierre (no se cancelan solos). */
  const describeClosedDayAppointments = (dateKey: string, { closedEmployeeIds, range }: ClosureNotice) => {
    if (!appointmentsLoaded || dateKey < todayKey) return '';

    const activeCount = countActiveAppointments(dateKey, range, closedEmployeeIds);
    const where = range ? ' en ese horario' : '';

    if (activeCount === 0) return '';
    return activeCount === 1
      ? `Queda 1 turno activo${where}: avisale a la clienta o reprogramalo.`
      : `Quedan ${activeCount} turnos activos${where}: avisales a las clientas o reprogramalos.`;
  };

  const renderMonthDayDetail = (dateKey: string, headingId: string) => {
    const isDetailToday = dateKey === todayKey;
    const closureNotices = describeClosures(dateKey);
    const showEmployee = hasManyEmployees && activeFilter === ALL_EMPLOYEES;
    const compactSummary = !appointmentsLoaded
      ? 'Cargando…'
      : detailStats.active === 0
        ? 'Sin turnos'
        : `${pluralize(detailStats.active, 'turno', 'turnos')}${
          detailStats.pending > 0 ? ` · ${detailStats.pending} pend.` : ''
        }`;

    return (
      <div>
        <div className="flex items-center gap-2">
          <h3 id={headingId} className="min-w-0 flex-1 font-sans text-xs font-normal leading-snug text-on-surface-variant sm:text-[13px]">
            <button
              type="button"
              onClick={() => openDayView(dateKey)}
              title="Ver este día en detalle"
              className="inline rounded font-semibold text-primary underline decoration-primary/45 underline-offset-2 transition-colors hover:text-primary/80 hover:decoration-primary"
            >
              {isDetailToday ? `Hoy, ${formatDateKeyLong(dateKey)}` : capitalize(formatDateKeyLong(dateKey))}
              <ChevronRight aria-hidden="true" className="ml-0.5 inline size-3.5 -translate-y-px" />
            </button>
            <span className="whitespace-nowrap"> · {compactSummary}</span>
          </h3>
          {canCloseDay(dateKey) && (
            <button
              type="button"
              disabled={closureSaving || !appointmentsLoaded}
              onClick={() => handleCloseDay(dateKey)}
              aria-label={closureEmployeeId && filteredEmployeeName ? `Cerrar el día para ${filteredEmployeeName}` : 'Cerrar el día'}
              title="Cerrar el día entero o un horario: la web no ofrece esos turnos"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-outline-variant bg-white px-2 text-xs font-medium text-on-surface transition-colors hover:border-primary-dim hover:text-primary disabled:pointer-events-none disabled:opacity-50"
            >
              {closureSaving ? (
                <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <CalendarOff aria-hidden="true" className="size-3.5" />
              )}
              <span className="max-sm:sr-only">Cerrar día</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => editor.open({ appointment: null, date: dateKey })}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-outline-variant bg-white px-2 text-xs font-medium text-on-surface transition-colors hover:border-primary-dim hover:text-primary"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            Agendar
          </button>
          <button
            type="button"
            onClick={closeMonthDay}
            aria-label="Cerrar detalle del día"
            title="Cerrar"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-highest hover:text-on-surface"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        {closureNotices.map((notice) => {
          const closedAppointmentsNote = describeClosedDayAppointments(dateKey, notice);

          return (
            <div
              key={notice.key}
              role="status"
              className="mt-2 flex items-center gap-2 rounded-md bg-warning-container px-2.5 py-1.5 text-xs leading-snug text-warning"
            >
              <CalendarOff aria-hidden="true" className="size-3.5 shrink-0" />
              <p className="min-w-0 flex-1">
                <span className="font-semibold">{notice.title}.</span> {notice.description}
                {closedAppointmentsNote ? ` ${closedAppointmentsNote}` : ''}
              </p>
              {dateKey >= todayKey && (
                <button
                  type="button"
                  disabled={closureSaving}
                  onClick={() => void handleReopen(notice)}
                  aria-label={notice.range ? `Reabrir ${formatTimeRangesLong([notice.range])}` : undefined}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-warning/30 bg-white px-2 text-xs font-medium text-on-surface transition-colors hover:border-warning/60 disabled:pointer-events-none disabled:opacity-50"
                >
                  {closureSaving && <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />}
                  Reabrir
                </button>
              )}
            </div>
          );
        })}

        {actionError && <Notice tone="error" className="mt-2">{actionError}</Notice>}

        {!appointmentsLoaded ? (
          <Skeleton className="mt-2 h-8 w-full rounded-md" />
        ) : detailAppointments.length > 0 ? (
          <ul className="mt-2 divide-y divide-outline-variant/80 overflow-hidden rounded-[0.625rem] border border-outline-variant bg-white">
            {detailAppointments.map((appointment) => {
              const updatingStatus = updating?.id === appointment.id ? updating.status : null;
              const isCancelled = appointment.status === 'cancelled';
              const clientName = `${appointment.clientFirstName} ${appointment.clientLastName}`.trim();
              const contact = contacts[appointment.id];
              const notes = contact?.notes;
              const hasServiceCharge = !isCancelled && hasRecordedServicePayment(contact);
              const whatsappUrl = buildClientWhatsAppUrl(appointment, contact);

              return (
                <li key={appointment.id} className="flex items-center gap-2 px-2.5 py-1.5">
                  <span
                    className={cn(
                      'w-11 shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-semibold tabular-nums',
                      COMPACT_TIME_CLASSES[appointment.status],
                    )}
                  >
                    {appointment.startTime}
                  </span>

                  <button
                    type="button"
                    onClick={() => editor.open({ appointment, date: appointment.date })}
                    title={notes ? `Notas: ${notes}` : 'Ver o editar turno'}
                    className="min-w-0 flex-1 rounded text-left transition-colors hover:text-primary"
                  >
                    <span
                      className={cn(
                        'block truncate text-xs font-medium leading-tight text-on-surface sm:text-[13px]',
                        isCancelled && 'text-on-surface-variant line-through',
                      )}
                    >
                      {clientName}
                      {notes && (
                        <StickyNote
                          aria-label="Tiene notas"
                          className="ml-1 inline size-3 -translate-y-px text-on-surface-variant/70"
                        />
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] leading-tight text-on-surface-variant sm:text-xs">
                      {appointment.serviceName}
                      {showEmployee ? ` · ${resolveEmployeeName(employees, appointment)}` : ''}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {appointment.status === 'pending' && (
                      <button
                        type="button"
                        disabled={updating !== null}
                        onClick={() => void changeStatus(appointment, 'confirmed')}
                        aria-label={`Confirmar el turno de ${clientName} (${appointment.startTime})`}
                        className="mr-0.5 inline-flex h-6 items-center gap-1 rounded-md bg-primary px-2 text-[11px] font-medium text-on-primary transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
                      >
                        {updatingStatus === 'confirmed' ? (
                          <LoaderCircle aria-hidden="true" className="size-3 animate-spin" />
                        ) : (
                          'Confirmar'
                        )}
                      </button>
                    )}

                    {appointment.status === 'confirmed' && (
                      <button
                        type="button"
                        disabled={updating !== null}
                        onClick={() => paymentEditor.open({ appointment, mode: 'charge' })}
                        aria-label={`${hasServiceCharge ? 'Editar cobro' : 'Registrar cobro'} de ${clientName} (${appointment.startTime})`}
                        title={hasServiceCharge ? 'Editar cobro' : 'Registrar cobro'}
                        className={cn(
                          'mr-0.5 inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
                          hasServiceCharge
                            ? 'bg-confirmed-container text-confirmed hover:bg-confirmed-container/75'
                            : 'bg-primary text-on-primary hover:bg-primary/90',
                        )}
                      >
                        <Wallet aria-hidden="true" className="size-3" />
                        {hasServiceCharge ? formatCurrency(contact?.servicePaidAmount) : 'Cobrar'}
                      </button>
                    )}

                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`WhatsApp a ${clientName} (${appointment.startTime})`}
                        title="Escribirle por WhatsApp"
                        className="inline-flex size-7 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-highest hover:text-on-surface"
                      >
                        <MessageCircle aria-hidden="true" className="size-3.5" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => editor.open({ appointment, date: appointment.date })}
                      aria-label={`Editar el turno de ${clientName} (${appointment.startTime})`}
                      title="Editar turno"
                      className="inline-flex size-7 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-highest hover:text-on-surface"
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                    </button>

                    {isCancelled ? (
                      <button
                        type="button"
                        disabled={updating !== null}
                        onClick={() => void changeStatus(appointment, 'confirmed')}
                        aria-label={`Reactivar el turno de ${clientName} (${appointment.startTime})`}
                        title="Reactivar turno"
                        className="inline-flex size-7 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-highest hover:text-on-surface disabled:pointer-events-none disabled:opacity-50"
                      >
                        {updatingStatus === 'confirmed' ? (
                          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                        ) : (
                          <RotateCcw aria-hidden="true" className="size-3.5" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={updating !== null}
                        onClick={() => void changeStatus(appointment, 'cancelled')}
                        aria-label={`Cancelar el turno de ${clientName} (${appointment.startTime})`}
                        title="Cancelar turno"
                        className="inline-flex size-7 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-error-container hover:text-error disabled:pointer-events-none disabled:opacity-50"
                      >
                        {updatingStatus === 'cancelled' ? (
                          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                        ) : (
                          <X aria-hidden="true" className="size-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    );
  };

  const dayClosureNotices = isMonthView ? [] : describeClosures(selectedDate);
  const closeDayTarget = closeDayDialog.state?.value;

  return (
    <div>
      <AdminSectionHeader
        title="Turnos"
        description={isMonthView
          ? 'Tocá un día para desplegar sus turnos ahí mismo y confirmarlos o editarlos.'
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

      {actionError && !activeExpandedDate && <Notice tone="error" className="mb-4">{actionError}</Notice>}

      {isMonthView ? (
        <Card padding="none" className="mb-5 overflow-hidden">
          <div className="flex items-center gap-2 p-3 sm:p-4">
            <IconButton
              label="Mes anterior"
              icon={<ChevronLeft />}
              variant="secondary"
              onClick={() => changeMonth(-1)}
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
              onClick={() => changeMonth(1)}
            />
          </div>

          <MonthCalendar
            selectedDate={selectedDate}
            expandedDate={activeExpandedDate}
            todayKey={todayKey}
            appointments={visibleAppointments}
            closedDates={closedDateKeys}
            closedRanges={closedRangesByDate}
            loaded={appointmentsLoaded}
            onToggleDay={toggleMonthDay}
            renderDayDetail={renderMonthDayDetail}
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant p-3 sm:p-4">
            <Button
              variant={isTodayExpandedInMonth ? 'soft' : 'secondary'}
              disabled={isTodayExpandedInMonth}
              onClick={() => openDay(todayKey)}
            >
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
                <p className="text-xs text-on-surface-variant">{appointmentsLoaded ? detailSummary : 'Cargando turnos…'}</p>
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
                const isDayOff = closedDateKeys.has(dateKey);
                const isClosed = isDayOff || !isBusinessDay(date);
                const dayClosedRanges = isDayOff ? [] : closedRangesByDate.get(dateKey) ?? [];
                const hasClosure = isDayOff || dayClosedRanges.length > 0;
                const closureLabel = isDayOff
                  ? ', cerrado'
                  : dayClosedRanges.length > 0 ? `, cerrado ${formatTimeRangesLong(dayClosedRanges)}` : '';
                const isDayToday = dateKey === todayKey;
                const countLabel = stats ? pluralize(stats.active, 'turno', 'turnos') : 'sin turnos';
                const pendingLabel = stats?.pending ? `, ${pluralize(stats.pending, 'pendiente', 'pendientes')}` : '';

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => changeDate(dateKey)}
                    aria-pressed={isSelected}
                    aria-label={`${capitalize(formatDateKeyLong(dateKey))}${isDayToday ? ' (hoy)' : ''}${closureLabel}: ${countLabel}${pendingLabel}`}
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
                    <span aria-hidden="true" className="mt-0.5 flex h-4 items-center justify-center gap-0.5">
                      {hasClosure && (
                        <CalendarOff className={cn('size-3.5', isSelected ? 'text-white/85' : 'text-warning')} />
                      )}
                      {(stats || !hasClosure) && (
                        <span
                          className={cn(
                            'min-w-5 rounded-full px-1 text-[11px] font-semibold leading-4',
                            !stats && 'opacity-0',
                            stats && (isSelected ? 'bg-white/25' : 'bg-primary-container text-on-primary-container'),
                          )}
                        >
                          {stats?.active ?? 0}
                        </span>
                      )}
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
              {canCloseDay(selectedDate) && (
                <Button
                  variant="ghost"
                  icon={<CalendarOff />}
                  className="ml-auto"
                  loading={closureSaving}
                  disabled={!appointmentsLoaded}
                  title="La web deja de ofrecer turnos ese día, o en un horario"
                  onClick={() => handleCloseDay(selectedDate)}
                >
                  {closureEmployeeId && filteredEmployeeName ? `Cerrar día de ${filteredEmployeeName}` : 'Cerrar día'}
                </Button>
              )}
            </div>
          </Card>

          {dayClosureNotices.length > 0 && (
            <div className="mb-5 space-y-2">
              {dayClosureNotices.map((notice) => {
                const closedAppointmentsNote = describeClosedDayAppointments(selectedDate, notice);

                return (
                  <Notice
                    key={notice.key}
                    tone="warning"
                    title={notice.title}
                    action={selectedDate >= todayKey ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={closureSaving}
                        onClick={() => void handleReopen(notice)}
                      >
                        {notice.range ? 'Reabrir horario' : 'Reabrir día'}
                      </Button>
                    ) : undefined}
                  >
                    {notice.description}
                    {closedAppointmentsNote ? ` ${closedAppointmentsNote}` : ''}
                  </Notice>
                );
              })}
            </div>
          )}

          {!appointmentsLoaded ? (
            <ListSkeleton rows={3} />
          ) : detailAppointments.length === 0 ? (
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
            <DayAppointmentList
              appointments={detailAppointments}
              employees={employees}
              contacts={contacts}
              updating={updating}
              onChangeStatus={(appointment, status) => void changeStatus(appointment, status)}
              onOpenPayment={(appointment) => paymentEditor.open({ appointment, mode: 'charge' })}
              onEdit={(appointment) => editor.open({ appointment, date: appointment.date })}
              renderWhatsAppLink={(appointment) => renderWhatsAppLink(appointment, false)}
            />
          )}
        </div>
      )}

      <BillingSummaryCard
        overview={billingOverview}
        monthDateKey={selectedDate}
        todayKey={todayKey}
        loading={!billingLoaded}
        filteredEmployeeName={filteredEmployeeName}
      />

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

      {closeDayDialog.state && closeDayTarget && (
        <CloseDayDialog
          key={closeDayDialog.state.key}
          open={closeDayDialog.state.open}
          onClose={closeDayDialog.close}
          dateKey={closeDayTarget.dateKey}
          employeeName={closeDayTarget.employeeName}
          availabilityWindow={getAvailabilityWindow(settings)}
          countActiveAppointments={(range) => countActiveAppointments(closeDayTarget.dateKey, range)}
          onConfirm={(range) => void confirmCloseDay(closeDayTarget, range)}
        />
      )}

      {paymentEditor.state && (
        <PaymentEditor
          key={paymentEditor.state.key}
          open={paymentEditor.state.open}
          onClose={paymentEditor.close}
          mode={paymentEditor.state.value.mode}
          appointment={
            appointments.find((entry) => entry.id === paymentEditor.state!.value.appointment.id)
            ?? paymentEditor.state.value.appointment
          }
          billing={contacts[paymentEditor.state.value.appointment.id]}
          hasExistingPrivateDoc={Boolean(contacts[paymentEditor.state.value.appointment.id])}
          onSaved={handlePaymentSaved}
        />
      )}
    </div>
  );
}
