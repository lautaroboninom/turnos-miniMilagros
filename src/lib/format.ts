const integerCurrencyFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const decimalCurrencyFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** $ 15.000 (o $ 15.000,50 si tiene centavos) */
export const formatCurrency = (value: unknown) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return integerCurrencyFormatter.format(0);

  return Number.isInteger(amount)
    ? integerCurrencyFormatter.format(amount)
    : decimalCurrencyFormatter.format(amount);
};

/** 35 min, 1 h, 1 h 30 min */
export const formatDuration = (minutes: unknown) => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const remainingMinutes = total % 60;

  if (hours === 0) return `${remainingMinutes} min`;
  if (remainingMinutes === 0) return `${hours} h`;
  return `${hours} h ${remainingMinutes} min`;
};

/** "13hs" si es en punto y "14:30" si no, como se anotan los turnos a mano. */
export const formatTimeCompact = (time: string) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return time;

  const hours = Number(match[1]);
  return match[2] === '00' ? `${hours}hs` : `${hours}:${match[2]}`;
};

/** "14–16hs", "9:30–12hs", "14–16:30" */
export const formatTimeRangeCompact = (startTime: string, endTime: string) => (
  `${formatTimeCompact(startTime).replace(/hs$/, '')}–${formatTimeCompact(endTime)}`
);

/** "Ana", "Ana y Bea", "Ana, Bea y Caro" */
export const joinWithAnd = (items: readonly string[]) => (
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
);

/** "de 14:00 a 16:00", "de 10:00 a 12:00 y de 15:00 a 17:00" */
export const formatTimeRangesLong = (ranges: readonly { startTime: string; endTime: string }[]) => (
  joinWithAnd(ranges.map((range) => `de ${range.startTime} a ${range.endTime}`))
);

/** Acepta "1.500,50", "1,500.50", "1500.5" o "35". */
export const parseLocalizedNumber = (value?: string | null) => {
  const trimmed = (value || '').trim().replace(/\s+/g, '');
  if (!trimmed) return null;

  const lastComma = trimmed.lastIndexOf(',');
  const lastDot = trimmed.lastIndexOf('.');
  let normalized = trimmed;

  if (lastComma >= 0 && lastDot >= 0) {
    normalized = lastComma > lastDot
      ? trimmed.replace(/\./g, '').replace(',', '.')
      : trimmed.replace(/,/g, '');
  } else if (lastComma >= 0) {
    normalized = trimmed.replace(',', '.');
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

export const roundCurrency = (value: number) => Math.round(value * 100) / 100;

export const capitalize = (value: string) => (
  value ? value.charAt(0).toUpperCase() + value.slice(1) : value
);
