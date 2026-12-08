/** Límite de Storage (storage.rules) para el archivo ya comprimido. */
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
/** Fotos de celular grandes se aceptan porque se achican antes de subir. */
export const MAX_SOURCE_IMAGE_SIZE = 25 * 1024 * 1024;

/** Lado mayor máximo (en px) según dónde se usa la imagen. */
export const IMAGE_MAX_DIMENSION = {
  gallery: 1600,
  background: 1600,
  service: 800,
} as const;
export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

export const isValidHttpUrl = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim()) return false;

  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const getFileExtension = (file: File) => {
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && ['jpg', 'jpeg', 'png', 'webp'].includes(fromName)) return fromName;
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  return 'jpg';
};

export const makeSafePathSegment = (value: string, fallback = 'imagen') => (
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || fallback
);

export const getFileBaseName = (file: File) => file.name.replace(/\.[^.]+$/, '').trim();

/** Texto alternativo a partir del nombre del archivo, salvo nombres automáticos de cámara (IMG_1234, etc.). */
export const getDefaultImageAlt = (file: File, fallback = 'Trabajo') => {
  const baseName = getFileBaseName(file).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const looksGenerated = !baseName
    || /^(img|dsc|pxl|photo|foto|image|imagen|whatsapp|screenshot|captura|signal)\b/i.test(baseName)
    || /\d{4,}/.test(baseName);

  return looksGenerated ? fallback : baseName.slice(0, 60);
};

/** Devuelve un mensaje de error si el archivo no se puede subir, o '' si está bien. */
export const getImageFileError = (file: File) => {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return 'Subí una imagen JPG, PNG o WEBP.';
  if (file.size > MAX_SOURCE_IMAGE_SIZE) return 'La imagen no puede superar 25 MB.';
  return '';
};

export type PreparedImage = {
  blob: Blob;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'jpg' | 'png' | 'webp';
};

/** Medidas finales manteniendo la proporción, sin agrandar nunca. */
export const getScaledSize = (width: number, height: number, maxDimension: number) => {
  const scale = Math.min(1, maxDimension / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: scale < 1,
  };
};

const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => (
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
);

const loadImageSource = async (file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> => {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Algunos navegadores no aceptan opciones: se prueba con <img>.
    }
  }

  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
};

const getOriginalImage = (file: File): PreparedImage => {
  const extension = getFileExtension(file);
  return {
    blob: file,
    contentType: file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg',
    extension: extension === 'png' ? 'png' : extension === 'webp' ? 'webp' : 'jpg',
  };
};

/**
 * Achica la foto (lado mayor ≤ maxDimension) y la convierte a WebP, o a JPEG si el
 * navegador no sabe generar WebP (Safari). Si no se puede procesar, devuelve el original.
 */
export const prepareImageForUpload = async (file: File, maxDimension: number): Promise<PreparedImage> => {
  const original = getOriginalImage(file);

  try {
    const { source, width, height, release } = await loadImageSource(file);
    const target = getScaledSize(width, height, maxDimension);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext('2d');
    if (!context) {
      release();
      return original;
    }

    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, target.width, target.height);

    let prepared: PreparedImage | null = null;
    const webp = await canvasToBlob(canvas, 'image/webp', 0.82);
    if (webp && webp.type === 'image/webp') {
      prepared = { blob: webp, contentType: 'image/webp', extension: 'webp' };
    } else {
      // JPEG no tiene transparencia: fondo blanco en lugar de negro.
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, target.width, target.height);
      const jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      if (jpeg) prepared = { blob: jpeg, contentType: 'image/jpeg', extension: 'jpg' };
    }
    release();

    if (!prepared) return original;
    // Si no hubo que achicarla y comprimida pesa más, conviene el original.
    if (!target.scaled && prepared.blob.size >= file.size && file.size <= MAX_IMAGE_SIZE) return original;
    return prepared;
  } catch (error) {
    console.warn('No se pudo optimizar la imagen; se sube la original.', error);
    return original;
  }
};

export class ImageTooLargeError extends Error {
  constructor() {
    super('image-too-large');
    this.name = 'ImageTooLargeError';
  }
}

export const getImageUploadErrorMessage = (error: unknown) => {
  if (error instanceof ImageTooLargeError) {
    return 'La imagen sigue pesando más de 5 MB después de achicarla. Probá con otra.';
  }

  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'storage/unauthorized' || code === 'permission-denied') {
    return 'No tenés permisos para subir imágenes. Revisá que estén publicadas las reglas de Storage.';
  }

  return 'No se pudo subir la imagen. Revisá la conexión e intentá de nuevo.';
};
