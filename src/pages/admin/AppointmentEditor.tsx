import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { Button, Field, Input, Notice, Select, Sheet, useConfirm } from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import {
  addMinutesToTime,
  findOverlappingAppointment,
  isBusinessDay,
  isValidTimeValue,
  slotFitsWithinAvailabilityWindow,
} from '../../lib/availability';
import { isValidDateKey, parseDateKey } from '../../lib/dates';
import { getEmployeeIdWithFallback, getEmployeeNameWithFallback } from '../../lib/employees';
import { formatCurrency, formatDuration } from '../../lib/format';
import { getAvailabilityWindow } from '../../lib/studioSettings';
import type { Appointment, Employee, Service, StudioSettings } from '../../types';
import { APPOINTMENT_STATUS_LABELS, MAX_CLIENT_NAME_LENGTH } from './constants';

type AppointmentDraft = {
  serviceId: string;
  employeeId: string;
  clientFirstName: string;
  clientLastName: string;
  date: string;
  startTime: string;
  status: Appointment['status'];
};

const toDraft = (appointment: Appointment): AppointmentDraft => ({
  serviceId: appointment.serviceId,
  employeeId: getEmployeeIdWithFallback(appointment),
  clientFirstName: appointment.clientFirstName,
  clientLastName: appointment.clientLastName,
  date: appointment.date,
  startTime: appointment.startTime,
  status: appointment.status,
});

/** Servicio elegido; si ya no está en el catálogo, se arma con los datos guardados en el turno. */
const resolveDraftService = (draft: AppointmentDraft, services: Service[], source: Appointment): Service | null => {
  const service = services.find((entry) => entry.id === draft.serviceId);
  if (service) return service;

  if (source.serviceId === draft.serviceId) {
    return {
      id: source.serviceId,
      name: source.serviceName,
      durationMinutes: source.durationMinutes,
      price: source.price,
      isActive: true,
      createdAt: source.createdAt,
      employeeId: getEmployeeIdWithFallback(source),
      employeeName: getEmployeeNameWithFallback(source),
    };
  }

  return null;
};

/** Empleada elegida; si ya no está en Empleadas, se arma con el nombre guardado en el turno. */
const resolveDraftEmployee = (draft: AppointmentDraft, employees: Employee[], source: Appointment): Employee | null => {
  const employee = employees.find((entry) => entry.id === draft.employeeId);
  if (employee) return employee;

  if (getEmployeeIdWithFallback(source) === draft.employeeId) {
    return {
      id: draft.employeeId,
      name: getEmployeeNameWithFallback(source),
      createdAt: source.createdAt,
      updatedAt: source.createdAt,
    };
  }

  return null;
};

type AppointmentEditorProps = {
  open: boolean;
  onClose: () => void;
  /** Turno tal como estaba al abrir el editor. */
  appointment: Appointment;
  data: AdminData;
  settings: StudioSettings;
  onSaved: (date: string) => void;
};

export default function AppointmentEditor({ open, onClose, appointment, data, settings, onSaved }: AppointmentEditorProps) {
  const formId = useId();
  const confirm = useConfirm();
  const [draft, setDraft] = useState(() => toDraft(appointment));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const { services, sortedServices, employees, appointments } = data;
  // Datos en vivo del turno (por si cambió desde otro dispositivo).
  const liveAppointment = appointments.find((entry) => entry.id === appointment.id) ?? null;
  const source = liveAppointment ?? appointment;

  const draftService = resolveDraftService(draft, services, source);
  const draftEmployee = resolveDraftEmployee(draft, employees, source);
  const serviceMissing = Boolean(draftService && !services.some((service) => service.id === draft.serviceId));
  const employeeMissing = Boolean(draftEmployee && !employees.some((employee) => employee.id === draft.employeeId));
  const keepsService = draft.serviceId === source.serviceId;
  const draftDuration = draftService ? (keepsService ? source.durationMinutes : draftService.durationMinutes) : null;
  const draftPrice = draftService ? (keepsService ? source.price : draftService.price) : null;
  const draftEndTime = draftDuration && isValidTimeValue(draft.startTime)
    ? addMinutesToTime(draft.startTime, draftDuration)
    : null;

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [error]);

  const updateDraft = (patch: Partial<AppointmentDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    if (!liveAppointment) {
      setError('El turno ya no existe o se modificó desde otro dispositivo.');
      return;
    }

    const service = resolveDraftService(draft, services, liveAppointment);
    if (!service) {
      setError('Elegí un servicio válido antes de guardar.');
      return;
    }

    const employee = resolveDraftEmployee(draft, employees, liveAppointment);
    if (!employee) {
      setError('Elegí una empleada válida antes de guardar.');
      return;
    }

    const clientFirstName = draft.clientFirstName.trim();
    const clientLastName = draft.clientLastName.trim();
    const date = draft.date.trim();
    const startTime = draft.startTime.trim();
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
      setError('Elegí una hora válida.');
      return;
    }

    // El precio, la duración y la seña son los del momento de la reserva:
    // solo se actualizan si se cambia el servicio.
    const serviceChanged = service.id !== liveAppointment.serviceId;
    const durationMinutes = serviceChanged ? service.durationMinutes : liveAppointment.durationMinutes;
    const endTime = addMinutesToTime(startTime, durationMinutes);

    if (!isValidTimeValue(endTime)) {
      setError('El turno tiene que terminar antes de la medianoche.');
      return;
    }

    if (status !== 'cancelled') {
      const overlapping = findOverlappingAppointment(appointments, {
        date,
        employeeId: employee.id,
        startTime,
        endTime,
        excludeId: liveAppointment.id,
      });

      if (overlapping) {
        setError(
          `Se superpone con el turno de ${overlapping.clientFirstName} ${overlapping.clientLastName} (${overlapping.startTime} a ${overlapping.endTime}) de ${employee.name}.`,
        );
        return;
      }

      const scheduleChanged = date !== liveAppointment.date
        || startTime !== liveAppointment.startTime
        || endTime !== liveAppointment.endTime;

      if (scheduleChanged) {
        const availabilityWindow = getAvailabilityWindow(settings);
        const scheduleWarning = !isBusinessDay(parseDateKey(date))
          ? 'El turno cae domingo, y el estudio está cerrado.'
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

    const updates: Partial<Omit<Appointment, 'id'>> = {
      date,
      startTime,
      endTime,
      clientFirstName,
      clientLastName,
      status,
      employeeId: employee.id,
      employeeName: employee.name,
    };

    if (serviceChanged) {
      updates.serviceId = service.id;
      updates.serviceName = service.name;
      updates.durationMinutes = service.durationMinutes;
      updates.price = service.price;
    }

    try {
      setSaving(true);
      setError('');
      await updateDoc(doc(db, 'appointments', liveAppointment.id), updates);
      onSaved(date);
    } catch (saveError) {
      logFirestoreError(saveError, OperationType.UPDATE, `appointments/${liveAppointment.id}`);
      setError(getFirestoreErrorMessage(saveError, 'No se pudo guardar el turno. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Editar turno"
      description={`${appointment.clientFirstName} ${appointment.clientLastName}`.trim()}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} loading={saving}>Guardar cambios</Button>
        </>
      )}
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre">
            <Input
              data-autofocus
              autoComplete="off"
              maxLength={MAX_CLIENT_NAME_LENGTH}
              value={draft.clientFirstName}
              onChange={(event) => updateDraft({ clientFirstName: event.target.value })}
            />
          </Field>
          <Field label="Apellido">
            <Input
              autoComplete="off"
              maxLength={MAX_CLIENT_NAME_LENGTH}
              value={draft.clientLastName}
              onChange={(event) => updateDraft({ clientLastName: event.target.value })}
            />
          </Field>
        </div>

        <Field label="Servicio">
          <Select value={draft.serviceId} onChange={(event) => updateDraft({ serviceId: event.target.value })}>
            {serviceMissing && draftService && (
              <option value={draft.serviceId}>{draftService.name} (fuera del catálogo)</option>
            )}
            {sortedServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name}{service.isActive ? '' : ' (oculto)'}
              </option>
            ))}
          </Select>
        </Field>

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

        {draftDuration !== null && draftEndTime && (
          <p className="rounded-control bg-surface-container-lowest px-4 py-3 text-sm text-on-surface-variant">
            Termina a las <span className="font-medium text-on-surface">{draftEndTime}</span>
            {' · '}{formatDuration(draftDuration)}{' · '}{formatCurrency(draftPrice)}
            {!keepsService && (
              <span className="mt-1 block text-xs">Al cambiar el servicio se actualizan el precio y la duración.</span>
            )}
          </p>
        )}

        {error && (
          <div ref={errorRef}>
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </form>
    </Sheet>
  );
}
