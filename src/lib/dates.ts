import { addDays, format, isValid, parse, startOfDay } from 'date-fns';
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

/** 07/12/2026 */
export const formatDateKeyShort = (value: string) => (
  isValidDateKey(value) ? format(parseDateKey(value), 'dd/MM/yyyy') : value
);

/** lunes 7 de diciembre */
export const formatDateLong = (date: Date) => format(date, "EEEE d 'de' MMMM", { locale: es });

export const formatDateKeyLong = (value: string) => (
  isValidDateKey(value) ? formatDateLong(parseDateKey(value)) : value
);
