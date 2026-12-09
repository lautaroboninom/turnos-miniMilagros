import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isValid,
  parse,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { es } from 'date-fns/locale';

export const DATE_KEY_FORMAT = 'yyyy-MM-dd';

export const getDateKey = (date: Date) => format(date, DATE_KEY_FORMAT);

export const getTodayDateKey = () => getDateKey(new Date());

export const parseDateKey = (value: string) => parse(value, DATE_KEY_FORMAT, startOfDay(new Date()));

export const isValidDateKey = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const parsed = parseDateKey(value);
  return isValid(parsed) && getDateKey(parsed) === value;
};

export const shiftDateKey = (value: string, amount: number) => {
  const baseDate = isValidDateKey(value) ? parseDateKey(value) : new Date();
  return getDateKey(addDays(baseDate, amount));
};

/** La misma fecha N meses después; si ese día no existe (31 de febrero), el último del mes. */
export const shiftDateKeyByMonths = (value: string, amount: number) => {
  const baseDate = isValidDateKey(value) ? parseDateKey(value) : new Date();
  return getDateKey(addMonths(baseDate, amount));
};

/**
 * Días de la grilla del mes de esa fecha, de lunes a domingo: incluye los días
 * de los meses vecinos que completan la primera y la última semana.
 */
export const getMonthGridDateKeys = (value: string) => {
  const baseDate = isValidDateKey(value) ? parseDateKey(value) : new Date();
  return eachDayOfInterval({
    start: startOfWeek(startOfMonth(baseDate), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(baseDate), { weekStartsOn: 1 }),
  }).map(getDateKey);
};

/** Semanas (renglones de 7 días, de lunes a domingo) que cubren la grilla del mes. */
export const getMonthGridWeeks = (value: string) => {
  const days = getMonthGridDateKeys(value);
  const weeks: string[][] = [];
  for (let index = 0; index < days.length; index += 7) {
    weeks.push(days.slice(index, index + 7));
  }
  return weeks;
};

/** "2026-12", para saber si una fecha es de ese mes. */
export const getMonthPrefix = (value: string) => value.slice(0, 7);

/** Lunes y domingo (YYYY-MM-DD) de la semana de esa fecha. */
export const getWeekDateRange = (value: string) => {
  const baseDate = isValidDateKey(value) ? parseDateKey(value) : new Date();
  return {
    start: getDateKey(startOfWeek(baseDate, { weekStartsOn: 1 })),
    end: getDateKey(endOfWeek(baseDate, { weekStartsOn: 1 })),
  };
};

/** Primer y último día (YYYY-MM-DD) del mes de esa fecha. */
export const getMonthDateRange = (value: string) => {
  const baseDate = isValidDateKey(value) ? parseDateKey(value) : new Date();
  return {
    start: getDateKey(startOfMonth(baseDate)),
    end: getDateKey(endOfMonth(baseDate)),
  };
};

/** "lun 7/12 al dom 13/12" */
export const formatWeekRangeShort = (startKey: string, endKey: string) => {
  if (!isValidDateKey(startKey) || !isValidDateKey(endKey)) return `${startKey} – ${endKey}`;
  const startLabel = format(parseDateKey(startKey), 'EEE d/M', { locale: es }).replace('.', '');
  const endLabel = format(parseDateKey(endKey), 'EEE d/M', { locale: es }).replace('.', '');
  return `${startLabel} al ${endLabel}`;
};

/** diciembre 2026 */
export const formatMonthLong = (value: string) => (
  isValidDateKey(value) ? format(parseDateKey(value), 'MMMM yyyy', { locale: es }) : value
);

/** 07/12/2026 */
export const formatDateKeyShort = (value: string) => (
  isValidDateKey(value) ? format(parseDateKey(value), 'dd/MM/yyyy') : value
);

/** lunes 7 de diciembre */
export const formatDateLong = (date: Date) => format(date, "EEEE d 'de' MMMM", { locale: es });

export const formatDateKeyLong = (value: string) => (
  isValidDateKey(value) ? formatDateLong(parseDateKey(value)) : value
);
