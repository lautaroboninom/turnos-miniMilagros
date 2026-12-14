import { describe, expect, it } from 'vitest';
import {
  capitalize,
  formatCurrency,
  formatDuration,
  formatTimeCompact,
  formatTimeRangeCompact,
  formatTimeRangesLong,
  joinWithAnd,
  parseLocalizedNumber,
  roundCurrency,
} from './format';
import {
  formatDateKeyShort,
  formatDateLong,
  formatMonthLong,
  formatWeekRangeShort,
  getMonthDateRange,
  getMonthGridDateKeys,
  getMonthGridWeeks,
  getWeekDateRange,
  isValidDateKey,
  shiftDateKey,
  shiftDateKeyByMonths,
} from './dates';
import { DEFAULT_EMPLOYEE, resolveEmployeeName, withDefaultEmployee } from './employees';

// Intl usa espacios duros entre el símbolo y el número.
const plain = (value: string) => value.replace(/\s/g, ' ');

describe('formatCurrency', () => {
  it('formatea pesos sin decimales si es un número entero', () => {
    expect(plain(formatCurrency(15000))).toBe('$ 15.000');
    expect(plain(formatCurrency(0))).toBe('$ 0');
  });

  it('muestra centavos solo si los hay', () => {
    expect(plain(formatCurrency(1500.5))).toBe('$ 1.500,50');
  });

  it('trata valores inválidos como 0', () => {
    expect(plain(formatCurrency('abc'))).toBe('$ 0');
  });
});

describe('formatDuration', () => {
  it('muestra minutos y horas', () => {
    expect(formatDuration(35)).toBe('35 min');
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(90)).toBe('1 h 30 min');
  });
});

describe('formatTimeCompact', () => {
  it('abrevia las horas en punto y deja los minutos si los hay', () => {
    expect(formatTimeCompact('13:00')).toBe('13hs');
    expect(formatTimeCompact('08:00')).toBe('8hs');
    expect(formatTimeCompact('14:30')).toBe('14:30');
    expect(formatTimeCompact('09:15')).toBe('9:15');
  });

  it('deja tal cual un horario que no entiende', () => {
    expect(formatTimeCompact('')).toBe('');
    expect(formatTimeCompact('a las 5')).toBe('a las 5');
  });
});

describe('formatTimeRangeCompact', () => {
  it('pone "hs" una sola vez, al final', () => {
    expect(formatTimeRangeCompact('14:00', '16:00')).toBe('14–16hs');
    expect(formatTimeRangeCompact('09:30', '12:00')).toBe('9:30–12hs');
    expect(formatTimeRangeCompact('14:00', '16:30')).toBe('14–16:30');
  });
});

describe('joinWithAnd y formatTimeRangesLong', () => {
  it('une con comas y una "y" final', () => {
    expect(joinWithAnd([])).toBe('');
    expect(joinWithAnd(['Ana'])).toBe('Ana');
    expect(joinWithAnd(['Ana', 'Bea'])).toBe('Ana y Bea');
    expect(joinWithAnd(['Ana', 'Bea', 'Caro'])).toBe('Ana, Bea y Caro');
  });

  it('describe uno o varios horarios', () => {
    expect(formatTimeRangesLong([{ startTime: '14:00', endTime: '16:00' }])).toBe('de 14:00 a 16:00');
    expect(formatTimeRangesLong([
      { startTime: '10:00', endTime: '12:00' },
      { startTime: '15:00', endTime: '17:00' },
    ])).toBe('de 10:00 a 12:00 y de 15:00 a 17:00');
  });
});

describe('parseLocalizedNumber', () => {
  it('acepta formatos con coma o punto', () => {
    expect(parseLocalizedNumber('1.500,50')).toBe(1500.5);
    expect(parseLocalizedNumber('1,500.50')).toBe(1500.5);
    expect(parseLocalizedNumber('35')).toBe(35);
    expect(parseLocalizedNumber('12,5')).toBe(12.5);
  });

  it('devuelve null si no es un número', () => {
    expect(parseLocalizedNumber('')).toBeNull();
    expect(parseLocalizedNumber('abc')).toBeNull();
  });

  it('redondea a centavos', () => {
    expect(roundCurrency(1500.456)).toBe(1500.46);
    expect(roundCurrency(7000)).toBe(7000);
  });
});

describe('fechas', () => {
  it('valida claves de fecha reales', () => {
    expect(isValidDateKey('2026-12-07')).toBe(true);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('07/12/2026')).toBe(false);
  });

  it('desplaza días cruzando el año', () => {
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('formatea en español', () => {
    expect(formatDateLong(new Date(2026, 11, 7))).toBe('lunes 7 de diciembre');
    expect(capitalize(formatDateLong(new Date(2026, 11, 7)))).toBe('Lunes 7 de diciembre');
    expect(formatDateKeyShort('2026-12-07')).toBe('07/12/2026');
    expect(formatMonthLong('2026-12-08')).toBe('diciembre 2026');
  });

  it('desplaza meses y usa el último día si el día no existe', () => {
    expect(shiftDateKeyByMonths('2026-12-08', 1)).toBe('2027-01-08');
    expect(shiftDateKeyByMonths('2026-12-08', -1)).toBe('2026-11-08');
    expect(shiftDateKeyByMonths('2027-01-31', 1)).toBe('2027-02-28');
  });

  it('arma la grilla del mes en semanas de lunes a domingo', () => {
    // Diciembre 2026 empieza un martes y termina un jueves.
    const december = getMonthGridDateKeys('2026-12-08');
    expect(december[0]).toBe('2026-11-30');
    expect(december[december.length - 1]).toBe('2027-01-03');
    expect(december).toHaveLength(35);

    // Febrero 2027 empieza un lunes y termina un domingo: cuatro semanas justas.
    const february = getMonthGridDateKeys('2027-02-14');
    expect(february[0]).toBe('2027-02-01');
    expect(february[february.length - 1]).toBe('2027-02-28');
    expect(february).toHaveLength(28);

    // Agosto 2027 necesita seis semanas.
    expect(getMonthGridDateKeys('2027-08-01')).toHaveLength(42);

    // Las semanas se parten en renglones de 7 días (lunes a domingo).
    const decemberWeeks = getMonthGridWeeks('2026-12-08');
    expect(decemberWeeks).toHaveLength(5);
    expect(decemberWeeks.every((week) => week.length === 7)).toBe(true);
    expect(decemberWeeks[1]).toContain('2026-12-08');
  });

  it('calcula el rango semanal de lunes a domingo y el rango mensual', () => {
    expect(getWeekDateRange('2026-12-08')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    // Si cae domingo, pertenece a la semana que arrancó el lunes anterior.
    expect(getWeekDateRange('2026-12-13')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(formatWeekRangeShort('2026-12-07', '2026-12-13')).toBe('lun 7/12 al dom 13/12');
    expect(getMonthDateRange('2026-02-15')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
});

describe('empleadas', () => {
  it('siempre incluye a la empleada principal primero', () => {
    const employees = withDefaultEmployee([
      { id: 'zoe', name: 'Zoe', createdAt: '', updatedAt: '' },
      { id: 'ana', name: '  Ana  ', createdAt: '', updatedAt: '' },
    ]);

    expect(employees.map((employee) => employee.id)).toEqual([DEFAULT_EMPLOYEE.id, 'ana', 'zoe']);
    expect(employees[1].name).toBe('Ana');
  });

  it('muestra el nombre actual de la empleada y usa la copia guardada como respaldo', () => {
    const employees = withDefaultEmployee([{ id: 'ana', name: 'Ana María', createdAt: '', updatedAt: '' }]);

    expect(resolveEmployeeName(employees, { employeeId: 'ana', employeeName: 'Ana' })).toBe('Ana María');
    expect(resolveEmployeeName(employees, { employeeId: 'borrada', employeeName: 'Sofi' })).toBe('Sofi');
    expect(resolveEmployeeName(employees, {})).toBe(DEFAULT_EMPLOYEE.name);
  });
});
