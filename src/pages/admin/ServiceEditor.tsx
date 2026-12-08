import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { collection, deleteDoc, deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import { ImageIcon, Link2, Trash2, Upload } from 'lucide-react';
import {
  Button,
  FileButton,
  Field,
  Input,
  Notice,
  Select,
  Sheet,
  Switch,
  useConfirm,
  useToast,
} from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { DEFAULT_EMPLOYEE, getEmployeeIdWithFallback } from '../../lib/employees';
import { parseLocalizedNumber, roundCurrency } from '../../lib/format';
import { deleteStoredImage, uploadImage } from '../../lib/imageUpload';
import { getNextSortOrder } from '../../lib/services';
import {
  getImageFileError,
  getImageUploadErrorMessage,
  IMAGE_ACCEPT,
  IMAGE_MAX_DIMENSION,
  isValidHttpUrl,
} from '../../lib/images';
import type { Service, StudioSettings } from '../../types';
import { MAX_SERVICE_NAME_LENGTH } from './constants';

type ImageDraft =
  | { kind: 'none' }
  | { kind: 'current' }
  | { kind: 'url'; url: string }
  | { kind: 'file'; file: File; previewUrl: string };

type ServiceEditorProps = {
  open: boolean;
  onClose: () => void;
  /** null para crear un servicio nuevo. */
  service: Service | null;
  data: AdminData;
  /** Para no borrar de Storage una foto que también se usa en Ajustes o Compartir. */
  settings: StudioSettings;
};

export default function ServiceEditor({ open, onClose, service, data, settings }: ServiceEditorProps) {
  const formId = useId();
  const confirm = useConfirm();
  const toast = useToast();
  const { employees } = data;
  const [name, setName] = useState(service?.name ?? '');
  const [employeeId, setEmployeeId] = useState(getEmployeeIdWithFallback(service));
  const [durationMinutes, setDurationMinutes] = useState(service ? String(service.durationMinutes) : '');
  const [price, setPrice] = useState(service ? String(service.price) : '');
  const [isActive, setIsActive] = useState(service?.isActive ?? true);
  const [image, setImage] = useState<ImageDraft>(() => (
    service?.imageUrl?.trim() ? { kind: 'current' } : { kind: 'none' }
  ));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const currentImageUrl = service?.imageUrl?.trim() ?? '';

  /** Borra la foto subida del servicio si ya no la usa nada más. */
  const cleanUpServiceImage = (target: Service) => {
    const url = target.imageUrl?.trim();
    if (target.imageSourceType !== 'upload' || !target.imageStoragePath || !url) return;

    const inUse = settings.shareBackgroundImageUrl?.trim() === url
      || (settings.galleryImages ?? []).some((galleryImage) => galleryImage.src.trim() === url)
      || data.services.some((entry) => entry.id !== target.id && entry.imageUrl?.trim() === url);
    if (!inUse) void deleteStoredImage(target.imageStoragePath);
  };
  const previewUrl = image.kind === 'current'
    ? currentImageUrl
    : image.kind === 'file'
      ? image.previewUrl
      : image.kind === 'url' && isValidHttpUrl(image.url.trim())
        ? image.url.trim()
        : '';
  const employeeMissing = !employees.some((employee) => employee.id === employeeId);

  // Libera la vista previa de la foto elegida.
  const filePreviewUrl = image.kind === 'file' ? image.previewUrl : null;
  useEffect(() => () => {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
  }, [filePreviewUrl]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [error]);

  const chooseFile = (file: File) => {
    const fileError = getImageFileError(file);
    if (fileError) {
      setError(fileError);
      return;
    }

    setImage({ kind: 'file', file, previewUrl: URL.createObjectURL(file) });
    setError('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || deleting) return;

    const trimmedName = name.trim();
    const durationValue = parseLocalizedNumber(durationMinutes);
    const priceValue = parseLocalizedNumber(price);
    const duration = durationValue === null ? null : Math.round(durationValue);

    if (!trimmedName) {
      setError('Completá el nombre del servicio.');
      return;
    }

    if (trimmedName.length > MAX_SERVICE_NAME_LENGTH) {
      setError(`El nombre puede tener hasta ${MAX_SERVICE_NAME_LENGTH} caracteres.`);
      return;
    }

    if (duration === null || duration <= 0) {
      setError('La duración tiene que ser un número de minutos mayor a 0.');
      return;
    }

    if (priceValue === null || priceValue < 0) {
      setError('El precio tiene que ser un número válido.');
      return;
    }

    if (image.kind === 'url' && !isValidHttpUrl(image.url.trim())) {
      setError('Pegá un link válido para la foto, que empiece con http:// o https://.');
      return;
    }

    const selectedEmployee = employees.find((employee) => employee.id === employeeId) ?? DEFAULT_EMPLOYEE;
    const serviceData = {
      name: trimmedName,
      durationMinutes: duration,
      price: roundCurrency(priceValue),
      isActive,
      employeeId: selectedEmployee.id,
      employeeName: selectedEmployee.name,
    };

    // Si es nuevo, el ID se genera antes para poder guardar la foto en su carpeta.
    const serviceRef = service ? doc(db, 'services', service.id) : doc(collection(db, 'services'));
    const now = new Date().toISOString();
    let stage: 'upload' | 'save' = 'save';

    try {
      setSaving(true);
      setError('');

      let uploaded: { imageUrl: string; imageStoragePath: string } | null = null;
      if (image.kind === 'file') {
        stage = 'upload';
        const { url, storagePath } = await uploadImage(image.file, {
          folder: `service-images/${serviceRef.id}`,
          name: trimmedName,
          fallbackName: 'servicio',
          maxDimension: IMAGE_MAX_DIMENSION.service,
        });
        uploaded = { imageUrl: url, imageStoragePath: storagePath };
        stage = 'save';
      }

      if (service) {
        const imageUpdates = uploaded
          ? { ...uploaded, imageSourceType: 'upload', imageUpdatedAt: now }
          : image.kind === 'url'
            ? { imageUrl: image.url.trim(), imageSourceType: 'url', imageStoragePath: deleteField(), imageUpdatedAt: now }
            : image.kind === 'none' && currentImageUrl
              ? {
                  imageUrl: deleteField(),
                  imageSourceType: deleteField(),
                  imageStoragePath: deleteField(),
                  imageUpdatedAt: deleteField(),
                }
              : {};

        await updateDoc(serviceRef, { ...serviceData, ...imageUpdates });
        if (Object.keys(imageUpdates).length > 0) cleanUpServiceImage(service);
      } else {
        const imageFields = uploaded
          ? { ...uploaded, imageSourceType: 'upload' as const, imageUpdatedAt: now }
          : image.kind === 'url'
            ? { imageUrl: image.url.trim(), imageSourceType: 'url' as const, imageUpdatedAt: now }
            : {};

        // Si ya se ordenaron los servicios, el nuevo va al final de la lista.
        const sortOrder = getNextSortOrder(data.services);

        await setDoc(serviceRef, {
          ...serviceData,
          ...imageFields,
          ...(sortOrder === null ? {} : { sortOrder }),
          createdAt: now,
        });
      }

      toast.success(service ? 'Servicio actualizado.' : 'Servicio creado.');
      onClose();
    } catch (saveError) {
      if (stage === 'upload') {
        console.error('Service image upload error', saveError);
        setError(getImageUploadErrorMessage(saveError));
      } else {
        logFirestoreError(saveError, OperationType.WRITE, 'services');
        setError(getFirestoreErrorMessage(saveError, 'No se pudo guardar el servicio. Revisá la conexión e intentá de nuevo.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!service || saving || deleting) return;

    const proceed = await confirm({
      title: `¿Eliminar "${service.name}"?`,
      description: service.isActive
        ? 'No se puede deshacer. Si solo querés que no se pueda reservar, desactivá "Disponible para reservar".'
        : 'No se puede deshacer.',
      confirmLabel: 'Eliminar',
      tone: 'danger',
    });
    if (!proceed) return;

    try {
      setDeleting(true);
      setError('');
      await deleteDoc(doc(db, 'services', service.id));
      cleanUpServiceImage(service);
      toast.success('Servicio eliminado.');
      onClose();
    } catch (deleteError) {
      logFirestoreError(deleteError, OperationType.DELETE, `services/${service.id}`);
      setError(getFirestoreErrorMessage(deleteError, 'No se pudo eliminar el servicio. Intentá de nuevo.'));
    } finally {
      setDeleting(false);
    }
  };

  const busy = saving || deleting;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={service ? 'Editar servicio' : 'Nuevo servicio'}
      footer={(
        <>
          {service && (
            <Button
              variant="danger"
              icon={<Trash2 />}
              loading={deleting}
              disabled={saving}
              onClick={() => void handleDelete()}
              className="sm:mr-auto"
            >
              Eliminar
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} loading={saving} disabled={deleting}>
            {service ? 'Guardar cambios' : 'Crear servicio'}
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-5" noValidate>
        <Field label="Nombre">
          <Input
            data-autofocus
            autoComplete="off"
            placeholder="Ej.: Esmaltado"
            maxLength={MAX_SERVICE_NAME_LENGTH}
            value={name}
            onChange={(event) => { setName(event.target.value); setError(''); }}
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Duración (min)">
            <Input
              inputMode="numeric"
              placeholder="Ej.: 35"
              value={durationMinutes}
              onChange={(event) => { setDurationMinutes(event.target.value); setError(''); }}
            />
          </Field>
          <Field label="Precio ($)">
            <Input
              inputMode="decimal"
              placeholder="Ej.: 5000"
              value={price}
              onChange={(event) => { setPrice(event.target.value); setError(''); }}
            />
          </Field>
        </div>

        <Field label="Atiende">
          <Select value={employeeId} onChange={(event) => { setEmployeeId(event.target.value); setError(''); }}>
            {employeeMissing && (
              <option value={employeeId}>{service?.employeeName || employeeId} (ya no está en Empleadas)</option>
            )}
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>{employee.name}</option>
            ))}
          </Select>
        </Field>

        <Switch
          checked={isActive}
          onChange={setIsActive}
          label="Disponible para reservar"
          description="Si lo apagás, el servicio no se muestra en la web."
          className="rounded-control border border-outline-variant px-4 py-3"
        />

        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm font-medium text-on-surface">Foto</legend>
          <div className="flex items-start gap-4">
            <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-control border border-outline-variant bg-surface-container-lowest">
              {previewUrl ? (
                <img src={previewUrl} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <ImageIcon aria-hidden="true" className="size-8 text-on-surface-variant/60" />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
              <p className="text-xs text-on-surface-variant">
                {image.kind === 'file'
                  ? `Nueva foto: ${image.file.name}`
                  : image.kind === 'current'
                    ? 'Foto actual.'
                    : image.kind === 'url'
                      ? 'Foto desde un link.'
                      : 'Sin foto. Se muestra un ícono en su lugar.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <FileButton accept={IMAGE_ACCEPT} onFile={chooseFile} disabled={busy} size="sm" icon={<Upload />}>
                  {previewUrl ? 'Cambiar foto' : 'Subir foto'}
                </FileButton>
                {image.kind !== 'url' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Link2 />}
                    disabled={busy}
                    onClick={() => setImage({ kind: 'url', url: service?.imageSourceType === 'url' ? currentImageUrl : '' })}
                  >
                    Usar un link
                  </Button>
                )}
                {image.kind !== 'none' && (
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => { setImage({ kind: 'none' }); setError(''); }}
                  >
                    Quitar
                  </Button>
                )}
              </div>
            </div>
          </div>

          {image.kind === 'url' && (
            <Field label="Link de la foto" hint="Pegá el link directo a la imagen.">
              <Input
                type="url"
                inputMode="url"
                placeholder="https://..."
                value={image.url}
                onChange={(event) => { setImage({ kind: 'url', url: event.target.value }); setError(''); }}
              />
            </Field>
          )}
        </fieldset>

        {error && (
          <div ref={errorRef}>
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </form>
    </Sheet>
  );
}
