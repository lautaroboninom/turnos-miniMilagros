import type { Service } from '../types';

type OrderableService = Pick<Service, 'id' | 'name' | 'sortOrder'>;

export type ServiceSortOrderUpdate = { id: string; sortOrder: number };

const getSortOrder = (service: OrderableService) => (
  typeof service.sortOrder === 'number' && Number.isFinite(service.sortOrder) ? service.sortOrder : null
);

/**
 * Orden de los servicios en la web y en el panel: el que se eligió arrastrándolos.
 * Los que todavía no tienen lugar (los cargados antes de poder ordenarlos) van al final, por nombre.
 */
export const compareServices = (a: OrderableService, b: OrderableService) => {
  const aOrder = getSortOrder(a);
  const bOrder = getSortOrder(b);

  if (aOrder !== null && bOrder !== null) {
    if (aOrder !== bOrder) return aOrder - bOrder;
  } else if (aOrder !== null || bOrder !== null) {
    return aOrder !== null ? -1 : 1;
  }

  return a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id);
};

export const sortServices = <T extends OrderableService>(services: T[]) => [...services].sort(compareServices);

/**
 * Lo que hay que guardar para dejar los servicios en el orden de `orderedIds`: el lugar de cada uno
 * (0, 1, 2…), solo para los que cambian. Los que falten en `orderedIds` quedan al final, como estaban.
 */
export const getSortOrderUpdates = (services: OrderableService[], orderedIds: string[]): ServiceSortOrderUpdate[] => {
  const byId = new Map(services.map((service) => [service.id, service]));
  const ids = new Set<string>();

  orderedIds.forEach((id) => {
    if (byId.has(id)) ids.add(id);
  });
  sortServices(services).forEach((service) => ids.add(service.id));

  return Array.from(ids).flatMap((id, sortOrder) => (
    byId.get(id)?.sortOrder === sortOrder ? [] : [{ id, sortOrder }]
  ));
};

/**
 * Lugar para un servicio nuevo: el último. Si todavía no se ordenó nada, ninguno (así sigue el orden por nombre
 * en vez de saltar al principio).
 */
export const getNextSortOrder = (services: OrderableService[]) => {
  const orders = services.map(getSortOrder).filter((order): order is number => order !== null);
  return orders.length > 0 ? Math.max(...orders) + 1 : null;
};
