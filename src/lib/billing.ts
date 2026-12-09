import type { Appointment, AppointmentBilling, PaymentAdjustment } from '../types';
import { getMonthDateRange, getWeekDateRange, isValidDateKey } from './dates';
import { roundCurrency } from './format';

export const MAX_PAYMENT_NOTES_LENGTH = 300;
export const MAX_BILLING_AMOUNT = 1_000_000_000;

export const PAYMENT_ADJUSTMENTS: readonly PaymentAdjustment[] = [
  'normal',
  'discount',
  'pay_later',
  'prior_debt',
];

export const PAYMENT_ADJUSTMENT_LABELS: Record<PaymentAdjustment, string> = {
  normal: 'Cobro normal',
  discount: 'Descuento',
  pay_later: 'Paga otro día',
  prior_debt: 'Pagó deuda',
};

export const EMPTY_APPOINTMENT_BILLING: AppointmentBilling = {
  depositPaidAmount: 0,
  depositPaidDate: '',
  servicePaidAmount: null,
  servicePaidDate: '',
  paymentAdjustment: 'normal',
  paymentNotes: '',
  appointmentDate: '',
  lastBillingDate: '',
};

export const isPaymentAdjustment = (value: unknown): value is PaymentAdjustment => (
  typeof value === 'string' && (PAYMENT_ADJUSTMENTS as readonly string[]).includes(value)
);

/** Normaliza los campos de facturación guardados en `appointmentPrivate`. */
export const normalizeAppointmentBilling = (
  data: Record<string, unknown> | undefined,
): AppointmentBilling => {
  const rawDeposit = typeof data?.depositPaidAmount === 'number'
    && Number.isFinite(data.depositPaidAmount)
    && data.depositPaidAmount > 0
    ? roundCurrency(data.depositPaidAmount)
    : 0;
  const depositPaidDate = rawDeposit > 0 && isValidDateKey(data?.depositPaidDate)
    ? data.depositPaidDate
    : '';

  const rawService = typeof data?.servicePaidAmount === 'number'
    && Number.isFinite(data.servicePaidAmount)
    && data.servicePaidAmount >= 0
    ? roundCurrency(data.servicePaidAmount)
    : null;
  const servicePaidDate = rawService !== null && isValidDateKey(data?.servicePaidDate)
    ? data.servicePaidDate
    : '';

  return {
    depositPaidAmount: depositPaidDate ? rawDeposit : 0,
    depositPaidDate,
    servicePaidAmount: rawService,
    servicePaidDate,
    paymentAdjustment: isPaymentAdjustment(data?.paymentAdjustment) ? data.paymentAdjustment : 'normal',
    paymentNotes: typeof data?.paymentNotes === 'string' ? data.paymentNotes.slice(0, MAX_PAYMENT_NOTES_LENGTH) : '',
    appointmentDate: isValidDateKey(data?.appointmentDate) ? data.appointmentDate : '',
    lastBillingDate: isValidDateKey(data?.lastBillingDate) ? data.lastBillingDate : '',
  };
};

/** Indica si el turno tiene una seña realmente cobrada con fecha válida. */
export const hasRecordedDeposit = (billing?: Partial<AppointmentBilling> | null): boolean => Boolean(
  billing
  && typeof billing.depositPaidAmount === 'number'
  && Number.isFinite(billing.depositPaidAmount)
  && billing.depositPaidAmount > 0
  && isValidDateKey(billing.depositPaidDate),
);

/** Indica si el turno trabajado ya tiene su cobro registrado (incluye $ 0 si paga otro día). */
export const hasRecordedServicePayment = (billing?: Partial<AppointmentBilling> | null): boolean => Boolean(
  billing
  && typeof billing.servicePaidAmount === 'number'
  && Number.isFinite(billing.servicePaidAmount)
  && billing.servicePaidAmount >= 0,
);

export const getRecordedDepositAmount = (billing?: Partial<AppointmentBilling> | null): number => (
  hasRecordedDeposit(billing) ? roundCurrency(billing!.depositPaidAmount!) : 0
);

export const getEffectiveServicePaidDate = (
  appointment: Pick<Appointment, 'date'>,
  billing?: Partial<AppointmentBilling> | null,
): string => (
  billing?.servicePaidDate && isValidDateKey(billing.servicePaidDate)
    ? billing.servicePaidDate
    : appointment.date
);

/**
 * Saldo que resta cobrar el día que se trabaja el turno (`precio - seña realmente cobrada`).
 * Se usa para precompletar el formulario de cobro.
 */
export const getExpectedTurnBalance = (
  appointment: Pick<Appointment, 'price'>,
  billing?: Partial<AppointmentBilling> | null,
): number => {
  const price = Math.max(0, roundCurrency(Number(appointment.price) || 0));
  return Math.max(0, roundCurrency(price - getRecordedDepositAmount(billing)));
};

/**
 * Monto proyectado para un turno dentro de un período `[startKey, endKey]`:
 * - Solo cuentan los turnos confirmados agendados dentro del período.
 * - Si la seña se cobró realmente fuera de ese período (p. ej. un día anterior), solo se proyecta la diferencia.
 */
export const getProjectedAmountInRange = (
  appointment: Pick<Appointment, 'price' | 'date' | 'status'>,
  billing: Partial<AppointmentBilling> | null | undefined,
  startKey: string,
  endKey: string,
): number => {
  if (appointment.status !== 'confirmed') return 0;
  if (appointment.date < startKey || appointment.date > endKey) return 0;

  const price = Math.max(0, roundCurrency(Number(appointment.price) || 0));
  if (
    hasRecordedDeposit(billing)
    && (billing!.depositPaidDate! < startKey || billing!.depositPaidDate! > endKey)
  ) {
    return Math.max(0, roundCurrency(price - billing!.depositPaidAmount!));
  }

  return price;
};

/** Mayor fecha válida entre el turno y sus cobros, usada para indexar lecturas por rango. */
export const computeLastBillingDate = (
  appointmentDate: string,
  depositPaidDate: string,
  servicePaidDate: string,
): string => {
  const candidates = [appointmentDate, depositPaidDate, servicePaidDate].filter(isValidDateKey).sort();
  return candidates[candidates.length - 1] ?? '';
};

export interface BillingWriteInput {
  appointmentDate: string;
  depositPaidAmount: number;
  depositPaidDate: string;
  servicePaidAmount: number | null;
  servicePaidDate: string;
  paymentAdjustment: PaymentAdjustment;
  paymentNotes: string;
}

/** Prepara los campos limpios y validados para guardar en `appointmentPrivate` con `{ merge: true }`. */
export const buildBillingFirestoreFields = (input: BillingWriteInput): AppointmentBilling => {
  const hasDeposit = Number.isFinite(input.depositPaidAmount)
    && input.depositPaidAmount > 0
    && isValidDateKey(input.depositPaidDate);
  const depositPaidAmount = hasDeposit ? roundCurrency(input.depositPaidAmount) : 0;
  const depositPaidDate = hasDeposit ? input.depositPaidDate : '';

  const hasService = input.servicePaidAmount !== null
    && Number.isFinite(input.servicePaidAmount)
    && input.servicePaidAmount >= 0;
  const servicePaidAmount = hasService ? roundCurrency(input.servicePaidAmount!) : null;
  const fallbackServiceDate = isValidDateKey(input.servicePaidDate)
    ? input.servicePaidDate
    : (isValidDateKey(input.appointmentDate) ? input.appointmentDate : '');
  const servicePaidDate = hasService ? fallbackServiceDate : '';

  const paymentAdjustment: PaymentAdjustment = hasService ? input.paymentAdjustment : 'normal';
  const paymentNotes = input.paymentNotes.trim().slice(0, MAX_PAYMENT_NOTES_LENGTH);
  const appointmentDate = isValidDateKey(input.appointmentDate) ? input.appointmentDate : '';
  const lastBillingDate = computeLastBillingDate(appointmentDate, depositPaidDate, servicePaidDate);

  return {
    depositPaidAmount,
    depositPaidDate,
    servicePaidAmount,
    servicePaidDate,
    paymentAdjustment,
    paymentNotes,
    appointmentDate,
    lastBillingDate,
  };
};

export interface RangeBillingSummary {
  startKey: string;
  endKey: string;
  /** Proyectado de los turnos confirmados agendados en el rango. */
  projectedTotal: number;
  /** Cantidad de turnos confirmados agendados en el rango. */
  confirmedCount: number;
  /** Cobros de turnos trabajados con fecha de cobro dentro del rango. */
  servicePaidTotal: number;
  /** Señas realmente cobradas con fecha de cobro dentro del rango. */
  depositPaidTotal: number;
  /** Total facturado realmente en el rango (`servicePaidTotal + depositPaidTotal`). */
  realTotal: number;
  /** Cantidad de turnos trabajados con cobro registrado en el rango. */
  chargedTurnsCount: number;
  /** Cantidad de señas cobradas en el rango. */
  depositsCount: number;
}

export interface DayBillingSummary extends RangeBillingSummary {
  dateKey: string;
  /** Turnos confirmados de ese día a los que todavía no se les registró cobro. */
  pendingChargeCount: number;
}

export type BillingMap = Record<string, Partial<AppointmentBilling> | undefined>;

/** Calcula totales proyectados y reales para cualquier rango cerrado `[startKey, endKey]`. */
export const calculateRangeBilling = (
  startKey: string,
  endKey: string,
  appointments: readonly Appointment[],
  billingById: BillingMap,
): RangeBillingSummary => {
  let projectedTotal = 0;
  let confirmedCount = 0;
  let servicePaidTotal = 0;
  let depositPaidTotal = 0;
  let chargedTurnsCount = 0;
  let depositsCount = 0;

  for (const appointment of appointments) {
    const billing = billingById[appointment.id];

    if (
      appointment.status === 'confirmed'
      && appointment.date >= startKey
      && appointment.date <= endKey
    ) {
      confirmedCount += 1;
      projectedTotal += getProjectedAmountInRange(appointment, billing, startKey, endKey);
    }

    if (hasRecordedDeposit(billing)) {
      const paidDate = billing!.depositPaidDate!;
      if (paidDate >= startKey && paidDate <= endKey) {
        depositPaidTotal += roundCurrency(billing!.depositPaidAmount!);
        depositsCount += 1;
      }
    }

    if (appointment.status !== 'cancelled' && hasRecordedServicePayment(billing)) {
      const paidDate = getEffectiveServicePaidDate(appointment, billing);
      if (paidDate >= startKey && paidDate <= endKey) {
        servicePaidTotal += roundCurrency(billing!.servicePaidAmount!);
        chargedTurnsCount += 1;
      }
    }
  }

  const roundedService = roundCurrency(servicePaidTotal);
  const roundedDeposit = roundCurrency(depositPaidTotal);

  return {
    startKey,
    endKey,
    projectedTotal: roundCurrency(projectedTotal),
    confirmedCount,
    servicePaidTotal: roundedService,
    depositPaidTotal: roundedDeposit,
    realTotal: roundCurrency(roundedService + roundedDeposit),
    chargedTurnsCount,
    depositsCount,
  };
};

/** Calcula la facturación proyectada y real de un día puntual. */
export const calculateDayBilling = (
  dateKey: string,
  appointments: readonly Appointment[],
  billingById: BillingMap,
): DayBillingSummary => {
  const base = calculateRangeBilling(dateKey, dateKey, appointments, billingById);
  let pendingChargeCount = 0;

  for (const appointment of appointments) {
    if (appointment.date !== dateKey || appointment.status !== 'confirmed') continue;
    if (!hasRecordedServicePayment(billingById[appointment.id])) {
      pendingChargeCount += 1;
    }
  }

  return {
    ...base,
    dateKey,
    pendingChargeCount,
  };
};

export interface BillingOverview {
  day: DayBillingSummary | null;
  week: RangeBillingSummary | null;
  month: RangeBillingSummary;
}

/**
 * Calcula de una sola vez el resumen del mes visible y, si hay un día activo (`dayDateKey`),
 * el resumen de ese día y de su semana arrancando el lunes.
 */
export const calculateBillingOverview = ({
  dayDateKey,
  monthDateKey,
  appointments,
  billingById,
}: {
  dayDateKey: string | null;
  monthDateKey: string;
  appointments: readonly Appointment[];
  billingById: BillingMap;
}): BillingOverview => {
  const monthRange = getMonthDateRange(monthDateKey);
  const month = calculateRangeBilling(monthRange.start, monthRange.end, appointments, billingById);

  if (!dayDateKey || !isValidDateKey(dayDateKey)) {
    return { day: null, week: null, month };
  }

  const weekRange = getWeekDateRange(dayDateKey);
  return {
    day: calculateDayBilling(dayDateKey, appointments, billingById),
    week: calculateRangeBilling(weekRange.start, weekRange.end, appointments, billingById),
    month,
  };
};
