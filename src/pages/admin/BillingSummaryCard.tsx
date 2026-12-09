import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Wallet } from 'lucide-react';
import { Badge, Card, Skeleton } from '../../components/ui';
import type { BillingOverview, DayBillingSummary, RangeBillingSummary } from '../../lib/billing';
import { formatMonthLong, formatWeekRangeShort, isValidDateKey, parseDateKey } from '../../lib/dates';
import { capitalize, formatCurrency } from '../../lib/format';
import { cn } from '../../lib/utils';
import { pluralize } from './constants';

const formatDayChip = (dateKey: string, todayKey: string) => {
  if (dateKey === todayKey) return 'Hoy';
  if (!isValidDateKey(dateKey)) return dateKey;
  return format(parseDateKey(dateKey), 'EEE d/M', { locale: es }).replace('.', '');
};

const summarizeRealBreakdown = (summary: RangeBillingSummary) => {
  if (summary.realTotal === 0) {
    if (summary.chargedTurnsCount > 0) {
      return `${pluralize(summary.chargedTurnsCount, 'turno registrado', 'turnos registrados')} en $ 0`;
    }
    return 'Sin cobros registrados';
  }

  if (summary.depositPaidTotal > 0 && summary.servicePaidTotal > 0) {
    return `Turnos ${formatCurrency(summary.servicePaidTotal)} · Señas ${formatCurrency(summary.depositPaidTotal)}`;
  }

  if (summary.depositPaidTotal > 0) {
    return pluralize(summary.depositsCount, 'seña cobrada', 'señas cobradas');
  }

  return pluralize(summary.chargedTurnsCount, 'turno cobrado', 'turnos cobrados');
};

function MetricTile({
  label,
  badge,
  amount,
  detail,
  secondaryDetail,
  tone = 'default',
}: {
  label: string;
  badge?: string;
  amount: string;
  detail: string;
  secondaryDetail?: string;
  tone?: 'default' | 'confirmed' | 'accent';
}) {
  return (
    <div
      className={cn(
        'flex flex-col justify-between rounded-control border p-3.5 sm:p-4',
        tone === 'confirmed'
          ? 'border-confirmed/25 bg-confirmed-container/55'
          : tone === 'accent'
            ? 'border-primary-dim/55 bg-primary-container/25'
            : 'border-outline-variant bg-surface-container-lowest',
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
            {label}
          </span>
          {badge && (
            <span className="rounded-full bg-white/85 px-2 py-0.5 text-[11px] font-medium text-on-surface-variant">
              {badge}
            </span>
          )}
        </div>
        <p
          className={cn(
            'mt-1.5 font-serif text-2xl leading-tight',
            tone === 'confirmed' ? 'text-confirmed' : tone === 'accent' ? 'text-primary' : 'text-on-surface',
          )}
        >
          {amount}
        </p>
      </div>
      <div className="mt-2 space-y-0.5">
        <p className="text-xs leading-snug text-on-surface-variant">{detail}</p>
        {secondaryDetail && (
          <p className="text-xs font-medium leading-snug text-pending">{secondaryDetail}</p>
        )}
      </div>
    </div>
  );
}

type BillingSummaryCardProps = {
  overview: BillingOverview;
  monthDateKey: string;
  todayKey: string;
  loading: boolean;
  filteredEmployeeName?: string | null;
};

const renderDayPendingNote = (day: DayBillingSummary) => (
  day.pendingChargeCount > 0
    ? `Falta registrar ${pluralize(day.pendingChargeCount, 'turno confirmado', 'turnos confirmados')}`
    : undefined
);

/**
 * Contador de facturación al pie de la pestaña Turnos.
 * En vista Día (o en Mes con un día tocado) muestra Día proyectado, Día real, Semana (desde lunes) y Mes.
 * En vista Mes sin día desplegado muestra el resumen del mes completo.
 */
export default function BillingSummaryCard({
  overview,
  monthDateKey,
  todayKey,
  loading,
  filteredEmployeeName,
}: BillingSummaryCardProps) {
  const { day, week, month } = overview;
  const monthLabel = capitalize(formatMonthLong(monthDateKey));
  const hasDayContext = day !== null && week !== null;

  return (
    <Card as="section" padding="md" className="mt-5" aria-labelledby="facturacion-titulo">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Wallet aria-hidden="true" className="size-5 shrink-0 text-primary" />
            <h2 id="facturacion-titulo" className="font-serif text-lg leading-snug text-primary">
              Facturación
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-on-surface-variant sm:text-sm">
            {hasDayContext
              ? 'Calculada según los turnos confirmados y lo realmente cobrado (incluyendo señas en su fecha de cobro).'
              : `Resumen de ${monthLabel}. Tocá un día del calendario para ver también el detalle de ese día y su semana.`}
          </p>
        </div>
        {filteredEmployeeName && (
          <Badge tone="primary">{filteredEmployeeName}</Badge>
        )}
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
          {Array.from({ length: hasDayContext ? 4 : 2 }, (_, index) => (
            <div key={index} className="rounded-control border border-outline-variant p-4">
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="mt-2.5 h-7 w-2/3" />
              <Skeleton className="mt-3 h-3 w-3/4" />
            </div>
          ))}
        </div>
      ) : hasDayContext ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <MetricTile
            label="Proyectado del día"
            badge={formatDayChip(day.dateKey, todayKey)}
            amount={formatCurrency(day.projectedTotal)}
            detail={day.confirmedCount === 0
              ? 'Sin turnos confirmados para este día'
              : `${pluralize(day.confirmedCount, 'turno confirmado', 'turnos confirmados')} (descuenta señas previas)`}
          />
          <MetricTile
            tone="confirmed"
            label="Facturado real del día"
            badge={formatDayChip(day.dateKey, todayKey)}
            amount={formatCurrency(day.realTotal)}
            detail={summarizeRealBreakdown(day)}
            secondaryDetail={renderDayPendingNote(day)}
          />
          <MetricTile
            label="Acumulado de la semana"
            badge="Desde lunes"
            amount={formatCurrency(week.realTotal)}
            detail={`${capitalize(formatWeekRangeShort(week.startKey, week.endKey))}${
              week.projectedTotal > 0 ? ` · Proyectado ${formatCurrency(week.projectedTotal)}` : ''
            }`}
          />
          <MetricTile
            tone="accent"
            label="Acumulado del mes"
            badge={monthLabel}
            amount={formatCurrency(month.realTotal)}
            detail={`${summarizeRealBreakdown(month)}${
              month.projectedTotal > 0 ? ` · Proyectado ${formatCurrency(month.projectedTotal)}` : ''
            }`}
          />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <MetricTile
            tone="confirmed"
            label="Acumulado facturado del mes"
            badge={monthLabel}
            amount={formatCurrency(month.realTotal)}
            detail={summarizeRealBreakdown(month)}
          />
          <MetricTile
            label="Proyectado del mes"
            badge={monthLabel}
            amount={formatCurrency(month.projectedTotal)}
            detail={month.confirmedCount === 0
              ? 'Sin turnos confirmados en este mes'
              : pluralize(month.confirmedCount, 'turno confirmado', 'turnos confirmados')}
          />
        </div>
      )}
    </Card>
  );
}
