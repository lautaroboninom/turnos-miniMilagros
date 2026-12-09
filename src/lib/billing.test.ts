import { describe, expect, it } from 'vitest';
import type { Appointment } from '../types';
import {
  buildBillingFirestoreFields,
  calculateBillingOverview,
  calculateDayBilling,
  calculateRangeBilling,
  getExpectedTurnBalance,
  normalizeAppointmentBilling,
   type BillingMap,
} from './billing';

const makeAppointment = (overrides: Partial<Appointment> & Pick<Appointment, 'id' | 'date'>): Appointment => ({
  serviceId: 'srv-1',
  serviceName: 'Full set',
  durationMinutes: 120,
  price: 15000,
  startTime: '10:00',
  endTime: '12:00',
  clientFirstName: 'Sofía',
  clientLastName: 'Pérez',
  status: 'confirmed',
  depositAmount: 5000,
  createdAt: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

describe('facturación por turno y criterio de caja (seña + turno trabajado)', () => {
  it('cuenta la seña el día que se cobra y proyecta solo la diferencia el día del turno', () => {
    // Sofía reserva el lunes 07/12 para el viernes 11/12 (precio $ 15.000) y paga $ 5.000 de seña el lunes 07/12.
    const appointments = [
      makeAppointment({ id: 'sofia', date: '2026-12-11', price: 15000, depositAmount: 5000, status: 'confirmed' }),
    ];
    const billingById: BillingMap = {
      sofia: {
        depositPaidAmount: 5000,
        depositPaidDate: '2026-12-07',
        servicePaidAmount: null,
        servicePaidDate: '',
      },
    };

    // Lunes 07/12: no tiene turnos agendados, pero ingresó la seña de $ 5.000.
    const monday = calculateDayBilling('2026-12-07', appointments, billingById);
    expect(monday.projectedTotal).toBe(0);
    expect(monday.depositPaidTotal).toBe(5000);
    expect(monday.servicePaidTotal).toBe(0);
    expect(monday.realTotal).toBe(5000);

    // Viernes 11/12 antes de cobrar el turno: proyecta solo los $ 10.000 restantes.
    const fridayBefore = calculateDayBilling('2026-12-11', appointments, billingById);
    expect(fridayBefore.projectedTotal).toBe(10000);
    expect(fridayBefore.realTotal).toBe(0);
    expect(fridayBefore.pendingChargeCount).toBe(1);
    expect(getExpectedTurnBalance(appointments[0], billingById.sofia)).toBe(10000);

    // Viernes 11/12 después de cobrar la diferencia ($ 10.000): sin duplicar en semana ni mes.
    const afterTurnBilling: BillingMap = {
      sofia: {
        ...billingById.sofia,
        servicePaidAmount: 10000,
        servicePaidDate: '2026-12-11',
      },
    };

    const overview = calculateBillingOverview({
      dayDateKey: '2026-12-11',
      monthDateKey: '2026-12-11',
      appointments,
      billingById: afterTurnBilling,
    });

    expect(overview.day?.projectedTotal).toBe(10000);
    expect(overview.day?.realTotal).toBe(10000);
    expect(overview.day?.pendingChargeCount).toBe(0);
    // En la semana (lun 07/12 al dom 13/12) y en el mes entró $ 5.000 + $ 10.000 = $ 15.000.
    expect(overview.week?.realTotal).toBe(15000);
    expect(overview.month.realTotal).toBe(15000);
  });

  it('no cuenta la seña sugerida si no fue marcada como realmente cobrada', () => {
    const appointments = [
      makeAppointment({ id: 'lucia', date: '2026-12-09', price: 12000, depositAmount: 4000, status: 'confirmed' }),
    ];
    const billingById: BillingMap = {};

    const day = calculateDayBilling('2026-12-09', appointments, billingById);
    expect(day.projectedTotal).toBe(12000);
    expect(day.realTotal).toBe(0);
    expect(getExpectedTurnBalance(appointments[0], billingById.lucia)).toBe(12000);
  });

  it('excluye turnos pendientes y cancelados de la facturación proyectada', () => {
    const appointments = [
      makeAppointment({ id: 'confirmado', date: '2026-12-10', price: 10000, status: 'confirmed' }),
      makeAppointment({ id: 'pendiente', date: '2026-12-10', price: 8000, status: 'pending' }),
      makeAppointment({ id: 'cancelado', date: '2026-12-10', price: 15000, status: 'cancelled' }),
    ];

    const day = calculateDayBilling('2026-12-10', appointments, {});
    expect(day.confirmedCount).toBe(1);
    expect(day.projectedTotal).toBe(10000);
  });

  it('refleja descuentos, "paga otro día" ($ 0) y pago de deudas anteriores', () => {
    const appointments = [
      makeAppointment({ id: 'dto', date: '2026-12-08', price: 10000, status: 'confirmed' }),
      makeAppointment({ id: 'fiado', date: '2026-12-08', price: 7000, status: 'confirmed' }),
      makeAppointment({ id: 'deuda', date: '2026-12-08', price: 8000, status: 'confirmed' }),
    ];

    const billingById: BillingMap = {
      dto: {
        servicePaidAmount: 8500,
        servicePaidDate: '2026-12-08',
        paymentAdjustment: 'discount',
        paymentNotes: '15% descuento efectivo',
      },
      fiado: {
        servicePaidAmount: 0,
        servicePaidDate: '2026-12-08',
        paymentAdjustment: 'pay_later',
        paymentNotes: 'Paga el viernes cuando cobra',
      },
      deuda: {
        servicePaidAmount: 11000,
        servicePaidDate: '2026-12-08',
        paymentAdjustment: 'prior_debt',
        paymentNotes: 'Pagó $ 3.000 que debía del mes pasado',
      },
    };

    const day = calculateDayBilling('2026-12-08', appointments, billingById);
    expect(day.projectedTotal).toBe(25000); // 10.000 + 7.000 + 8.000
    expect(day.realTotal).toBe(19500); // 8.500 + 0 + 11.000
    expect(day.chargedTurnsCount).toBe(3);
    expect(day.pendingChargeCount).toBe(0); // Incluso el de $ 0 ya fue registrado como trabajado.
  });

  it('calcula semanas de lunes a domingo aunque crucen de mes o de año', () => {
    // Miércoles 30/12/2026: su semana va del lunes 28/12/2026 al domingo 03/01/2027.
    const appointments = [
      makeAppointment({ id: 'dom-previo', date: '2026-12-27', price: 6000 }), // Domingo anterior (fuera de esa semana, dentro de dic)
      makeAppointment({ id: 'lun', date: '2026-12-28', price: 10000 }),
      makeAppointment({ id: 'mie', date: '2026-12-30', price: 12000 }),
      makeAppointment({ id: 'sab-enero', date: '2027-01-02', price: 9000 }), // Sábado de esa misma semana, pero en enero
    ];
    const billingById: BillingMap = {
      'dom-previo': { servicePaidAmount: 6000, servicePaidDate: '2026-12-27' },
      lun: { servicePaidAmount: 10000, servicePaidDate: '2026-12-28' },
      mie: { servicePaidAmount: 12000, servicePaidDate: '2026-12-30' },
      'sab-enero': { servicePaidAmount: 9000, servicePaidDate: '2027-01-02' },
    };

    const overview = calculateBillingOverview({
      dayDateKey: '2026-12-30',
      monthDateKey: '2026-12-30',
      appointments,
      billingById,
    });

    expect(overview.week?.startKey).toBe('2026-12-28');
    expect(overview.week?.endKey).toBe('2027-01-03');
    expect(overview.week?.realTotal).toBe(31000); // 10.000 + 12.000 + 9.000
    expect(overview.month.realTotal).toBe(28000); // Solo diciembre: 6.000 + 10.000 + 12.000
  });

  it('en vista Mes sin día desplegado devuelve solo el resumen mensual', () => {
    const appointments = [
      makeAppointment({ id: 'a1', date: '2026-12-03', price: 15000, status: 'confirmed' }),
    ];
    const billingById: BillingMap = {
      a1: {
        depositPaidAmount: 5000,
        depositPaidDate: '2026-11-28', // Seña pagada en noviembre
        servicePaidAmount: 10000,
        servicePaidDate: '2026-12-03',
      },
    };

    const decOverview = calculateBillingOverview({
      dayDateKey: null,
      monthDateKey: '2026-12-01',
      appointments,
      billingById,
    });

    expect(decOverview.day).toBeNull();
    expect(decOverview.week).toBeNull();
    expect(decOverview.month.projectedTotal).toBe(10000); // En diciembre solo restaban $ 10.000
    expect(decOverview.month.realTotal).toBe(10000);

    const novRange = calculateRangeBilling('2026-11-01', '2026-11-30', appointments, billingById);
    expect(novRange.realTotal).toBe(5000); // En noviembre contó la seña de $ 5.000
  });

  it('normaliza y serializa campos limpios con lastBillingDate', () => {
    const payload = buildBillingFirestoreFields({
      appointmentDate: '2026-12-11',
      depositPaidAmount: 5000,
      depositPaidDate: '2026-12-07',
      servicePaidAmount: 10000,
      servicePaidDate: '2026-12-15',
      paymentAdjustment: 'pay_later',
      paymentNotes: '  Transferencia recibida el martes  ',
    });

    expect(payload).toEqual({
      depositPaidAmount: 5000,
      depositPaidDate: '2026-12-07',
      servicePaidAmount: 10000,
      servicePaidDate: '2026-12-15',
      paymentAdjustment: 'pay_later',
      paymentNotes: 'Transferencia recibida el martes',
      appointmentDate: '2026-12-11',
      lastBillingDate: '2026-12-15',
    });

    const normalized = normalizeAppointmentBilling(payload as unknown as Record<string, unknown>);
    expect(normalized).toEqual(payload);
  });
});
