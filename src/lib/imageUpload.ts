import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebaseAdmin';
import { ImageTooLargeError, makeSafePathSegment, MAX_IMAGE_SIZE, prepareImageForUpload } from './images';

type UploadImageOptions = {
  /** Carpeta de Storage, por ejemplo `gallery` o `service-images/abc123`. */
  folder: string;
  /** Texto para el nombre del archivo (se limpia solo). */
  name: string;
  fallbackName: string;
  maxDimension: number;
};

/** Optimiza la foto y la sube a Storage. Devuelve el link público y la ruta del archivo. */
export const uploadImage = async (file: File, { folder, name, fallbackName, maxDimension }: UploadImageOptions) => {
  const prepared = await prepareImageForUpload(file, maxDimension);
  if (prepared.blob.size > MAX_IMAGE_SIZE) throw new ImageTooLargeError();

  const storagePath = `${folder}/${Date.now()}-${makeSafePathSegment(name, fallbackName)}.${prepared.extension}`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, prepared.blob, {
    contentType: prepared.contentType,
    // Cada archivo tiene un nombre único: se puede guardar en caché sin vencimiento.
    cacheControl: 'public, max-age=31536000, immutable',
  });

  return { url: await getDownloadURL(storageRef), storagePath };
};

/** Borra un archivo que ya no se usa. Si falla, no importa: solo ocupa lugar. */
export const deleteStoredImage = async (storagePath: string | undefined | null) => {
  if (!storagePath) return;

  try {
    await deleteObject(ref(storage, storagePath));
  } catch (error) {
    console.warn('No se pudo borrar la imagen anterior de Storage', storagePath, error);
  }
};
