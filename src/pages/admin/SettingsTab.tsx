import { useMemo, useState, type FormEvent } from 'react';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { ArrowDown, ArrowUp, ImageIcon, Link2, MessageCircle, Trash2, Upload } from 'lucide-react';
import {
  Button,
  buttonClasses,
  Card,
  CardHeader,
  EmptyState,
  FileButton,
  Field,
  IconButton,
  Input,
  Skeleton,
  useToast,
} from '../../components/ui';
import { storage } from '../../firebase';
import type { SettingsAutosave } from '../../hooks/useSettingsAutosave';
import {
  getDefaultImageAlt,
  getFileBaseName,
  getFileExtension,
  getImageFileError,
  getImageUploadErrorMessage,
  IMAGE_ACCEPT,
  isValidHttpUrl,
  makeSafePathSegment,
} from '../../lib/images';
import {
  DEFAULT_WHATSAPP_PHONE,
  getAvailabilityWindowValidationMessage,
  getContactWhatsAppPhone,
  MAX_DEPOSIT_ALIAS_LENGTH,
  MAX_GALLERY_IMAGES,
} from '../../lib/studioSettings';
import { buildWhatsAppWebUrl, isValidWhatsAppPhone } from '../../lib/whatsapp';
import type { GalleryImage } from '../../types';
import { AdminSectionHeader, AutosaveNotice } from './shared';

const MAX_GALLERY_ALT_LENGTH = 80;

export function SettingsSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      {[0, 1].map((index) => (
        <Card key={index} className="space-y-4">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-2/3" />
        </Card>
      ))}
    </div>
  );
}

export default function SettingsTab({ autosave }: { autosave: SettingsAutosave }) {
  const { draft, updateDraft, loaded } = autosave;
  const toast = useToast();
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [galleryError, setGalleryError] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [galleryLink, setGalleryLink] = useState('');

  const galleryImages = useMemo(() => draft.galleryImages ?? [], [draft.galleryImages]);
  const galleryIsFull = galleryImages.length >= MAX_GALLERY_IMAGES;

  // Claves estables aunque se reordenen las fotos (evita perder el foco al subir/bajar).
  const keyedGallery = useMemo(() => {
    const seen = new Map<string, number>();
    return galleryImages.map((image) => {
      const occurrence = seen.get(image.src) ?? 0;
      seen.set(image.src, occurrence + 1);
      return { image, key: `${image.src}#${occurrence}` };
    });
  }, [galleryImages]);

  const whatsappPhone = draft.whatsappPhone ?? DEFAULT_WHATSAPP_PHONE;
  const whatsappError = isValidWhatsAppPhone(whatsappPhone)
    ? ''
    : 'Revisá el número: solo números, con código de país y de área (entre 8 y 15 dígitos).';
  const windowError = getAvailabilityWindowValidationMessage(draft.availabilityStartTime, draft.availabilityEndTime);

  const updateGallery = (updater: (gallery: GalleryImage[]) => GalleryImage[]) => {
    updateDraft((previous) => ({ ...previous, galleryImages: updater([...(previous.galleryImages ?? [])]) }));
  };

  const updateGalleryAlt = (index: number, alt: string) => {
    updateGallery((gallery) => {
      if (gallery[index]) gallery[index] = { ...gallery[index], alt };
      return gallery;
    });
  };

  const moveGalleryImage = (index: number, direction: -1 | 1) => {
    updateGallery((gallery) => {
      const target = index + direction;
      if (target < 0 || target >= gallery.length) return gallery;
      [gallery[index], gallery[target]] = [gallery[target], gallery[index]];
      return gallery;
    });
  };

  const removeGalleryImage = (index: number) => {
    const removed = galleryImages[index];
    if (!removed) return;

    updateGallery((gallery) => {
      gallery.splice(index, 1);
      return gallery;
    });

    toast.info('Foto quitada.', {
      action: {
        label: 'Deshacer',
        onClick: () => updateGallery((gallery) => {
          if (gallery.length >= MAX_GALLERY_IMAGES) return gallery;
          gallery.splice(Math.min(index, gallery.length), 0, removed);
          return gallery;
        }),
      },
    });
  };

  const addGalleryImageFromLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const src = galleryLink.trim();

    if (!isValidHttpUrl(src)) {
      setGalleryError('Pegá un link que empiece con http:// o https://.');
      return;
    }

    if (galleryIsFull) {
      setGalleryError(`Podés cargar hasta ${MAX_GALLERY_IMAGES} fotos.`);
      return;
    }

    updateGallery((gallery) => [...gallery, { src, alt: 'Trabajo' }]);
    setGalleryLink('');
    setShowLinkInput(false);
    setGalleryError('');
  };

  const uploadGalleryImage = async (file: File) => {
    const fileError = getImageFileError(file);
    if (fileError) {
      setGalleryError(fileError);
      return;
    }

    if (galleryIsFull) {
      setGalleryError(`Podés cargar hasta ${MAX_GALLERY_IMAGES} fotos.`);
      return;
    }

    setGalleryUploading(true);
    setGalleryError('');

    try {
      const storagePath = `gallery/${Date.now()}-${makeSafePathSegment(getFileBaseName(file), 'trabajo')}.${getFileExtension(file)}`;
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file, { contentType: file.type });
      const downloadUrl = await getDownloadURL(storageRef);

      // Solo se agrega al borrador: el autoguardado lo publica junto con el resto.
      updateGallery((gallery) => [...gallery, { src: downloadUrl, alt: getDefaultImageAlt(file) }]);
    } catch (error) {
      console.error('Gallery upload error', error);
      setGalleryError(getImageUploadErrorMessage(error));
    } finally {
      setGalleryUploading(false);
    }
  };

  return (
    <div>
      <AdminSectionHeader title="Ajustes" description="Los cambios se guardan solos." />

      <AutosaveNotice autosave={autosave} className="mb-5" />

      {!loaded ? (
        autosave.status === 'error' ? null : <SettingsSkeleton />
      ) : (
        <div className="space-y-5">
          <Card as="section" aria-labelledby="ajustes-estudio">
            <CardHeader
              id="ajustes-estudio"
              title="Datos del estudio"
              description="Se usan en la reserva online y en el mensaje de WhatsApp."
            />
            <div className="space-y-4">
              <Field
                label="WhatsApp que recibe las reservas"
                hint="Con código de país y de área, sin el 0 ni el 15. Ejemplo para Buenos Aires: 5491112345678."
                error={whatsappError}
              >
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      placeholder="5491112345678"
                      value={draft.whatsappPhone ?? ''}
                      onChange={(event) => updateDraft((previous) => ({ ...previous, whatsappPhone: event.target.value }))}
                    />
                  </div>
                  <a
                    href={buildWhatsAppWebUrl(getContactWhatsAppPhone(draft))}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClasses({ variant: 'secondary', className: 'shrink-0' })}
                  >
                    <MessageCircle aria-hidden="true" />
                    Probar
                  </a>
                </div>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Seña sugerida ($)" hint="Con 0 no se pide seña en la reserva.">
                  <Input
                    type="number"
                    min={0}
                    step={100}
                    inputMode="numeric"
                    placeholder="0"
                    value={Number.isFinite(draft.depositAmount) && draft.depositAmount !== 0 ? draft.depositAmount : ''}
                    onWheel={(event) => event.currentTarget.blur()}
                    onChange={(event) => updateDraft((previous) => ({
                      ...previous,
                      depositAmount: event.target.value === '' ? 0 : Number(event.target.value),
                    }))}
                  />
                </Field>
                <Field label="Alias para la seña" hint="Se muestra en la reserva y en el mensaje.">
                  <Input
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={MAX_DEPOSIT_ALIAS_LENGTH}
                    placeholder="mi.alias"
                    value={draft.depositAlias ?? ''}
                    onChange={(event) => updateDraft((previous) => ({ ...previous, depositAlias: event.target.value }))}
                  />
                </Field>
              </div>
            </div>
          </Card>

          <Card as="section" aria-labelledby="ajustes-horario">
            <CardHeader
              id="ajustes-horario"
              title="Horario de atención"
              description="De lunes a sábado. Aplica a la reserva online y a la placa de Compartir."
            />
            <div className="grid grid-cols-2 gap-4">
              <Field label="Apertura">
                <Input
                  type="time"
                  step={900}
                  aria-invalid={windowError ? true : undefined}
                  value={draft.availabilityStartTime ?? ''}
                  onChange={(event) => updateDraft((previous) => ({ ...previous, availabilityStartTime: event.target.value }))}
                />
              </Field>
              <Field label="Cierre">
                <Input
                  type="time"
                  step={900}
                  aria-invalid={windowError ? true : undefined}
                  value={draft.availabilityEndTime ?? ''}
                  onChange={(event) => updateDraft((previous) => ({ ...previous, availabilityEndTime: event.target.value }))}
                />
              </Field>
            </div>
            {windowError && <p className="mt-2 text-xs font-medium text-error">{windowError}</p>}
          </Card>

          <Card as="section" aria-labelledby="ajustes-trabajos">
            <CardHeader
              id="ajustes-trabajos"
              title="Nuestros trabajos"
              description="Las fotos del inicio. Si no cargás ninguna, se muestran las fotos de los servicios."
              actions={(
                <span className="text-xs text-on-surface-variant">
                  {galleryImages.length}/{MAX_GALLERY_IMAGES}
                </span>
              )}
            />

            <div className="flex flex-wrap gap-2">
              <FileButton
                accept={IMAGE_ACCEPT}
                onFile={(file) => void uploadGalleryImage(file)}
                loading={galleryUploading}
                disabled={galleryIsFull}
                icon={<Upload />}
              >
                {galleryUploading ? 'Subiendo…' : 'Subir foto'}
              </FileButton>
              {!showLinkInput && (
                <Button
                  variant="ghost"
                  icon={<Link2 />}
                  disabled={galleryIsFull}
                  onClick={() => { setShowLinkInput(true); setGalleryError(''); }}
                >
                  Agregar por link
                </Button>
              )}
            </div>

            {showLinkInput && (
              <form onSubmit={addGalleryImageFromLink} className="mt-3 flex items-end gap-2">
                <Field label="Link de la foto" className="min-w-0 flex-1">
                  <Input
                    autoFocus
                    type="url"
                    inputMode="url"
                    placeholder="https://..."
                    value={galleryLink}
                    onChange={(event) => { setGalleryLink(event.target.value); setGalleryError(''); }}
                  />
                </Field>
                <Button type="submit" disabled={!galleryLink.trim()}>Agregar</Button>
                <Button variant="ghost" onClick={() => { setShowLinkInput(false); setGalleryLink(''); setGalleryError(''); }}>
                  Cancelar
                </Button>
              </form>
            )}

            {galleryError && <p role="alert" className="mt-3 text-sm font-medium text-error">{galleryError}</p>}
            {galleryIsFull && (
              <p className="mt-3 text-xs text-on-surface-variant">Llegaste al máximo. Quitá una foto para sumar otra.</p>
            )}

            {galleryImages.length === 0 ? (
              <EmptyState
                icon={<ImageIcon />}
                title="Todavía no cargaste fotos"
                description="Subí fotos de tus trabajos para mostrarlas en el inicio."
                className="mt-4"
              />
            ) : (
              <ul className="mt-4 divide-y divide-outline-variant border-y border-outline-variant">
                {keyedGallery.map(({ image, key }, index) => (
                  <li key={key} className="flex items-center gap-3 py-3">
                    <img
                      src={image.src}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="size-16 shrink-0 rounded-control border border-outline-variant object-cover"
                    />
                    <Field label={`Descripción de la foto ${index + 1}`} hideLabel className="min-w-0 flex-1">
                      <Input
                        maxLength={MAX_GALLERY_ALT_LENGTH}
                        placeholder="Ej.: Kapping rosa"
                        value={image.alt}
                        onChange={(event) => updateGalleryAlt(index, event.target.value)}
                      />
                    </Field>
                    <div className="flex shrink-0 flex-col sm:flex-row">
                      <IconButton
                        label={`Subir la foto ${index + 1}`}
                        icon={<ArrowUp />}
                        size="sm"
                        disabled={index === 0}
                        onClick={() => moveGalleryImage(index, -1)}
                      />
                      <IconButton
                        label={`Bajar la foto ${index + 1}`}
                        icon={<ArrowDown />}
                        size="sm"
                        disabled={index === galleryImages.length - 1}
                        onClick={() => moveGalleryImage(index, 1)}
                      />
                    </div>
                    <IconButton
                      label={`Quitar la foto ${index + 1}`}
                      icon={<Trash2 />}
                      variant="danger"
                      onClick={() => removeGalleryImage(index)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
