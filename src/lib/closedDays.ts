import type { ClosedDay } from '../types';
import { isValidDateKey, shiftDateKey } from './dates';

/** Tope de cierres guardados (el mismo límite está en firestore.rules). */
export const MAX_CLOSED_DAYS = 200;

/** Al cerrar un día nuevo se descartan los cierres más viejos que esto. */
const CLOSED_DAY_RETENTION_DAYS = 60;

/** Cierres de una fecha: todo el estudio, o solo algunas empleadas. */
export type DayClosure = {
  studio: boolean;
  employeeIds: string[];
};

type ClosedDaysSource = readonly ClosedDay[] | null | undefined;

const compareClosedDays = (a: ClosedDay, b: ClosedDay) => (
  a.date.localeCompare(b.date) || (a.employeeId ?? '').localeCompare(b.employeeId ?? '')
);

/**
 * Lista limpia y ordenada por fecha: descarta entradas inválidas o repetidas, y si un día
 * está cerrado para todo el estudio, no guarda además los cierres de cada empleada.
 */
export const normalizeClosedDays = (source: unknown): ClosedDay[] => {
  if (!Array.isArray(source)) return [];

  const studioDates = new Set<string>();
  const employeeIdsByDate = new Map<string, Set<string>>();

  (source as Array<Partial<ClosedDay> | null>).forEach((entry) => {
    const date = entry?.date;
    if (!isValidDateKey(date)) return;

    const employeeId = typeof entry?.employeeId === 'string' ? entry.employeeId.trim() : '';
    if (!employeeId) {
      studioDates.add(date);
      return;
    }

    const employeeIds = employeeIdsByDate.get(date) ?? new Set<string>();
    employeeIds.add(employeeId);
    employeeIdsByDate.set(date, employeeIds);
  });

  const closedDays: ClosedDay[] = Array.from(studioDates, (date) => ({ date }));
  employeeIdsByDate.forEach((employeeIds, date) => {
    if (studioDates.has(date)) return;
    employeeIds.forEach((employeeId) => closedDays.push({ date, employeeId }));
  });

  return closedDays.sort(compareClosedDays);
};

/** Cierres agrupados por fecha, para pintar el calendario del panel. */
export const getClosuresByDate = (closedDays: ClosedDaysSource) => {
  const closures = new Map<string, DayClosure>();

  (closedDays ?? []).forEach((entry) => {
    const closure = closures.get(entry.date) ?? { studio: false, employeeIds: [] };
    if (entry.employeeId) {
      closure.employeeIds.push(entry.employeeId);
    } else {
      closure.studio = true;
    }
    closures.set(entry.date, closure);
  });

  return closures;
};

/**
 * ¿Ese día está cerrado? Sin empleada solo cuentan los cierres de todo el estudio;
 * con empleada, también los de ella.
 */
export const isDayClosed = (closedDays: ClosedDaysSource, dateKey: string, employeeId?: string | null) => (
  (closedDays ?? []).some((entry) => (
    entry.date === dateKey && (!entry.employeeId || entry.employeeId === employeeId)
  ))
);

/**
 * Fechas en las que esa empleada no atiende (cierres del estudio más los propios).
 * Con `null`, solo las fechas cerradas para todo el estudio.
 */
export const getClosedDatesForEmployee = (closedDays: ClosedDaysSource, employeeId: string | null) => (
  Array.from(new Set(
    (closedDays ?? [])
      .filter((entry) => !entry.employeeId || entry.employeeId === employeeId)
      .map((entry) => entry.date),
  )).sort()
);

/**
 * Cierra ese día para una empleada, o para todo el estudio si `employeeId` es null.
 * De paso descarta los cierres viejos, que ya no cambian nada.
 */
export const closeDay = (
  closedDays: ClosedDaysSource,
  dateKey: string,
  employeeId: string | null,
  todayKey: string,
) => {
  const oldestKeptKey = shiftDateKey(todayKey, -CLOSED_DAY_RETENTION_DAYS);
  const kept = (closedDays ?? []).filter((entry) => entry.date >= oldestKeptKey);

  return normalizeClosedDays([...kept, employeeId ? { date: dateKey, employeeId } : { date: dateKey }]);
};

/** Reabre ese día para una empleada, o para todas (estudio incluido) si `employeeId` es null. */
export const reopenDay = (closedDays: ClosedDaysSource, dateKey: string, employeeId: string | null) => (
  normalizeClosedDays((closedDays ?? []).filter((entry) => (
    entry.date !== dateKey || (employeeId !== null && entry.employeeId !== employeeId)
  )))
);
