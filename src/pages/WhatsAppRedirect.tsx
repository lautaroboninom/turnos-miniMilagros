import { useEffect, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleAlert, CircleCheck, MessageCircle, Wallet } from 'lucide-react';
import { BookingSteps } from '../components/BookingSteps';
import { buttonClasses, Card, EmptyState } from '../components/ui';
import { formatCurrency, formatDuration } from '../lib/format';
import { buildWhatsAppAppUrl, buildWhatsAppWebUrl, isValidWhatsAppPhone, normalizeWhatsAppPhone } from '../lib/whatsapp';
import type { ReservationSummary } from '../types';

const isReservationSummary = (value: unknown): value is ReservationSummary => {
  const candidate = value as Partial<ReservationSummary> | null;
  return Boolean(candidate && typeof candidate.serviceName === 'string' && typeof candidate.startTime === 'string');
};

/** Confirmación de la reserva: abre WhatsApp solo y deja el botón por si no se abrió. */
export default function WhatsAppRedirect() {
  const location = useLocation();
  const stateReservation = (location.state as { reservation?: unknown } | null)?.reservation;
  const reservation = isReservationSummary(stateReservation) ? stateReservation : null;
  // Viene del estado de navegación: se revisa antes de mostrarlo.
  const rawServiceNames: unknown = reservation?.serviceNames;
  const serviceNames = Array.isArray(rawServiceNames)
    ? rawServiceNames.filter((name): name is string => typeof name === 'string' && name.trim() !== '')
    : [];

  const { appUrl, webUrl } = useMemo(() => {
    const search = new URLSearchParams(location.search);
    const phone = normalizeWhatsAppPhone(search.get('phone') ?? '');
    const text = search.get('text') ?? '';
    const canOpen = isValidWhatsAppPhone(phone) && text.length > 0;

    return {
      appUrl: canOpen ? buildWhatsAppAppUrl(phone, text) : '',
      webUrl: canOpen ? buildWhatsAppWebUrl(phone, text) : '',
    };
  }, [location.search]);

  useEffect(() => {
    if (!appUrl || !webUrl) return undefined;

    // Primero se intenta abrir la app; si la página sigue visible, se usa wa.me.
    const fallbackTimer = window.setTimeout(() => {
      window.location.replace(webUrl);
    }, 900);

    const cancelFallback = () => window.clearTimeout(fallbackTimer);
    const handleVisibilityChange = () => {
      if (document.hidden) cancelFallback();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    try {
      window.location.assign(appUrl);
    } catch {
      window.location.replace(webUrl);
    }

    return () => {
      cancelFallback();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [appUrl, webUrl]);

  if (!webUrl) {
    return (
      <EmptyState
        icon={<CircleAlert />}
        title="No pudimos abrir WhatsApp"
        description="Falta la información necesaria para armar el mensaje."
        action={<Link to="/" replace className={buttonClasses()}>Volver al inicio</Link>}
      />
    );
  }

  return (
    <>
      <BookingSteps current={3} />

      <div className="text-center">
        <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-success-container text-success">
          <CircleCheck className="size-8" aria-hidden="true" />
        </div>
        <h1 className="font-serif text-3xl leading-tight text-primary">
          {reservation ? `¡Listo, ${reservation.clientFirstName}!` : '¡Reserva registrada!'}
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed text-on-surface-variant">
          Tu turno quedó registrado. Enviá el mensaje de WhatsApp que se abrió para que te lo confirmemos.
        </p>
      </div>

      {reservation && (
        <Card className="mt-6">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
            <dt className="text-on-surface-variant">{serviceNames.length > 1 ? 'Servicios' : 'Servicio'}</dt>
            <dd className="text-right font-medium text-on-surface">
              {serviceNames.length > 1
                ? serviceNames.map((name, index) => <span key={`${index}-${name}`} className="block">{name}</span>)
                : reservation.serviceName}
            </dd>
            <dt className="text-on-surface-variant">Fecha</dt>
            <dd className="text-right font-medium text-on-surface">{reservation.dateLabel}</dd>
            <dt className="text-on-surface-variant">Horario</dt>
            <dd className="text-right font-medium text-on-surface">
              {reservation.startTime} hs · {formatDuration(reservation.durationMinutes)}
            </dd>
            <dt className="text-on-surface-variant">Te atiende</dt>
            <dd className="text-right font-medium text-on-surface">{reservation.employeeName}</dd>
            <dt className="text-on-surface-variant">Total</dt>
            <dd className="text-right font-semibold text-primary">{formatCurrency(reservation.price)}</dd>
          </dl>

          {reservation.depositAmount > 0 && (
            <div className="mt-4 flex gap-3 rounded-control bg-primary-container px-4 py-3 text-sm text-on-primary-container">
              <Wallet className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                Para asegurar el turno podés transferir la seña de <strong>{formatCurrency(reservation.depositAmount)}</strong>
                {reservation.depositAlias ? <> al alias <strong>{reservation.depositAlias}</strong></> : null}.
              </p>
            </div>
          )}
        </Card>
      )}

      <div className="mt-6 space-y-3">
        <a href={webUrl} className={buttonClasses({ size: 'lg', block: true })}>
          <MessageCircle aria-hidden="true" />
          Abrir WhatsApp
        </a>
        <Link to="/" replace className={buttonClasses({ variant: 'secondary', size: 'lg', block: true })}>
          Volver al inicio
        </Link>
      </div>

      <p className="mt-4 text-center text-xs text-on-surface-variant">
        El turno queda pendiente hasta que te lo confirmemos.
      </p>
    </>
  );
}
