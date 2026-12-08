import { useMemo, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Pencil, RotateCcw, X } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Notice,
  useConfirm,
  useToast,
} from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { findOverlappingAppointment, isValidTimeValue } from '../../lib/availability';
import { formatDateKeyLong, getTodayDateKey, isValidDateKey, shiftDateKey } from '../../lib/dates';
import { getEmployeeIdWithFallback, resolveEmployeeName } from '../../lib/employees';
import { capitalize, formatCurrency, formatDuration } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Appointment, StudioSettings } from '../../types';
import AppointmentEditor from './AppointmentEditor';
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_TONES, pluralize } from './constants';
import { AdminSectionHeader, ListSkeleton, useEditorState } from './shared';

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

type AppointmentsTabProps = {
  data: AdminData;
  settings: StudioSettings;
};

export default function AppointmentsTab({ data, settings }: AppointmentsTabProps) {
  const { appointments, appointmentsLoaded, employees } = data;
  const confirm = useConfirm();
  const toast = useToast();
  const editor = useEditorState<Appointment>();
  const [selectedDate, setSelectedDate] = useState(getTodayDateKey);
  const [updating, setUpdating] = useState<{ id: string; status: Appointment['status'] } | null>(null);
  const [actionError, setActionError] = useState('');

  const todayKey = getTodayDateKey();
  const isToday = selectedDate === todayKey;

  const dayAppointments = useMemo(() => (
    appointments
      .filter((appointment) => appointment.date === selectedDate)
      .sort((a, b) => (
        a.startTime.localeCompare(b.startTime) || a.clientFirstName.localeCompare(b.clientFirstName, 'es')
      ))
  ), [appointments, selectedDate]);

  const activeCount = dayAppointments.filter((appointment) => appointment.status !== 'cancelled').length;
  const pendingCount = dayAppointments.filter((appointment) => appointment.status === 'pending').length;
  const daySummary = activeCount === 0
    ? 'Sin turnos activos'
    : `${pluralize(activeCount, 'turno', 'turnos')}${pendingCount > 0 ? ` · ${pluralize(pendingCount, 'pendiente', 'pendientes')}` : ''}`;

  const changeDate = (nextDate: string) => {
    setSelectedDate(isValidDateKey(nextDate) ? nextDate : getTodayDateKey());
    setActionError('');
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
        description: `${appointment.serviceName}, ${appointment.startTime} hs. El horario vuelve a quedar libre para reservar.`,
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

  return (
    <div>
      <AdminSectionHeader title="Turnos" description="Confirmá, cancelá o editá los turnos de cada día." />

      <Card padding="sm" className="mb-5">
        <div className="flex items-center gap-2">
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
        <div className="mt-3 flex items-end gap-2 border-t border-outline-variant pt-3">
          <Button variant={isToday ? 'soft' : 'secondary'} disabled={isToday} onClick={() => changeDate(todayKey)}>
            Hoy
          </Button>
          <Field label="Ir a una fecha" hideLabel className="min-w-0 flex-1">
            <Input type="date" value={selectedDate} onChange={(event) => changeDate(event.target.value)} />
          </Field>
        </div>
      </Card>

      {actionError && <Notice tone="error" className="mb-4">{actionError}</Notice>}

      {!appointmentsLoaded ? (
        <ListSkeleton rows={3} />
      ) : dayAppointments.length === 0 ? (
        <EmptyState
          icon={<CalendarDays />}
          title="No hay turnos para este día"
          description={isToday ? 'Las reservas nuevas aparecen acá al instante.' : 'Usá las flechas o el calendario para ver otro día.'}
        />
      ) : (
        <ul className="space-y-3">
          {dayAppointments.map((appointment) => {
            const updatingStatus = updating?.id === appointment.id ? updating.status : null;
            const isCancelled = appointment.status === 'cancelled';
            const clientName = `${appointment.clientFirstName} ${appointment.clientLastName}`.trim();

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
                  <Button
                    variant="ghost"
                    className="flex-1 sm:ml-auto sm:flex-none"
                    icon={<Pencil className="max-sm:hidden" />}
                    onClick={() => editor.open(appointment)}
                  >
                    Editar
                  </Button>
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
          appointment={editor.state.value}
          data={data}
          settings={settings}
          onSaved={(date) => {
            editor.close();
            changeDate(date);
            toast.success('Turno actualizado.');
          }}
        />
      )}
    </div>
  );
}
