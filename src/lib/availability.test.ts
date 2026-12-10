import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addMinutesToTime,
  buildShareWeekAvailability,
  findOverlappingAppointment,
  getAvailableSlotsForDate,
  getSlotStatus,
  isOpenDay,
  isValidTimeValue,
  normalizeShareSlotTimes,
  SHARE_SLOT_TIMES,
  type OverlapAppointment,
} from './availability';

// Lunes 7 de diciembre de 2026, 09:00 (hora local).
const NOW = new Date(2026, 11, 7, 9, 0);
const MONDAY = new Date(2026, 11, 7);
const TUESDAY = new Date(2026, 11, 8);
const SUNDAY = new Date(2026, 11, 13);
const WINDOW = { startTime: '08:00', endTime: '19:00' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const appointment = (overrides: Partial<OverlapAppointment> = {}): OverlapAppointment => ({
  id: 'a1',
  date: '2026-12-08',
  employeeId: 'milagros',
  startTime: '10:00',
  endTime: '11:00',
  status: 'confirmed',
  ...overrides,
});

describe('addMinutesToTime', () => {
  it('suma minutos y pasa de hora', () => {
    expect(addMinutesToTime('09:30', 45)).toBe('10:15');
    expect(addMinutesToTime('08:00', 120)).toBe('10:00');
  });

  it('devuelve un valor inválido si pasa la medianoche', () => {
    const result = addMinutesToTime('23:30', 60);
    expect(result).toBe('24:30');
    expect(isValidTimeValue(result)).toBe(false);
  });
});

describe('findOverlappingAppointment', () => {
  const candidate = { date: '2026-12-08', employeeId: 'milagros', startTime: '10:30', endTime: '11:30' };

  it('encuentra un turno activo superpuesto de la misma empleada', () => {
    expect(findOverlappingAppointment([appointment()], candidate)?.id).toBe('a1');
  });

  it('ignora otras empleadas, otros días y turnos cancelados', () => {
    expect(findOverlappingAppointment([appointment({ employeeId: 'otra' })], candidate)).toBeUndefined();
    expect(findOverlappingAppointment([appointment({ date: '2026-12-09' })], candidate)).toBeUndefined();
    expect(findOverlappingAppointment([appointment({ status: 'cancelled' })], candidate)).toBeUndefined();
  });

  it('cuenta los turnos pendientes como ocupados', () => {
    expect(findOverlappingAppointment([appointment({ status: 'pending' })], candidate)).toBeDefined();
  });

  it('no compara el turno consigo mismo', () => {
    expect(findOverlappingAppointment([appointment()], { ...candidate, excludeId: 'a1' })).toBeUndefined();
  });

  it('permite turnos pegados (uno termina cuando empieza el otro)', () => {
    expect(findOverlappingAppointment([appointment()], { ...candidate, startTime: '11:00', endTime: '12:00' })).toBeUndefined();
    expect(findOverlappingAppointment([appointment()], { ...candidate, startTime: '09:00', endTime: '10:00' })).toBeUndefined();
  });

  it('asigna a la empleada principal los turnos viejos sin empleada', () => {
    expect(findOverlappingAppointment([appointment({ employeeId: undefined })], candidate)).toBeDefined();
  });
});

describe('getSlotStatus', () => {
  it('marca cerrado el domingo y lo que queda fuera del horario', () => {
    expect(getSlotStatus(SUNDAY, '10:00', 30, [], WINDOW)).toBe('closed');
    expect(getSlotStatus(TUESDAY, '18:45', 30, [], WINDOW)).toBe('closed');
    expect(getSlotStatus(TUESDAY, '07:30', 30, [], WINDOW)).toBe('closed');
  });

  it('marca pasados los horarios anteriores a ahora', () => {
    expect(getSlotStatus(MONDAY, '08:30', 30, [], WINDOW)).toBe('past');
    expect(getSlotStatus(MONDAY, '09:00', 30, [], WINDOW)).toBe('free');
  });

  it('marca ocupado si se superpone con un turno activo', () => {
    expect(getSlotStatus(TUESDAY, '10:30', 30, [appointment()], WINDOW)).toBe('booked');
    expect(getSlotStatus(TUESDAY, '11:00', 30, [appointment()], WINDOW)).toBe('free');
    expect(getSlotStatus(TUESDAY, '10:30', 30, [appointment({ status: 'cancelled' })], WINDOW)).toBe('free');
  });
});

describe('getAvailableSlotsForDate', () => {
  it('devuelve solo horarios libres, futuros y que entran completos', () => {
    const slots = getAvailableSlotsForDate(TUESDAY, 60, [appointment()], WINDOW);

    expect(slots[0]).toBe('08:00');
    expect(slots).not.toContain('09:30');
    expect(slots).not.toContain('10:00');
    expect(slots).not.toContain('10:30');
    expect(slots).toContain('11:00');
    expect(slots[slots.length - 1]).toBe('18:00');
  });

  it('no ofrece horarios pasados de hoy', () => {
    expect(getAvailableSlotsForDate(MONDAY, 30, [], WINDOW)[0]).toBe('09:00');
  });

  it('no ofrece nada el domingo', () => {
    expect(getAvailableSlotsForDate(SUNDAY, 30, [], WINDOW)).toEqual([]);
  });

  it('no ofrece nada en un día cerrado desde el panel', () => {
    const window = { ...WINDOW, closedDates: ['2026-12-08'] };

    expect(getAvailableSlotsForDate(TUESDAY, 30, [], window)).toEqual([]);
    expect(getAvailableSlotsForDate(MONDAY, 30, [], window)[0]).toBe('09:00');
  });
});

describe('días cerrados', () => {
  const window = { ...WINDOW, closedDates: ['2026-12-08'] };

  it('isOpenDay distingue domingos, días cerrados y días normales', () => {
    expect(isOpenDay(TUESDAY, window)).toBe(false);
    expect(isOpenDay(SUNDAY, window)).toBe(false);
    expect(isOpenDay(MONDAY, window)).toBe(true);
    expect(isOpenDay(TUESDAY, WINDOW)).toBe(true);
    expect(isOpenDay(TUESDAY)).toBe(true);
  });

  it('getSlotStatus marca cerrados todos los horarios de ese día', () => {
    expect(getSlotStatus(TUESDAY, '10:00', 30, [], window)).toBe('closed');
    expect(getSlotStatus(MONDAY, '10:00', 30, [], window)).toBe('free');
  });

  it('la placa de la semana marca el día como cerrado', () => {
    const week = buildShareWeekAvailability(MONDAY, 30, [], ['10:00'], window);

    expect(week.map((day) => day.closed)).toEqual([false, true, false, false, false, false]);
    expect(week[1].slots).toEqual([{ time: '10:00', status: 'closed' }]);
    expect(week[2].slots).toEqual([{ time: '10:00', status: 'free' }]);
  });
});

describe('normalizeShareSlotTimes', () => {
  it('ordena, quita duplicados y descarta valores inválidos', () => {
    expect(normalizeShareSlotTimes(['15:00', '08:00', '15:00', '25:00', 'x'])).toEqual(['08:00', '15:00']);
  });

  it('usa los horarios por defecto si no queda ninguno', () => {
    expect(normalizeShareSlotTimes([])).toEqual([...SHARE_SLOT_TIMES]);
    expect(normalizeShareSlotTimes(undefined)).toEqual([...SHARE_SLOT_TIMES]);
  });
});
