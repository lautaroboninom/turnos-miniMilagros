import { describe, expect, it } from 'vitest';
import {
  closeDay,
  getClosedDatesForEmployee,
  getClosuresByDate,
  isDayClosed,
  normalizeClosedDays,
  reopenDay,
} from './closedDays';

const TODAY = '2026-12-10';

describe('normalizeClosedDays', () => {
  it('descarta entradas inválidas y repetidas, y ordena por fecha', () => {
    expect(normalizeClosedDays([
      { date: '2026-12-24' },
      { date: '2026-12-11', employeeId: ' ana ' },
      { date: '2026-12-24' },
      { date: '2026-02-30' },
      { date: 'mañana' },
      null,
      'x',
    ])).toEqual([
      { date: '2026-12-11', employeeId: 'ana' },
      { date: '2026-12-24' },
    ]);
  });

  it('el cierre de todo el estudio absorbe los de cada empleada', () => {
    expect(normalizeClosedDays([
      { date: '2026-12-24', employeeId: 'ana' },
      { date: '2026-12-24' },
    ])).toEqual([{ date: '2026-12-24' }]);
  });

  it('nunca deja un employeeId vacío o undefined (Firestore no lo acepta)', () => {
    const [closedDay] = normalizeClosedDays([{ date: '2026-12-24', employeeId: '  ' }]);

    expect(closedDay).toEqual({ date: '2026-12-24' });
    expect(closedDay).not.toHaveProperty('employeeId');
  });

  it('devuelve una lista vacía si no hay nada guardado', () => {
    expect(normalizeClosedDays(undefined)).toEqual([]);
    expect(normalizeClosedDays('2026-12-24')).toEqual([]);
  });
});

describe('isDayClosed', () => {
  const closedDays = [{ date: '2026-12-24' }, { date: '2026-12-26', employeeId: 'ana' }];

  it('el cierre del estudio vale para cualquier empleada', () => {
    expect(isDayClosed(closedDays, '2026-12-24')).toBe(true);
    expect(isDayClosed(closedDays, '2026-12-24', 'ana')).toBe(true);
    expect(isDayClosed(closedDays, '2026-12-24', 'milagros')).toBe(true);
  });

  it('el cierre de una empleada no cierra a las demás ni al estudio', () => {
    expect(isDayClosed(closedDays, '2026-12-26', 'ana')).toBe(true);
    expect(isDayClosed(closedDays, '2026-12-26', 'milagros')).toBe(false);
    expect(isDayClosed(closedDays, '2026-12-26')).toBe(false);
  });

  it('los demás días siguen abiertos', () => {
    expect(isDayClosed(closedDays, '2026-12-25', 'ana')).toBe(false);
    expect(isDayClosed(undefined, '2026-12-24')).toBe(false);
  });
});

describe('getClosedDatesForEmployee', () => {
  const closedDays = [
    { date: '2026-12-26', employeeId: 'ana' },
    { date: '2026-12-24' },
    { date: '2026-12-28', employeeId: 'bea' },
  ];

  it('junta los cierres del estudio con los de esa empleada', () => {
    expect(getClosedDatesForEmployee(closedDays, 'ana')).toEqual(['2026-12-24', '2026-12-26']);
    expect(getClosedDatesForEmployee(closedDays, 'milagros')).toEqual(['2026-12-24']);
  });

  it('sin empleada devuelve solo los cierres de todo el estudio', () => {
    expect(getClosedDatesForEmployee(closedDays, null)).toEqual(['2026-12-24']);
  });
});

describe('getClosuresByDate', () => {
  it('agrupa por fecha quién no atiende', () => {
    const closures = getClosuresByDate([
      { date: '2026-12-24' },
      { date: '2026-12-26', employeeId: 'ana' },
      { date: '2026-12-26', employeeId: 'bea' },
    ]);

    expect(closures.get('2026-12-24')).toEqual({ studio: true, employeeIds: [] });
    expect(closures.get('2026-12-26')).toEqual({ studio: false, employeeIds: ['ana', 'bea'] });
    expect(closures.has('2026-12-25')).toBe(false);
  });
});

describe('closeDay', () => {
  it('cierra el día para todo el estudio', () => {
    expect(closeDay([], '2026-12-24', null, TODAY)).toEqual([{ date: '2026-12-24' }]);
  });

  it('cierra el día solo para una empleada', () => {
    expect(closeDay([{ date: '2026-12-24' }], '2026-12-26', 'ana', TODAY)).toEqual([
      { date: '2026-12-24' },
      { date: '2026-12-26', employeeId: 'ana' },
    ]);
  });

  it('cerrar el estudio reemplaza los cierres de cada empleada de ese día', () => {
    expect(closeDay([{ date: '2026-12-26', employeeId: 'ana' }], '2026-12-26', null, TODAY))
      .toEqual([{ date: '2026-12-26' }]);
  });

  it('no duplica un día que ya estaba cerrado', () => {
    expect(closeDay([{ date: '2026-12-24' }], '2026-12-24', null, TODAY)).toEqual([{ date: '2026-12-24' }]);
    expect(closeDay([{ date: '2026-12-24' }], '2026-12-24', 'ana', TODAY)).toEqual([{ date: '2026-12-24' }]);
  });

  it('descarta los cierres viejos y conserva los recientes', () => {
    expect(closeDay([{ date: '2026-08-01' }, { date: '2026-12-01' }], '2026-12-24', null, TODAY)).toEqual([
      { date: '2026-12-01' },
      { date: '2026-12-24' },
    ]);
  });
});

describe('reopenDay', () => {
  const closedDays = [
    { date: '2026-12-24' },
    { date: '2026-12-26', employeeId: 'ana' },
    { date: '2026-12-26', employeeId: 'bea' },
  ];

  it('reabre el día entero', () => {
    expect(reopenDay(closedDays, '2026-12-24', null)).toEqual([
      { date: '2026-12-26', employeeId: 'ana' },
      { date: '2026-12-26', employeeId: 'bea' },
    ]);
    expect(reopenDay(closedDays, '2026-12-26', null)).toEqual([{ date: '2026-12-24' }]);
  });

  it('reabre el día de una sola empleada', () => {
    expect(reopenDay(closedDays, '2026-12-26', 'ana')).toEqual([
      { date: '2026-12-24' },
      { date: '2026-12-26', employeeId: 'bea' },
    ]);
  });

  it('no toca otros días', () => {
    expect(reopenDay(closedDays, '2026-12-25', null)).toEqual(closedDays);
  });
});
