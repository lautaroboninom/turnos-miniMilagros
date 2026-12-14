import type { ClosedDay } from '../types';
import { isValidTimeValue, type ClosedTimeRange, type TimeRange } from './availability';
import { isValidDateKey, shiftDateKey } from './dates';

/** Tope de cierres guardados (el mismo límite está en firestore.rules). */
export const MAX_CLOSED_DAYS = 200;

/** Al cerrar un día nuevo se descartan los cierres más viejos que esto. */
const CLOSED_DAY_RETENTION_DAYS = 60;

/** Cierre de un horario (no del día entero). */
export type RangeClosure = ClosedDay & TimeRange;

/** Cierres de una fecha: todo el estudio, algunas empleadas, o solo algunos horarios. */
export type DayClosure = {
  /** Todo el estudio cerrado el día entero. */
  studio: boolean;
  /** Empleadas que no atienden en todo el día. */
  employeeIds: string[];
  /** Horarios cerrados (del estudio o de una empleada), por hora de inicio. */
  ranges: RangeClosure[];
};

type ClosedDaysSource = readonly ClosedDay[] | null | undefined;

/** ¿Cierra solo un horario? Sin horario, el cierre es del día entero. */
export const isRangeClosure = (entry: ClosedDay): entry is RangeClosure => (
  typeof entry.startTime === 'string' && typeof entry.endTime === 'string'
);

const compareClosedDays = (a: ClosedDay, b: ClosedDay) => (
  a.date.localeCompare(b.date)
  || (a.employeeId ?? '').localeCompare(b.employeeId ?? '')
  || (a.startTime ?? '').localeCompare(b.startTime ?? '')
);

/** Horario de la entrada: `null` si cierra el día entero, `undefined` si el horario no sirve. */
const readTimeRange = (entry: Partial<ClosedDay>): TimeRange | null | undefined => {
  const { startTime, endTime } = entry;
  if (startTime == null && endTime == null) return null;
  if (!isValidTimeValue(startTime) || !isValidTimeValue(endTime) || startTime >= endTime) return undefined;
  return { startTime, endTime };
};

/** Junta los horarios que se pisan o se tocan: 14 a 16 y 15 a 17 quedan 14 a 17. */
const mergeTimeRanges = (ranges: TimeRange[]) => {
  const merged: TimeRange[] = [];

  [...ranges]
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
    .forEach((range) => {
      const last = merged[merged.length - 1];
      if (last && range.startTime <= last.endTime) {
        if (range.endTime > last.endTime) last.endTime = range.endTime;
        return;
      }
      merged.push({ ...range });
    });

  return merged;
};

type ClosureScope = { wholeDay: boolean; ranges: TimeRange[] };

/**
 * Lista limpia y ordenada por fecha: descarta entradas inválidas o repetidas y junta los
 * horarios que se pisan. Un día cerrado entero absorbe los horarios cerrados de ese día
 * (si es de todo el estudio, también los cierres de cada empleada).
 */
export const normalizeClosedDays = (source: unknown): ClosedDay[] => {
  if (!Array.isArray(source)) return [];

  // Por fecha y por alcance ('' = todo el estudio, si no, el id de la empleada).
  const scopesByDate = new Map<string, Map<string, ClosureScope>>();

  (source as Array<Partial<ClosedDay> | null>).forEach((entry) => {
    const date = entry?.date;
    if (!entry || !isValidDateKey(date)) return;

    const range = readTimeRange(entry);
    if (range === undefined) return;

    const employeeId = typeof entry.employeeId === 'string' ? entry.employeeId.trim() : '';
    const scopes = scopesByDate.get(date) ?? new Map<string, ClosureScope>();
    const scope = scopes.get(employeeId) ?? { wholeDay: false, ranges: [] };

    if (range) {
      scope.ranges.push(range);
    } else {
      scope.wholeDay = true;
    }

    scopes.set(employeeId, scope);
    scopesByDate.set(date, scopes);
  });

  const closedDays: ClosedDay[] = [];

  scopesByDate.forEach((scopes, date) => {
    if (scopes.get('')?.wholeDay) {
      closedDays.push({ date });
      return;
    }

    scopes.forEach((scope, employeeId) => {
      const closure: ClosedDay = employeeId ? { date, employeeId } : { date };

      if (scope.wholeDay) {
        closedDays.push(closure);
        return;
      }

      mergeTimeRanges(scope.ranges).forEach((range) => closedDays.push({ ...closure, ...range }));
    });
  });

  return closedDays.sort(compareClosedDays);
};

/** Cierres agrupados por fecha, para pintar el calendario del panel. */
export const getClosuresByDate = (closedDays: ClosedDaysSource) => {
  const closures = new Map<string, DayClosure>();

  (closedDays ?? []).forEach((entry) => {
    const closure = closures.get(entry.date) ?? { studio: false, employeeIds: [], ranges: [] };
    if (isRangeClosure(entry)) {
      closure.ranges.push(entry);
    } else if (entry.employeeId) {
      closure.employeeIds.push(entry.employeeId);
    } else {
      closure.studio = true;
    }
    closures.set(entry.date, closure);
  });

  closures.forEach((closure) => {
    closure.ranges.sort((a, b) => (
      a.startTime.localeCompare(b.startTime) || (a.employeeId ?? '').localeCompare(b.employeeId ?? '')
    ));
  });

  return closures;
};

/** ¿El cierre le toca a esa empleada? Los de todo el estudio le tocan a todas. */
const appliesTo = (entry: ClosedDay, employeeId: string | null | undefined) => (
  !entry.employeeId || entry.employeeId === employeeId
);

/**
 * ¿Ese día está cerrado entero? Sin empleada solo cuentan los cierres de todo el estudio;
 * con empleada, también los de ella. Los horarios cerrados no cierran el día.
 */
export const isDayClosed = (closedDays: ClosedDaysSource, dateKey: string, employeeId?: string | null) => (
  (closedDays ?? []).some((entry) => (
    entry.date === dateKey && !isRangeClosure(entry) && appliesTo(entry, employeeId)
  ))
);

/**
 * Fechas en las que esa empleada no atiende en todo el día (cierres del estudio más los propios).
 * Con `null`, solo las fechas cerradas para todo el estudio.
 */
export const getClosedDatesForEmployee = (closedDays: ClosedDaysSource, employeeId: string | null) => (
  Array.from(new Set(
    (closedDays ?? [])
      .filter((entry) => !isRangeClosure(entry) && appliesTo(entry, employeeId))
      .map((entry) => entry.date),
  )).sort()
);

/**
 * Horarios en los que esa empleada no atiende (los del estudio más los propios, juntando los que
 * se pisan), por fecha y hora. Con `null`, solo los de todo el estudio.
 */
export const getClosedRangesForEmployee = (
  closedDays: ClosedDaysSource,
  employeeId: string | null,
): ClosedTimeRange[] => {
  const rangesByDate = new Map<string, TimeRange[]>();

  (closedDays ?? []).forEach((entry) => {
    if (!isRangeClosure(entry) || !appliesTo(entry, employeeId)) return;
    const ranges = rangesByDate.get(entry.date) ?? [];
    ranges.push({ startTime: entry.startTime, endTime: entry.endTime });
    rangesByDate.set(entry.date, ranges);
  });

  return Array.from(rangesByDate)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([date, ranges]) => mergeTimeRanges(ranges).map((range) => ({ date, ...range })));
};

/**
 * Cierra ese día para una empleada, o para todo el estudio si `employeeId` es null:
 * entero, o solo en `range`. De paso descarta los cierres viejos, que ya no cambian nada.
 */
export const closeDay = (
  closedDays: ClosedDaysSource,
  dateKey: string,
  employeeId: string | null,
  todayKey: string,
  range: TimeRange | null = null,
) => {
  const oldestKeptKey = shiftDateKey(todayKey, -CLOSED_DAY_RETENTION_DAYS);
  const kept = (closedDays ?? []).filter((entry) => entry.date >= oldestKeptKey);
  const closure: ClosedDay = {
    date: dateKey,
    ...(employeeId ? { employeeId } : {}),
    ...(range ? { startTime: range.startTime, endTime: range.endTime } : {}),
  };

  return normalizeClosedDays([...kept, closure]);
};

const getClosureKey = (entry: ClosedDay) => (
  [entry.date, entry.employeeId ?? '', entry.startTime ?? '', entry.endTime ?? ''].join('|')
);

/** Reabre exactamente esos cierres (un día entero, el de algunas empleadas o un horario). */
export const reopenClosures = (closedDays: ClosedDaysSource, closures: readonly ClosedDay[]) => {
  const keys = new Set(closures.map(getClosureKey));
  return normalizeClosedDays((closedDays ?? []).filter((entry) => !keys.has(getClosureKey(entry))));
};
