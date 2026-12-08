import { CalendarDays, Settings, Share2, Sparkles, Users } from 'lucide-react';
import type { BadgeTone } from '../../components/ui';
import type { Appointment } from '../../types';

export const ADMIN_TABS = [
  { id: 'turnos', label: 'Turnos', icon: CalendarDays },
  { id: 'compartir', label: 'Compartir', icon: Share2 },
  { id: 'servicios', label: 'Servicios', icon: Sparkles },
  { id: 'empleadas', label: 'Empleadas', icon: Users },
  { id: 'ajustes', label: 'Ajustes', icon: Settings },
] as const;

export type AdminTabId = typeof ADMIN_TABS[number]['id'];

/** Pestaña a partir de `?tab=` (acepta el nombre viejo "config"). */
export const parseAdminTab = (value: string | null): AdminTabId => {
  if (value === 'config') return 'ajustes';
  const tab = ADMIN_TABS.find((entry) => entry.id === value);
  return tab ? tab.id : 'turnos';
};

export const APPOINTMENT_STATUS_LABELS: Record<Appointment['status'], string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  cancelled: 'Cancelado',
};

export const APPOINTMENT_STATUS_TONES: Record<Appointment['status'], BadgeTone> = {
  pending: 'pending',
  confirmed: 'confirmed',
  cancelled: 'cancelled',
};

export const MAX_SERVICE_NAME_LENGTH = 100;
export const MAX_CLIENT_NAME_LENGTH = 50;
export const MAX_EMPLOYEE_NAME_LENGTH = 80;

export const BASE_SERVICES = [
  { name: 'Esmaltado', durationMinutes: 35, price: 5000 },
  { name: 'Kapping', durationMinutes: 60, price: 7000 },
  { name: 'Esculpidas básicas', durationMinutes: 90, price: 10000 },
  { name: 'Full set', durationMinutes: 120, price: 15000 },
  { name: 'Depilación definitiva', durationMinutes: 30, price: 4000 },
  { name: 'Full cejas', durationMinutes: 60, price: 6000 },
  { name: 'Lifting de pestañas', durationMinutes: 60, price: 8000 },
  { name: 'Belleza de pies', durationMinutes: 60, price: 7500 },
  { name: 'Tratamientos capilares', durationMinutes: 90, price: 12000 },
  { name: 'Hidra lips', durationMinutes: 45, price: 9000 },
];

export const pluralize = (count: number, singular: string, plural: string) => (
  `${count} ${count === 1 ? singular : plural}`
);
