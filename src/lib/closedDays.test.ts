import { describe, expect, it } from 'vitest';
import {
  closeDay,
  getClosedDatesForEmployee,
  getClosedRangesForEmployee,
  getClosuresByDate,
  isDayClosed,
  normalizeClosedDays,
  reopenClosures,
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

  it('guarda los horarios cerrados y descarta los que no sirven', () => {
    expect(normalizeClosedDays([
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-24', employeeId: 'ana', startTime: '09:00', endTime: '10:30' },
      { date: '2026-12-26', startTime: '16:00', endTime: '14:00' },
      { date: '2026-12-26', startTime: '14:00', endTime: '14:00' },
      { date: '2026-12-26', startTime: '14:00' },
      { date: '2026-12-26', startTime: '25:00', endTime: '26:00' },
    ])).toEqual([
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-24', employeeId: 'ana', startTime: '09:00', endTime: '10:30' },
    ]);
  });

  it('junta los horarios que se pisan o se tocan, de a una agenda por vez', () => {
    expect(normalizeClosedDays([
      { date: '2026-12-24', startTime: '15:00', endTime: '17:00' },
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-24', startTime: '17:00', endTime: '18:00' },
      { date: '2026-12-24', startTime: '10:00', endTime: '11:00' },
      { date: '2026-12-24', startTime: '10:00', endTime: '11:00' },
      { date: '2026-12-24', employeeId: 'ana', startTime: '10:30', endTime: '12:00' },
    ])).toEqual([
      { date: '2026-12-24', startTime: '10:00', endTime: '11:00' },
      { date: '2026-12-24', startTime: '14:00', endTime: '18:00' },
      { date: '2026-12-24', employeeId: 'ana', startTime: '10:30', endTime: '12:00' },
    ]);
  });

  it('el día cerrado entero absorbe los horarios cerrados de ese día', () => {
    expect(normalizeClosedDays([
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-24', employeeId: 'ana', startTime: '09:00', endTime: '10:00' },
      { date: '2026-12-24' },
    ])).toEqual([{ date: '2026-12-24' }]);

    expect(normalizeClosedDays([
      { date: '2026-12-24', employeeId: 'ana', startTime: '09:00', endTime: '10:00' },
      { date: '2026-12-24', employeeId: 'ana' },
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
    ])).toEqual([
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-24', employeeId: 'ana' },
    ]);
  });

  it('un día entero nunca lleva startTime ni endTime', () => {
    const [closedDay] = normalizeClosedDays([{ date: '2026-12-24', startTime: null, endTime: undefined }]);

    expect(closedDay).toEqual({ date: '2026-12-24' });
    expect(closedDay).not.toHaveProperty('startTime');
    expect(closedDay).not.toHaveProperty('endTime');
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

  it('un horario cerrado no cierra el día', () => {
    const withRanges = [
      { date: '2026-12-28', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-28', employeeId: 'ana', startTime: '09:00', endTime: '10:00' },
    ];

    expect(isDayClosed(withRanges, '2026-12-28')).toBe(false);
    expect(isDayClosed(withRanges, '2026-12-28', 'ana')).toBe(false);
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

  it('no cuenta los horarios cerrados', () => {
    expect(getClosedDatesForEmployee([{ date: '2026-12-29', startTime: '14:00', endTime: '16:00' }], 'ana'))
      .toEqual([]);
  });
});

describe('getClosedRangesForEmployee', () => {
  const closedDays = [
    { date: '2026-12-24' },
    { date: '2026-12-26', startTime: '14:00', endTime: '16:00' },
    { date: '2026-12-26', employeeId: 'ana', startTime: '15:00', endTime: '17:00' },
    { date: '2026-12-26', employeeId: 'ana', startTime: '09:00', endTime: '10:00' },
    { date: '2026-12-22', employeeId: 'bea', startTime: '11:00', endTime: '12:00' },
  ];

  it('junta los horarios del estudio con los de esa empleada, por fecha y hora', () => {
    expect(getClosedRangesForEmployee(closedDays, 'ana')).toEqual([
      { date: '2026-12-26', startTime: '09:00', endTime: '10:00' },
      { date: '2026-12-26', startTime: '14:00', endTime: '17:00' },
    ]);
    expect(getClosedRangesForEmployee(closedDays, 'bea')).toEqual([
      { date: '2026-12-22', startTime: '11:00', endTime: '12:00' },
      { date: '2026-12-26', startTime: '14:00', endTime: '16:00' },
    ]);
  });

  it('sin empleada devuelve solo los horarios de todo el estudio', () => {
    expect(getClosedRangesForEmployee(closedDays, null)).toEqual([
      { date: '2026-12-26', startTime: '14:00', endTime: '16:00' },
    ]);
    expect(getClosedRangesForEmployee(undefined, null)).toEqual([]);
  });
});

describe('getClosuresByDate', () => {
  it('agrupa por fecha quién no atiende', () => {
    const closures = getClosuresByDate([
      { date: '2026-12-24' },
      { date: '2026-12-26', employeeId: 'ana' },
      { date: '2026-12-26', employeeId: 'bea' },
    ]);

    expect(closures.get('2026-12-24')).toEqual({ studio: true, employeeIds: [], ranges: [] });
    expect(closures.get('2026-12-26')).toEqual({ studio: false, employeeIds: ['ana', 'bea'], ranges: [] });
    expect(closures.has('2026-12-25')).toBe(false);
  });

  it('separa los horarios cerrados y los ordena por hora', () => {
    const closures = getClosuresByDate([
      { date: '2026-12-26', startTime: '15:00', endTime: '17:00' },
      { date: '2026-12-26', employeeId: 'ana', startTime: '09:00', endTime: '10:00' },
      { date: '2026-12-26', employeeId: 'bea' },
    ]);

    expect(closures.get('2026-12-26')).toEqual({
      studio: false,
      employeeIds: ['bea'],
      ranges: [
        { date: '2026-12-26', employeeId: 'ana', startTime: '09:00', endTime: '10:00' },
        { date: '2026-12-26', startTime: '15:00', endTime: '17:00' },
      ],
    });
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

  it('cierra solo un horario, del estudio o de una empleada', () => {
    const range = { startTime: '14:00', endTime: '16:00' };

    expect(closeDay([], '2026-12-24', null, TODAY, range)).toEqual([
      { date: '2026-12-24', startTime: '14:00', endTime: '16:00' },
    ]);
    expect(closeDay([], '2026-12-24', 'ana', TODAY, range)).toEqual([
      { date: '2026-12-24', employeeId: 'ana', startTime: '14:00', endTime: '16:00' },
    ]);
  });

  it('un horario nuevo que pisa otro lo agranda', () => {
    expect(closeDay(
      [{ date: '2026-12-24', startTime: '14:00', endTime: '16:00' }],
      '2026-12-24',
      null,
      TODAY,
      { startTime: '15:00', endTime: '18:00' },
    )).toEqual([{ date: '2026-12-24', startTime: '14:00', endTime: '18:00' }]);
  });

  it('cerrar el día entero reemplaza los horarios cerrados de ese día', () => {
    expect(closeDay([{ date: '2026-12-24', startTime: '14:00', endTime: '16:00' }], '2026-12-24', null, TODAY))
      .toEqual([{ date: '2026-12-24' }]);
  });

  it('un horario de un día que ya está cerrado entero no agrega nada', () => {
    expect(closeDay([{ date: '2026-12-24' }], '2026-12-24', null, TODAY, { startTime: '14:00', endTime: '16:00' }))
      .toEqual([{ date: '2026-12-24' }]);
  });
});

describe('reopenClosures', () => {
  const closedDays = [
    { date: '2026-12-24' },
    { date: '2026-12-26', startTime: '14:00', endTime: '16:00' },
    { date: '2026-12-26', employeeId: 'ana' },
    { date: '2026-12-26', employeeId: 'bea' },
    { date: '2026-12-26', employeeId: 'caro', startTime: '09:00', endTime: '10:00' },
  ];

  it('reabre el día entero', () => {
    expect(reopenClosures(closedDays, [{ date: '2026-12-24' }])).toEqual(closedDays.slice(1));
  });

  it('reabre solo esas empleadas y deja los horarios cerrados del día', () => {
    expect(reopenClosures(closedDays, [
      { date: '2026-12-26', employeeId: 'ana' },
      { date: '2026-12-26', employeeId: 'bea' },
    ])).toEqual([
      { date: '2026-12-24' },
      { date: '2026-12-26', startTime: '14:00', endTime: '16:00' },
      { date: '2026-12-26', employeeId: 'caro', startTime: '09:00', endTime: '10:00' },
    ]);
  });

  it('reabre un solo horario', () => {
    expect(reopenClosures(closedDays, [{ date: '2026-12-26', startTime: '14:00', endTime: '16:00' }])).toEqual([
      { date: '2026-12-24' },
      { date: '2026-12-26', employeeId: 'ana' },
      { date: '2026-12-26', employeeId: 'bea' },
      { date: '2026-12-26', employeeId: 'caro', startTime: '09:00', endTime: '10:00' },
    ]);
  });

  it('no toca otros cierres ni otros días', () => {
    expect(reopenClosures(closedDays, [{ date: '2026-12-25' }])).toEqual(closedDays);
    expect(reopenClosures(closedDays, [{ date: '2026-12-26', startTime: '14:00', endTime: '15:00' }])).toEqual(closedDays);
  });
});
