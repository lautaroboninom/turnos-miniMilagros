import { describe, expect, it } from 'vitest';
import { capitalize, formatCurrency, formatDuration, parseLocalizedNumber, roundCurrency } from './format';
import { formatDateKeyShort, formatDateLong, isValidDateKey, shiftDateKey } from './dates';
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
