import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { ArrowRight, Clock, Info, RotateCcw, Sparkles } from 'lucide-react';
import { Button, EmptyState, Notice, Skeleton } from '../components/ui';
import { useStudioSettings } from '../context/StudioSettingsContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import {
  buildBookingPath,
  combineServices,
  getAddServiceBlock,
  getAddServiceBlockReason,
  MAX_SERVICES_PER_APPOINTMENT,
  pickCombinableServices,
} from '../lib/appointmentServices';
import { getTimeValueMinutes } from '../lib/availability';
import { formatCurrency, formatDuration } from '../lib/format';
import { loadServiceSelection, saveServiceSelection } from '../lib/serviceSelection';
import { compareServices } from '../lib/services';
import { getAvailabilityWindow } from '../lib/studioSettings';
import { cn } from '../lib/utils';
import type { GalleryImage, Service } from '../types';

const DEFAULT_GALLERY_ALT = 'Trabajo';
/** El botón de continuar arranca gris: recién toma color cuando hay algo marcado. */
const CONTINUE_DISABLED_CLASSES = 'disabled:bg-surface-container-highest disabled:text-on-surface-variant disabled:opacity-100 disabled:shadow-none';

function ServiceListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {[0, 1, 2].map((item) => (
        <div key={item} className="flex items-center gap-4 rounded-card border border-outline-variant bg-white p-3.5">
          <Skeleton className="size-16 shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const { settings, status: settingsStatus } = useStudioSettings();
  const [services, setServices] = useState<Service[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  // Lo que la clienta va marcando, en el orden en que lo toca (así se hacen en el turno).
  const [selectedIds, setSelectedIds] = useState(loadServiceSelection);

  useEffect(() => {
    setStatus('loading');

    const unsubscribe = onSnapshot(collection(db, 'services'), (snapshot) => {
      setServices(
        snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() } as Service))
          .filter((service) => service.isActive)
          // El orden que se eligió en el panel.
          .sort(compareServices),
      );
      setStatus('ready');
    }, (error) => {
      logFirestoreError(error, OperationType.LIST, 'services');
      setStatus('error');
    });

    return () => unsubscribe();
  }, [attempt]);

  // Solo cuenta lo que se puede reservar junto: servicios que siguen activos y de la misma profesional.
  const selectedServices = useMemo(() => pickCombinableServices(services, selectedIds), [services, selectedIds]);
  const turn = combineServices(selectedServices);
  const hasSelection = selectedServices.length > 0;
  const atLimit = selectedServices.length >= MAX_SERVICES_PER_APPOINTMENT;
  const { startTime: windowStart, endTime: windowEnd } = getAvailabilityWindow(settings);
  // Hasta conocer el horario de atención no se descarta nada por largo.
  const dayMinutes = settingsStatus === 'ready'
    ? getTimeValueMinutes(windowEnd) - getTimeValueMinutes(windowStart)
    : Number.POSITIVE_INFINITY;

  // Se recuerda mientras dure la pestaña: al volver de la fecha y hora sigue marcado.
  useEffect(() => {
    saveServiceSelection(selectedIds);
  }, [selectedIds]);

  const toggleService = (service: Service) => {
    // Se parte de lo último marcado (no de lo dibujado), para no perder un toque si llegan dos seguidos.
    setSelectedIds((currentIds) => {
      const current = pickCombinableServices(services, currentIds);

      if (current.some((entry) => entry.id === service.id)) {
        return current.filter((entry) => entry.id !== service.id).map((entry) => entry.id);
      }

      return getAddServiceBlock(current, service) ? currentIds : [...current, service].map((entry) => entry.id);
    });
  };

  const continueToBooking = () => {
    if (hasSelection) navigate(buildBookingPath(selectedServices.map((service) => service.id)));
  };

  // "Nuestros trabajos": la galería configurada; si está vacía, las fotos de los servicios.
  const configuredGallery = settings.galleryImages ?? [];
  const serviceGallery: GalleryImage[] = services
    .filter((service) => typeof service.imageUrl === 'string' && service.imageUrl.trim().length > 0)
    .map((service) => ({ src: service.imageUrl!.trim(), alt: service.name }));
  const galleryImages = configuredGallery.length > 0 ? configuredGallery : serviceGallery;

  return (
    <>
      <section className="mb-10 pt-4 text-center">
        <h1 className="font-serif text-[32px] leading-tight tracking-tight text-primary md:text-[40px]">
          Cuidá tu belleza natural
        </h1>
        <p className="mx-auto mt-3 max-w-xs text-[15px] leading-relaxed text-on-surface-variant">
          Elegí tu servicio y reservá tu turno online en pocos pasos.
        </p>
      </section>

      <section id="servicios" aria-labelledby="servicios-titulo" className="mb-14 scroll-mt-6">
        <h2 id="servicios-titulo" className="font-sans text-lg font-medium text-on-surface">
          Elegí tu servicio
        </h2>
        <p className="mb-4 mt-1 text-[13px] leading-relaxed text-on-surface-variant">
          Podés marcar más de uno: te los hacés en un mismo turno, uno después del otro.
        </p>

        {status === 'loading' ? (
          <ServiceListSkeleton />
        ) : status === 'error' ? (
          <Notice
            tone="error"
            title="No pudimos cargar los servicios"
            action={(
              <Button size="sm" variant="secondary" icon={<RotateCcw />} onClick={() => setAttempt((value) => value + 1)}>
                Reintentar
              </Button>
            )}
          >
            Revisá tu conexión e intentá de nuevo.
          </Notice>
        ) : services.length === 0 ? (
          <EmptyState
            icon={<Sparkles />}
            title="Muy pronto"
            description="Estamos preparando nuestros servicios. Mientras tanto, escribinos por WhatsApp."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {services.map((service) => {
              const selected = selectedServices.some((entry) => entry.id === service.id);
              // Los que no se pueden sumar a lo ya marcado quedan apagados, con el motivo.
              const blockReason = selected ? '' : getAddServiceBlockReason(selectedServices, service, dayMinutes);
              const blocked = Boolean(blockReason);

              return (
                <li key={service.id}>
                  {/*
                    Tocar marca o desmarca: recién se avanza con "Continuar", en la barra de abajo.
                    Lo elegido se nota solo porque la tarjeta se pinta, sin tilde ni ícono.
                  */}
                  <button
                    type="button"
                    aria-pressed={selected}
                    disabled={blocked}
                    onClick={() => toggleService(service)}
                    className={cn(
                      'flex w-full flex-col gap-2.5 rounded-card border p-3.5 text-left transition-colors',
                      selected
                        ? 'border-primary bg-[color-mix(in_srgb,var(--color-primary-container)_55%,white)] shadow-card ring-1 ring-primary'
                        : blocked
                          ? 'cursor-not-allowed border-outline-variant bg-surface-container-lowest'
                          : 'border-outline-variant bg-white shadow-card hover:border-primary-dim',
                    )}
                  >
                    <span className={cn('flex w-full items-center gap-3', blocked && 'opacity-55')}>
                      <span className="block size-16 shrink-0 overflow-hidden rounded-control bg-primary-container">
                        {service.imageUrl ? (
                          <img
                            src={service.imageUrl}
                            alt=""
                            className="size-full object-cover"
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <span className="flex size-full items-center justify-center text-primary/60">
                            <Sparkles className="size-6" aria-hidden="true" />
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium leading-snug text-primary">{service.name}</span>
                        <span className="mt-1 flex items-center gap-1 text-[13px] text-on-surface-variant">
                          <Clock className="size-3.5" aria-hidden="true" />
                          {formatDuration(service.durationMinutes)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[15px] font-semibold text-primary">{formatCurrency(service.price)}</span>
                    </span>
                    {/* Al llegar al tope el motivo es el mismo para todos: se dice una sola vez, en la barra. */}
                    {blocked && !atLimit && (
                      <span className="flex items-start gap-1.5 text-[13px] leading-snug text-on-surface-variant">
                        <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                        {blockReason}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {galleryImages.length > 0 && (
        <section aria-labelledby="trabajos-titulo" className="mb-6">
          <h2 id="trabajos-titulo" className="mb-4 font-sans text-lg font-medium text-on-surface">Nuestros trabajos</h2>
          <div className="columns-2 gap-3">
            {galleryImages.map((image, index) => {
              const hasCaption = image.alt.trim() && image.alt.trim() !== DEFAULT_GALLERY_ALT;

              return (
                <figure
                  key={`${image.src}-${index}`}
                  className="relative mb-3 break-inside-avoid overflow-hidden rounded-card bg-surface-container-highest"
                >
                  <img
                    src={image.src}
                    alt={image.alt}
                    className="w-full object-cover"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                  />
                  {hasCaption && (
                    <figcaption
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-3 pb-2.5 pt-8 text-[13px] leading-snug text-white"
                    >
                      {image.alt}
                    </figcaption>
                  )}
                </figure>
              );
            })}
          </div>
        </section>
      )}

      {/*
        Barra flotante de la selección. Es `sticky` y va al final: acompaña pegada abajo (arriba del
        menú en el celular) y, al llegar al fondo de la página, se apoya sin tapar el pie.
      */}
      {status === 'ready' && services.length > 0 && (
        <section
          aria-label="Servicios elegidos"
          className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 -mx-3 mt-8 md:bottom-4"
        >
          <div className="flex items-center gap-3 rounded-card border border-outline-variant bg-white p-3 shadow-raised">
            <div aria-live="polite" className="min-w-0 flex-1 pl-1">
              {hasSelection ? (
                <>
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-on-surface">
                    {selectedServices.map((service) => service.name).join(', ')}
                  </p>
                  <p className="mt-0.5 text-[13px] text-on-surface-variant">
                    {formatDuration(turn.durationMinutes)}
                    {' · '}
                    <span className="font-semibold text-primary">{formatCurrency(turn.price)}</span>
                  </p>
                  {atLimit && (
                    <p className="text-xs text-on-surface-variant">
                      Máximo {MAX_SERVICES_PER_APPOINTMENT} servicios por turno.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm leading-snug text-on-surface-variant">Seleccioná uno o varios servicios</p>
              )}
            </div>
            <Button
              disabled={!hasSelection}
              iconAfter={<ArrowRight />}
              onClick={continueToBooking}
              className={cn('shrink-0', CONTINUE_DISABLED_CLASSES)}
            >
              Continuar
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
