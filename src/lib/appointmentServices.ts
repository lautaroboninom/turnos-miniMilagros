import type { Appointment, AppointmentService, Service } from '../types';
import { getEmployeeIdWithFallback, getEmployeeNameWithFallback } from './employees';
import { roundCurrency } from './format';

/** Tope de servicios en un mismo turno (el mismo límite está en firestore.rules). */
export const MAX_SERVICES_PER_APPOINTMENT = 4;

/** Cómo se unen los nombres en `serviceName` cuando el turno combina varios servicios. */
export const SERVICE_NAME_SEPARATOR = ' + ';

/** Separador de los IDs en la dirección de la reserva: /reservar/id1,id2 */
export const SERVICE_IDS_SEPARATOR = ',';

type ServiceValues = Pick<Service, 'id' | 'name' | 'durationMinutes' | 'price'>;

/** Servicios elegidos en la dirección de la reserva: sin vacíos ni repetidos, y hasta el tope. */
export const parseServiceIdsParam = (param: string | null | undefined): string[] => {
  const ids = new Set<string>();

  (param ?? '').split(SERVICE_IDS_SEPARATOR).forEach((entry) => {
    const id = entry.trim();
    if (id) ids.add(id);
  });

  return Array.from(ids).slice(0, MAX_SERVICES_PER_APPOINTMENT);
};

export const buildBookingPath = (serviceIds: readonly string[]) => (
  `/reservar/${serviceIds.map(encodeURIComponent).join(SERVICE_IDS_SEPARATOR)}`
);

export const isBookableService = (service: Service | null | undefined): service is Service => (
  Boolean(service && service.isActive && Number(service.durationMinutes) > 0)
);

/**
 * Servicios de `serviceIds` que se pueden reservar juntos, en ese orden: los que existen y están
 * activos, y que atiende la misma empleada que el primero (un turno tiene una sola profesional).
 */
export const pickCombinableServices = (catalog: readonly Service[], serviceIds: readonly string[]): Service[] => {
  const picked: Service[] = [];

  serviceIds.forEach((id) => {
    const service = catalog.find((entry) => entry.id === id);
    if (!isBookableService(service) || picked.some((entry) => entry.id === id)) return;
    if (picked.length > 0 && getEmployeeIdWithFallback(service) !== getEmployeeIdWithFallback(picked[0])) return;
    if (picked.length < MAX_SERVICES_PER_APPOINTMENT) picked.push(service);
  });

  return picked;
};

export type AddServiceBlock = 'selected' | 'limit' | 'employee';

/** Por qué no se puede sumar ese servicio a los ya elegidos, o null si se puede. */
export const getAddServiceBlock = (selected: readonly Service[], candidate: Service): AddServiceBlock | null => {
  if (selected.some((service) => service.id === candidate.id)) return 'selected';
  if (selected.length >= MAX_SERVICES_PER_APPOINTMENT) return 'limit';
  if (selected.length > 0 && getEmployeeIdWithFallback(candidate) !== getEmployeeIdWithFallback(selected[0])) {
    return 'employee';
  }
  return null;
};

/**
 * Por qué ese servicio no se puede sumar a los ya elegidos, dicho para la clienta ('' si se puede).
 * `dayMinutes` es lo que dura la jornada: un turno más largo no entra en ningún día.
 */
export const getAddServiceBlockReason = (
  selected: readonly Service[],
  candidate: Service,
  dayMinutes = Number.POSITIVE_INFINITY,
): string => {
  const block = getAddServiceBlock(selected, candidate);

  if (block === 'employee') return `Atiende ${getEmployeeNameWithFallback(candidate)}: se reserva en otro turno.`;
  if (block === 'limit') return `Hasta ${MAX_SERVICES_PER_APPOINTMENT} servicios por turno.`;
  if (block === 'selected' || selected.length === 0) return '';

  const totalMinutes = [...selected, candidate]
    .reduce((total, service) => total + (Number(service.durationMinutes) || 0), 0);
  return totalMinutes > dayMinutes ? 'No entra en el mismo día junto con lo que ya elegiste.' : '';
};

export const toAppointmentService = (service: ServiceValues): AppointmentService => ({
  id: service.id,
  name: service.name,
  durationMinutes: service.durationMinutes,
  price: service.price,
});

export type CombinedServiceFields = Pick<Appointment, 'serviceId' | 'serviceName' | 'durationMinutes' | 'price' | 'services'>;

/**
 * Campos de servicio de un turno: con un servicio quedan como siempre; con varios, el nombre unido,
 * la duración y el precio totales, y el detalle en `services`.
 */
export const combineServices = (services: readonly ServiceValues[]): CombinedServiceFields => {
  const items = services.map(toAppointmentService);

  const combined: CombinedServiceFields = {
    serviceId: items[0]?.id ?? '',
    serviceName: items.map((item) => item.name.trim()).join(SERVICE_NAME_SEPARATOR),
    durationMinutes: items.reduce((total, item) => total + (Number(item.durationMinutes) || 0), 0),
    price: roundCurrency(items.reduce((total, item) => total + (Number(item.price) || 0), 0)),
  };

  if (items.length > 1) combined.services = items;
  return combined;
};

const isAppointmentService = (value: unknown): value is AppointmentService => {
  const item = value as Partial<AppointmentService> | null;
  return Boolean(
    item
    && typeof item.id === 'string' && item.id
    && typeof item.name === 'string'
    && typeof item.durationMinutes === 'number' && Number.isFinite(item.durationMinutes)
    && typeof item.price === 'number' && Number.isFinite(item.price),
  );
};

type AppointmentServiceSource = Pick<Appointment, 'serviceId' | 'serviceName' | 'durationMinutes' | 'price' | 'services'>;

/** Servicios de un turno, uno por uno. Un turno de un solo servicio (o uno viejo) devuelve ese único servicio. */
export const getAppointmentServices = (appointment: AppointmentServiceSource): AppointmentService[] => {
  const detail = Array.isArray(appointment.services) ? appointment.services.filter(isAppointmentService) : [];
  if (detail.length > 1) return detail.map(toAppointmentService);

  return [{
    id: appointment.serviceId,
    name: appointment.serviceName,
    durationMinutes: appointment.durationMinutes,
    price: appointment.price,
  }];
};

export const getAppointmentServiceNames = (appointment: AppointmentServiceSource) => (
  getAppointmentServices(appointment).map((service) => service.name)
);
