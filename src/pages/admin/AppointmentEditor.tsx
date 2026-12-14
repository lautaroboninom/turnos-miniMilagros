import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { deleteField, doc, getDoc, setDoc, updateDoc, type FieldValue } from 'firebase/firestore';
import { Plus, X } from 'lucide-react';
import {
  Button,
  Field,
  IconButton,
  Input,
  Notice,
  Select,
  Sheet,
  Switch,
  Textarea,
  useConfirm,
} from '../../components/ui';
import {
  APPOINTMENT_PRIVATE_COLLECTION,
  createAppointmentId,
  db,
  getFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { normalizeAppointmentContact, type AppointmentContact } from '../../hooks/useAppointmentContacts';
import {
  combineServices,
  getAppointmentServices,
  MAX_SERVICES_PER_APPOINTMENT,
  toAppointmentService,
} from '../../lib/appointmentServices';
import {
  addMinutesToTime,
  findOverlappingAppointment,
  findOverlappingClosedRange,
  getAvailableSlotsForDate,
  isBusinessDay,
  isValidTimeValue,
  slotFitsWithinAvailabilityWindow,
} from '../../lib/availability';
import { buildBillingFirestoreFields, hasRecordedDeposit, hasRecordedServicePayment, MAX_BILLING_AMOUNT } from '../../lib/billing';
import { getClosedRangesForEmployee, isDayClosed } from '../../lib/closedDays';
import { getTodayDateKey, isValidDateKey, parseDateKey } from '../../lib/dates';
import { getEmployeeIdWithFallback, getEmployeeNameWithFallback } from '../../lib/employees';
import { formatCurrency, formatDuration, parseLocalizedNumber, roundCurrency } from '../../lib/format';
import { getAvailabilityWindow } from '../../lib/studioSettings';
import { cn } from '../../lib/utils';
import { isValidClientPhone, isValidWhatsAppPhone, toWhatsAppNumber } from '../../lib/whatsapp';
import {
  DEFAULT_EMPLOYEE_ID,
  type Appointment,
  type AppointmentService,
  type Employee,
  type Service,
  type StudioSettings,
} from '../../types';
import { APPOINTMENT_STATUS_LABELS, MAX_CLIENT_NAME_LENGTH } from './constants';

const MAX_NOTES_LENGTH = 1000;
const MAX_PHONE_LENGTH = 25;

type AppointmentDraft = {
  /** Servicios del turno, en orden (siempre hay al menos un renglón; '' es uno todavía sin elegir). */
  serviceIds: string[];
  employeeId: string;
  clientFirstName: string;
  clientLastName: string;
  date: string;
  startTime: string;
  status: Appointment['status'];
  /** Seña sugerida (para recordatorios por WhatsApp); vacío equivale a 0. */
  depositAmount: string;
  /** Si la clienta ya abonó efectivamente la seña. */
  depositPaidEnabled: boolean;
  depositPaidAmount: string;
  depositPaidDate: string;
  clientPhone: string;
  notes: string;
};

type ContactState = 'loading' | 'ready' | 'error';

const getSavedServiceIds = (appointment: Appointment) => (
  getAppointmentServices(appointment).map((service) => service.id)
);

const sameServiceIds = (a: readonly string[], b: readonly string[]) => (
  a.length === b.length && a.every((id, index) => id === b[index])
);

const toDraft = (appointment: Appointment): AppointmentDraft => ({
  serviceIds: getSavedServiceIds(appointment),
  employeeId: getEmployeeIdWithFallback(appointment),
  clientFirstName: appointment.clientFirstName,
  clientLastName: appointment.clientLastName,
  date: appointment.date,
  startTime: appointment.startTime,
  status: appointment.status,
  depositAmount: appointment.depositAmount > 0 ? String(appointment.depositAmount) : '',
  depositPaidEnabled: false,
  depositPaidAmount: appointment.depositAmount > 0 ? String(appointment.depositAmount) : '',
  depositPaidDate: getTodayDateKey(),
  clientPhone: '',
  notes: '',
});

const createDraft = (services: Service[], settings: StudioSettings, date: string): AppointmentDraft => {
  const service = services.find((entry) => entry.isActive) ?? services[0];
  const suggestedDeposit = settings.depositAmount > 0 ? String(settings.depositAmount) : '';

  return {
    serviceIds: [service?.id ?? ''],
    employeeId: service ? getEmployeeIdWithFallback(service) : DEFAULT_EMPLOYEE_ID,
    clientFirstName: '',
    clientLastName: '',
    date: isValidDateKey(date) && date >= getTodayDateKey() ? date : getTodayDateKey(),
    startTime: '',
    // Los turnos que carga el estudio ya están acordados con la clienta.
    status: 'confirmed',
    depositAmount: suggestedDeposit,
    depositPaidEnabled: false,
    depositPaidAmount: suggestedDeposit,
    depositPaidDate: getTodayDateKey(),
    clientPhone: '',
    notes: '',
  };
};

type DraftService = AppointmentService & {
  /** Sigue en el catálogo; si no, se muestra con los datos guardados en el turno. */
  inCatalog: boolean;
};

/**
 * Servicios elegidos, renglón por renglón (null si falta elegirlo o ya no existe). Los que el turno
 * ya tenía conservan el precio y la duración del momento de la reserva; los que se suman toman los
 * del catálogo.
 */
const resolveDraftServices = (
  serviceIds: readonly string[],
  services: Service[],
  source: Appointment | null,
): Array<DraftService | null> => {
  const savedServices = source ? getAppointmentServices(source) : [];

  return serviceIds.map((id) => {
    const catalogService = services.find((entry) => entry.id === id);
    const savedService = savedServices.find((entry) => entry.id === id);

    if (savedService) return { ...savedService, inCatalog: Boolean(catalogService) };
    if (catalogService) return { ...toAppointmentService(catalogService), inCatalog: true };
    return null;
  });
};

/** Empleada elegida; si ya no está en Empleadas, se arma con el nombre guardado en el turno. */
const resolveDraftEmployee = (draft: AppointmentDraft, employees: Employee[], source: Appointment | null): Employee | null => {
  const employee = employees.find((entry) => entry.id === draft.employeeId);
  if (employee) return employee;

  if (source && getEmployeeIdWithFallback(source) === draft.employeeId) {
    return {
      id: draft.employeeId,
      name: getEmployeeNameWithFallback(source),
      createdAt: source.createdAt,
      updatedAt: source.createdAt,
    };
  }

  return null;
};

export type AppointmentSavedResult = {
  date: string;
  created: boolean;
  /** Mensaje si el turno se guardó pero el teléfono o las notas no. */
  contactError?: string;
};

type AppointmentEditorProps = {
  open: boolean;
  onClose: () => void;
  /** Turno tal como estaba al abrir el editor, o null para cargar uno nuevo. */
  appointment: Appointment | null;
  /** Día propuesto para un turno nuevo. */
  initialDate: string;
  data: AdminData;
  settings: StudioSettings;
  onSaved: (result: AppointmentSavedResult) => void;
};

export default function AppointmentEditor({
  open,
  onClose,
  appointment,
  initialDate,
  data,
  settings,
  onSaved,
}: AppointmentEditorProps) {
  const formId = useId();
  const servicesLabelId = useId();
  const confirm = useConfirm();
  const { services, sortedServices, employees, appointments } = data;
  const isNew = appointment === null;
  const [draft, setDraft] = useState(() => (
    appointment ? toDraft(appointment) : createDraft(sortedServices, settings, initialDate)
  ));
  const [contactState, setContactState] = useState<ContactState>(isNew ? 'ready' : 'loading');
  const [savedContact, setSavedContact] = useState<AppointmentContact | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  // Datos en vivo del turno (por si cambió desde otro dispositivo).
  const liveAppointment = appointment ? appointments.find((entry) => entry.id === appointment.id) ?? null : null;
  const source = liveAppointment ?? appointment;

  // Teléfono y notas: están en una colección aparte, sin lectura pública.
  useEffect(() => {
    if (!appointment) return undefined;
    let cancelled = false;

    getDoc(doc(db, APPOINTMENT_PRIVATE_COLLECTION, appointment.id))
      .then((snapshot) => {
        if (cancelled) return;
        const contact = snapshot.exists() ? normalizeAppointmentContact(snapshot.data()) : null;
        const recordedDeposit = hasRecordedDeposit(contact);
        setSavedContact(contact);
        setDraft((current) => ({
          ...current,
          clientPhone: contact?.clientPhone ?? '',
          notes: contact?.notes ?? '',
          depositPaidEnabled: recordedDeposit,
          depositPaidAmount: recordedDeposit
            ? String(contact!.depositPaidAmount)
            : (appointment.depositAmount > 0 ? String(appointment.depositAmount) : ''),
          depositPaidDate: recordedDeposit && contact?.depositPaidDate
            ? contact.depositPaidDate
            : getTodayDateKey(),
        }));
        setContactState('ready');
      })
      .catch((loadError) => {
        logFirestoreError(loadError, OperationType.GET, `${APPOINTMENT_PRIVATE_COLLECTION}/${appointment.id}`);
        if (!cancelled) setContactState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [appointment]);

  const draftServices = resolveDraftServices(draft.serviceIds, services, source);
  const chosenServices = draftServices.filter((service): service is DraftService => service !== null);
  // El turno completo (un servicio, o varios sumados); null mientras falte elegir alguno.
  const draftTurn = chosenServices.length === draftServices.length ? combineServices(chosenServices) : null;
  const draftEmployee = resolveDraftEmployee(draft, employees, source);
  const employeeMissing = Boolean(draftEmployee && !employees.some((employee) => employee.id === draft.employeeId));
  const keepsServices = Boolean(source && sameServiceIds(draft.serviceIds, getSavedServiceIds(source)));
  const draftDuration = draftTurn ? (keepsServices && source ? source.durationMinutes : draftTurn.durationMinutes) : null;
  const draftPrice = draftTurn ? (keepsServices && source ? source.price : draftTurn.price) : null;
  const hasSeveralServices = draft.serviceIds.length > 1;
  const canAddService = draft.serviceIds.length < MAX_SERVICES_PER_APPOINTMENT
    && !draft.serviceIds.includes('')
    && sortedServices.some((service) => !draft.serviceIds.includes(service.id));
  const draftEndTime = draftDuration && isValidTimeValue(draft.startTime)
    ? addMinutesToTime(draft.startTime, draftDuration)
    : null;
  const availabilityWindow = getAvailabilityWindow(settings);
  const { startTime: windowStart, endTime: windowEnd } = availabilityWindow;
  const { closedDays } = settings;
  // Día cerrado desde el panel (para todo el estudio o para la empleada elegida).
  const draftDayClosed = isValidDateKey(draft.date) && isDayClosed(closedDays, draft.date, draft.employeeId);

  // Horarios libres de la empleada ese día, para elegir con un toque (sin los horarios cerrados).
  const freeSlots = useMemo(() => {
    if (!draftDuration || !isValidDateKey(draft.date)) return null;
    if (draftDayClosed) return [];

    const dayAppointments = appointments.filter((entry) => (
      entry.date === draft.date
      && entry.id !== appointment?.id
      && getEmployeeIdWithFallback(entry) === draft.employeeId
    ));

    return getAvailableSlotsForDate(
      parseDateKey(draft.date),
      draftDuration,
      dayAppointments,
      {
        startTime: windowStart,
        endTime: windowEnd,
        closedRanges: getClosedRangesForEmployee(closedDays, draft.employeeId),
      },
    );
  }, [appointments, appointment?.id, closedDays, draft.date, draft.employeeId, draftDuration, draftDayClosed, windowStart, windowEnd]);

  const phoneValue = draft.clientPhone.trim();
  const phoneInvalid = phoneValue !== '' && !isValidClientPhone(phoneValue);
  const phoneError = phoneTouched && phoneInvalid ? 'Revisá el número: tiene que incluir el código de área.' : undefined;

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [error]);

  // Para controlar superposiciones en fechas viejas, el panel tiene que tener esos turnos.
  const { ensureAppointmentsSince } = data;
  useEffect(() => {
    ensureAppointmentsSince(draft.date);
  }, [ensureAppointmentsSince, draft.date]);

  const updateDraft = (patch: Partial<AppointmentDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError('');
  };

  const changeService = (index: number, serviceId: string) => {
    const serviceIds = draft.serviceIds.map((id, position) => (position === index ? serviceId : id));
    const service = services.find((entry) => entry.id === serviceId);
    // En un turno nuevo, el primer servicio propone a su empleada.
    updateDraft(isNew && index === 0 && service
      ? { serviceIds, employeeId: getEmployeeIdWithFallback(service) }
      : { serviceIds });
  };

  // Suma un renglón vacío: el servicio se elige después, así no se agrega uno por error.
  const addService = () => updateDraft({ serviceIds: [...draft.serviceIds, ''] });

  const removeService = (index: number) => {
    updateDraft({ serviceIds: draft.serviceIds.filter((_, position) => position !== index) });
  };

  const savePrivateData = async (
    appointmentId: string,
    payload: Record<string, unknown>,
  ) => {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, APPOINTMENT_PRIVATE_COLLECTION, appointmentId),
      savedContact ? { ...payload, updatedAt: now } : { ...payload, createdAt: now, updatedAt: now },
      { merge: true },
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    if (!isNew && !liveAppointment) {
      setError('El turno ya no existe o se modificó desde otro dispositivo.');
      return;
    }

    const resolvedServices = resolveDraftServices(draft.serviceIds, services, liveAppointment);
    const turnServices = resolvedServices.filter((service): service is DraftService => service !== null);
    if (turnServices.length === 0 || turnServices.length !== resolvedServices.length) {
      setError(
        services.length === 0
          ? 'Primero cargá un servicio en la pestaña Servicios.'
          : draft.serviceIds.length > 1
            ? 'Elegí el servicio que falta, o quitá ese renglón.'
            : 'Elegí un servicio válido antes de guardar.',
      );
      return;
    }
    const turn = combineServices(turnServices);

    const employee = resolveDraftEmployee(draft, employees, liveAppointment);
    if (!employee) {
      setError('Elegí una empleada válida antes de guardar.');
      return;
    }

    const clientFirstName = draft.clientFirstName.trim();
    const clientLastName = draft.clientLastName.trim();
    const date = draft.date.trim();
    const startTime = draft.startTime.trim();
    const notes = draft.notes.trim();
    const { status } = draft;

    if (!clientFirstName || !clientLastName) {
      setError('Completá nombre y apellido.');
      return;
    }

    if (clientFirstName.length > MAX_CLIENT_NAME_LENGTH || clientLastName.length > MAX_CLIENT_NAME_LENGTH) {
      setError(`El nombre y el apellido pueden tener hasta ${MAX_CLIENT_NAME_LENGTH} caracteres cada uno.`);
      return;
    }

    if (!isValidDateKey(date)) {
      setError('Elegí una fecha válida.');
      return;
    }

    if (!isValidTimeValue(startTime)) {
      setError(isNew ? 'Elegí un horario libre o escribí la hora de inicio.' : 'Elegí una hora válida.');
      return;
    }

    const parsedDeposit = draft.depositAmount.trim() === '' ? 0 : parseLocalizedNumber(draft.depositAmount);
    if (parsedDeposit === null || parsedDeposit < 0) {
      setError('Revisá la seña sugerida: tiene que ser un número (0 si no aplica).');
      return;
    }
    const depositAmount = roundCurrency(parsedDeposit);

    let depositPaidAmount = 0;
    let depositPaidDate = '';
    if (draft.depositPaidEnabled) {
      const parsedPaidDeposit = parseLocalizedNumber(draft.depositPaidAmount);
      if (parsedPaidDeposit === null || parsedPaidDeposit <= 0 || parsedPaidDeposit > MAX_BILLING_AMOUNT) {
        setError('Ingresá el monto de la seña cobrada, o desactivá «Ya abonó seña».');
        return;
      }
      if (!isValidDateKey(draft.depositPaidDate)) {
        setError('Elegí la fecha en que se cobró la seña.');
        return;
      }
      depositPaidAmount = roundCurrency(parsedPaidDeposit);
      depositPaidDate = draft.depositPaidDate;
    }

    let clientPhone = '';
    if (phoneValue) {
      const whatsappNumber = toWhatsAppNumber(phoneValue);
      if (!isValidClientPhone(phoneValue) || !isValidWhatsAppPhone(whatsappNumber)) {
        setPhoneTouched(true);
        setError('Revisá el teléfono: tiene que incluir el código de área.');
        return;
      }
      clientPhone = whatsappNumber;
    }

    if (notes.length > MAX_NOTES_LENGTH) {
      setError(`Las notas pueden tener hasta ${MAX_NOTES_LENGTH} caracteres.`);
      return;
    }

    // El precio y la duración son los del momento de la reserva: solo se actualizan si se cambian los servicios.
    const servicesChanged = !liveAppointment || !sameServiceIds(draft.serviceIds, getSavedServiceIds(liveAppointment));
    const durationMinutes = servicesChanged ? turn.durationMinutes : liveAppointment.durationMinutes;
    const endTime = addMinutesToTime(startTime, durationMinutes);

    if (!isValidTimeValue(endTime) || endTime <= startTime) {
      setError('El turno tiene que terminar antes de la medianoche.');
      return;
    }

    if (status !== 'cancelled') {
      const overlapping = findOverlappingAppointment(appointments, {
        date,
        employeeId: employee.id,
        startTime,
        endTime,
        excludeId: liveAppointment?.id,
      });

      if (overlapping) {
        setError(
          `Se superpone con el turno de ${overlapping.clientFirstName} ${overlapping.clientLastName} (${overlapping.startTime} a ${overlapping.endTime}) de ${employee.name}.`,
        );
        return;
      }

      const scheduleChanged = !liveAppointment
        || date !== liveAppointment.date
        || startTime !== liveAppointment.startTime
        || endTime !== liveAppointment.endTime;

      if (scheduleChanged) {
        const closedRange = findOverlappingClosedRange(
          date,
          startTime,
          durationMinutes,
          getClosedRangesForEmployee(closedDays, employee.id),
        );
        const scheduleWarning = !isBusinessDay(parseDateKey(date))
          ? 'El turno cae domingo, y el estudio está cerrado.'
          : isDayClosed(closedDays, date, employee.id)
            ? 'El turno cae en un día cerrado: la web no ofrece turnos ese día.'
            : closedRange
              ? `El turno cae en un horario cerrado (${closedRange.startTime} a ${closedRange.endTime}): la web no ofrece turnos en ese horario.`
              : !slotFitsWithinAvailabilityWindow(startTime, durationMinutes, availabilityWindow)
                ? `El turno queda fuera del horario de atención (${availabilityWindow.startTime} a ${availabilityWindow.endTime}).`
                : '';

        if (scheduleWarning) {
          const proceed = await confirm({
            title: '¿Guardar el turno igual?',
            description: scheduleWarning,
            confirmLabel: 'Guardar igual',
            cancelLabel: 'Revisar',
          });
          if (!proceed) return;
        }
      }
    }

    const previousDepositPaid = hasRecordedDeposit(savedContact) ? savedContact!.depositPaidAmount : 0;
    const previousDepositDate = hasRecordedDeposit(savedContact) ? savedContact!.depositPaidDate : '';
    const existingHasBilling = hasRecordedDeposit(savedContact) || hasRecordedServicePayment(savedContact);
    const depositBillingChanged = depositPaidAmount !== previousDepositPaid || depositPaidDate !== previousDepositDate;
    const dateChangedWithBilling = Boolean(liveAppointment && date !== liveAppointment.date && existingHasBilling);

    const shouldWriteBilling = contactState === 'ready' && (depositBillingChanged || dateChangedWithBilling);
    const contactChanged = contactState === 'ready' && (
      clientPhone !== (savedContact?.clientPhone ?? '')
      || notes !== (savedContact?.notes ?? '')
      || shouldWriteBilling
    );

    try {
      setSaving(true);
      setError('');

      let appointmentId: string;

      if (!liveAppointment) {
        appointmentId = createAppointmentId();
        // `turn` trae el nombre, la duración y el precio totales (y el detalle, si son varios servicios).
        const newAppointment: Omit<Appointment, 'id'> = {
          ...turn,
          date,
          startTime,
          endTime,
          clientFirstName,
          clientLastName,
          status,
          depositAmount,
          employeeId: employee.id,
          employeeName: employee.name,
          createdAt: new Date().toISOString(),
        };
        await setDoc(doc(db, 'appointments', appointmentId), newAppointment);
      } else {
        appointmentId = liveAppointment.id;
        const updates: Partial<Omit<Appointment, 'id' | 'services'>> & { services?: AppointmentService[] | FieldValue } = {
          date,
          startTime,
          endTime,
          clientFirstName,
          clientLastName,
          status,
          depositAmount,
          employeeId: employee.id,
          employeeName: employee.name,
        };

        if (servicesChanged) {
          updates.serviceId = turn.serviceId;
          updates.serviceName = turn.serviceName;
          updates.durationMinutes = turn.durationMinutes;
          updates.price = turn.price;
          // El detalle solo existe en los turnos combinados: si queda un solo servicio, se borra.
          if (turn.services) {
            updates.services = turn.services;
          } else if (liveAppointment.services !== undefined) {
            updates.services = deleteField();
          }
        }

        await updateDoc(doc(db, 'appointments', appointmentId), updates);
      }

      let contactError: string | undefined;
      if (contactChanged) {
        try {
          const billingPatch = shouldWriteBilling
            ? buildBillingFirestoreFields({
              appointmentDate: date,
              depositPaidAmount,
              depositPaidDate,
              servicePaidAmount: hasRecordedServicePayment(savedContact) ? savedContact!.servicePaidAmount : null,
              servicePaidDate: savedContact?.servicePaidDate ?? '',
              paymentAdjustment: savedContact?.paymentAdjustment ?? 'normal',
              paymentNotes: savedContact?.paymentNotes ?? '',
            })
            : {};
          await savePrivateData(appointmentId, { clientPhone, notes, ...billingPatch });
        } catch (contactSaveError) {
          logFirestoreError(contactSaveError, OperationType.WRITE, `${APPOINTMENT_PRIVATE_COLLECTION}/${appointmentId}`);
          contactError = getFirestoreErrorMessage(
            contactSaveError,
            'El turno se guardó, pero los datos privados (teléfono, seña o notas) no.',
          );
        }
      }

      onSaved({ date, created: isNew, contactError });
    } catch (saveError) {
      const path = liveAppointment ? `appointments/${liveAppointment.id}` : 'appointments';
      logFirestoreError(saveError, liveAppointment ? OperationType.UPDATE : OperationType.CREATE, path);
      setError(getFirestoreErrorMessage(saveError, 'No se pudo guardar el turno. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  const contactLoading = contactState === 'loading';
  const contactUnavailable = contactState === 'error';
  const clientName = appointment ? `${appointment.clientFirstName} ${appointment.clientLastName}`.trim() : '';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isNew ? 'Nuevo turno' : 'Editar turno'}
      description={isNew ? 'Para turnos que coordinás por WhatsApp o en persona.' : clientName}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} loading={saving}>
            {isNew ? 'Crear turno' : 'Guardar cambios'}
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        {isNew && services.length === 0 && (
          <Notice tone="warning">Primero cargá un servicio en la pestaña Servicios.</Notice>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre">
            <Input
              data-autofocus
              autoComplete="off"
              autoCapitalize="words"
              maxLength={MAX_CLIENT_NAME_LENGTH}
              value={draft.clientFirstName}
              onChange={(event) => updateDraft({ clientFirstName: event.target.value })}
            />
          </Field>
          <Field label="Apellido">
            <Input
              autoComplete="off"
              autoCapitalize="words"
              maxLength={MAX_CLIENT_NAME_LENGTH}
              value={draft.clientLastName}
              onChange={(event) => updateDraft({ clientLastName: event.target.value })}
            />
          </Field>
          <Field
            label="Teléfono (WhatsApp)"
            hint={phoneError ? undefined : contactUnavailable
              ? 'No se pudo cargar. Revisá que las reglas nuevas estén publicadas.'
              : 'Opcional. Con código de área, ej: 11 2345 6789.'}
            error={phoneError}
            className="sm:col-span-2"
          >
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={MAX_PHONE_LENGTH}
              placeholder={contactLoading ? 'Cargando…' : '11 2345 6789'}
              disabled={contactLoading || contactUnavailable}
              value={draft.clientPhone}
              onChange={(event) => updateDraft({ clientPhone: event.target.value })}
              onBlur={() => setPhoneTouched(true)}
            />
          </Field>
        </div>

        <div role="group" aria-labelledby={servicesLabelId}>
          <p id={servicesLabelId} className="mb-1.5 text-sm font-medium text-on-surface">
            {hasSeveralServices ? 'Servicios' : 'Servicio'}
          </p>
          <div className="space-y-2">
            {draft.serviceIds.map((serviceId, index) => {
              const draftService = draftServices[index];

              return (
                // El renglón se identifica por su lugar: el mismo servicio no puede estar dos veces.
                <div key={index} className="flex items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <Select
                      aria-label={hasSeveralServices ? `Servicio ${index + 1}` : 'Servicio'}
                      value={serviceId}
                      onChange={(event) => changeService(index, event.target.value)}
                      disabled={services.length === 0}
                    >
                      {serviceId === '' && <option value="">Elegí un servicio…</option>}
                      {draftService && !draftService.inCatalog && (
                        <option value={serviceId}>{draftService.name} (fuera del catálogo)</option>
                      )}
                      {sortedServices
                        .filter((service) => service.id === serviceId || !draft.serviceIds.includes(service.id))
                        .map((service) => (
                          <option key={service.id} value={service.id}>
                            {service.name}{service.isActive ? '' : ' (oculto)'}
                          </option>
                        ))}
                    </Select>
                  </div>
                  {hasSeveralServices && (
                    <IconButton
                      label={`Quitar el servicio ${index + 1}`}
                      icon={<X />}
                      onClick={() => removeService(index)}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {canAddService && (
            <Button variant="ghost" size="sm" icon={<Plus />} className="-ml-2 mt-1.5" onClick={addService}>
              Agregar otro servicio
            </Button>
          )}
          {hasSeveralServices && (
            <p className="mt-1.5 text-xs leading-relaxed text-on-surface-variant">
              Se hacen uno después del otro, en un solo turno.
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Atiende">
            <Select value={draft.employeeId} onChange={(event) => updateDraft({ employeeId: event.target.value })}>
              {employeeMissing && draftEmployee && (
                <option value={draft.employeeId}>{draftEmployee.name} (ya no está en Empleadas)</option>
              )}
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Estado">
            <Select
              value={draft.status}
              onChange={(event) => updateDraft({ status: event.target.value as Appointment['status'] })}
            >
              {(['pending', 'confirmed', 'cancelled'] as const).map((status) => (
                <option key={status} value={status}>{APPOINTMENT_STATUS_LABELS[status]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Fecha">
            <Input type="date" value={draft.date} onChange={(event) => updateDraft({ date: event.target.value })} />
          </Field>
          <Field label="Hora de inicio">
            <Input
              type="time"
              step={900}
              value={draft.startTime}
              onChange={(event) => updateDraft({ startTime: event.target.value })}
            />
          </Field>
        </div>

        {freeSlots && (
          <div>
            <p className="mb-2 text-sm font-medium text-on-surface">
              Horarios libres{draftEmployee ? ` de ${draftEmployee.name}` : ''}
            </p>
            {freeSlots.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {freeSlots.map((time) => (
                  <button
                    key={time}
                    type="button"
                    aria-pressed={draft.startTime === time}
                    onClick={() => updateDraft({ startTime: time })}
                    className={cn(
                      'min-h-9 min-w-[4.25rem] rounded-control border px-3 text-sm font-medium transition-colors',
                      draft.startTime === time
                        ? 'border-primary bg-primary text-on-primary'
                        : 'border-outline-variant bg-white text-on-surface hover:border-primary-dim',
                    )}
                  >
                    {time}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-on-surface-variant">
                {isValidDateKey(draft.date) && !isBusinessDay(parseDateKey(draft.date))
                  ? 'Los domingos el estudio está cerrado. Igual podés escribir una hora.'
                  : draftDayClosed
                    ? 'Ese día está cerrado. Igual podés escribir una hora.'
                    : 'No quedan horarios libres ese día. Igual podés escribir una hora.'}
              </p>
            )}
          </div>
        )}

        {draftDuration !== null && draftEndTime && (
          <p className="rounded-control bg-surface-container-lowest px-4 py-3 text-sm text-on-surface-variant">
            Termina a las <span className="font-medium text-on-surface">{draftEndTime}</span>
            {' · '}{formatDuration(draftDuration)}{' · '}{formatCurrency(draftPrice)}
            {!isNew && !keepsServices && (
              <span className="mt-1 block text-xs">Al cambiar los servicios se actualizan el precio y la duración del turno.</span>
            )}
          </p>
        )}

        <div className="space-y-3 rounded-control border border-outline-variant bg-surface-container-lowest p-3.5">
          <Switch
            checked={draft.depositPaidEnabled}
            disabled={contactLoading || contactUnavailable}
            onChange={(checked) => updateDraft({
              depositPaidEnabled: checked,
              depositPaidAmount: checked && !draft.depositPaidAmount.trim() && draft.depositAmount.trim()
                ? draft.depositAmount
                : draft.depositPaidAmount,
            })}
            label="¿Ya abonó seña?"
            description="Si la activás, esa seña se suma a la facturación real del día en que la cobraste."
          />

          {draft.depositPaidEnabled && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Seña cobrada">
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  disabled={contactLoading || contactUnavailable}
                  value={draft.depositPaidAmount}
                  onChange={(event) => updateDraft({ depositPaidAmount: event.target.value })}
                />
              </Field>
              <Field label="Fecha de cobro de la seña">
                <Input
                  type="date"
                  disabled={contactLoading || contactUnavailable}
                  value={draft.depositPaidDate}
                  onChange={(event) => updateDraft({ depositPaidDate: event.target.value })}
                />
              </Field>
            </div>
          )}

          <Field
            label="Seña sugerida (recordatorio por WhatsApp)"
            hint="Monto informativo para turnos pendientes. Dejalo vacío si no pedís seña."
          >
            <Input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={draft.depositAmount}
              onChange={(event) => updateDraft({ depositAmount: event.target.value })}
            />
          </Field>
        </div>

        <Field label="Notas internas" hint={`Solo las ven ustedes. ${draft.notes.length}/${MAX_NOTES_LENGTH}`}>
          <Textarea
            rows={3}
            maxLength={MAX_NOTES_LENGTH}
            placeholder={contactLoading ? 'Cargando…' : 'Ej: prefiere diseño francés, alérgica al…'}
            disabled={contactLoading || contactUnavailable}
            value={draft.notes}
            onChange={(event) => updateDraft({ notes: event.target.value })}
          />
        </Field>

        {error && (
          <div ref={errorRef}>
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </form>
    </Sheet>
  );
}
