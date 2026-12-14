import { addDays, addMinutes, format, getDay, isBefore, parse } from 'date-fns';
import type { Appointment } from '../types';
import { getDateKey } from './dates';
import { getEmployeeIdWithFallback } from './employees';

export const BUSINESS_START_TIME = '08:00';
export const BUSINESS_END_TIME = '19:00';
export const SLOT_INTERVAL_MINUTES = 30;
export const SHARE_SLOT_TIMES = ['08:00', '10:00', '13:00', '15:00', '17:00', '18:00'] as const;
export const SHARE_SLOT_DURATION_MINUTES = 30;
export const MAX_SHARE_SLOT_TIMES = 8;

export type ShareSlotStatus = 'free' | 'booked' | 'past' | 'closed';

/** Un horario del día: de `startTime` a `endTime` (HH:mm; a `endTime` ya termina). */
export interface TimeRange {
  startTime: string;
  endTime: string;
}

/** Horario sin atención de una fecha puntual (YYYY-MM-DD). */
export interface ClosedTimeRange extends TimeRange {
  date: string;
}

export interface AvailabilityWindow {
  startTime: string;
  endTime: string;
  /** Fechas (YYYY-MM-DD) sin atención para la agenda que se mira, además de los domingos. */
  closedDates?: readonly string[];
  /** Horarios cerrados de algunos días: no se ofrece ningún turno que los toque. */
  closedRanges?: readonly ClosedTimeRange[];
}

export const DEFAULT_AVAILABILITY_WINDOW: AvailabilityWindow = {
  startTime: BUSINESS_START_TIME,
  endTime: BUSINESS_END_TIME,
};

export type AvailabilityAppointment = Pick<Appointment, 'startTime' | 'endTime' | 'status'> & {
  date?: string;
};

export interface ShareSlot {
  time: string;
  status: ShareSlotStatus;
}

export interface ShareDayAvailability {
  date: Date;
  dateKey: string;
  /** Ese día no se atiende (se cerró desde el panel). */
  closed: boolean;
  slots: ShareSlot[];
}

export const BLOCKING_STATUSES: Appointment['status'][] = ['pending', 'confirmed'];

export const isBusinessDay = (date: Date) => getDay(date) !== 0;

/** ¿Se atiende ese día? No es domingo ni se cerró desde el panel. */
export const isOpenDay = (
  date: Date,
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
) => (
  isBusinessDay(date) && !availabilityWindow.closedDates?.includes(getDateKey(date))
);

export const isBlockingAppointment = (appointment: AvailabilityAppointment) => (
  BLOCKING_STATUSES.includes(appointment.status)
);

const parseTimeForDate = (date: Date, time: string) => parse(time, 'HH:mm', date);

export const isValidTimeValue = (time: unknown): time is string => (
  typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
);

export const getTimeValueMinutes = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

/** Suma minutos a una hora HH:mm. Si pasa la medianoche devuelve un valor inválido (ej. 24:30). */
export const addMinutesToTime = (time: string, minutes: number) => {
  const total = getTimeValueMinutes(time) + Math.round(minutes);
  const hours = Math.floor(total / 60);
  const remainingMinutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(remainingMinutes).padStart(2, '0')}`;
};

export type OverlapCandidate = {
  date: string;
  employeeId: string;
  startTime: string;
  endTime: string;
  /** ID del turno que se está editando, para no compararlo consigo mismo. */
  excludeId?: string;
};

export type OverlapAppointment = AvailabilityAppointment & {
  id?: string;
  employeeId?: string;
};

/** Primer turno activo (pendiente o confirmado) de la misma empleada que se superpone con el horario. */
export const findOverlappingAppointment = <T extends OverlapAppointment>(
  appointments: T[],
  candidate: OverlapCandidate,
): T | undefined => {
  if (!isValidTimeValue(candidate.startTime) || !isValidTimeValue(candidate.endTime)) {
    return undefined;
  }

  const candidateStart = getTimeValueMinutes(candidate.startTime);
  const candidateEnd = getTimeValueMinutes(candidate.endTime);

  return appointments.find((appointment) => {
    if (candidate.excludeId && appointment.id === candidate.excludeId) return false;
    if (appointment.date && appointment.date !== candidate.date) return false;
    if (getEmployeeIdWithFallback(appointment) !== candidate.employeeId) return false;
    if (!isBlockingAppointment(appointment)) return false;
    if (!isValidTimeValue(appointment.startTime) || !isValidTimeValue(appointment.endTime)) return false;

    const appointmentStart = getTimeValueMinutes(appointment.startTime);
    const appointmentEnd = getTimeValueMinutes(appointment.endTime);
    return candidateStart < appointmentEnd && appointmentStart < candidateEnd;
  });
};

/** ¿Se pisan los dos horarios? Que uno empiece justo cuando termina el otro no cuenta. */
export const timeRangesOverlap = (a: TimeRange, b: TimeRange) => (
  isValidTimeValue(a.startTime) && isValidTimeValue(a.endTime)
  && isValidTimeValue(b.startTime) && isValidTimeValue(b.endTime)
  && getTimeValueMinutes(a.startTime) < getTimeValueMinutes(b.endTime)
  && getTimeValueMinutes(b.startTime) < getTimeValueMinutes(a.endTime)
);

/** Primer horario cerrado de esa fecha que toca un turno de `startTime` con esa duración. */
export const findOverlappingClosedRange = (
  dateKey: string,
  startTime: string,
  durationMinutes: number,
  closedRanges: readonly ClosedTimeRange[] | undefined,
): ClosedTimeRange | undefined => {
  if (!closedRanges?.length || !isValidTimeValue(startTime)) return undefined;

  const turnStart = getTimeValueMinutes(startTime);
  const turnEnd = turnStart + durationMinutes;

  return closedRanges.find((range) => (
    range.date === dateKey
    && isValidTimeValue(range.startTime)
    && isValidTimeValue(range.endTime)
    && getTimeValueMinutes(range.startTime) < turnEnd
    && turnStart < getTimeValueMinutes(range.endTime)
  ));
};

export const normalizeShareSlotTimes = (slotTimes: unknown): string[] => {
  const source = Array.isArray(slotTimes) ? slotTimes : SHARE_SLOT_TIMES;
  const uniqueTimes = new Set<string>();

  source.forEach((time) => {
    if (isValidTimeValue(time)) {
      uniqueTimes.add(time);
    }
  });

  const normalizedTimes = Array.from(uniqueTimes)
    .sort((a, b) => getTimeValueMinutes(a) - getTimeValueMinutes(b))
    .slice(0, MAX_SHARE_SLOT_TIMES);

  return normalizedTimes.length > 0 ? normalizedTimes : [...SHARE_SLOT_TIMES];
};

const isSameDateAppointment = (date: Date, appointment: AvailabilityAppointment) => (
  !appointment.date || appointment.date === getDateKey(date)
);

export const slotFitsWithinAvailabilityWindow = (
  startTime: string,
  durationMinutes: number,
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
) => {
  if (
    !isValidTimeValue(startTime) ||
    !isValidTimeValue(availabilityWindow.startTime) ||
    !isValidTimeValue(availabilityWindow.endTime)
  ) {
    return false;
  }

  const slotStartMinutes = getTimeValueMinutes(startTime);
  const slotEndMinutes = slotStartMinutes + durationMinutes;

  return (
    slotStartMinutes >= getTimeValueMinutes(availabilityWindow.startTime) &&
    slotEndMinutes <= getTimeValueMinutes(availabilityWindow.endTime)
  );
};

const slotOverlapsAppointment = (
  date: Date,
  startTime: string,
  durationMinutes: number,
  appointment: AvailabilityAppointment,
) => {
  const slotStart = parseTimeForDate(date, startTime);
  const slotEnd = addMinutes(slotStart, durationMinutes);
  const appointmentStart = parseTimeForDate(date, appointment.startTime);
  const appointmentEnd = parseTimeForDate(date, appointment.endTime);

  return isBefore(slotStart, appointmentEnd) && isBefore(appointmentStart, slotEnd);
};

const isPastSlot = (date: Date, startTime: string, now = new Date()) => (
  isBefore(parseTimeForDate(date, startTime), now)
);

export const getSlotStatus = (
  date: Date,
  startTime: string,
  durationMinutes: number,
  appointments: AvailabilityAppointment[],
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
): ShareSlotStatus => {
  if (
    !isOpenDay(date, availabilityWindow)
    || !slotFitsWithinAvailabilityWindow(startTime, durationMinutes, availabilityWindow)
    || findOverlappingClosedRange(getDateKey(date), startTime, durationMinutes, availabilityWindow.closedRanges)
  ) {
    return 'closed';
  }

  if (isPastSlot(date, startTime)) {
    return 'past';
  }

  const hasOverlap = appointments.some((appointment) => (
    isSameDateAppointment(date, appointment) &&
    isBlockingAppointment(appointment) &&
    slotOverlapsAppointment(date, startTime, durationMinutes, appointment)
  ));

  return hasOverlap ? 'booked' : 'free';
};

export const getCandidateSlotTimesForDateWithinWindow = (
  date: Date,
  durationMinutes: number,
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
) => {
  const slots: string[] = [];
  let current = parseTimeForDate(date, availabilityWindow.startTime);
  const close = parseTimeForDate(date, availabilityWindow.endTime);

  while (isBefore(current, close)) {
    const time = format(current, 'HH:mm');
    if (slotFitsWithinAvailabilityWindow(time, durationMinutes, availabilityWindow)) {
      slots.push(time);
    }
    current = addMinutes(current, SLOT_INTERVAL_MINUTES);
  }

  return slots;
};

export const getAvailableSlotsForDate = (
  date: Date,
  durationMinutes: number,
  appointments: AvailabilityAppointment[],
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
) => (
  getCandidateSlotTimesForDateWithinWindow(date, durationMinutes, availabilityWindow)
    .filter((time) => getSlotStatus(date, time, durationMinutes, appointments, availabilityWindow) === 'free')
);

export const getShareSlotsForDate = (
  date: Date,
  durationMinutes: number,
  appointments: AvailabilityAppointment[],
  slotTimes: unknown = SHARE_SLOT_TIMES,
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
): ShareSlot[] => (
  normalizeShareSlotTimes(slotTimes)
    .map((time) => ({
      time,
      status: getSlotStatus(date, time, durationMinutes, appointments, availabilityWindow),
    }))
);

export const buildShareWeekAvailability = (
  weekStart: Date,
  durationMinutes: number,
  appointments: AvailabilityAppointment[],
  slotTimes: unknown = SHARE_SLOT_TIMES,
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
): ShareDayAvailability[] => (
  Array.from({ length: 6 }, (_, index) => {
    const date = addDays(weekStart, index);
    return {
      date,
      dateKey: getDateKey(date),
      closed: !isOpenDay(date, availabilityWindow),
      slots: getShareSlotsForDate(date, durationMinutes, appointments, slotTimes, availabilityWindow),
    };
  })
);

export const getInvalidShareSlotTimes = (
  slotTimes: unknown,
  durationMinutes: number,
  availabilityWindow: AvailabilityWindow = DEFAULT_AVAILABILITY_WINDOW,
) => (
  normalizeShareSlotTimes(slotTimes)
    .filter((time) => !slotFitsWithinAvailabilityWindow(time, durationMinutes, availabilityWindow))
);
