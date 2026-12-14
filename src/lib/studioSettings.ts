import type {
  GalleryImage,
  ShareBackgroundImageSourceType,
  StudioSettings,
} from '../types';
import {
  BUSINESS_END_TIME,
  BUSINESS_START_TIME,
  SHARE_SLOT_DURATION_MINUTES,
  SHARE_SLOT_TIMES,
  getInvalidShareSlotTimes,
  getTimeValueMinutes,
  isValidTimeValue,
  normalizeShareSlotTimes,
  type AvailabilityWindow,
} from './availability';
import { getClosedDatesForEmployee, getClosedRangesForEmployee, normalizeClosedDays } from './closedDays';
import { isValidHttpUrl } from './images';
import { isValidWhatsAppPhone, normalizeWhatsAppPhone } from './whatsapp';

export const DEFAULT_WHATSAPP_PHONE = '5491139244063';
export const DEFAULT_DEPOSIT_ALIAS = 'studio.mili00';
export const DEFAULT_SHARE_BACKGROUND_OVERLAY_OPACITY = 30;
export const MAX_SHARE_BACKGROUND_OVERLAY_OPACITY = 70;
export const MAX_GALLERY_IMAGES = 20;
export const MAX_DEPOSIT_ALIAS_LENGTH = 60;

// Versiones anteriores guardaban los ajustes de Compartir dentro de galleryImages
// (un "marcador") porque las reglas publicadas no aceptaban esos campos.
// Se sigue leyendo para migrar los datos existentes, pero ya no se escribe.
const LEGACY_SHARE_SETTINGS_MARKER_ALT = '__mini_milagros_share_settings_v1__';
const LEGACY_SHARE_SETTINGS_MARKER_SRC_PREFIX = 'data:application/json,';

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  depositAmount: 0,
  updatedAt: '',
  galleryImages: [],
  shareSlotTimes: [...SHARE_SLOT_TIMES],
  availabilityStartTime: BUSINESS_START_TIME,
  availabilityEndTime: BUSINESS_END_TIME,
  closedDays: [],
  shareBackgroundImageUrl: '',
  shareBackgroundImageSourceType: undefined,
  shareBackgroundImageStoragePath: '',
  shareBackgroundOverlayOpacity: DEFAULT_SHARE_BACKGROUND_OVERLAY_OPACITY,
  whatsappPhone: DEFAULT_WHATSAPP_PHONE,
  depositAlias: DEFAULT_DEPOSIT_ALIAS,
};

type LegacyShareSettings = {
  hasMarker: boolean;
  settings: Partial<StudioSettings>;
};

const isLegacyMarker = (image: Partial<GalleryImage> | null | undefined) => (
  image?.alt === LEGACY_SHARE_SETTINGS_MARKER_ALT
);

const sanitizeGalleryImages = (galleryImages: unknown): GalleryImage[] => (
  (Array.isArray(galleryImages) ? galleryImages as Array<Partial<GalleryImage> | null> : [])
    .filter((image) => !isLegacyMarker(image))
    .map((image) => ({
      src: typeof image?.src === 'string' ? image.src.trim() : '',
      alt: (typeof image?.alt === 'string' ? image.alt.trim() : '') || 'Trabajo',
    }))
    .filter((image) => image.src.length > 0)
    .slice(0, MAX_GALLERY_IMAGES)
);

const isShareBackgroundSourceType = (
  value: unknown,
): value is ShareBackgroundImageSourceType => (
  value === 'library' || value === 'url' || value === 'upload'
);

const getLegacyShareSettings = (galleryImages: unknown): LegacyShareSettings => {
  const marker = (Array.isArray(galleryImages) ? galleryImages as Array<Partial<GalleryImage> | null> : [])
    .find((image) => isLegacyMarker(image));
  const src = typeof marker?.src === 'string' ? marker.src.trim() : '';

  if (!src.startsWith(LEGACY_SHARE_SETTINGS_MARKER_SRC_PREFIX)) {
    return { hasMarker: false, settings: {} };
  }

  try {
    return {
      hasMarker: true,
      settings: JSON.parse(
        decodeURIComponent(src.slice(LEGACY_SHARE_SETTINGS_MARKER_SRC_PREFIX.length)),
      ) as Partial<StudioSettings>,
    };
  } catch {
    return { hasMarker: false, settings: {} };
  }
};

export const formatShareTimeLabel = (time: string) => {
  const [hours, minutes] = time.split(':');
  return minutes === '00' ? `${hours}hs` : `${hours}:${minutes}hs`;
};

export const getAvailabilityWindowValidationMessage = (
  startTime: unknown,
  endTime: unknown,
) => {
  if (!isValidTimeValue(startTime) || !isValidTimeValue(endTime)) {
    return 'Elegí horarios válidos de inicio y de cierre.';
  }

  if (getTimeValueMinutes(startTime) >= getTimeValueMinutes(endTime)) {
    return 'El horario de inicio tiene que ser anterior al de cierre.';
  }

  return '';
};

export const normalizeShareBackgroundOverlayOpacity = (value: unknown) => {
  const parsed = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(parsed)) {
    return DEFAULT_SHARE_BACKGROUND_OVERLAY_OPACITY;
  }

  const rounded = Math.round(parsed / 5) * 5;
  return Math.min(MAX_SHARE_BACKGROUND_OVERLAY_OPACITY, Math.max(0, rounded));
};

export const normalizeStudioSettings = (
  source?: Partial<StudioSettings> | null,
): StudioSettings => {
  const legacy = getLegacyShareSettings(source?.galleryImages);
  // Si existe el marcador viejo, es la versión más reciente de los ajustes de Compartir.
  const shareSource: Partial<StudioSettings> = legacy.hasMarker ? legacy.settings : (source ?? {});

  const depositAmountValue = Number(source?.depositAmount);
  const depositAmount = Number.isFinite(depositAmountValue) && depositAmountValue >= 0
    ? depositAmountValue
    : DEFAULT_STUDIO_SETTINGS.depositAmount;

  const availabilityStartTime = isValidTimeValue(shareSource.availabilityStartTime)
    ? shareSource.availabilityStartTime
    : BUSINESS_START_TIME;
  const availabilityEndTime = isValidTimeValue(shareSource.availabilityEndTime)
    ? shareSource.availabilityEndTime
    : BUSINESS_END_TIME;
  const availabilityWindowIsValid = !getAvailabilityWindowValidationMessage(
    availabilityStartTime,
    availabilityEndTime,
  );

  const shareBackgroundImageUrl = typeof shareSource.shareBackgroundImageUrl === 'string'
    ? shareSource.shareBackgroundImageUrl.trim()
    : '';
  const shareBackgroundImageSourceType = shareBackgroundImageUrl
    && isShareBackgroundSourceType(shareSource.shareBackgroundImageSourceType)
    ? shareSource.shareBackgroundImageSourceType
    : undefined;
  const shareBackgroundImageStoragePath = shareBackgroundImageUrl
    && typeof shareSource.shareBackgroundImageStoragePath === 'string'
    ? shareSource.shareBackgroundImageStoragePath.trim()
    : '';

  return {
    depositAmount,
    galleryImages: sanitizeGalleryImages(source?.galleryImages),
    shareSlotTimes: normalizeShareSlotTimes(source?.shareSlotTimes),
    availabilityStartTime: availabilityWindowIsValid ? availabilityStartTime : BUSINESS_START_TIME,
    availabilityEndTime: availabilityWindowIsValid ? availabilityEndTime : BUSINESS_END_TIME,
    closedDays: normalizeClosedDays(source?.closedDays),
    shareBackgroundImageUrl,
    shareBackgroundImageSourceType,
    shareBackgroundImageStoragePath,
    shareBackgroundOverlayOpacity: normalizeShareBackgroundOverlayOpacity(
      shareSource.shareBackgroundOverlayOpacity,
    ),
    whatsappPhone: typeof source?.whatsappPhone === 'string'
      ? normalizeWhatsAppPhone(source.whatsappPhone)
      : DEFAULT_WHATSAPP_PHONE,
    depositAlias: typeof source?.depositAlias === 'string'
      ? source.depositAlias.trim()
      : DEFAULT_DEPOSIT_ALIAS,
    updatedAt: typeof source?.updatedAt === 'string' ? source.updatedAt : '',
  };
};

export const getAvailabilityWindow = (
  source?: Partial<StudioSettings> | null,
): AvailabilityWindow => {
  const normalized = normalizeStudioSettings(source);

  return {
    startTime: normalized.availabilityStartTime || BUSINESS_START_TIME,
    endTime: normalized.availabilityEndTime || BUSINESS_END_TIME,
  };
};

/** Horario de atención más los días y horarios cerrados que le tocan a esa empleada. */
export const getEmployeeAvailabilityWindow = (
  source: Partial<StudioSettings> | null | undefined,
  employeeId: string,
): AvailabilityWindow => {
  const closedDays = normalizeClosedDays(source?.closedDays);

  return {
    ...getAvailabilityWindow(source),
    closedDates: getClosedDatesForEmployee(closedDays, employeeId),
    closedRanges: getClosedRangesForEmployee(closedDays, employeeId),
  };
};

/** WhatsApp del estudio listo para usar (con respaldo si el guardado no es válido). */
export const getContactWhatsAppPhone = (source?: Partial<StudioSettings> | null) => {
  const phone = normalizeWhatsAppPhone(source?.whatsappPhone ?? DEFAULT_WHATSAPP_PHONE);
  return isValidWhatsAppPhone(phone) ? phone : DEFAULT_WHATSAPP_PHONE;
};

/**
 * Documento completo de settings/global, con campos reales y sin el marcador viejo.
 * Se guarda con setDoc sin merge, así los campos que se vacían desaparecen.
 */
export const buildSettingsDocument = (source: Partial<StudioSettings>): StudioSettings => {
  const normalized = normalizeStudioSettings(source);
  const document: StudioSettings = {
    depositAmount: normalized.depositAmount,
    galleryImages: normalized.galleryImages,
    shareSlotTimes: normalized.shareSlotTimes,
    availabilityStartTime: normalized.availabilityStartTime,
    availabilityEndTime: normalized.availabilityEndTime,
    shareBackgroundOverlayOpacity: normalized.shareBackgroundOverlayOpacity,
    whatsappPhone: normalized.whatsappPhone,
    depositAlias: normalized.depositAlias,
    updatedAt: new Date().toISOString(),
  };

  if (normalized.shareBackgroundImageUrl) {
    document.shareBackgroundImageUrl = normalized.shareBackgroundImageUrl;

    if (normalized.shareBackgroundImageSourceType) {
      document.shareBackgroundImageSourceType = normalized.shareBackgroundImageSourceType;
    }

    if (normalized.shareBackgroundImageStoragePath) {
      document.shareBackgroundImageStoragePath = normalized.shareBackgroundImageStoragePath;
    }
  }

  // Solo se guarda si hay algún día cerrado: así, sin cierres, el documento sigue
  // pasando las reglas publicadas antes de que existiera este campo.
  if (normalized.closedDays && normalized.closedDays.length > 0) {
    document.closedDays = normalized.closedDays;
  }

  return document;
};

/** Huella del contenido guardable (ignora updatedAt) para detectar cambios. */
export const getSettingsKey = (source: Partial<StudioSettings>) => {
  const { updatedAt: _updatedAt, ...content } = buildSettingsDocument(source);
  return JSON.stringify(content);
};

export type SettingsIssues = {
  /** Impiden guardar. */
  errors: string[];
  /** Se muestran, pero se guarda igual. */
  warnings: string[];
};

export const getSettingsIssues = (source: Partial<StudioSettings>): SettingsIssues => {
  const errors: string[] = [];
  const warnings: string[] = [];

  const startTime = source.availabilityStartTime ?? BUSINESS_START_TIME;
  const endTime = source.availabilityEndTime ?? BUSINESS_END_TIME;
  const windowError = getAvailabilityWindowValidationMessage(startTime, endTime);
  if (windowError) errors.push(windowError);

  const depositAmount = Number(source.depositAmount);
  if (!Number.isFinite(depositAmount) || depositAmount < 0) {
    errors.push('La seña tiene que ser un número igual o mayor a 0.');
  }

  if (!isValidWhatsAppPhone(source.whatsappPhone ?? DEFAULT_WHATSAPP_PHONE)) {
    errors.push('Ingresá el WhatsApp con código de país y de área, solo números (ej.: 5491112345678).');
  }

  if ((source.depositAlias ?? '').trim().length > MAX_DEPOSIT_ALIAS_LENGTH) {
    errors.push(`El alias puede tener hasta ${MAX_DEPOSIT_ALIAS_LENGTH} caracteres.`);
  }

  const backgroundUrl = (source.shareBackgroundImageUrl ?? '').trim();
  if (backgroundUrl && !isValidHttpUrl(backgroundUrl)) {
    errors.push('El link del fondo tiene que empezar con http:// o https://.');
  }

  const galleryImages = (source.galleryImages ?? []).filter((image) => !isLegacyMarker(image));
  if (galleryImages.some((image) => image.src.trim() && !isValidHttpUrl(image.src.trim()))) {
    errors.push('Revisá los links de "Nuestros trabajos": tienen que empezar con http:// o https://.');
  }

  if (galleryImages.length > MAX_GALLERY_IMAGES) {
    errors.push(`Podés cargar hasta ${MAX_GALLERY_IMAGES} imágenes en "Nuestros trabajos".`);
  }

  if (!windowError) {
    const invalidSlotTimes = getInvalidShareSlotTimes(
      source.shareSlotTimes,
      SHARE_SLOT_DURATION_MINUTES,
      { startTime, endTime },
    );

    if (invalidSlotTimes.length > 0) {
      warnings.push(
        `Estos horarios de la placa quedan fuera del horario de atención y se muestran como no disponibles: ${invalidSlotTimes.map(formatShareTimeLabel).join(', ')}.`,
      );
    }
  }

  return { errors, warnings };
};
