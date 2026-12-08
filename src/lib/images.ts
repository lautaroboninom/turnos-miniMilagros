export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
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
  if (file.size > MAX_IMAGE_SIZE) return 'La imagen no puede superar 5 MB.';
  return '';
};

export const getImageUploadErrorMessage = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'storage/unauthorized' || code === 'permission-denied') {
    return 'No tenés permisos para subir imágenes. Revisá que estén publicadas las reglas de Storage.';
  }

  return 'No se pudo subir la imagen. Revisá la conexión e intentá de nuevo.';
};
