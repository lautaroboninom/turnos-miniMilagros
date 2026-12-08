import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { db, logFirestoreError, OperationType } from '../firebase';
import { formatCurrency, formatDuration } from '../lib/format';
import { normalizeStudioSettings } from '../lib/studioSettings';
import type { GalleryImage, Service, StudioSettings } from '../types';

export default function Home() {
  const [services, setServices] = useState<Service[]>([]);
  const [galleryImages, setGalleryImages] = useState<GalleryImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    setLoading(true);
    setLoadError(false);

    const unsubscribeServices = onSnapshot(collection(db, 'services'), (snapshot) => {
      const nextServices = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() } as Service))
        .filter((service) => service.isActive)
        .sort((a, b) => a.name.localeCompare(b.name));

      setServices(nextServices);
      setLoadError(false);
      setLoading(false);
    }, (error) => {
      logFirestoreError(error, OperationType.LIST, 'services');
      setLoadError(true);
      setLoading(false);
    });

    const unsubscribeSettings = onSnapshot(doc(db, 'settings', 'global'), (snapshot) => {
      const settings = normalizeStudioSettings(snapshot.exists() ? (snapshot.data() as StudioSettings) : null);
      setGalleryImages(settings.galleryImages ?? []);
    }, (error) => {
      logFirestoreError(error, OperationType.GET, 'settings/global');
    });

    return () => {
      unsubscribeServices();
      unsubscribeSettings();
    };
  }, [attempt]);

  // "Nuestros trabajos": la galería configurada; si está vacía, las fotos de los servicios.
  const serviceGalleryImages: GalleryImage[] = services
    .filter((service) => typeof service.imageUrl === 'string' && service.imageUrl.trim().length > 0)
    .map((service) => ({ src: service.imageUrl!.trim(), alt: service.name }));
  const displayedGalleryImages = galleryImages.length > 0 ? galleryImages : serviceGalleryImages;

  return (
    <Layout>
      <div className="relative z-10 mb-12 px-4 text-center">
        <h1 className="mb-3 font-serif text-[32px] tracking-tight text-primary md:text-[40px]">
          Cuidá tu belleza natural
        </h1>
        <p className="text-[14px] text-on-surface-variant">
          Agendá tu turno online en nuestro estudio
        </p>
      </div>

      <div id="servicios" className="mb-16 scroll-mt-24">
        <h2 className="mb-4 text-[18px] font-medium text-on-surface">Seleccioná tu servicio</h2>
        {loading ? (
          <p className="text-on-surface-variant">Cargando servicios...</p>
        ) : loadError ? (
          <div className="space-y-3 rounded-xl border border-error-container bg-white p-4 text-center">
            <p className="text-[14px] text-on-surface-variant">No pudimos cargar los servicios. Revisá tu conexión.</p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="rounded-xl bg-primary-dim px-5 py-2 text-sm font-medium text-white"
            >
              Reintentar
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {services.length === 0 ? (
              <p className="rounded-xl border border-outline-variant bg-white p-4 text-center text-[14px] text-on-surface-variant">
                Próximamente agregaremos nuestros servicios.
              </p>
            ) : (
              services.map((service) => (
                <button
                  key={service.id}
                  type="button"
                  className="group w-full cursor-pointer rounded-[16px] border border-primary-container bg-background p-4 text-left transition-all hover:border-primary-dim hover:bg-primary-container"
                  onClick={() => navigate(`/reservar/${service.id}`)}
                >
                  <div className="flex items-center gap-4">
                    {service.imageUrl && (
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-highest">
                        <img src={service.imageUrl} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="mb-1 font-sans text-[15px] font-medium text-primary">{service.name}</h3>
                      <span className="text-[12px] text-on-surface-variant">{formatDuration(service.durationMinutes)}</span>
                    </div>
                    <span className="shrink-0 text-[14px] font-bold text-primary">{formatCurrency(service.price)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {displayedGalleryImages.length > 0 && (
        <div className="mb-16">
          <h2 className="mb-4 text-[18px] font-medium text-on-surface">Nuestros trabajos</h2>
          <div className="columns-2 gap-4 space-y-4">
            {displayedGalleryImages.map((img, index) => (
              <div key={`${img.src}-${index}`} className="relative break-inside-avoid overflow-hidden rounded-[20px]">
                <img src={img.src} alt={img.alt} className="w-full rounded-[20px] object-cover" referrerPolicy="no-referrer" loading="lazy" />
                <div className="absolute inset-0 flex items-end bg-gradient-to-t from-primary/60 to-transparent p-4 opacity-0 transition-opacity hover:opacity-100">
                  <span className="font-serif text-on-primary">{img.alt}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Layout>
  );
}
