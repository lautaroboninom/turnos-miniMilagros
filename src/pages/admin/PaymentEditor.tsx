import { useId, useState, type FormEvent } from 'react';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { Button, Field, Input, Notice, Sheet, Switch, Textarea } from '../../components/ui';
import {
  APPOINTMENT_PRIVATE_COLLECTION,
  db,
  getFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../../firebase';
import {
  buildBillingFirestoreFields,
  getRecordedDepositAmount,
  hasRecordedDeposit,
  hasRecordedServicePayment,
  MAX_BILLING_AMOUNT,
  MAX_PAYMENT_NOTES_LENGTH,
  PAYMENT_ADJUSTMENT_LABELS,
  PAYMENT_ADJUSTMENTS,
} from '../../lib/billing';
import { formatDateKeyLong, formatDateKeyShort, getTodayDateKey, isValidDateKey } from '../../lib/dates';
import { capitalize, formatCurrency, parseLocalizedNumber, roundCurrency } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Appointment, AppointmentBilling, PaymentAdjustment } from '../../types';

export type PaymentEditorMode = 'charge' | 'confirm-deposit';

const ADJUSTMENT_NOTE_PLACEHOLDERS: Record<PaymentAdjustment, string> = {
  normal: 'Opcional: efectivo, transferencia, detalle…',
  discount: 'Ej: 10% de descuento en efectivo',
  pay_later: 'Ej: Paga la semana que viene por transferencia',
  prior_debt: 'Ej: Incluye $ 3.000 que debía de un turno anterior',
};

type PaymentEditorProps = {
  open: boolean;
  onClose: () => void;
  mode: PaymentEditorMode;
  appointment: Appointment;
  billing?: Partial<AppointmentBilling>;
  hasExistingPrivateDoc: boolean;
  onSaved: (result: { message: string; warning?: string }) => void;
};

export default function PaymentEditor({
  open,
  onClose,
  mode,
  appointment,
  billing,
  hasExistingPrivateDoc,
  onSaved,
}: PaymentEditorProps) {
  const formId = useId();
  const todayKey = getTodayDateKey();
  const isConfirmMode = mode === 'confirm-deposit';
  const isCancelled = appointment.status === 'cancelled';

  const initialHasDeposit = hasRecordedDeposit(billing);
  const initialDepositNum = getRecordedDepositAmount(billing);
  const initialExpectedBalance = Math.max(0, roundCurrency((Number(appointment.price) || 0) - initialDepositNum));
  const alreadyHasServicePayment = hasRecordedServicePayment(billing);

  const [depositEnabled, setDepositEnabled] = useState(() => (
    isConfirmMode ? true : initialHasDeposit
  ));
  const [editingDeposit, setEditingDeposit] = useState(() => isConfirmMode);
  const [depositAmountText, setDepositAmountText] = useState(() => {
    if (initialHasDeposit) return String(initialDepositNum);
    return appointment.depositAmount > 0 ? String(appointment.depositAmount) : '';
  });
  const [depositDate, setDepositDate] = useState(() => (
    initialHasDeposit && billing?.depositPaidDate ? billing.depositPaidDate : todayKey
  ));

  const [serviceAmountText, setServiceAmountText] = useState(() => (
    alreadyHasServicePayment ? String(billing!.servicePaidAmount!) : String(initialExpectedBalance)
  ));
  const [serviceAmountTouched, setServiceAmountTouched] = useState(alreadyHasServicePayment);
  const [serviceDate, setServiceDate] = useState(() => (
    alreadyHasServicePayment && billing?.servicePaidDate && isValidDateKey(billing.servicePaidDate)
      ? billing.servicePaidDate
      : appointment.date
  ));
  const [adjustment, setAdjustment] = useState<PaymentAdjustment>(() => (
    billing?.paymentAdjustment ?? 'normal'
  ));
  const [paymentNotes, setPaymentNotes] = useState(() => billing?.paymentNotes ?? '');
  const [savingAction, setSavingAction] = useState<'primary' | 'secondary' | 'clear' | null>(null);
  const [error, setError] = useState('');

  const parsedDepositPreview = depositEnabled
    ? (depositAmountText.trim() === '' ? 0 : (parseLocalizedNumber(depositAmountText) ?? 0))
    : 0;
  const effectiveDepositPreview = Math.max(0, roundCurrency(parsedDepositPreview));
  const liveExpectedBalance = Math.max(0, roundCurrency((Number(appointment.price) || 0) - effectiveDepositPreview));

  const syncServiceAmountToExpected = (nextExpected: number) => {
    if (!serviceAmountTouched && adjustment !== 'pay_later') {
      setServiceAmountText(String(nextExpected));
    }
  };

  const handleToggleDeposit = (enabled: boolean) => {
    setDepositEnabled(enabled);
    setEditingDeposit(enabled);
    setError('');
    const nextDeposit = enabled
      ? Math.max(0, roundCurrency(parseLocalizedNumber(depositAmountText) ?? appointment.depositAmount ?? 0))
      : 0;
    if (enabled && !depositAmountText.trim() && appointment.depositAmount > 0) {
      setDepositAmountText(String(appointment.depositAmount));
    }
    syncServiceAmountToExpected(Math.max(0, roundCurrency((Number(appointment.price) || 0) - nextDeposit)));
  };

  const handleDepositAmountChange = (value: string) => {
    setDepositAmountText(value);
    setError('');
    const parsed = value.trim() === '' ? 0 : (parseLocalizedNumber(value) ?? 0);
    const nextExpected = Math.max(0, roundCurrency((Number(appointment.price) || 0) - Math.max(0, roundCurrency(parsed))));
    syncServiceAmountToExpected(nextExpected);
  };

  const handleChooseAdjustment = (nextAdjustment: PaymentAdjustment) => {
    setAdjustment(nextAdjustment);
    setError('');

    if (nextAdjustment === 'pay_later' && (!serviceAmountTouched || parseLocalizedNumber(serviceAmountText) === liveExpectedBalance)) {
      setServiceAmountText('0');
      setServiceAmountTouched(false);
    } else if (adjustment === 'pay_later' && nextAdjustment !== 'pay_later' && !serviceAmountTouched && serviceAmountText === '0') {
      setServiceAmountText(String(liveExpectedBalance));
    }
  };

  const writeBillingFields = async (fields: AppointmentBilling) => {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, APPOINTMENT_PRIVATE_COLLECTION, appointment.id),
      hasExistingPrivateDoc
        ? { ...fields, updatedAt: now }
        : { ...fields, createdAt: now, updatedAt: now },
      { merge: true },
    );
  };

  const validateDepositFields = (): { amount: number; date: string } | null => {
    if (!depositEnabled) return { amount: 0, date: '' };

    const parsed = depositAmountText.trim() === '' ? 0 : parseLocalizedNumber(depositAmountText);
    if (parsed === null || parsed < 0 || parsed > MAX_BILLING_AMOUNT) {
      setError('Revisá el monto de la seña: tiene que ser un número válido.');
      return null;
    }

    const amount = roundCurrency(parsed);
    if (amount > 0 && !isValidDateKey(depositDate)) {
      setError('Elegí la fecha en que se cobró la seña.');
      return null;
    }

    return { amount, date: amount > 0 ? depositDate : '' };
  };

  const handleConfirmWithoutDeposit = async () => {
    if (savingAction) return;
    setError('');

    try {
      setSavingAction('secondary');
      await updateDoc(doc(db, 'appointments', appointment.id), { status: 'confirmed' });
      onSaved({ message: 'Turno confirmado sin seña.' });
    } catch (confirmError) {
      logFirestoreError(confirmError, OperationType.UPDATE, `appointments/${appointment.id}`);
      setError(getFirestoreErrorMessage(confirmError, 'No se pudo confirmar el turno. Intentá de nuevo.'));
    } finally {
      setSavingAction(null);
    }
  };

  const handleConfirmWithDeposit = async () => {
    const parsed = parseLocalizedNumber(depositAmountText);
    if (parsed === null || parsed <= 0 || parsed > MAX_BILLING_AMOUNT) {
      setError('Ingresá el monto de la seña cobrada, o tocá "Confirmar sin seña".');
      return;
    }
    if (!isValidDateKey(depositDate)) {
      setError('Elegí una fecha válida para la seña.');
      return;
    }

    try {
      setSavingAction('primary');
      setError('');
      await updateDoc(doc(db, 'appointments', appointment.id), { status: 'confirmed' });

      let warning: string | undefined;
      try {
        const fields = buildBillingFirestoreFields({
          appointmentDate: appointment.date,
          depositPaidAmount: roundCurrency(parsed),
          depositPaidDate: depositDate,
          servicePaidAmount: alreadyHasServicePayment ? billing!.servicePaidAmount! : null,
          servicePaidDate: billing?.servicePaidDate ?? '',
          paymentAdjustment: billing?.paymentAdjustment ?? 'normal',
          paymentNotes: billing?.paymentNotes ?? '',
        });
        await writeBillingFields(fields);
      } catch (billingError) {
        logFirestoreError(billingError, OperationType.WRITE, `${APPOINTMENT_PRIVATE_COLLECTION}/${appointment.id}`);
        warning = getFirestoreErrorMessage(
          billingError,
          'El turno se confirmó, pero no se pudo registrar la seña. Revisá que estén publicadas las reglas nuevas.',
        );
      }

      onSaved({
        message: warning ? 'Turno confirmado.' : `Turno confirmado con seña de ${formatCurrency(roundCurrency(parsed))}.`,
        warning,
      });
    } catch (confirmError) {
      logFirestoreError(confirmError, OperationType.UPDATE, `appointments/${appointment.id}`);
      setError(getFirestoreErrorMessage(confirmError, 'No se pudo confirmar el turno. Intentá de nuevo.'));
    } finally {
      setSavingAction(null);
    }
  };

  const handleClearServicePayment = async () => {
    if (savingAction) return;
    const depositResult = validateDepositFields();
    if (!depositResult) return;

    try {
      setSavingAction('clear');
      setError('');
      const fields = buildBillingFirestoreFields({
        appointmentDate: appointment.date,
        depositPaidAmount: depositResult.amount,
        depositPaidDate: depositResult.date,
        servicePaidAmount: null,
        servicePaidDate: '',
        paymentAdjustment: 'normal',
        paymentNotes: '',
      });
      await writeBillingFields(fields);
      onSaved({ message: 'Se quitó el cobro del turno.' });
    } catch (clearError) {
      logFirestoreError(clearError, OperationType.WRITE, `${APPOINTMENT_PRIVATE_COLLECTION}/${appointment.id}`);
      setError(getFirestoreErrorMessage(clearError, 'No se pudo quitar el cobro. Intentá de nuevo.'));
    } finally {
      setSavingAction(null);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingAction) return;

    if (isConfirmMode) {
      await handleConfirmWithDeposit();
      return;
    }

    const depositResult = validateDepositFields();
    if (!depositResult) return;

    let nextServiceAmount: number | null = null;
    let nextServiceDate = '';

    if (!isCancelled) {
      const parsedService = serviceAmountText.trim() === '' ? null : parseLocalizedNumber(serviceAmountText);
      if (parsedService === null || parsedService < 0 || parsedService > MAX_BILLING_AMOUNT) {
        setError('Ingresá cuánto se cobró en el turno (poné 0 si lo paga otro día).');
        return;
      }
      if (!isValidDateKey(serviceDate)) {
        setError('Elegí una fecha válida para el cobro.');
        return;
      }
      nextServiceAmount = roundCurrency(parsedService);
      nextServiceDate = serviceDate;
    }

    if (paymentNotes.trim().length > MAX_PAYMENT_NOTES_LENGTH) {
      setError(`La aclaración puede tener hasta ${MAX_PAYMENT_NOTES_LENGTH} caracteres.`);
      return;
    }

    try {
      setSavingAction('primary');
      setError('');
      const fields = buildBillingFirestoreFields({
        appointmentDate: appointment.date,
        depositPaidAmount: depositResult.amount,
        depositPaidDate: depositResult.date,
        servicePaidAmount: nextServiceAmount,
        servicePaidDate: nextServiceDate,
        paymentAdjustment: isCancelled ? 'normal' : adjustment,
        paymentNotes: isCancelled ? '' : paymentNotes,
      });
      await writeBillingFields(fields);
      onSaved({
        message: isCancelled
          ? 'Seña actualizada.'
          : `Cobro guardado (${formatCurrency(nextServiceAmount ?? 0)}).`,
      });
    } catch (saveError) {
      logFirestoreError(saveError, OperationType.WRITE, `${APPOINTMENT_PRIVATE_COLLECTION}/${appointment.id}`);
      setError(getFirestoreErrorMessage(saveError, 'No se pudo guardar el cobro. Intentá de nuevo.'));
    } finally {
      setSavingAction(null);
    }
  };

  const clientName = `${appointment.clientFirstName} ${appointment.clientLastName}`.trim();
  const dateContext = `${capitalize(formatDateKeyLong(appointment.date))} · ${appointment.startTime} hs`;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="sm"
      title={isConfirmMode
        ? 'Confirmar turno'
        : isCancelled
          ? 'Seña del turno cancelado'
          : alreadyHasServicePayment
            ? 'Editar cobro'
            : 'Registrar cobro'}
      description={`${clientName} · ${appointment.serviceName} (${dateContext})`}
      footer={isConfirmMode ? (
        <>
          <Button
            variant="secondary"
            loading={savingAction === 'secondary'}
            disabled={savingAction !== null}
            onClick={() => void handleConfirmWithoutDeposit()}
          >
            Confirmar sin seña
          </Button>
          <Button
            type="submit"
            form={formId}
            loading={savingAction === 'primary'}
            disabled={savingAction !== null}
          >
            Confirmar con seña
          </Button>
        </>
      ) : (
        <>
          {alreadyHasServicePayment && !isCancelled && (
            <Button
              variant="danger"
              className="sm:mr-auto"
              loading={savingAction === 'clear'}
              disabled={savingAction !== null}
              onClick={() => void handleClearServicePayment()}
            >
              Quitar cobro
            </Button>
          )}
          <Button variant="secondary" disabled={savingAction !== null} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form={formId}
            loading={savingAction === 'primary'}
            disabled={savingAction !== null}
          >
            {isCancelled ? 'Guardar seña' : 'Guardar cobro'}
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        {isConfirmMode ? (
          <>
            <p className="text-sm leading-relaxed text-on-surface-variant">
              Si ya abonó la seña, se suma a la facturación real del día en que la cobraste. El día del turno solo se proyectará la diferencia.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Seña cobrada">
                <Input
                  data-autofocus
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={depositAmountText}
                  onChange={(event) => handleDepositAmountChange(event.target.value)}
                />
              </Field>
              <Field label="Fecha de cobro">
                <Input
                  type="date"
                  value={depositDate}
                  onChange={(event) => {
                    setDepositDate(event.target.value);
                    setError('');
                  }}
                />
              </Field>
            </div>
            <p className="rounded-control bg-surface-container-lowest px-3.5 py-2.5 text-xs text-on-surface-variant">
              Precio del servicio: <span className="font-medium text-on-surface">{formatCurrency(appointment.price)}</span>
              {' · '}Restará cobrar en el turno: <span className="font-medium text-on-surface">{formatCurrency(liveExpectedBalance)}</span>
            </p>
          </>
        ) : (
          <>
            <div className="space-y-2.5 rounded-control border border-outline-variant bg-surface-container-lowest p-3.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Precio del servicio</span>
                <span className="font-medium text-on-surface">{formatCurrency(appointment.price)}</span>
              </div>

              <div className="border-t border-outline-variant pt-2.5">
                <Switch
                  checked={depositEnabled}
                  onChange={handleToggleDeposit}
                  label="Seña realmente cobrada"
                  description={depositEnabled && !editingDeposit && isValidDateKey(depositDate)
                    ? `${formatCurrency(effectiveDepositPreview)} el ${formatDateKeyShort(depositDate)}`
                    : 'Solo marcá esto si la seña ya ingresó.'}
                />

                {depositEnabled && !editingDeposit && (
                  <button
                    type="button"
                    onClick={() => setEditingDeposit(true)}
                    className="mt-1.5 text-xs font-medium text-primary underline underline-offset-2 hover:text-primary/80"
                  >
                    Modificar monto o fecha de la seña
                  </button>
                )}

                {depositEnabled && editingDeposit && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="Monto de la seña">
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
                        value={depositAmountText}
                        onChange={(event) => handleDepositAmountChange(event.target.value)}
                      />
                    </Field>
                    <Field label="Fecha de la seña">
                      <Input
                        type="date"
                        value={depositDate}
                        onChange={(event) => {
                          setDepositDate(event.target.value);
                          setError('');
                        }}
                      />
                    </Field>
                  </div>
                )}
              </div>

              {!isCancelled && (
                <div className="flex items-center justify-between gap-2 border-t border-outline-variant pt-2.5">
                  <span className="font-medium text-on-surface">Saldo esperado en el turno</span>
                  <span className="font-serif text-base font-semibold text-primary">
                    {formatCurrency(liveExpectedBalance)}
                  </span>
                </div>
              )}
            </div>

            {isCancelled ? (
              <p className="text-xs leading-relaxed text-on-surface-variant">
                Este turno está cancelado. Si devolviste la seña, desactivá «Seña realmente cobrada» y guardá.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Cobrado en este turno" hint="Poné 0 si pidió pagarlo otro día.">
                    <Input
                      data-autofocus
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      value={serviceAmountText}
                      onChange={(event) => {
                        setServiceAmountText(event.target.value);
                        setServiceAmountTouched(true);
                        setError('');
                      }}
                    />
                  </Field>
                  <Field label="Fecha del cobro" hint="Por defecto, el día del turno.">
                    <Input
                      type="date"
                      value={serviceDate}
                      onChange={(event) => {
                        setServiceDate(event.target.value);
                        setError('');
                      }}
                    />
                  </Field>
                </div>

                <div>
                  <span className="mb-1.5 block text-sm font-medium text-on-surface">Motivo / detalle</span>
                  <div role="group" aria-label="Motivo del cobro" className="flex flex-wrap gap-1.5">
                    {PAYMENT_ADJUSTMENTS.map((option) => {
                      const selected = adjustment === option;

                      return (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleChooseAdjustment(option)}
                          className={cn(
                            'min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors',
                            selected
                              ? 'border-primary bg-primary text-on-primary'
                              : 'border-outline-variant bg-white text-on-surface-variant hover:border-primary-dim hover:text-on-surface',
                          )}
                        >
                          {PAYMENT_ADJUSTMENT_LABELS[option]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Field
                  label="Aclaración del cobro"
                  hint={`Opcional. ${paymentNotes.length}/${MAX_PAYMENT_NOTES_LENGTH}`}
                >
                  <Textarea
                    rows={2}
                    maxLength={MAX_PAYMENT_NOTES_LENGTH}
                    placeholder={ADJUSTMENT_NOTE_PLACEHOLDERS[adjustment]}
                    value={paymentNotes}
                    onChange={(event) => {
                      setPaymentNotes(event.target.value);
                      setError('');
                    }}
                  />
                </Field>
              </>
            )}
          </>
        )}

        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Sheet>
  );
}
