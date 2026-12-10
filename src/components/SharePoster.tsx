import { addDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import type { ShareDayAvailability, ShareSlotStatus } from '../lib/availability';
import { capitalize } from '../lib/format';
import { formatShareTimeLabel } from '../lib/studioSettings';
import { cn } from '../lib/utils';
import type { GalleryImage, Service } from '../types';

export const SHARE_POSTER_FALLBACK_IMAGE = '/mini-milagros-watermark.webp';

/** "Del 7 al 12 de diciembre" (lunes a sábado). */
export const formatWeekRange = (weekStart: Date) => {
  const weekEnd = addDays(weekStart, 5);
  const sameMonth = format(weekStart, 'MM-yyyy') === format(weekEnd, 'MM-yyyy');

  if (sameMonth) {
    return `Del ${format(weekStart, 'd')} al ${format(weekEnd, "d 'de' MMMM", { locale: es })}`;
  }

  return `Del ${format(weekStart, "d 'de' MMMM", { locale: es })} al ${format(weekEnd, "d 'de' MMMM", { locale: es })}`;
};

/** Fondo elegido; si no hay, la foto de un servicio activo, de la galería o la marca de agua. */
export const getShareBackgroundImage = (
  explicitBackgroundImageUrl: string | undefined,
  services: Service[],
  galleryImages: GalleryImage[] | undefined,
) => (
  explicitBackgroundImageUrl?.trim()
  || services.find((service) => service.isActive && service.imageUrl?.trim())?.imageUrl?.trim()
  || galleryImages?.find((image) => image.src.trim())?.src.trim()
  || SHARE_POSTER_FALLBACK_IMAGE
);

const SLOT_CLASSES: Record<ShareSlotStatus, string> = {
  free: 'text-white',
  booked: 'text-white/95',
  past: 'text-white/45',
  closed: 'text-white/45',
};

type SharePosterProps = {
  weekStart: Date;
  days: ShareDayAvailability[];
  backgroundImage: string;
  /** Oscuridad del fondo, de 0 a 70. */
  overlayOpacity: number;
  /** Si se indica, se muestra "con {nombre}" debajo del título. */
  employeeName?: string;
  className?: string;
};

/** Placa 9:16 con los horarios de la semana, pensada para historias. */
export default function SharePoster({
  weekStart,
  days,
  backgroundImage,
  overlayOpacity,
  employeeName,
  className,
}: SharePosterProps) {
  const slotCount = Math.max(0, ...days.map((day) => day.slots.length));
  const compact = slotCount > 6;
  const opacity = overlayOpacity / 100;
  const gradientTop = Math.min(0.85, opacity + 0.12);
  const gradientMiddle = Math.max(0.08, opacity - 0.1);
  const gradientBottom = Math.min(0.78, opacity + 0.08);

  return (
    <div
      className={cn(
        'relative aspect-[9/16] w-full overflow-hidden bg-[#111111] text-white shadow-[0_24px_60px_rgba(48,25,25,0.28)]',
        className,
      )}
    >
      <img
        src={backgroundImage}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 size-full object-cover"
        referrerPolicy="no-referrer"
      />
      <div className="absolute inset-0" style={{ backgroundColor: `rgba(0,0,0,${opacity})` }} />
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, rgba(0,0,0,${gradientTop}), rgba(0,0,0,${gradientMiddle}) 42%, rgba(0,0,0,${gradientBottom}))`,
        }}
      />

      <div
        className="relative z-10 flex h-full flex-col px-7 py-8 text-center"
        style={{ textShadow: '0 2px 12px rgba(0,0,0,0.78)' }}
      >
        <div className="mb-5">
          <p className="text-[14px] font-medium tracking-wide text-white/90">{formatWeekRange(weekStart)}</p>
          <p className="font-serif text-[36px] leading-none text-white">Turnos</p>
          <p className="font-serif text-[25px] italic leading-none text-white">de la semana</p>
          {employeeName && (
            <p className="mt-2 text-[15px] font-medium tracking-wide text-white/90">con {employeeName}</p>
          )}
        </div>

        <div className={cn('flex flex-1 flex-col justify-center', compact ? 'gap-3' : 'gap-4')}>
          {days.map((day) => (
            <p
              key={day.dateKey}
              className={cn('font-serif leading-[1.16] text-white', compact ? 'text-[18px]' : 'text-[21px]')}
            >
              <span>{capitalize(format(day.date, 'EEEE', { locale: es }))}</span>{' '}
              {day.closed ? (
                <span className="italic text-white/60">cerrado</span>
              ) : day.slots.length > 0 ? (
                day.slots.map((slot, index) => (
                  <span key={slot.time}>
                    {index > 0 && <span className="mx-1 text-white/80">/</span>}
                    <span className="relative inline-flex items-center">
                      {slot.status === 'booked' && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -left-[3px] -right-[3px] top-1/2 h-[2px] -translate-y-1/2 -rotate-[9deg] rounded-full bg-[#ffd6df] shadow-[0_0_8px_rgba(255,214,223,0.55)]"
                        />
                      )}
                      <span className={SLOT_CLASSES[slot.status]}>{formatShareTimeLabel(slot.time)}</span>
                    </span>
                  </span>
                ))
              ) : (
                <span className="text-white/45">--</span>
              )}
            </p>
          ))}
        </div>

        <p className="mt-5 font-serif text-[22px] text-white">Minimilagros</p>
      </div>
    </div>
  );
}
