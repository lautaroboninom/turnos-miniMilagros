import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { addWeeks, isSameDay, startOfWeek, subWeeks } from 'date-fns';
import { ChevronDown, ChevronLeft, ChevronRight, Clock, Maximize2, Pencil, Upload, X } from 'lucide-react';
import SharePoster, { formatWeekRange, getShareBackgroundImage } from '../../components/SharePoster';
import SharePosterFullscreen from '../../components/SharePosterFullscreen';
import {
  Button,
  Card,
  FileButton,
  Field,
  IconButton,
  Input,
  Notice,
  Select,
} from '../../components/ui';
import type { AdminData } from '../../hooks/useAdminData';
import type { SettingsAutosave } from '../../hooks/useSettingsAutosave';
import {
  buildShareWeekAvailability,
  isValidTimeValue,
  MAX_SHARE_SLOT_TIMES,
  normalizeShareSlotTimes,
  SHARE_SLOT_DURATION_MINUTES,
  SHARE_SLOT_TIMES,
} from '../../lib/availability';
import { getDateKey } from '../../lib/dates';
import { getEmployeeIdWithFallback } from '../../lib/employees';
import { uploadImage } from '../../lib/imageUpload';
import {
  getFileBaseName,
  getImageFileError,
  getImageUploadErrorMessage,
  IMAGE_ACCEPT,
  IMAGE_MAX_DIMENSION,
} from '../../lib/images';
import {
  formatShareTimeLabel,
  getEmployeeAvailabilityWindow,
  MAX_SHARE_BACKGROUND_OVERLAY_OPACITY,
  normalizeShareBackgroundOverlayOpacity,
} from '../../lib/studioSettings';
import { cn } from '../../lib/utils';
import { DEFAULT_EMPLOYEE_ID, type ShareBackgroundImageSourceType } from '../../types';
import { SettingsSkeleton } from './SettingsTab';
import { AdminSectionHeader, AutosaveNotice } from './shared';

type BackgroundChoice = { src: string; label: string; caption: string };

const BACKGROUND_SOURCE_LABELS: Record<ShareBackgroundImageSourceType, string> = {
  library: 'Foto elegida',
  url: 'Link',
  upload: 'Foto subida',
};

const getCurrentWeekStart = () => startOfWeek(new Date(), { weekStartsOn: 1 });

/** Sección plegable de la pestaña Compartir. */
function CollapsibleSection({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-card border border-outline-variant bg-white shadow-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-card px-5 py-3">
        <span className="min-w-0 flex-1">
          <span className="block font-serif text-lg leading-snug text-primary">{title}</span>
          {summary && <span className="block truncate text-sm text-on-surface-variant">{summary}</span>}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-on-surface-variant transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="border-t border-outline-variant px-5 py-5">{children}</div>
    </details>
  );
}

type ShareTabProps = {
  data: AdminData;
  autosave: SettingsAutosave;
  onEditHours: () => void;
};

export default function ShareTab({ data, autosave, onEditHours }: ShareTabProps) {
  const { services, appointments, employees, ensureAppointmentsSince } = data;
  const { draft: settings, updateDraft, loaded } = autosave;
  const [weekStart, setWeekStart] = useState(getCurrentWeekStart);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(DEFAULT_EMPLOYEE_ID);
  const [newSlotTime, setNewSlotTime] = useState('');
  const [slotError, setSlotError] = useState('');
  const [uploadingBackground, setUploadingBackground] = useState(false);
  const [backgroundError, setBackgroundError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);

  const hasManyEmployees = employees.length > 1;
  const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId)
    ?? employees.find((employee) => employee.id === DEFAULT_EMPLOYEE_ID)
    ?? employees[0];
  const activeEmployeeId = selectedEmployee?.id ?? DEFAULT_EMPLOYEE_ID;
  const isCurrentWeek = isSameDay(weekStart, getCurrentWeekStart());
  const weekStartKey = getDateKey(weekStart);

  // Si se mira una semana vieja, el panel trae también esos turnos.
  useEffect(() => {
    ensureAppointmentsSince(weekStartKey);
  }, [ensureAppointmentsSince, weekStartKey]);

  // La placa muestra la agenda de una sola empleada.
  const employeeAppointments = useMemo(
    () => appointments.filter((appointment) => getEmployeeIdWithFallback(appointment) === activeEmployeeId),
    [activeEmployeeId, appointments],
  );

  const slotTimes = useMemo(() => normalizeShareSlotTimes(settings.shareSlotTimes), [settings.shareSlotTimes]);
  const { availabilityStartTime, availabilityEndTime, closedDays } = settings;
  // Horario de atención y días cerrados de la empleada cuya agenda muestra la placa.
  const availabilityWindow = useMemo(
    () => getEmployeeAvailabilityWindow({ availabilityStartTime, availabilityEndTime, closedDays }, activeEmployeeId),
    [availabilityStartTime, availabilityEndTime, closedDays, activeEmployeeId],
  );

  const weekAvailability = useMemo(
    () => buildShareWeekAvailability(
      weekStart,
      SHARE_SLOT_DURATION_MINUTES,
      employeeAppointments,
      slotTimes,
      availabilityWindow,
    ),
    [availabilityWindow, employeeAppointments, slotTimes, weekStart],
  );

  const overlayOpacity = normalizeShareBackgroundOverlayOpacity(settings.shareBackgroundOverlayOpacity);
  const explicitBackground = settings.shareBackgroundImageUrl?.trim() ?? '';
  const backgroundImage = getShareBackgroundImage(explicitBackground, services, settings.galleryImages);
  const posterProps = {
    weekStart,
    days: weekAvailability,
    backgroundImage,
    overlayOpacity,
    employeeName: hasManyEmployees ? selectedEmployee?.name : undefined,
  };
  const backgroundSourceLabel = explicitBackground && settings.shareBackgroundImageSourceType
    ? BACKGROUND_SOURCE_LABELS[settings.shareBackgroundImageSourceType]
    : 'Automático';

  const backgroundChoices = useMemo(() => {
    const choices = new Map<string, BackgroundChoice>();

    services.forEach((service) => {
      const src = service.imageUrl?.trim();
      if (!service.isActive || !src || choices.has(src)) return;
      choices.set(src, { src, label: service.name, caption: 'Servicio' });
    });

    (settings.galleryImages ?? []).forEach((image, index) => {
      const src = image.src.trim();
      if (!src || choices.has(src)) return;
      choices.set(src, { src, label: image.alt.trim() || `Trabajo ${index + 1}`, caption: 'Nuestros trabajos' });
    });

    return Array.from(choices.values());
  }, [settings.galleryImages, services]);

  const updateSlotTimes = (nextSlotTimes: string[]) => {
    setSlotError('');
    updateDraft((previous) => ({ ...previous, shareSlotTimes: normalizeShareSlotTimes(nextSlotTimes) }));
  };

  const addSlotTime = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!isValidTimeValue(newSlotTime)) {
      setSlotError('Elegí un horario válido.');
      return;
    }

    if (slotTimes.includes(newSlotTime)) {
      setSlotError('Ese horario ya está.');
      return;
    }

    if (slotTimes.length >= MAX_SHARE_SLOT_TIMES) {
      setSlotError(`Podés tener hasta ${MAX_SHARE_SLOT_TIMES} horarios.`);
      return;
    }

    updateSlotTimes([...slotTimes, newSlotTime]);
    setNewSlotTime('');
  };

  const removeSlotTime = (time: string) => {
    if (slotTimes.length <= 1) {
      setSlotError('Dejá al menos un horario.');
      return;
    }

    updateSlotTimes(slotTimes.filter((slotTime) => slotTime !== time));
  };

  const setBackground = (imageUrl: string, sourceType: ShareBackgroundImageSourceType, storagePath = '') => {
    setBackgroundError('');
    updateDraft((previous) => ({
      ...previous,
      shareBackgroundImageUrl: imageUrl,
      shareBackgroundImageSourceType: imageUrl.trim() ? sourceType : undefined,
      shareBackgroundImageStoragePath: storagePath,
    }));
  };

  const uploadBackground = async (file: File) => {
    const fileError = getImageFileError(file);
    if (fileError) {
      setBackgroundError(fileError);
      return;
    }

    setUploadingBackground(true);
    setBackgroundError('');

    try {
      const { url, storagePath } = await uploadImage(file, {
        folder: 'share-background',
        name: getFileBaseName(file),
        fallbackName: 'fondo-compartir',
        maxDimension: IMAGE_MAX_DIMENSION.background,
      });
      setBackground(url, 'upload', storagePath);
    } catch (error) {
      console.error('Share background upload error', error);
      setBackgroundError(getImageUploadErrorMessage(error));
    } finally {
      setUploadingBackground(false);
    }
  };

  return (
    <div>
      <AdminSectionHeader
        title="Compartir"
        description="Placa con los horarios libres de la semana para subir a tus historias."
      />

      <AutosaveNotice autosave={autosave} className="mb-5" />

      {!loaded ? (
        autosave.status === 'error' ? null : <SettingsSkeleton />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          <div className="mx-auto w-full max-w-[360px] space-y-4">
            {hasManyEmployees && (
              <Field label="Agenda de">
                <Select value={activeEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)}>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.name}</option>
                  ))}
                </Select>
              </Field>
            )}

            <div className="flex items-center gap-2">
              <IconButton
                label="Semana anterior"
                icon={<ChevronLeft />}
                variant="secondary"
                onClick={() => setWeekStart((current) => subWeeks(current, 1))}
              />
              <div className="min-w-0 flex-1 text-center" aria-live="polite">
                <p className="text-xs font-medium uppercase tracking-[0.15em] text-on-surface-variant">
                  {isCurrentWeek ? 'Esta semana' : 'Semana'}
                </p>
                <p className="truncate text-sm font-medium text-primary">{formatWeekRange(weekStart)}</p>
              </div>
              <IconButton
                label="Semana siguiente"
                icon={<ChevronRight />}
                variant="secondary"
                onClick={() => setWeekStart((current) => addWeeks(current, 1))}
              />
            </div>
            {!isCurrentWeek && (
              <div className="text-center">
                <Button variant="ghost" size="sm" onClick={() => setWeekStart(getCurrentWeekStart())}>
                  Volver a esta semana
                </Button>
              </div>
            )}

            <SharePoster {...posterProps} />

            <Button block icon={<Maximize2 />} onClick={() => setFullscreen(true)}>
              Pantalla completa
            </Button>
            <p className="text-center text-sm text-on-surface-variant">
              Abrila en pantalla completa y sacale una captura para tus historias.
            </p>
            {fullscreen && <SharePosterFullscreen {...posterProps} onClose={() => setFullscreen(false)} />}
          </div>

          <div className="space-y-4">
            {autosave.issues.warnings.map((warning) => (
              <Notice key={warning} tone="warning">{warning}</Notice>
            ))}

            <Card padding="sm" className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-container text-primary"
              >
                <Clock className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-on-surface">Horario de atención</p>
                <p className="text-sm text-on-surface-variant">
                  Lunes a sábado, de {availabilityWindow.startTime} a {availabilityWindow.endTime}
                </p>
              </div>
              <Button variant="ghost" size="sm" icon={<Pencil />} onClick={onEditHours}>Editar</Button>
            </Card>

            <CollapsibleSection
              title="Horarios de la placa"
              summary={slotTimes.map(formatShareTimeLabel).join(' · ')}
            >
              <p className="mb-3 text-sm text-on-surface-variant">
                Son los horarios que se muestran cada día. Los que quedan fuera del horario de atención aparecen como no disponibles.
              </p>

              <ul className="mb-4 flex flex-wrap gap-2">
                {slotTimes.map((time) => (
                  <li key={time}>
                    <button
                      type="button"
                      aria-label={`Quitar ${formatShareTimeLabel(time)}`}
                      title={`Quitar ${formatShareTimeLabel(time)}`}
                      onClick={() => removeSlotTime(time)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary-container pl-3 pr-2 text-sm font-medium text-on-primary-container transition-colors hover:bg-primary-container/70"
                    >
                      {formatShareTimeLabel(time)}
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>

              <form onSubmit={addSlotTime} className="flex items-end gap-2">
                <Field label="Agregar horario" className="min-w-0 flex-1">
                  <Input
                    type="time"
                    step={900}
                    value={newSlotTime}
                    onChange={(event) => { setNewSlotTime(event.target.value); setSlotError(''); }}
                  />
                </Field>
                <Button type="submit" variant="secondary">Agregar</Button>
              </form>
              {slotError && <p role="alert" className="mt-2 text-sm font-medium text-error">{slotError}</p>}

              <Button
                variant="ghost"
                size="sm"
                className="mt-3"
                onClick={() => { setNewSlotTime(''); updateSlotTimes([...SHARE_SLOT_TIMES]); }}
              >
                Restaurar horarios originales
              </Button>
            </CollapsibleSection>

            <CollapsibleSection title="Fondo" summary={`${backgroundSourceLabel} · Oscuridad ${overlayOpacity}%`}>
              <div className="space-y-5">
                {backgroundChoices.length > 0 && (
                  <div>
                    <p className="mb-2 text-sm font-medium text-on-surface">Elegí una foto</p>
                    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {backgroundChoices.map((choice) => {
                        const selected = explicitBackground === choice.src;

                        return (
                          <li key={choice.src}>
                            <button
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setBackground(choice.src, 'library')}
                              className={cn(
                                'block w-full overflow-hidden rounded-control border-2 text-left transition-colors',
                                selected ? 'border-primary' : 'border-transparent hover:border-outline',
                              )}
                            >
                              <img
                                src={choice.src}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="aspect-square w-full object-cover"
                              />
                              <span className="block truncate px-1.5 py-1 text-xs text-on-surface">{choice.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <FileButton
                    accept={IMAGE_ACCEPT}
                    onFile={(file) => void uploadBackground(file)}
                    loading={uploadingBackground}
                    icon={<Upload />}
                  >
                    {uploadingBackground ? 'Subiendo…' : 'Subir otra foto'}
                  </FileButton>
                  {explicitBackground && (
                    <Button variant="ghost" onClick={() => setBackground('', 'url')}>
                      Usar fondo automático
                    </Button>
                  )}
                </div>

                <Field label="O pegá un link" hint="Si no elegís nada, se usa la foto de un servicio o de Nuestros trabajos.">
                  <Input
                    type="url"
                    inputMode="url"
                    placeholder="https://..."
                    value={settings.shareBackgroundImageSourceType === 'url' ? settings.shareBackgroundImageUrl ?? '' : ''}
                    onChange={(event) => setBackground(event.target.value, 'url')}
                  />
                </Field>

                {backgroundError && <p role="alert" className="text-sm font-medium text-error">{backgroundError}</p>}

                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label htmlFor="oscuridad-fondo" className="text-sm font-medium text-on-surface">
                      Oscuridad del fondo
                    </label>
                    <span className="text-sm text-on-surface-variant">{overlayOpacity}%</span>
                  </div>
                  <input
                    id="oscuridad-fondo"
                    type="range"
                    min={0}
                    max={MAX_SHARE_BACKGROUND_OVERLAY_OPACITY}
                    step={5}
                    value={overlayOpacity}
                    onChange={(event) => updateDraft((previous) => ({
                      ...previous,
                      shareBackgroundOverlayOpacity: normalizeShareBackgroundOverlayOpacity(Number(event.target.value)),
                    }))}
                    className="h-11 w-full cursor-pointer accent-primary"
                  />
                  <p className="text-xs text-on-surface-variant">Más oscuro ayuda a leer los horarios sobre fotos claras.</p>
                </div>
              </div>
            </CollapsibleSection>
          </div>
        </div>
      )}
    </div>
  );
}
