import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { addDays, format, startOfToday } from 'date-fns';
import { es } from 'date-fns/locale';
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import Layout from '../components/Layout';
import { db, logFirestoreError, OperationType, savePublicPendingAppointment } from '../firebase';
import {
  addMinutesToTime,
  BLOCKING_STATUSES,
  findOverlappingAppointment,
  getAvailableSlotsForDate,
  getSlotStatus,
  isBusinessDay,
  type OverlapAppointment,
} from '../lib/availability';
import { formatDateLong, getDateKey, parseDateKey } from '../lib/dates';
import { getEmployeeIdWithFallback, getEmployeeNameWithFallback } from '../lib/employees';
import { capitalize, formatCurrency, formatDuration } from '../lib/format';
import {
  DEFAULT_STUDIO_SETTINGS,
  getAvailabilityWindow,
  getContactWhatsAppPhone,
  normalizeStudioSettings,
} from '../lib/studioSettings';
import { buildReservationMessage, buildWhatsAppRedirectPath } from '../lib/whatsapp';
import type { Appointment, Service, StudioSettings } from '../types';

const BOOKING_DAYS_AHEAD = 14;
const RESERVATION_SAVE_TIMEOUT_MS = 8000;
const SLOT_TAKEN_MESSAGE = 'Ese horario se acaba de ocupar. Elegí otro, por favor.';

type SlotsState = {
  dateKey: string;
  status: 'loading' | 'ready' | 'error';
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

export default function Booking() {
  const { serviceId } = useParams();
  const navigate = useNavigate();

  const stripDates = useMemo(
    () => Array.from({ length: BOOKING_DAYS_AHEAD }, (_, index) => addDays(startOfToday(), index)),
    [],
  );
  const firstBusinessDateKey = useMemo(
    () => getDateKey(stripDates.find(isBusinessDay) ?? stripDates[0]),
    [stripDates],
  );

  const [service, setService] = useState<Service | null>(null);
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_STUDIO_SETTINGS);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedDateKey, setSelectedDateKey] = useState(firstBusinessDateKey);
  const [autoSelectingDate, setAutoSelectingDate] = useState(true);
  const [noAvailabilityInRange, setNoAvailabilityInRange] = useState(false);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [slotsState, setSlotsState] = useState<SlotsState>({ dateKey: '', status: 'loading', slots: [] });
  const [slotsAttempt, setSlotsAttempt] = useState(0);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [booking, setBooking] = useState(false);
  const [notice, setNotice] = useState('');
  const [bookingError, setBookingError] = useState('');

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!serviceId) {
        setLoadState('ready');
        return;
      }

      setLoadState('loading');

      try {
        const [serviceSnap, settingsSnap] = await Promise.all([
          getDoc(doc(db, 'services', serviceId)),
          getDoc(doc(db, 'settings', 'global')),
        ]);

        if (cancelled) return;

        setService(serviceSnap.exists() ? ({ id: serviceSnap.id, ...serviceSnap.data() } as Service) : null);
        setSettings(normalizeStudioSettings(settingsSnap.exists() ? (settingsSnap.data() as StudioSettings) : null));
        setLoadState('ready');
      } catch (error) {
        logFirestoreError(error, OperationType.GET, `services/${serviceId}`);
        if (!cancelled) setLoadState('error');
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [serviceId, loadAttempt]);

  const bookableService = isBookableService(service) ? service : null;
  const availabilityWindow = useMemo(() => getAvailabilityWindow(settings), [settings]);

  // Disponibilidad en vivo del día elegido: si alguien reserva, el horario desaparece.
  useEffect(() => {
    if (!bookableService) return undefined;

    const date = parseDateKey(selectedDateKey);
    if (!isBusinessDay(date)) {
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
        slots: getAvailableSlotsForDate(
          date,
          bookableService.durationMinutes,
          employeeAppointments,
          availabilityWindow,
        ),
      });
    }, (error) => {
      logFirestoreError(error, OperationType.LIST, 'appointments');
      setSlotsState({ dateKey: selectedDateKey, status: 'error', slots: [] });
    });

    return () => unsubscribe();
  }, [bookableService, selectedDateKey, availabilityWindow, slotsAttempt]);

  const slotsReady = slotsState.status === 'ready' && slotsState.dateKey === selectedDateKey;
  const slotsLoading = !slotsReady && slotsState.status !== 'error';
  const visibleSlots = slotsReady ? slotsState.slots : [];

  // Si el horario elegido deja de estar libre (otro día u ocupado recién), se deselecciona.
  // Mientras se confirma no se toca: la propia reserva también ocupa el horario.
  useEffect(() => {
    if (booking || !selectedTime || !slotsReady || slotsState.slots.includes(selectedTime)) return;

    setSelectedTime(null);
    if (step === 2) {
      setStep(1);
      setNotice(SLOT_TAKEN_MESSAGE);
    }
  }, [booking, selectedTime, slotsReady, slotsState.slots, step]);

  // Primera carga: avanzar solo hasta el primer día con horarios libres.
  useEffect(() => {
    if (!autoSelectingDate || !slotsReady) return;

    if (slotsState.slots.length > 0) {
      setAutoSelectingDate(false);
      return;
    }

    const currentIndex = stripDates.findIndex((date) => getDateKey(date) === selectedDateKey);
    const nextBusinessDate = stripDates.slice(currentIndex + 1).find(isBusinessDay);

    if (nextBusinessDate) {
      setSelectedDateKey(getDateKey(nextBusinessDate));
      return;
    }

    setAutoSelectingDate(false);
    setNoAvailabilityInRange(true);
    setSelectedDateKey(firstBusinessDateKey);
  }, [autoSelectingDate, slotsReady, slotsState.slots, selectedDateKey, stripDates, firstBusinessDateKey]);

  const selectDate = (dateKey: string) => {
    setAutoSelectingDate(false);
    setNoAvailabilityInRange(false);
    setSelectedDateKey(dateKey);
    setSelectedTime(null);
    setNotice('');
  };

  const handleConfirm = async () => {
    if (!bookableService || !selectedTime || booking) return;

    const clientFirstName = firstName.trim();
    const clientLastName = lastName.trim();
    if (!clientFirstName || !clientLastName) return;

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
        setNotice(SLOT_TAKEN_MESSAGE);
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

      await savePublicPendingAppointment(appointment, { timeoutMs: RESERVATION_SAVE_TIMEOUT_MS });

      const message = buildReservationMessage({
        clientName: `${clientFirstName} ${clientLastName}`,
        serviceName: bookableService.name,
        employeeName,
        dateLabel: formatDateLong(date),
        startTime: selectedTime,
        durationMinutes: bookableService.durationMinutes,
        price: bookableService.price,
        depositAmount: settings.depositAmount,
      });

      // `booking` queda en true: la pantalla se reemplaza por la de WhatsApp.
      navigate(buildWhatsAppRedirectPath(getContactWhatsAppPhone(settings), message), { replace: true });
    } catch (error) {
      logFirestoreError(error, OperationType.CREATE, 'appointments');
      setBookingError('No pudimos guardar tu turno. Revisá tu conexión e intentá de nuevo.');
      setBooking(false);
    }
  };

  if (loadState === 'loading') {
    return <Layout><p className="text-on-surface-variant">Cargando detalles...</p></Layout>;
  }

  if (loadState === 'error') {
    return (
      <Layout>
        <div className="space-y-4 rounded-[16px] border border-error-container bg-background p-6 text-center">
          <p className="text-sm text-on-surface-variant">No pudimos cargar el servicio. Revisá tu conexión.</p>
          <button
            type="button"
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            className="rounded-xl bg-primary-dim px-6 py-3 text-sm font-medium text-white"
          >
            Reintentar
          </button>
        </div>
      </Layout>
    );
  }

  if (!bookableService) {
    return (
      <Layout>
        <div className="space-y-4 rounded-[16px] border border-primary-container bg-background p-6 text-center">
          <h1 className="font-serif text-2xl text-primary">Este servicio no está disponible</h1>
          <p className="text-sm text-on-surface-variant">Puede que ya no se ofrezca o que el link esté incompleto.</p>
          <Link to="/#servicios" className="inline-block rounded-xl bg-primary-dim px-6 py-3 text-sm font-medium text-white no-underline">
            Ver servicios
          </Link>
        </div>
      </Layout>
    );
  }

  const selectedDate = parseDateKey(selectedDateKey);
  const selectedDateLabel = capitalize(formatDateLong(selectedDate));
  const selectedMonthLabel = capitalize(format(selectedDate, 'MMMM yyyy', { locale: es }));
  const canSubmit = Boolean(firstName.trim() && lastName.trim() && selectedTime && !booking);

  return (
    <Layout>
      <div className="mb-6">
        <div className="relative flex h-[2px] justify-between bg-outline-variant">
          <div className={`absolute left-0 h-[2px] bg-primary-dim transition-all ${step === 1 ? 'w-1/3' : 'w-2/3'}`} />
        </div>
        <div className="mt-2 flex justify-between px-1">
          <span className="text-[10px] font-bold uppercase text-primary-dim">Fecha y hora</span>
          <span className={`text-[10px] font-bold uppercase ${step === 2 ? 'text-primary-dim' : 'text-on-surface-variant'}`}>Tus datos</span>
          <span className="text-[10px] font-bold uppercase text-on-surface-variant">Listo</span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => (step > 1 ? setStep(1) : navigate('/'))}
        className="mb-6 flex items-center text-[11px] font-bold uppercase tracking-widest text-on-surface-variant"
      >
        <span className="material-symbols-outlined mr-1 text-sm">arrow_back</span>
        Volver
      </button>

      {step === 1 && (
        <div>
          <h1 className="mb-2 font-serif text-3xl text-primary">Elegí fecha y hora</h1>
          <p className="mb-8 font-light text-on-surface-variant">
            Estás reservando <strong className="font-serif">"{bookableService.name}"</strong> ({formatDuration(bookableService.durationMinutes)})
          </p>

          {notice && (
            <div role="status" className="mb-4 rounded-xl border border-primary-container bg-primary-container px-4 py-3 text-sm text-primary">
              {notice}
            </div>
          )}

          <div className="mb-8 rounded-2xl bg-surface-container-lowest p-6 shadow-[0_20px_40px_rgba(136,79,80,0.05)]">
            <p className="mb-3 text-sm font-medium text-primary">{selectedMonthLabel}</p>
            <div className="no-scrollbar flex gap-3 overflow-x-auto pb-4">
              {stripDates.map((date) => {
                const dateKey = getDateKey(date);
                const isSelected = dateKey === selectedDateKey;
                const isClosed = !isBusinessDay(date);

                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => !isClosed && selectDate(dateKey)}
                    disabled={isClosed}
                    aria-pressed={isSelected}
                    aria-label={isClosed ? `${formatDateLong(date)}: cerrado` : formatDateLong(date)}
                    className={`flex min-w-[4rem] flex-col items-center rounded-xl p-3 transition-all ${isSelected ? 'bg-primary-container text-on-primary-container shadow-inner' : isClosed ? 'cursor-not-allowed opacity-30' : 'bg-surface-container-low hover:bg-surface-container'}`}
                  >
                    <span className="text-xs uppercase tracking-widest">{format(date, 'eee', { locale: es })}</span>
                    <span className="mt-1 font-serif text-xl">{format(date, 'd')}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 border-t border-primary-container pt-6">
              <h2 className="mb-1 text-[18px] font-serif text-primary">Horarios disponibles</h2>
              <p className="mb-4 text-sm text-on-surface-variant">{selectedDateLabel}</p>

              {slotsState.status === 'error' && slotsState.dateKey === selectedDateKey ? (
                <div className="space-y-3 text-sm text-on-surface-variant">
                  <p>No pudimos cargar los horarios.</p>
                  <button
                    type="button"
                    onClick={() => setSlotsAttempt((attempt) => attempt + 1)}
                    className="rounded-xl border border-outline-variant bg-white px-4 py-2 font-medium text-on-surface"
                  >
                    Reintentar
                  </button>
                </div>
              ) : slotsLoading ? (
                <p className="py-4 text-sm text-on-surface-variant">Buscando horarios...</p>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {visibleSlots.length > 0 ? visibleSlots.map((time) => (
                    <button
                      key={time}
                      type="button"
                      onClick={() => {
                        setSelectedTime(time);
                        setNotice('');
                      }}
                      aria-pressed={selectedTime === time}
                      className={`rounded-xl border p-3 text-sm font-medium transition-all ${selectedTime === time ? 'border-primary-dim bg-primary-dim text-white shadow-[0_4px_12px_rgba(232,160,160,0.3)]' : 'border-outline-variant bg-surface-bright hover:border-primary-dim'}`}
                    >
                      {time}
                    </button>
                  )) : (
                    <p className="col-span-full py-4 text-sm text-on-surface-variant">
                      {noAvailabilityInRange
                        ? 'No hay turnos disponibles en las próximas dos semanas. Escribinos por WhatsApp y lo coordinamos.'
                        : 'No hay turnos disponibles este día. Probá con otra fecha.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!selectedTime}
            onClick={() => setStep(2)}
            className="w-full rounded-xl bg-primary-dim px-8 py-4 text-[15px] font-semibold text-white transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Continuar
          </button>
        </div>
      )}

      {step === 2 && selectedTime && (
        <div>
          <h1 className="mb-2 font-serif text-3xl text-primary">Resumen del turno</h1>
          <p className="mb-8 font-light text-on-surface-variant">Revisá los detalles y completá tus datos.</p>

          <div className="relative mb-8 space-y-4 overflow-hidden rounded-[16px] border border-primary-container bg-background p-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-primary-container pb-4">
              <div>
                <p className="mb-1 text-[12px] text-on-surface-variant">Servicio</p>
                <p className="text-[15px] font-medium text-primary">{bookableService.name}</p>
                <p className="mt-1 text-[12px] text-on-surface-variant">Atiende: {getEmployeeNameWithFallback(bookableService)}</p>
              </div>
              <p className="text-[14px] font-bold text-primary">{formatCurrency(bookableService.price)}</p>
            </div>

            <div className="pb-2">
              <p className="mb-1 text-[12px] text-on-surface-variant">Fecha y hora</p>
              <p className="text-[14px] text-on-surface">{selectedDateLabel}</p>
              <p className="mt-1 text-[12px] text-on-surface-variant">
                {selectedTime} hs · {formatDuration(bookableService.durationMinutes)}
              </p>
            </div>

            {settings.depositAmount > 0 && (
              <div className="rounded-xl bg-primary-container p-4 text-sm text-on-primary-container">
                Seña sugerida: <strong>{formatCurrency(settings.depositAmount)}</strong>
                {settings.depositAlias ? <> al alias <strong>{settings.depositAlias}</strong></> : null}
              </div>
            )}
          </div>

          <div className="mb-8 space-y-4">
            <div>
              <label htmlFor="booking-first-name" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Nombre</label>
              <input
                id="booking-first-name"
                type="text"
                autoComplete="given-name"
                maxLength={50}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface transition-colors focus:border-primary focus:ring-0"
                placeholder="Tu nombre"
              />
            </div>
            <div>
              <label htmlFor="booking-last-name" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-on-surface-variant">Apellido</label>
              <input
                id="booking-last-name"
                type="text"
                autoComplete="family-name"
                maxLength={50}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface transition-colors focus:border-primary focus:ring-0"
                placeholder="Tu apellido"
              />
            </div>
          </div>

          {bookingError && (
            <div role="alert" className="mb-4 rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
              {bookingError}
            </div>
          )}

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleConfirm()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary-dim px-8 py-4 text-[15px] font-semibold text-white transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {booking ? 'Confirmando...' : 'Confirmar y enviar WhatsApp'}
            <span className="material-symbols-outlined text-[20px]">send</span>
          </button>
        </div>
      )}
    </Layout>
  );
}
