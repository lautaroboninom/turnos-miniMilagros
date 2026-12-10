import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import { ChevronRight, Clock, RotateCcw, Sparkles } from 'lucide-react';
import { Button, EmptyState, Notice, Skeleton } from '../components/ui';
import { useStudioSettings } from '../context/StudioSettingsContext';
import { db, logFirestoreError, OperationType } from '../firebase';
import { formatCurrency, formatDuration } from '../lib/format';
import { compareServices } from '../lib/services';
import type { GalleryImage, Service } from '../types';

const DEFAULT_GALLERY_ALT = 'Trabajo';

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
  const { settings } = useStudioSettings();
  const [services, setServices] = useState<Service[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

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
          ¿Te hacés más de uno? Elegí el primero y después sumá los demás al mismo turno.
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
            {services.map((service) => (
              <li key={service.id}>
                <Link
                  to={`/reservar/${service.id}`}
                  className="group flex items-center gap-4 rounded-card border border-outline-variant bg-white p-3.5 no-underline shadow-card transition-colors hover:border-primary-dim"
                >
                  <div className="size-16 shrink-0 overflow-hidden rounded-control bg-primary-container">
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
                      <div className="flex size-full items-center justify-center text-primary/60">
                        <Sparkles className="size-6" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-sans text-[15px] font-medium leading-snug text-primary">{service.name}</h3>
                    <p className="mt-1 flex items-center gap-1 text-[13px] text-on-surface-variant">
                      <Clock className="size-3.5" aria-hidden="true" />
                      {formatDuration(service.durationMinutes)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-[15px] font-semibold text-primary">{formatCurrency(service.price)}</span>
                    <ChevronRight
                      className="size-5 text-on-surface-variant transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </div>
                </Link>
              </li>
            ))}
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
    </>
  );
}
