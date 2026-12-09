import type { ReactNode } from 'react';
import { Check, Pencil, RotateCcw, StickyNote, X } from 'lucide-react';
import { Badge, Button, Card } from '../../components/ui';
import type { AppointmentContact } from '../../hooks/useAppointmentContacts';
import { resolveEmployeeName } from '../../lib/employees';
import { formatCurrency, formatDuration } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Appointment, Employee } from '../../types';
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_TONES } from './constants';

const TIME_COLUMN_CLASSES: Record<Appointment['status'], string> = {
  pending: 'bg-pending-container text-pending',
  confirmed: 'bg-confirmed-container text-confirmed',
  cancelled: 'bg-cancelled-container text-cancelled',
};

type DayAppointmentListProps = {
  appointments: Appointment[];
  employees: Employee[];
  contacts: Record<string, AppointmentContact | undefined>;
  updating: { id: string; status: Appointment['status'] } | null;
  onChangeStatus: (appointment: Appointment, status: Appointment['status']) => void;
  onEdit: (appointment: Appointment) => void;
  renderWhatsAppLink: (appointment: Appointment) => ReactNode;
  className?: string;
};

/** Tarjetas con los turnos de un día y sus acciones (confirmar, cancelar, reactivar, WhatsApp y editar). */
export default function DayAppointmentList({
  appointments,
  employees,
  contacts,
  updating,
  onChangeStatus,
  onEdit,
  renderWhatsAppLink,
  className,
}: DayAppointmentListProps) {
  return (
    <ul className={cn('space-y-3', className)}>
      {appointments.map((appointment) => {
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
                  onClick={() => onChangeStatus(appointment, 'confirmed')}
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
                  onClick={() => onChangeStatus(appointment, 'cancelled')}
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
                  onClick={() => onChangeStatus(appointment, 'confirmed')}
                >
                  Reactivar
                </Button>
              )}
              <div className="flex gap-1 sm:ml-auto">
                {renderWhatsAppLink(appointment)}
                <Button
                  variant="ghost"
                  className="max-sm:px-3"
                  icon={<Pencil />}
                  aria-label={`Editar el turno de las ${appointment.startTime} (${clientName})`}
                  onClick={() => onEdit(appointment)}
                >
                  <span className="max-sm:sr-only">Editar</span>
                </Button>
              </div>
            </div>
          </Card>
        );
      })}
    </ul>
  );
}
