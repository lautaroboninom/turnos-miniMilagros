import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { addDays, format, startOfToday } from 'date-fns';
import { es } from 'date-fns/locale';
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, CalendarDays, Clock, RotateCcw, Send, Sparkles, UserRound, Wallet } from 'lucide-react';
import { BookingSteps } from '../components/BookingSteps';
import { Button, buttonClasses, Card, EmptyState, Field, Input, Notice, Skeleton } from '../components/ui';
import { useStudioSettings } from '../context/StudioSettingsContext';
import {
  db,
  logFirestoreError,
  OperationType,
  savePublicAppointmentContact,
  savePublicPendingAppointment,
} from '../firebase';
import {
  addMinutesToTime,
  BLOCKING_STATUSES,
  findOverlappingAppointment,
  getAvailableSlotsForDate,
  getSlotStatus,
  isBusinessDay,
  isOpenDay,
  type AvailabilityWindow,
  type OverlapAppointment,
} from '../lib/availability';
import { getClosedDatesForEmployee } from '../lib/closedDays';
import { formatDateLong, getDateKey, getTodayDateKey, parseDateKey } from '../lib/dates';
import { getEmployeeIdWithFallback, getEmployeeNameWithFallback } from '../lib/employees';
import { capitalize, formatCurrency, formatDuration } from '../lib/format';
import { getAvailabilityWindow, getContactWhatsAppPhone } from '../lib/studioSettings';
import { cn } from '../lib/utils';
import {
  buildReservationMessage,
  buildWhatsAppRedirectPath,
  isValidClientPhone,
  isValidWhatsAppPhone,
  toWhatsAppNumber,
} from '../lib/whatsapp';
import type { Appointment, ReservationSummary, Service } from '../types';

const BOOKING_DAYS_AHEAD = 14;
const RESERVATION_SAVE_TIMEOUT_MS = 8000;
const MAX_CLIENT_NAME_LENGTH = 50;
const MAX_CLIENT_PHONE_LENGTH = 25;
const PHONE_ERROR_MESSAGE = 'Revisá el número: tiene que incluir el código de área.';
const SLOT_TAKEN_MESSAGE = 'Ese horario se acaba de ocupar. Elegí otro, por favor.';
const DAY_CLOSED_MESSAGE = 'Ese día ya no tiene turnos disponibles. Elegí otra fecha, por favor.';

type LoadState = 'loading' | 'ready' | 'error';

type SlotsState = {
  dateKey: string;
  status: LoadState;
  slots: string[];
};

const isBookableService = (service: Service | null): service is Service => (
  Boolean(service && service.isActive && Number(service.durationMinutes) > 0)
);

const appointmentsForDateQuery = (dateKey: string) => query(
  collection(db, 'appointments'),
  where('date', '==', dateKey),
  where('status', 'in', BLOCKING_STATUSES),
);

function BookingSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton className="mb-6 h-8 w-full" />
      <Skeleton className="mb-3 h-9 w-2/3" />
      <Skeleton className="mb-8 h-4 w-1/2" />
      <Skeleton className="h-72 w-full rounded-card" />
    </div>
  );
}

export default function Booking() {
  const { serviceId } = useParams();
  const navigate = useNavigate();
  const { settings, status: settingsStatus, retry: retrySettings } = useStudioSettings();
  const stripRef = useRef<HTMLDivElement>(null);

  const stripDates = useMemo(
    () => Array.from({ length: BOOKING_DAYS_AHEAD }, (_, index) => addDays(startOfToday(), index)),
    [],
  );
  const firstBusinessDateKey = useMemo(
    () => getDateKey(stripDates.find(isBusinessDay) ?? stripDates[0]),
    [stripDates],
  );
  const todayKey = getTodayDateKey();

  const [service, setService] = useState<Service | null>(null);
  const [serviceState, setServiceState] = useState<LoadState>('loading');
  const [serviceAttempt, setServiceAttempt] = useState(0);
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedDateKey, setSelectedDateKey] = useState(firstBusinessDateKey);
  const [autoSelectingDate, setAutoSelectingDate] = useState(true);
  const [noAvailabilityInRange, setNoAvailabilityInRange] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [slotsState, setSlotsState] = useState<SlotsState>({ dateKey: '', status: 'loading', slots: [] });
  const [slotsAttempt, setSlotsAttempt] = useState(0);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [booking, setBooking] = useState(false);
  const [notice, setNotice] = useState('');
  const [bookingError, setBookingError] = useState('');

  useEffect(() => {
    let cancelled = false;

    if (!serviceId) {
      setService(null);
      setServiceState('ready');
      return undefined;
    }

    setServiceState('loading');

    getDoc(doc(db, 'services', serviceId))
      .then((snapshot) => {
        if (cancelled) return;
        setService(snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as Service) : null);
        setServiceState('ready');
      })
      .catch((error) => {
        logFirestoreError(error, OperationType.GET, `services/${serviceId}`);
        if (!cancelled) setServiceState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [serviceId, serviceAttempt]);

  const bookableService = isBookableService(service) ? service : null;
  const settingsReady = settingsStatus === 'ready';
  const { startTime: windowStart, endTime: windowEnd } = getAvailabilityWindow(settings);
  // Días que el estudio (o quien atiende este servicio) cerró desde el panel.
  const closedDatesKey = getClosedDatesForEmployee(
    settings.closedDays,
    getEmployeeIdWithFallback(bookableService),
  ).join(',');
  // Depende de los valores (no del objeto) para no re-suscribirse con cada snapshot.
  const availabilityWindow = useMemo<AvailabilityWindow>(
    () => ({
      startTime: windowStart,
      endTime: windowEnd,
      closedDates: closedDatesKey ? closedDatesKey.split(',') : [],
    }),
    [windowStart, windowEnd, closedDatesKey],
  );

  // Disponibilidad en vivo del día elegido: si alguien reserva, el horario desaparece.
  useEffect(() => {
    if (!bookableService || !settingsReady) return undefined;

    const date = parseDateKey(selectedDateKey);
    if (!isOpenDay(date, availabilityWindow)) {
      setSlotsState({ dateKey: selectedDateKey, status: 'ready', slots: [] });
      return undefined;
    }

    setSlotsState({ dateKey: selectedDateKey, status: 'loading', slots: [] });
    const employeeId = getEmployeeIdWithFallback(bookableService);

    const unsubscribe = onSnapshot(appointmentsForDateQuery(selectedDateKey), (snapshot) => {
      const employeeAppointments = snapshot.docs
        .map((entry) => entry.data() as OverlapAppointment)
        .filter((appointment) => getEmployeeIdWithFallback(appointment) === employeeId);

      setSlotsState({
        dateKey: selectedDateKey,
        status: 'ready',
        slots: getAvailableSlotsForDate(date, bookableService.durationMinutes, employeeAppointments, availabilityWindow),
      });
    }, (error) => {
      logFirestoreError(error, OperationType.LIST, 'appointments');
      setSlotsState({ dateKey: selectedDateKey, status: 'error', slots: [] });
    });

    return () => unsubscribe();
  }, [bookableService, settingsReady, selectedDateKey, availabilityWindow, slotsAttempt]);

  const slotsReady = slotsState.status === 'ready' && slotsState.dateKey === selectedDateKey;
  const slotsFailed = slotsState.status === 'error' && slotsState.dateKey === selectedDateKey;
  const visibleSlots = slotsReady ? slotsState.slots : [];

  // Si el horario elegido deja de estar libre (otro día u ocupado recién), se deselecciona.
  // Mientras se confirma no se toca: la propia reserva también ocupa el horario.
  useEffect(() => {
    if (booking || !selectedTime || !slotsReady || slotsState.slots.includes(selectedTime)) return;

    setSelectedTime(null);
    if (step === 2) {
      setStep(1);
      setNotice(isOpenDay(parseDateKey(selectedDateKey), availabilityWindow) ? SLOT_TAKEN_MESSAGE : DAY_CLOSED_MESSAGE);
    }
  }, [booking, selectedTime, slotsReady, slotsState.slots, step, selectedDateKey, availabilityWindow]);

  // Primera carga: avanzar solo hasta el primer día con horarios libres.
  useEffect(() => {
    if (!autoSelectingDate || !slotsReady) return;

    if (slotsState.slots.length > 0) {
      setAutoSelectingDate(false);
      return;
    }

    const currentIndex = stripDates.findIndex((date) => getDateKey(date) === selectedDateKey);
    const nextOpenDate = stripDates.slice(currentIndex + 1).find((date) => isOpenDay(date, availabilityWindow));

    if (nextOpenDate) {
      setSelectedDateKey(getDateKey(nextOpenDate));
      return;
    }

    setAutoSelectingDate(false);
    setNoAvailabilityInRange(true);
    setSelectedDateKey(
      getDateKey(stripDates.find((date) => isOpenDay(date, availabilityWindow)) ?? parseDateKey(firstBusinessDateKey)),
    );
  }, [
    autoSelectingDate,
    slotsReady,
    slotsState.slots,
    selectedDateKey,
    stripDates,
    firstBusinessDateKey,
    availabilityWindow,
  ]);

  const loadState: LoadState = serviceState === 'error' || settingsStatus === 'error'
    ? 'error'
    : serviceState === 'loading' || settingsStatus === 'loading'
      ? 'loading'
      : 'ready';

  // Mantener visible el día elegido dentro de la tira (sin mover la página).
  useEffect(() => {
    const strip = stripRef.current;
    const selectedButton = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !selectedButton) return;

    strip.scrollTo({
      left: selectedButton.offsetLeft - strip.clientWidth / 2 + selectedButton.clientWidth / 2,
      behavior: 'smooth',
    });
  }, [selectedDateKey, step, loadState]);

  const selectDate = (dateKey: string) => {
    setAutoSelectingDate(false);
    setNoAvailabilityInRange(false);
    setSelectedDateKey(dateKey);
    setSelectedTime(null);
    setNotice('');
  };

  const retryLoad = () => {
    if (serviceState === 'error') setServiceAttempt((attempt) => attempt + 1);
    if (settingsStatus === 'error') retrySettings();
  };

  const handleConfirm = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!bookableService || !selectedTime || booking) return;

    const clientFirstName = firstName.trim();
    const clientLastName = lastName.trim();
    const clientPhone = phone.trim();
    if (!clientFirstName || !clientLastName) return;
    if (!isValidClientPhone(clientPhone)) {
      setPhoneTouched(true);
      return;
    }

    setBooking(true);
    setBookingError('');
    setNotice('');

    const date = parseDateKey(selectedDateKey);
    const employeeId = getEmployeeIdWithFallback(bookableService);
    const employeeName = getEmployeeNameWithFallback(bookableService);
    const endTime = addMinutesToTime(selectedTime, bookableService.durationMinutes);

    try {
      // Verificación final con datos frescos, por si alguien reservó mientras completaba sus datos.
      const latest = await getDocs(appointmentsForDateQuery(selectedDateKey));
      const conflict = findOverlappingAppointment(
        latest.docs.map((entry) => ({ id: entry.id, ...(entry.data() as OverlapAppointment) })),
        { date: selectedDateKey, employeeId, startTime: selectedTime, endTime },
      );
      const slotStatus = getSlotStatus(date, selectedTime, bookableService.durationMinutes, [], availabilityWindow);

      if (conflict || slotStatus !== 'free') {
        setSelectedTime(null);
        setStep(1);
        setNotice(isOpenDay(date, availabilityWindow) ? SLOT_TAKEN_MESSAGE : DAY_CLOSED_MESSAGE);
        setBooking(false);
        return;
      }

      const appointment: Omit<Appointment, 'id'> & { status: 'pending' } = {
        serviceId: bookableService.id,
        serviceName: bookableService.name,
        employeeId,
        employeeName,
        durationMinutes: bookableService.durationMinutes,
        price: bookableService.price,
        date: selectedDateKey,
        startTime: selectedTime,
        endTime,
        clientFirstName,
        clientLastName,
        status: 'pending',
        depositAmount: settings.depositAmount,
        createdAt: new Date().toISOString(),
      };

      const { id: appointmentId } = await savePublicPendingAppointment(appointment, {
        timeoutMs: RESERVATION_SAVE_TIMEOUT_MS,
      });

      // El teléfono va aparte (sin lectura pública). Si no se guarda, igual llega en el mensaje.
      const whatsappNumber = toWhatsAppNumber(clientPhone);
      await savePublicAppointmentContact(
        appointmentId,
        isValidWhatsAppPhone(whatsappNumber) ? whatsappNumber : clientPhone.replace(/\D/g, ''),
      );

      const message = buildReservationMessage({
        clientName: `${clientFirstName} ${clientLastName}`,
        clientPhone,
        serviceName: bookableService.name,
        employeeName,
        dateLabel: formatDateLong(date),
        startTime: selectedTime,
        durationMinutes: bookableService.durationMinutes,
        price: bookableService.price,
        depositAmount: settings.depositAmount,
        depositAlias: settings.depositAlias ?? '',
      });
      const reservation: ReservationSummary = {
        clientFirstName,
        serviceName: bookableService.name,
        employeeName,
        dateLabel: capitalize(formatDateLong(date)),
        startTime: selectedTime,
        durationMinutes: bookableService.durationMinutes,
        price: bookableService.price,
        depositAmount: settings.depositAmount,
        depositAlias: settings.depositAlias ?? '',
      };

      // `booking` queda en true: la pantalla se reemplaza por la confirmación.
      navigate(buildWhatsAppRedirectPath(getContactWhatsAppPhone(settings), message), {
        replace: true,
        state: { reservation },
      });
    } catch (error) {
      logFirestoreError(error, OperationType.CREATE, 'appointments');
      setBookingError('No pudimos guardar tu turno. Revisá tu conexión e intentá de nuevo.');
      setBooking(false);
    }
  };

  if (loadState === 'loading') return <BookingSkeleton />;

  if (loadState === 'error') {
    return (
      <Notice
        tone="error"
        title="No pudimos cargar el servicio"
        action={<Button size="sm" variant="secondary" icon={<RotateCcw />} onClick={retryLoad}>Reintentar</Button>}
      >
        Revisá tu conexión e intentá de nuevo.
      </Notice>
    );
  }

  if (!bookableService) {
    return (
      <EmptyState
        icon={<Sparkles />}
        title="Este servicio no está disponible"
        description="Puede que ya no se ofrezca o que el link esté incompleto."
        action={<Link to="/#servicios" className={buttonClasses()}>Ver servicios</Link>}
      />
    );
  }

  const selectedDate = parseDateKey(selectedDateKey);
  const selectedDateLabel = capitalize(formatDateLong(selectedDate));
  const selectedMonthLabel = capitalize(format(selectedDate, 'MMMM yyyy', { locale: es }));
  const employeeName = getEmployeeNameWithFallback(bookableService);
  const phoneValid = isValidClientPhone(phone);
  const phoneError = phoneTouched && !phoneValid ? PHONE_ERROR_MESSAGE : undefined;
  const canSubmit = Boolean(firstName.trim() && lastName.trim() && phone.trim() && selectedTime && !booking);

  return (
    <>
      <BookingSteps current={step} />

      {step === 1 ? (
        <Link to="/#servicios" className={buttonClasses({ variant: 'ghost', size: 'sm', className: '-ml-3 mb-3' })}>
          <ArrowLeft aria-hidden="true" />
          Servicios
        </Link>
      ) : (
        <Button variant="ghost" size="sm" icon={<ArrowLeft />} className="-ml-3 mb-3" onClick={() => setStep(1)} disabled={booking}>
          Cambiar fecha u hora
        </Button>
      )}

      {step === 1 && (
        <div>
          <h1 className="font-serif text-3xl leading-tight text-primary">Elegí fecha y hora</h1>
          <p className="mb-6 mt-2 text-on-surface-variant">
            <span className="font-medium text-on-surface">{bookableService.name}</span>
            {' · '}
            {formatDuration(bookableService.durationMinutes)}
            {' · '}
            {formatCurrency(bookableService.price)}
          </p>

          {notice && <Notice tone="warning" className="mb-4">{notice}</Notice>}

          <Card padding="none" className="mb-6 overflow-hidden">
            <p className="px-4 pt-4 text-sm font-medium text-primary sm:px-5">{selectedMonthLabel}</p>
            <div ref={stripRef} className="no-scrollbar mt-3 flex gap-2 overflow-x-auto px-4 pb-4 sm:px-5">
              {stripDates.map((date) => {
                const dateKey = getDateKey(date);
                const isSelected = dateKey === selectedDateKey;
                const isClosed = !isOpenDay(date, availabilityWindow);
                const isToday = dateKey === todayKey;

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => selectDate(dateKey)}
                    disabled={isClosed}
                    aria-pressed={isSelected}
                    aria-label={`${capitalize(formatDateLong(date))}${isToday ? ' (hoy)' : ''}${isClosed ? ': cerrado' : ''}`}
                    className={cn(
                      'flex min-h-[4.5rem] min-w-[3.75rem] shrink-0 flex-col items-center justify-center rounded-control border px-2 transition-colors',
                      isSelected
                        ? 'border-primary bg-primary text-on-primary shadow-sm'
                        : isClosed
                          ? 'cursor-not-allowed border-transparent text-on-surface-variant/45'
                          : 'border-outline-variant bg-white text-on-surface hover:border-primary-dim',
                    )}
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wide">
                      {format(date, 'EEE', { locale: es }).replace('.', '')}
                    </span>
                    <span className="mt-0.5 font-serif text-xl leading-none">{format(date, 'd')}</span>
                    <span className="mt-1 h-3 text-[10px] leading-3">{isClosed ? 'Cerrado' : isToday ? 'Hoy' : ''}</span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-outline-variant px-4 py-5 sm:px-5">
              <h2 className="font-serif text-lg text-primary">Horarios disponibles</h2>
              <p className="mb-4 text-sm text-on-surface-variant">{selectedDateLabel}</p>

              {slotsFailed ? (
                <Notice
                  tone="error"
                  title="No pudimos cargar los horarios"
                  action={(
                    <Button size="sm" variant="secondary" icon={<RotateCcw />} onClick={() => setSlotsAttempt((attempt) => attempt + 1)}>
                      Reintentar
                    </Button>
                  )}
                />
              ) : !slotsReady ? (
                <div role="status" aria-label="Buscando horarios" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-11" />)}
                </div>
              ) : visibleSlots.length > 0 ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {visibleSlots.map((time) => (
                    <button
                      key={time}
                      type="button"
                      onClick={() => {
                        setSelectedTime(time);
                        setNotice('');
                      }}
                      aria-pressed={selectedTime === time}
                      className={cn(
                        'min-h-11 rounded-control border text-[15px] font-medium transition-colors',
                        selectedTime === time
                          ? 'border-primary bg-primary text-on-primary shadow-sm'
                          : 'border-outline-variant bg-white text-on-surface hover:border-primary-dim',
                      )}
                    >
                      {time}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="rounded-control bg-surface-container-lowest px-4 py-3 text-sm text-on-surface-variant">
                  {noAvailabilityInRange
                    ? 'No hay turnos disponibles en las próximas dos semanas. Escribinos por WhatsApp y lo coordinamos.'
                    : 'No hay turnos disponibles este día. Probá con otra fecha.'}
                </p>
              )}
            </div>
          </Card>

          <Button size="lg" block disabled={!selectedTime} onClick={() => setStep(2)}>
            Continuar
          </Button>
          {!selectedTime && (
            <p className="mt-2 text-center text-xs text-on-surface-variant">Elegí un horario para continuar.</p>
          )}
        </div>
      )}

      {step === 2 && selectedTime && (
        <form onSubmit={(event) => void handleConfirm(event)} noValidate>
          <h1 className="font-serif text-3xl leading-tight text-primary">Tus datos</h1>
          <p className="mb-6 mt-2 text-on-surface-variant">Revisá el turno y completá tus datos.</p>

          <Card className="mb-6">
            <dl className="space-y-4 text-sm">
              <div className="flex gap-3">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs text-on-surface-variant">Servicio</dt>
                  <dd className="font-medium text-on-surface">{bookableService.name}</dd>
                </div>
                <dd className="shrink-0 font-semibold text-primary">{formatCurrency(bookableService.price)}</dd>
              </div>
              <div className="flex gap-3">
                <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <dt className="text-xs text-on-surface-variant">Fecha y hora</dt>
                  <dd className="font-medium text-on-surface">{selectedDateLabel}</dd>
                  <dd className="text-on-surface-variant">
                    {selectedTime} hs · {formatDuration(bookableService.durationMinutes)}
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <dt className="text-xs text-on-surface-variant">Te atiende</dt>
                  <dd className="font-medium text-on-surface">{employeeName}</dd>
                </div>
              </div>
            </dl>

            {settings.depositAmount > 0 && (
              <div className="mt-5 flex gap-3 rounded-control bg-primary-container px-4 py-3 text-sm text-on-primary-container">
                <Wallet className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>
                  Seña sugerida: <strong>{formatCurrency(settings.depositAmount)}</strong>
                  {settings.depositAlias ? <> al alias <strong>{settings.depositAlias}</strong></> : null}
                </p>
              </div>
            )}
          </Card>

          <div className="mb-6 grid gap-4 sm:grid-cols-2">
            <Field label="Nombre">
              <Input
                type="text"
                name="given-name"
                autoComplete="given-name"
                autoCapitalize="words"
                maxLength={MAX_CLIENT_NAME_LENGTH}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                placeholder="Tu nombre"
                required
              />
            </Field>
            <Field label="Apellido">
              <Input
                type="text"
                name="family-name"
                autoComplete="family-name"
                autoCapitalize="words"
                maxLength={MAX_CLIENT_NAME_LENGTH}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                placeholder="Tu apellido"
                required
              />
            </Field>
            <Field
              label="Teléfono (WhatsApp)"
              hint={phoneError ? undefined : 'Con código de área. Ej: 11 2345 6789'}
              error={phoneError}
              className="sm:col-span-2"
            >
              <Input
                type="tel"
                name="tel"
                autoComplete="tel"
                inputMode="tel"
                maxLength={MAX_CLIENT_PHONE_LENGTH}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                onBlur={() => setPhoneTouched(Boolean(phone.trim()))}
                placeholder="11 2345 6789"
                required
              />
            </Field>
          </div>

          {bookingError && <Notice tone="error" className="mb-4">{bookingError}</Notice>}

          <Button type="submit" size="lg" block disabled={!canSubmit} loading={booking} iconAfter={<Send />}>
            {booking ? 'Confirmando...' : 'Confirmar y enviar WhatsApp'}
          </Button>
          <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-xs text-on-surface-variant">
            <Clock className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            El turno queda pendiente hasta que te lo confirmemos por WhatsApp.
          </p>
        </form>
      )}
    </>
  );
}
