import { useState, useEffect, useRef, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { User } from 'firebase/auth';
import { collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, setDoc, getDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import Layout from '../components/Layout';
import ShareWeekPreview from '../components/ShareWeekPreview';
import {
  completeGoogleRedirectLogin,
  db,
  auth,
  getFirestoreErrorMessage,
  hasPendingGoogleRedirectLogin,
  logFirestoreError,
  storage,
  loginWithEmail,
  loginWithGoogle,
  logout,
  OperationType,
} from '../firebase';
import {
  DEFAULT_EMPLOYEE_ID,
  DEFAULT_EMPLOYEE_NAME,
  type Service,
  type Appointment,
  type Employee,
  type GalleryImage,
  type ShareBackgroundImageSourceType,
} from '../types';
import {
  addMinutesToTime,
  findOverlappingAppointment,
  isBusinessDay,
  isValidTimeValue,
  normalizeShareSlotTimes,
  slotFitsWithinAvailabilityWindow,
} from '../lib/availability';
import { ADMIN_ACCESS_ERROR_CODE, ADMIN_ACCESS_ERROR_MESSAGE, isAdminUser } from '../lib/adminAuth';
import {
  getAvailabilityWindow,
  getContactWhatsAppPhone,
  MAX_DEPOSIT_ALIAS_LENGTH,
  MAX_GALLERY_IMAGES,
  normalizeShareBackgroundOverlayOpacity,
} from '../lib/studioSettings';
import { formatDateKeyShort, getTodayDateKey, isValidDateKey, parseDateKey, shiftDateKey } from '../lib/dates';
import {
  DEFAULT_EMPLOYEE,
  getEmployeeIdWithFallback,
  getEmployeeNameWithFallback,
  normalizeEmployeeName,
  resolveEmployeeName,
  withDefaultEmployee,
} from '../lib/employees';
import { formatCurrency, formatDuration, parseLocalizedNumber, roundCurrency } from '../lib/format';
import {
  getDefaultImageAlt,
  getFileBaseName,
  getFileExtension,
  getImageFileError,
  getImageUploadErrorMessage,
  IMAGE_ACCEPT,
  isValidHttpUrl,
  makeSafePathSegment,
} from '../lib/images';
import { buildWhatsAppWebUrl } from '../lib/whatsapp';
import { useSettingsAutosave, type SettingsAutosaveStatus } from '../hooks/useSettingsAutosave';
import firebaseConfig from '../../firebase-applet-config.json';

const ADMIN_TABS = [
  { id: 'turnos', label: 'Turnos' },
  { id: 'compartir', label: 'Compartir' },
  { id: 'servicios', label: 'Servicios' },
  { id: 'empleadas', label: 'Empleadas' },
  { id: 'config', label: 'Configuración' },
] as const;

type AdminTabId = typeof ADMIN_TABS[number]['id'];

type EditingService = Partial<Omit<Service, 'durationMinutes' | 'price'>> & {
  durationMinutes?: string;
  price?: string;
};

type ImageInputMode = 'url' | 'upload';

type ServiceImageDraft = {
  mode: ImageInputMode;
  url: string;
  file: File | null;
};

type EditingAppointmentDraft = {
  serviceId: string;
  employeeId: string;
  clientFirstName: string;
  clientLastName: string;
  date: string;
  startTime: string;
  status: Appointment['status'];
};

const APPOINTMENT_STATUS_LABELS: Record<Appointment['status'], string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  cancelled: 'Cancelado',
};

const MAX_SERVICE_NAME_LENGTH = 100;
const MAX_CLIENT_NAME_LENGTH = 50;
const MAX_EMPLOYEE_NAME_LENGTH = 80;

const BASE_SERVICES = [
  { name: 'Esmaltado', durationMinutes: 35, price: 5000 },
  { name: 'Kapping', durationMinutes: 60, price: 7000 },
  { name: 'Esculpidas básicas', durationMinutes: 90, price: 10000 },
  { name: 'Full set', durationMinutes: 120, price: 15000 },
  { name: 'Depilación definitiva', durationMinutes: 30, price: 4000 },
  { name: 'Full cejas', durationMinutes: 60, price: 6000 },
  { name: 'Lifting de pestañas', durationMinutes: 60, price: 8000 },
  { name: 'Belleza de pies', durationMinutes: 60, price: 7500 },
  { name: 'Tratamientos capilares', durationMinutes: 90, price: 12000 },
  { name: 'Hidra lips', durationMinutes: 45, price: 9000 },
];

const AUTOSAVE_STATUS_LABELS: Record<SettingsAutosaveStatus, string> = {
  loading: 'Cargando ajustes...',
  idle: 'Los cambios se guardan solos.',
  pending: 'Cambios sin guardar...',
  saving: 'Guardando...',
  saved: 'Guardado ✓',
  invalid: 'Hay datos para revisar. Los cambios se guardan cuando estén corregidos:',
  error: 'No se pudieron guardar los cambios.',
};

function AutosaveStatusBar({
  status,
  errorMessage,
  errors,
  onRetry,
}: {
  status: SettingsAutosaveStatus;
  errorMessage: string;
  errors: string[];
  onRetry: () => void;
}) {
  const isProblem = status === 'error' || status === 'invalid';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border px-4 py-3 text-sm ${isProblem ? 'border-error-container bg-error-container text-error' : 'border-outline-variant bg-white text-on-surface-variant'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className={status === 'saved' ? 'font-medium text-primary' : undefined}>
          {AUTOSAVE_STATUS_LABELS[status]}
          {status === 'error' && errorMessage ? ` ${errorMessage}` : ''}
        </span>
        {status === 'error' && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg border border-current px-3 py-1 text-xs font-medium"
          >
            Reintentar
          </button>
        )}
      </div>
      {status === 'invalid' && errors.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const toEditingService = (service?: Service): EditingService => ({
  ...(service || {}),
  durationMinutes: service?.durationMinutes != null ? String(service.durationMinutes) : '',
  price: service?.price != null ? String(service.price) : '',
  isActive: service?.isActive ?? true,
  employeeId: getEmployeeIdWithFallback(service),
  employeeName: getEmployeeNameWithFallback(service),
});

const toEditingAppointmentDraft = (appointment: Appointment): EditingAppointmentDraft => ({
  serviceId: appointment.serviceId,
  employeeId: getEmployeeIdWithFallback(appointment),
  clientFirstName: appointment.clientFirstName,
  clientLastName: appointment.clientLastName,
  date: appointment.date,
  startTime: appointment.startTime,
  status: appointment.status,
});

const getInitialImageDraft = (service: Service): ServiceImageDraft => ({
  mode: service.imageSourceType === 'upload' ? 'upload' : 'url',
  url: service.imageUrl || '',
  file: null,
});

const pluralize = (count: number, singular: string, plural: string) => `${count} ${count === 1 ? singular : plural}`;

const getAuthErrorCode = (error: any) => {
  if (typeof error?.code === 'string') {
    return error.code;
  }

  const message = typeof error?.message === 'string' ? error.message : '';
  const match = message.match(/auth\/[a-z-]+/i);
  return match?.[0]?.toLowerCase() || '';
};

const getAuthErrorMessage = (error: any) => {
  const errorCode = getAuthErrorCode(error);
  const errorMessage = typeof error?.message === 'string' ? error.message.toUpperCase() : '';
  const readableErrorMessage = typeof error?.message === 'string'
    ? error.message.replace(/^Firebase:\s*/i, '').replace(/\.$/, '')
    : '';

  if (errorMessage.includes('CONFIGURATION_NOT_FOUND') || errorCode === 'auth/configuration-not-found') {
    return 'El ingreso con Google no está configurado en Firebase Authentication. Habilitá el proveedor Google.';
  }

  if (!errorCode) {
    return 'No se pudo ingresar. Revisá la conexión e intentá de nuevo.';
  }

  if (errorCode === ADMIN_ACCESS_ERROR_CODE) {
    return ADMIN_ACCESS_ERROR_MESSAGE;
  }

  if (errorCode === 'auth/invalid-credential' || errorCode === 'auth/user-not-found' || errorCode === 'auth/wrong-password') {
    return 'Email o contraseña incorrectos. Revisá los datos e intentá de nuevo.';
  }

  if (errorCode === 'auth/operation-not-allowed') {
    return "Para ingresar, habilitá los proveedores 'Google' y/o 'Correo electrónico/Contraseña' en Firebase Authentication.";
  }

  if (errorCode === 'auth/too-many-requests') {
    return 'Se bloquearon temporalmente los intentos de ingreso. Esperá unos minutos y probá de nuevo.';
  }

  if (errorCode === 'auth/user-disabled') {
    return 'Esta cuenta fue deshabilitada en Firebase Authentication.';
  }

  if (errorCode === 'auth/network-request-failed') {
    return 'No se pudo conectar. Revisá internet, VPN o bloqueadores del navegador e intentá de nuevo.';
  }

  if (errorCode === 'auth/unauthorized-domain') {
    const currentDomain = typeof window !== 'undefined' ? window.location.hostname : 'este dominio';
    return `Google no está autorizado para ${currentDomain}. En el proyecto de Firebase ${firebaseConfig.projectId}, agregá ${currentDomain} en Authentication > Settings > Authorized domains.`;
  }

  if (errorCode === 'auth/invalid-api-key') {
    return 'La configuración de Firebase Auth es inválida. Revisá la apiKey del proyecto.';
  }

  if (errorCode === 'auth/web-storage-unsupported') {
    return 'Este navegador bloquea el almacenamiento necesario para iniciar sesión. Probá en Chrome, Safari o Edge.';
  }

  if (errorCode === 'auth/popup-blocked') {
    return 'El navegador bloqueó la ventana de Google. Habilitala e intentá de nuevo.';
  }

  if (errorCode === 'auth/cancelled-popup-request') {
    return 'Ya hay un ingreso con Google en curso.';
  }

  if (errorCode === 'auth/popup-closed-by-user') {
    return '';
  }

  if (errorCode === 'auth/operation-not-supported-in-this-environment') {
    return 'Este navegador no permite abrir la ventana de Google. Probá de nuevo para ingresar con redirección.';
  }

  if (readableErrorMessage) {
    return `No se pudo ingresar: ${readableErrorMessage}`;
  }

  return 'No se pudo ingresar. Revisá la conexión e intentá de nuevo.';
};

export default function Admin() {
  const navigate = useNavigate();
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(() => auth.currentUser !== null);
  const [services, setServices] = useState<Service[]>([]);
  const [servicesLoaded, setServicesLoaded] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([DEFAULT_EMPLOYEE]);
  const [dataError, setDataError] = useState('');
  const [tab, setTab] = useState<AdminTabId>('turnos');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState<'email' | 'google' | null>(null);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [galleryLinkDraft, setGalleryLinkDraft] = useState('');
  const [galleryError, setGalleryError] = useState('');
  const [uploadingShareBackground, setUploadingShareBackground] = useState(false);
  const [shareBackgroundError, setShareBackgroundError] = useState('');
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [employeeNameDraft, setEmployeeNameDraft] = useState('');
  const [savingEmployee, setSavingEmployee] = useState(false);
  const [employeeSaveError, setEmployeeSaveError] = useState('');
  const [employeeSaveNotice, setEmployeeSaveNotice] = useState('');
  const [selectedAppointmentsDate, setSelectedAppointmentsDate] = useState(getTodayDateKey);
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null);
  const [editingAppointmentDraft, setEditingAppointmentDraft] = useState<EditingAppointmentDraft | null>(null);
  const [savingAppointment, setSavingAppointment] = useState(false);
  const [appointmentSaveError, setAppointmentSaveError] = useState('');
  const [updatingAppointmentId, setUpdatingAppointmentId] = useState<string | null>(null);
  const [appointmentActionError, setAppointmentActionError] = useState('');
  const [editingService, setEditingService] = useState<EditingService | null>(null);
  const [savingService, setSavingService] = useState(false);
  const [serviceSaveError, setServiceSaveError] = useState('');
  const [serviceListError, setServiceListError] = useState('');
  const [populatingBaseData, setPopulatingBaseData] = useState(false);
  const [serviceImageDrafts, setServiceImageDrafts] = useState<Record<string, ServiceImageDraft>>({});
  const [savingImageFor, setSavingImageFor] = useState<string | null>(null);
  const [serviceImageErrors, setServiceImageErrors] = useState<Record<string, string>>({});
  const [serviceImageNotice, setServiceImageNotice] = useState('');
  const isAdmin = isAdminUser(user);
  const isAuthenticating = authLoading !== null;

  // Configuración y Compartir comparten un único borrador que se guarda solo.
  const settingsAutosave = useSettingsAutosave(isAdmin);
  const settings = settingsAutosave.draft;
  const updateSettings = settingsAutosave.updateDraft;

  useEffect(() => {
    const unsubAuth = auth.onAuthStateChanged((currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!hasPendingGoogleRedirectLogin()) {
      return;
    }

    let cancelled = false;

    const resolveGoogleRedirect = async () => {
      try {
        setAuthLoading('google');
        setAuthError('');
        await completeGoogleRedirectLogin();
      } catch (error: any) {
        if (!cancelled) {
          console.error('Google redirect login error', error);
          setAuthError(getAuthErrorMessage(error));
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(null);
        }
      }
    };

    void resolveGoogleRedirect();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isAdmin) {
      setAuthError('');
    }
  }, [isAdmin]);

  useEffect(() => {
    const activeTabButton = tabBarRef.current?.querySelector<HTMLElement>(`[data-admin-tab="${tab}"]`);
    activeTabButton?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [tab]);

  useEffect(() => {
    if (!isAdmin) return undefined;

    setDataError('');

    const ensureDefaultEmployee = async () => {
      const employeeRef = doc(db, 'employees', DEFAULT_EMPLOYEE_ID);
      const now = new Date().toISOString();

      try {
        const employeeSnap = await getDoc(employeeRef);
        if (!employeeSnap.exists()) {
          await setDoc(employeeRef, {
            name: DEFAULT_EMPLOYEE_NAME,
            createdAt: now,
            updatedAt: now,
          });
          return;
        }

        if (employeeSnap.data().name !== DEFAULT_EMPLOYEE_NAME) {
          await updateDoc(employeeRef, {
            name: DEFAULT_EMPLOYEE_NAME,
            updatedAt: now,
          });
        }
      } catch (error) {
        // El panel sigue funcionando aunque no se pueda crear la empleada principal.
        logFirestoreError(error, OperationType.WRITE, `employees/${DEFAULT_EMPLOYEE_ID}`);
      }
    };

    void ensureDefaultEmployee();

    const handleListenerError = (path: string) => (error: unknown) => {
      logFirestoreError(error, OperationType.LIST, path);
      setDataError(getFirestoreErrorMessage(
        error,
        'No se pudieron cargar todos los datos del panel. Revisá la conexión y recargá la página.',
      ));
    };

    const unsubServices = onSnapshot(collection(db, 'services'), (snapshot) => {
      setServices(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Service)));
      setServicesLoaded(true);
    }, handleListenerError('services'));

    const unsubAppointments = onSnapshot(collection(db, 'appointments'), (snapshot) => {
      setAppointments(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Appointment)));
    }, handleListenerError('appointments'));

    const unsubEmployees = onSnapshot(collection(db, 'employees'), (snapshot) => {
      setEmployees(withDefaultEmployee(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Employee))));
    }, handleListenerError('employees'));

    return () => {
      unsubServices();
      unsubAppointments();
      unsubEmployees();
    };
  }, [isAdmin]);

  const employeeOptions = withDefaultEmployee(employees);
  const sortedServices = [...services].sort((a, b) => a.name.localeCompare(b.name));
  const selectedDateAppointments = appointments
    .filter((appointment) => appointment.date === selectedAppointmentsDate)
    .sort((a, b) => {
      const timeDiff = a.startTime.localeCompare(b.startTime);
      if (timeDiff !== 0) return timeDiff;
      return a.clientFirstName.localeCompare(b.clientFirstName);
    });
  const galleryImages = settings.galleryImages ?? [];
  const galleryIsFull = galleryImages.length >= MAX_GALLERY_IMAGES;

  const resetAppointmentEditor = () => {
    setEditingAppointmentId(null);
    setEditingAppointmentDraft(null);
    setAppointmentSaveError('');
  };

  const changeSelectedAppointmentsDate = (nextDate: string) => {
    setSelectedAppointmentsDate(nextDate);
    setAppointmentActionError('');
    resetAppointmentEditor();
  };

  const findEmployee = (employeeId?: string) => (
    employeeOptions.find((employee) => employee.id === (employeeId || DEFAULT_EMPLOYEE_ID))
  );

  const resolveDraftService = (draft: EditingAppointmentDraft, sourceAppointment?: Appointment | null) => {
    const service = services.find((entry) => entry.id === draft.serviceId);
    if (service) return service;

    if (sourceAppointment && sourceAppointment.serviceId === draft.serviceId) {
      return {
        id: sourceAppointment.serviceId,
        name: sourceAppointment.serviceName,
        durationMinutes: sourceAppointment.durationMinutes,
        price: sourceAppointment.price,
        isActive: true,
        createdAt: sourceAppointment.createdAt,
        employeeId: getEmployeeIdWithFallback(sourceAppointment),
        employeeName: getEmployeeNameWithFallback(sourceAppointment),
      } as Service;
    }

    return null;
  };

  const resolveDraftEmployee = (draft: EditingAppointmentDraft, sourceAppointment?: Appointment | null) => {
    const employee = findEmployee(draft.employeeId);
    if (employee) return employee;

    if (sourceAppointment && getEmployeeIdWithFallback(sourceAppointment) === draft.employeeId) {
      return {
        id: draft.employeeId,
        name: getEmployeeNameWithFallback(sourceAppointment),
        createdAt: sourceAppointment.createdAt,
        updatedAt: sourceAppointment.createdAt,
      } as Employee;
    }

    return null;
  };

  const beginAppointmentEdit = (appointment: Appointment) => {
    setEditingAppointmentId(appointment.id);
    setEditingAppointmentDraft(toEditingAppointmentDraft(appointment));
    setAppointmentSaveError('');
  };

  const updateAppointmentDraft = (patch: Partial<EditingAppointmentDraft>) => {
    setEditingAppointmentDraft((current) => (
      current ? { ...current, ...patch } : current
    ));
    setAppointmentSaveError('');
  };

  const beginEmployeeEdit = (employee: Employee) => {
    if (employee.id === DEFAULT_EMPLOYEE_ID) return;
    setEditingEmployeeId(employee.id);
    setEmployeeNameDraft(employee.name);
    setEmployeeSaveError('');
    setEmployeeSaveNotice('');
  };

  const resetEmployeeForm = () => {
    setEditingEmployeeId(null);
    setEmployeeNameDraft('');
    setEmployeeSaveError('');
    setEmployeeSaveNotice('');
  };

  const saveEmployee = async () => {
    const name = normalizeEmployeeName(employeeNameDraft);

    if (!name) {
      setEmployeeSaveError('Completá el nombre de la empleada.');
      return;
    }

    if (name.length > MAX_EMPLOYEE_NAME_LENGTH) {
      setEmployeeSaveError(`El nombre puede tener hasta ${MAX_EMPLOYEE_NAME_LENGTH} caracteres.`);
      return;
    }

    const duplicateEmployee = employeeOptions.find((employee) => (
      employee.id !== editingEmployeeId &&
      employee.name.trim().toLowerCase() === name.toLowerCase()
    ));

    if (duplicateEmployee) {
      setEmployeeSaveError('Ya existe una empleada con ese nombre.');
      return;
    }

    if (editingEmployeeId === DEFAULT_EMPLOYEE_ID) return;

    try {
      setSavingEmployee(true);
      setEmployeeSaveError('');
      setEmployeeSaveNotice('');

      const now = new Date().toISOString();
      if (editingEmployeeId) {
        await updateDoc(doc(db, 'employees', editingEmployeeId), {
          name,
          updatedAt: now,
        });

        // Los servicios guardan una copia del nombre: se actualiza para que la reserva muestre el nuevo.
        await Promise.all(
          services
            .filter((service) => getEmployeeIdWithFallback(service) === editingEmployeeId)
            .map((service) => updateDoc(doc(db, 'services', service.id), { employeeName: name })),
        );

        setEmployeeSaveNotice('Empleada actualizada.');
      } else {
        await addDoc(collection(db, 'employees'), {
          name,
          createdAt: now,
          updatedAt: now,
        });
        setEmployeeSaveNotice('Empleada creada.');
      }

      setEditingEmployeeId(null);
      setEmployeeNameDraft('');
    } catch (error) {
      logFirestoreError(error, OperationType.WRITE, 'employees');
      setEmployeeSaveError(getFirestoreErrorMessage(error, 'No se pudo guardar la empleada. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setSavingEmployee(false);
    }
  };

  const deleteEmployee = async (employee: Employee) => {
    if (employee.id === DEFAULT_EMPLOYEE_ID) return;

    setEmployeeSaveError('');
    setEmployeeSaveNotice('');

    const assignedServicesCount = services.filter((service) => getEmployeeIdWithFallback(service) === employee.id).length;
    if (assignedServicesCount > 0) {
      setEmployeeSaveError(
        `No se puede eliminar a ${employee.name} porque tiene ${pluralize(assignedServicesCount, 'servicio asignado', 'servicios asignados')}. Asigná esos servicios a otra empleada primero.`,
      );
      return;
    }

    if (!window.confirm(`¿Eliminar a ${employee.name}? Los turnos que ya tiene se conservan.`)) return;

    try {
      await deleteDoc(doc(db, 'employees', employee.id));
      if (editingEmployeeId === employee.id) resetEmployeeForm();
      setEmployeeSaveNotice('Empleada eliminada.');
    } catch (error) {
      logFirestoreError(error, OperationType.DELETE, `employees/${employee.id}`);
      setEmployeeSaveError(getFirestoreErrorMessage(error, 'No se pudo eliminar la empleada. Revisá la conexión e intentá de nuevo.'));
    }
  };

  useEffect(() => {
    setServiceImageDrafts((current) => {
      const next = { ...current };
      const serviceIds = new Set(services.map((service) => service.id));

      services.forEach((service) => {
        if (!next[service.id]) {
          next[service.id] = getInitialImageDraft(service);
        }
      });

      Object.keys(next).forEach((serviceId) => {
        if (!serviceIds.has(serviceId)) {
          delete next[serviceId];
        }
      });

      return next;
    });
  }, [services]);

  const updateServiceImageDraft = (serviceId: string, patch: Partial<ServiceImageDraft>) => {
    setServiceImageDrafts((current) => ({
      ...current,
      [serviceId]: {
        ...(current[serviceId] || { mode: 'url', url: '', file: null }),
        ...patch,
      },
    }));
    setServiceImageErrors((current) => ({ ...current, [serviceId]: '' }));
    setServiceImageNotice('');
  };

  const setServiceImageError = (serviceId: string, message: string) => {
    setServiceImageErrors((current) => ({ ...current, [serviceId]: message }));
  };

  const saveServiceImage = async (service: Service) => {
    const draft = serviceImageDrafts[service.id] || getInitialImageDraft(service);

    try {
      setSavingImageFor(service.id);
      setServiceImageError(service.id, '');
      setServiceImageNotice('');

      if (draft.mode === 'url') {
        const imageUrl = draft.url.trim();

        if (!isValidHttpUrl(imageUrl)) {
          setServiceImageError(service.id, 'Pegá un link válido que empiece con http:// o https://.');
          return;
        }

        await updateDoc(doc(db, 'services', service.id), {
          imageUrl,
          imageSourceType: 'url',
          imageStoragePath: '',
          imageUpdatedAt: new Date().toISOString(),
        });

        setServiceImageDrafts((current) => ({
          ...current,
          [service.id]: { mode: 'url', url: imageUrl, file: null },
        }));
        setServiceImageNotice(`Imagen de ${service.name} guardada.`);
        return;
      }

      if (!draft.file) {
        setServiceImageError(service.id, 'Elegí una foto para subir.');
        return;
      }

      const fileError = getImageFileError(draft.file);
      if (fileError) {
        setServiceImageError(service.id, fileError);
        return;
      }

      const storagePath = `service-images/${service.id}/${Date.now()}-${makeSafePathSegment(service.name, 'servicio')}.${getFileExtension(draft.file)}`;
      const imageRef = ref(storage, storagePath);
      await uploadBytes(imageRef, draft.file, { contentType: draft.file.type });
      const imageUrl = await getDownloadURL(imageRef);

      await updateDoc(doc(db, 'services', service.id), {
        imageUrl,
        imageSourceType: 'upload',
        imageStoragePath: storagePath,
        imageUpdatedAt: new Date().toISOString(),
      });

      setServiceImageDrafts((current) => ({
        ...current,
        [service.id]: { mode: 'upload', url: imageUrl, file: null },
      }));
      setServiceImageNotice(`Imagen de ${service.name} subida y guardada.`);
    } catch (error) {
      console.error('Service image save error', error);
      setServiceImageError(service.id, getImageUploadErrorMessage(error));
    } finally {
      setSavingImageFor(null);
    }
  };

  const saveService = async () => {
    if (!editingService) return;

    const name = (editingService.name || '').trim();
    const durationValue = parseLocalizedNumber(editingService.durationMinutes);
    const price = parseLocalizedNumber(editingService.price);
    const durationMinutes = durationValue === null ? null : Math.round(durationValue);

    if (!name) {
      setServiceSaveError('Completá el nombre del servicio.');
      return;
    }

    if (name.length > MAX_SERVICE_NAME_LENGTH) {
      setServiceSaveError(`El nombre puede tener hasta ${MAX_SERVICE_NAME_LENGTH} caracteres.`);
      return;
    }

    if (durationMinutes === null || durationMinutes <= 0) {
      setServiceSaveError('La duración tiene que ser un número de minutos mayor a 0.');
      return;
    }

    if (price === null || price < 0) {
      setServiceSaveError('El precio tiene que ser un número válido.');
      return;
    }

    const selectedEmployee = findEmployee(editingService.employeeId) || DEFAULT_EMPLOYEE;
    const serviceData = {
      name,
      durationMinutes,
      price: roundCurrency(price),
      isActive: editingService.isActive ?? true,
      employeeId: selectedEmployee.id,
      employeeName: selectedEmployee.name,
    };

    try {
      setSavingService(true);
      setServiceSaveError('');
      if (editingService.id) {
        await updateDoc(doc(db, 'services', editingService.id), serviceData);
      } else {
        await addDoc(collection(db, 'services'), {
          ...serviceData,
          createdAt: new Date().toISOString(),
        });
      }
      setEditingService(null);
    } catch (error) {
      logFirestoreError(error, OperationType.WRITE, 'services');
      setServiceSaveError(getFirestoreErrorMessage(error, 'No se pudo guardar el servicio. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setSavingService(false);
    }
  };

  const deleteService = async (service: Service) => {
    const confirmMessage = service.isActive
      ? `¿Eliminar "${service.name}"? No se puede deshacer.\n\nSi solo querés que no se pueda reservar, cancelá y editalo desmarcando "Activo".`
      : `¿Eliminar "${service.name}"? No se puede deshacer.`;

    if (!window.confirm(confirmMessage)) return;

    try {
      setServiceListError('');
      await deleteDoc(doc(db, 'services', service.id));
      if (editingService?.id === service.id) setEditingService(null);
    } catch (error) {
      logFirestoreError(error, OperationType.DELETE, `services/${service.id}`);
      setServiceListError(getFirestoreErrorMessage(error, 'No se pudo eliminar el servicio. Intentá de nuevo.'));
    }
  };

  const populateBaseData = async () => {
    if (populatingBaseData || !servicesLoaded || services.length > 0) return;

    try {
      setPopulatingBaseData(true);
      setServiceListError('');
      const now = new Date().toISOString();

      await Promise.all(BASE_SERVICES.map((baseService) => addDoc(collection(db, 'services'), {
        ...baseService,
        employeeId: DEFAULT_EMPLOYEE_ID,
        employeeName: DEFAULT_EMPLOYEE_NAME,
        isActive: true,
        createdAt: now,
      })));
    } catch (error) {
      logFirestoreError(error, OperationType.CREATE, 'services');
      setServiceListError(getFirestoreErrorMessage(error, 'No se pudo cargar el catálogo base. Intentá de nuevo.'));
    } finally {
      setPopulatingBaseData(false);
    }
  };

  const updateShareSlotTimes = (slotTimes: string[]) => {
    updateSettings((previous) => ({
      ...previous,
      shareSlotTimes: normalizeShareSlotTimes(slotTimes),
    }));
  };

  const updateAvailabilityWindow = (window: { startTime: string; endTime: string }) => {
    updateSettings((previous) => ({
      ...previous,
      availabilityStartTime: window.startTime,
      availabilityEndTime: window.endTime,
    }));
  };

  const updateShareBackgroundImage = (nextBackground: {
    imageUrl: string;
    sourceType: ShareBackgroundImageSourceType;
    storagePath?: string;
  }) => {
    setShareBackgroundError('');
    updateSettings((previous) => ({
      ...previous,
      shareBackgroundImageUrl: nextBackground.imageUrl,
      shareBackgroundImageSourceType: nextBackground.imageUrl.trim()
        ? nextBackground.sourceType
        : undefined,
      shareBackgroundImageStoragePath: nextBackground.storagePath ?? '',
    }));
  };

  const updateShareBackgroundOverlayOpacity = (opacity: number) => {
    updateSettings((previous) => ({
      ...previous,
      shareBackgroundOverlayOpacity: normalizeShareBackgroundOverlayOpacity(opacity),
    }));
  };

  const uploadShareBackgroundImage = async (file: File | null) => {
    if (!file) return;

    const fileError = getImageFileError(file);
    if (fileError) {
      setShareBackgroundError(fileError);
      return;
    }

    setUploadingShareBackground(true);
    setShareBackgroundError('');

    try {
      const storagePath = `gallery/${Date.now()}-${makeSafePathSegment(getFileBaseName(file), 'fondo-compartir')}.${getFileExtension(file)}`;
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file, { contentType: file.type });
      const downloadUrl = await getDownloadURL(storageRef);

      updateSettings((previous) => ({
        ...previous,
        shareBackgroundImageUrl: downloadUrl,
        shareBackgroundImageSourceType: 'upload',
        shareBackgroundImageStoragePath: storagePath,
      }));
    } catch (error) {
      console.error('Share background upload error', error);
      setShareBackgroundError(getImageUploadErrorMessage(error));
    } finally {
      setUploadingShareBackground(false);
    }
  };

  const updateGalleryImage = (index: number, key: keyof GalleryImage, value: string) => {
    updateSettings((previous) => {
      const gallery = [...(previous.galleryImages ?? [])];
      if (!gallery[index]) return previous;
      gallery[index] = { ...gallery[index], [key]: value };
      return { ...previous, galleryImages: gallery };
    });
  };

  const moveGalleryImage = (index: number, direction: -1 | 1) => {
    updateSettings((previous) => {
      const gallery = [...(previous.galleryImages ?? [])];
      const target = index + direction;
      if (target < 0 || target >= gallery.length) return previous;
      [gallery[index], gallery[target]] = [gallery[target], gallery[index]];
      return { ...previous, galleryImages: gallery };
    });
  };

  const removeGalleryImage = (index: number) => {
    updateSettings((previous) => {
      const gallery = [...(previous.galleryImages ?? [])];
      gallery.splice(index, 1);
      return { ...previous, galleryImages: gallery };
    });
  };

  const addGalleryImageFromLink = () => {
    const src = galleryLinkDraft.trim();

    if (!isValidHttpUrl(src)) {
      setGalleryError('Pegá un link que empiece con http:// o https://.');
      return;
    }

    if (galleryIsFull) {
      setGalleryError(`Podés cargar hasta ${MAX_GALLERY_IMAGES} imágenes.`);
      return;
    }

    updateSettings((previous) => ({
      ...previous,
      galleryImages: [...(previous.galleryImages ?? []), { src, alt: 'Trabajo' }],
    }));
    setGalleryLinkDraft('');
    setGalleryError('');
  };

  const uploadGalleryImage = async (file: File | null) => {
    if (!file) return;

    const fileError = getImageFileError(file);
    if (fileError) {
      setGalleryError(fileError);
      return;
    }

    if (galleryIsFull) {
      setGalleryError(`Podés cargar hasta ${MAX_GALLERY_IMAGES} imágenes.`);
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
      updateSettings((previous) => ({
        ...previous,
        galleryImages: [...(previous.galleryImages ?? []), { src: downloadUrl, alt: getDefaultImageAlt(file) }],
      }));
    } catch (error) {
      console.error('Gallery upload error', error);
      setGalleryError(getImageUploadErrorMessage(error));
    } finally {
      setGalleryUploading(false);
    }
  };

  const saveAppointment = async () => {
    if (!editingAppointmentId || !editingAppointmentDraft || savingAppointment) return;

    const sourceAppointment = appointments.find((appointment) => appointment.id === editingAppointmentId);
    if (!sourceAppointment) {
      setAppointmentSaveError('El turno ya no existe o se modificó desde otro dispositivo.');
      return;
    }

    const service = resolveDraftService(editingAppointmentDraft, sourceAppointment);
    if (!service) {
      setAppointmentSaveError('Elegí un servicio válido antes de guardar.');
      return;
    }

    const employee = resolveDraftEmployee(editingAppointmentDraft, sourceAppointment);
    if (!employee) {
      setAppointmentSaveError('Elegí una empleada válida antes de guardar.');
      return;
    }

    const clientFirstName = editingAppointmentDraft.clientFirstName.trim();
    const clientLastName = editingAppointmentDraft.clientLastName.trim();
    const date = editingAppointmentDraft.date.trim();
    const startTime = editingAppointmentDraft.startTime.trim();
    const status = editingAppointmentDraft.status;

    if (!clientFirstName || !clientLastName) {
      setAppointmentSaveError('Completá nombre y apellido.');
      return;
    }

    if (clientFirstName.length > MAX_CLIENT_NAME_LENGTH || clientLastName.length > MAX_CLIENT_NAME_LENGTH) {
      setAppointmentSaveError(`El nombre y el apellido pueden tener hasta ${MAX_CLIENT_NAME_LENGTH} caracteres cada uno.`);
      return;
    }

    if (!isValidDateKey(date)) {
      setAppointmentSaveError('Elegí una fecha válida.');
      return;
    }

    if (!isValidTimeValue(startTime)) {
      setAppointmentSaveError('Elegí una hora válida.');
      return;
    }

    // El precio, la duración y la seña son los del momento de la reserva:
    // solo se actualizan si se cambia el servicio.
    const serviceChanged = service.id !== sourceAppointment.serviceId;
    const durationMinutes = serviceChanged ? service.durationMinutes : sourceAppointment.durationMinutes;
    const endTime = addMinutesToTime(startTime, durationMinutes);

    if (!isValidTimeValue(endTime)) {
      setAppointmentSaveError('El turno tiene que terminar antes de la medianoche.');
      return;
    }

    if (status !== 'cancelled') {
      const overlappingAppointment = findOverlappingAppointment(appointments, {
        date,
        employeeId: employee.id,
        startTime,
        endTime,
        excludeId: editingAppointmentId,
      });

      if (overlappingAppointment) {
        setAppointmentSaveError(
          `Se superpone con el turno de ${overlappingAppointment.clientFirstName} ${overlappingAppointment.clientLastName} (${overlappingAppointment.startTime} a ${overlappingAppointment.endTime}) de ${employee.name}.`,
        );
        return;
      }

      const scheduleChanged = date !== sourceAppointment.date
        || startTime !== sourceAppointment.startTime
        || endTime !== sourceAppointment.endTime;
      const availabilityWindow = getAvailabilityWindow(settings);
      const appointmentDate = parseDateKey(date);

      if (scheduleChanged) {
        const scheduleWarning = !isBusinessDay(appointmentDate)
          ? 'El turno cae domingo, que el estudio está cerrado.'
          : !slotFitsWithinAvailabilityWindow(startTime, durationMinutes, availabilityWindow)
            ? `El turno queda fuera del horario de atención (${availabilityWindow.startTime} a ${availabilityWindow.endTime}).`
            : '';

        if (scheduleWarning && !window.confirm(`${scheduleWarning} ¿Guardarlo igual?`)) return;
      }
    }

    const updates: Partial<Omit<Appointment, 'id'>> = {
      date,
      startTime,
      endTime,
      clientFirstName,
      clientLastName,
      status,
      employeeId: employee.id,
      employeeName: employee.name,
    };

    if (serviceChanged) {
      updates.serviceId = service.id;
      updates.serviceName = service.name;
      updates.durationMinutes = service.durationMinutes;
      updates.price = service.price;
    }

    try {
      setSavingAppointment(true);
      setAppointmentSaveError('');

      await updateDoc(doc(db, 'appointments', editingAppointmentId), updates);

      setSelectedAppointmentsDate(date);
      resetAppointmentEditor();
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `appointments/${editingAppointmentId}`);
      setAppointmentSaveError(getFirestoreErrorMessage(error, 'No se pudo guardar el turno. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setSavingAppointment(false);
    }
  };

  const actAppt = async (id: string, status: Appointment['status']) => {
    const appointment = appointments.find((entry) => entry.id === id);
    if (!appointment || updatingAppointmentId) return;

    setAppointmentActionError('');

    if (status !== 'cancelled') {
      if (!isValidTimeValue(appointment.startTime) || !isValidTimeValue(appointment.endTime)) {
        setAppointmentActionError('El turno tiene un horario inválido. Editalo antes de cambiar el estado.');
        return;
      }

      const overlappingAppointment = findOverlappingAppointment(appointments, {
        date: appointment.date,
        employeeId: getEmployeeIdWithFallback(appointment),
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        excludeId: id,
      });

      if (overlappingAppointment) {
        setAppointmentActionError(
          `No se puede cambiar el estado: se superpone con el turno de ${overlappingAppointment.clientFirstName} ${overlappingAppointment.clientLastName} (${overlappingAppointment.startTime} a ${overlappingAppointment.endTime}).`,
        );
        return;
      }
    }

    try {
      setUpdatingAppointmentId(id);
      await updateDoc(doc(db, 'appointments', id), { status });
      if (editingAppointmentId === id) {
        setEditingAppointmentDraft((current) => (
          current ? { ...current, status } : current
        ));
      }
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `appointments/${id}`);
      setAppointmentActionError(getFirestoreErrorMessage(error, 'No se pudo cambiar el estado del turno. Intentá de nuevo.'));
    } finally {
      setUpdatingAppointmentId(null);
    }
  };

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) return;

    try {
      setAuthLoading('email');
      setAuthError('');
      await loginWithEmail(normalizedEmail, password);
      setPassword('');
    } catch (error: any) {
      console.error('Login error', error);
      setAuthError(getAuthErrorMessage(error));
    } finally {
      setAuthLoading(null);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      setAuthLoading('google');
      setAuthError('');
      await loginWithGoogle();
    } catch (error: any) {
      console.error('Google login error', error);
      const nextError = getAuthErrorMessage(error);
      if (nextError) {
        setAuthError(nextError);
      }
    } finally {
      setAuthLoading(null);
    }
  };

  const handleLogout = async () => {
    // Primero se intenta guardar lo pendiente de Configuración y Compartir.
    await settingsAutosave.flush();
    if (
      settingsAutosave.isDirty()
      && !window.confirm('Hay cambios en Configuración o Compartir que no se guardaron. ¿Querés salir igual?')
    ) {
      return;
    }

    try {
      await logout();
    } catch {
      setDataError('No se pudo cerrar la sesión. Intentá de nuevo.');
    }
  };

  const goToAdjacentTab = (direction: -1 | 1) => {
    const currentIndex = ADMIN_TABS.findIndex((adminTab) => adminTab.id === tab);
    const nextIndex = (currentIndex + direction + ADMIN_TABS.length) % ADMIN_TABS.length;
    setTab(ADMIN_TABS[nextIndex].id);
  };

  const selectedAppointmentsDateLabel = formatDateKeyShort(selectedAppointmentsDate);
  const autosaveStatusBar = (
    <AutosaveStatusBar
      status={settingsAutosave.status}
      errorMessage={settingsAutosave.errorMessage}
      errors={settingsAutosave.issues.errors}
      onRetry={settingsAutosave.retry}
    />
  );

  if (!authReady) {
    return (
      <Layout>
        <p className="py-10 text-center text-sm text-on-surface-variant">Cargando...</p>
      </Layout>
    );
  }

  if (user && !isAdmin) {
    return (
      <Layout>
        <div className="mx-auto max-w-md space-y-4 rounded-[20px] border border-error-container bg-background px-6 py-10 text-center shadow-sm">
          <h1 className="font-serif text-[24px] text-primary">Acceso restringido</h1>
          <p className="text-sm text-on-surface-variant">
            La cuenta <span className="font-medium text-on-surface">{user.email || 'actual'}</span> no tiene permisos para entrar al panel de gestión.
          </p>
          <p className="text-sm text-on-surface-variant">Salí e ingresá con la cuenta del estudio.</p>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-xl bg-primary-dim px-6 py-3 font-medium text-white shadow-sm transition-all hover:opacity-90"
          >
            Salir
          </button>
        </div>
      </Layout>
    );
  }

  if (!user) {
    return (
      <Layout>
        <div className="mx-auto max-w-sm rounded-[20px] border border-primary-container bg-background py-10 text-center shadow-sm">
          <h1 className="mb-6 font-serif text-[24px] text-primary">Panel de gestión</h1>
          {authError && (
            <div role="alert" className="mx-6 mb-4 rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
              {authError}
            </div>
          )}
          <div className="mb-4 px-6">
            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={isAuthenticating}
              className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 font-medium text-on-surface shadow-sm transition-all hover:bg-surface-container-highest disabled:cursor-not-allowed disabled:opacity-60"
            >
              {authLoading === 'google' ? 'Ingresando con Google...' : 'Ingresar con Google'}
            </button>
          </div>
          <div className="mb-4 px-6 text-xs uppercase tracking-[2px] text-on-surface-variant">o con email y contraseña</div>
          <form onSubmit={handleLogin} className="mb-4 flex flex-col gap-4 px-6">
            <label className="sr-only" htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => { setEmail(event.target.value); setAuthError(''); }}
              className="rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
              placeholder="Email"
              required
            />
            <label className="sr-only" htmlFor="admin-password">Contraseña</label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => { setPassword(event.target.value); setAuthError(''); }}
              className="rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
              placeholder="Contraseña"
              required
            />
            <button type="submit" disabled={isAuthenticating} className="mt-2 rounded-xl bg-primary-dim py-3 font-medium text-white shadow-sm transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
              {authLoading === 'email' ? 'Ingresando...' : 'Ingresar'}
            </button>
          </form>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="mb-8 flex items-center justify-between border-b border-surface-container pb-4">
        <h1 className="font-serif text-2xl text-primary">Panel de gestión</h1>
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => navigate('/')} className="text-sm font-medium text-on-surface-variant underline">Ver sitio</button>
          <button type="button" onClick={() => void handleLogout()} className="text-sm font-medium text-on-surface-variant underline">Salir</button>
        </div>
      </div>

      {dataError && (
        <div role="alert" className="mb-6 rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
          {dataError}
        </div>
      )}

      <div className="mb-8 rounded-[18px] border border-outline-variant bg-white p-2 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Pestaña anterior"
            title="Pestaña anterior"
            onClick={() => goToAdjacentTab(-1)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-outline-variant bg-background text-primary"
          >
            <span className="material-symbols-outlined text-[22px]">chevron_left</span>
          </button>
          <div ref={tabBarRef} role="tablist" className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto scroll-smooth">
            {ADMIN_TABS.map((adminTab) => (
              <button
                key={adminTab.id}
                type="button"
                role="tab"
                aria-selected={tab === adminTab.id}
                data-admin-tab={adminTab.id}
                onClick={() => setTab(adminTab.id)}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-all ${tab === adminTab.id ? 'bg-primary-container text-primary shadow-sm' : 'border border-outline-variant bg-background text-on-surface-variant'}`}
              >
                {adminTab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Pestaña siguiente"
            title="Pestaña siguiente"
            onClick={() => goToAdjacentTab(1)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-outline-variant bg-background text-primary"
          >
            <span className="material-symbols-outlined text-[22px]">chevron_right</span>
          </button>
        </div>
      </div>

      {tab === 'compartir' && (
        <div className="space-y-4">
          {autosaveStatusBar}
          {settingsAutosave.loaded && (
            <ShareWeekPreview
              services={services}
              appointments={appointments}
              employees={employeeOptions}
              galleryImages={settings.galleryImages}
              slotTimes={settings.shareSlotTimes}
              availabilityStartTime={settings.availabilityStartTime}
              availabilityEndTime={settings.availabilityEndTime}
              shareBackgroundImageUrl={settings.shareBackgroundImageUrl}
              shareBackgroundImageSourceType={settings.shareBackgroundImageSourceType}
              shareBackgroundOverlayOpacity={settings.shareBackgroundOverlayOpacity}
              onSlotTimesChange={updateShareSlotTimes}
              onAvailabilityWindowChange={updateAvailabilityWindow}
              onShareBackgroundImageChange={updateShareBackgroundImage}
              onShareBackgroundOverlayOpacityChange={updateShareBackgroundOverlayOpacity}
              onShareBackgroundUpload={uploadShareBackgroundImage}
              uploadingBackgroundImage={uploadingShareBackground}
              backgroundError={shareBackgroundError}
              warnings={settingsAutosave.issues.warnings}
            />
          )}
        </div>
      )}

      {tab === 'config' && (
        <div className="space-y-4">
          {autosaveStatusBar}
          {settingsAutosave.loaded && (
            <div className="space-y-8 rounded-[16px] border border-primary-container bg-background p-6 shadow-sm">
              <section className="space-y-4">
                <div>
                  <h2 className="font-serif text-[18px] text-primary">Datos del estudio</h2>
                  <p className="mt-1 text-sm text-on-surface-variant">Se usan en la reserva online y en el mensaje de WhatsApp.</p>
                </div>

                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-primary">WhatsApp que recibe las reservas</span>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      value={settings.whatsappPhone ?? ''}
                      onChange={(event) => updateSettings((previous) => ({ ...previous, whatsappPhone: event.target.value }))}
                      className="min-w-0 flex-1 rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                      placeholder="5491112345678"
                    />
                    <a
                      href={buildWhatsAppWebUrl(getContactWhatsAppPhone(settings))}
                      target="_blank"
                      rel="noreferrer"
                      className="flex shrink-0 items-center rounded-xl border border-outline-variant bg-white px-4 text-sm font-medium text-primary no-underline"
                    >
                      Probar
                    </a>
                  </div>
                  <span className="mt-1 block text-xs text-on-surface-variant">
                    Con código de país y de área, sin el 0 ni el 15. Ejemplo para Buenos Aires: 54 9 11 1234-5678.
                  </span>
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-primary">Seña sugerida ($)</span>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      inputMode="numeric"
                      value={Number.isFinite(settings.depositAmount) && settings.depositAmount !== 0 ? settings.depositAmount : ''}
                      onChange={(event) => updateSettings((previous) => ({
                        ...previous,
                        depositAmount: event.target.value === '' ? 0 : Number(event.target.value),
                      }))}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                      placeholder="0"
                    />
                    <span className="mt-1 block text-xs text-on-surface-variant">Con 0 no se muestra la seña en la reserva.</span>
                  </label>

                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-primary">Alias para la seña</span>
                    <input
                      type="text"
                      autoComplete="off"
                      maxLength={MAX_DEPOSIT_ALIAS_LENGTH}
                      value={settings.depositAlias ?? ''}
                      onChange={(event) => updateSettings((previous) => ({ ...previous, depositAlias: event.target.value }))}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                      placeholder="mi.alias"
                    />
                  </label>
                </div>
              </section>

              <section className="space-y-4 border-t border-outline-variant pt-8">
                <div>
                  <h2 className="font-serif text-[18px] text-primary">Horario de atención</h2>
                  <p className="mt-1 text-sm text-on-surface-variant">
                    De lunes a sábado. Aplica a la reserva online y a la placa de Compartir.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-primary">Apertura</span>
                    <input
                      type="time"
                      step="900"
                      value={settings.availabilityStartTime ?? ''}
                      onChange={(event) => updateAvailabilityWindow({
                        startTime: event.target.value,
                        endTime: settings.availabilityEndTime ?? '',
                      })}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-primary">Cierre</span>
                    <input
                      type="time"
                      step="900"
                      value={settings.availabilityEndTime ?? ''}
                      onChange={(event) => updateAvailabilityWindow({
                        startTime: settings.availabilityStartTime ?? '',
                        endTime: event.target.value,
                      })}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                    />
                  </label>
                </div>
              </section>

              <section className="space-y-4 border-t border-outline-variant pt-8">
                <div>
                  <h2 className="font-serif text-[18px] text-primary">Nuestros trabajos</h2>
                  <p className="mt-1 text-sm text-on-surface-variant">
                    Son las fotos del inicio. Si no cargás ninguna, se muestran las fotos de los servicios.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium text-primary">Subir foto</span>
                    <input
                      type="file"
                      accept={IMAGE_ACCEPT}
                      disabled={galleryUploading || galleryIsFull}
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        event.target.value = '';
                        void uploadGalleryImage(file);
                      }}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-sm text-on-surface file:mr-3 file:rounded-lg file:border-0 file:bg-primary-container file:px-3 file:py-2 file:font-medium file:text-primary disabled:opacity-60"
                    />
                  </label>

                  <div>
                    <label htmlFor="gallery-link" className="mb-2 block text-sm font-medium text-primary">O agregar por link</label>
                    <div className="flex gap-2">
                      <input
                        id="gallery-link"
                        type="url"
                        value={galleryLinkDraft}
                        onChange={(event) => {
                          setGalleryLinkDraft(event.target.value);
                          setGalleryError('');
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addGalleryImageFromLink();
                          }
                        }}
                        className="min-w-0 flex-1 rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                        placeholder="https://..."
                      />
                      <button
                        type="button"
                        onClick={addGalleryImageFromLink}
                        disabled={!galleryLinkDraft.trim() || galleryIsFull}
                        className="shrink-0 rounded-xl bg-secondary-container px-4 text-sm font-medium text-on-secondary-container disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Agregar
                      </button>
                    </div>
                  </div>
                </div>

                {galleryUploading && <p className="text-sm text-on-surface-variant">Subiendo foto...</p>}
                {galleryError && <p role="alert" className="text-sm text-error">{galleryError}</p>}
                <p className="text-xs text-on-surface-variant">{galleryImages.length} de {MAX_GALLERY_IMAGES} fotos.</p>

                {galleryImages.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-outline-variant bg-white p-4 text-center text-sm text-on-surface-variant">
                    Todavía no cargaste fotos.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {galleryImages.map((image, index) => (
                      <div key={`${image.src}-${index}`} className="flex gap-3 rounded-xl border border-outline-variant bg-white p-3">
                        <img
                          src={image.src}
                          alt=""
                          className="h-20 w-20 shrink-0 rounded-lg border border-outline-variant object-cover"
                          referrerPolicy="no-referrer"
                          loading="lazy"
                        />
                        <div className="min-w-0 flex-1 space-y-2">
                          <label className="block">
                            <span className="sr-only">Descripción de la foto {index + 1}</span>
                            <input
                              type="text"
                              maxLength={80}
                              value={image.alt}
                              onChange={(event) => updateGalleryImage(index, 'alt', event.target.value)}
                              className="w-full rounded-xl border border-outline-variant bg-white px-3 py-2 text-sm text-on-surface focus:border-primary focus:ring-0"
                              placeholder="Descripción (ej.: Kapping rosa)"
                            />
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => moveGalleryImage(index, -1)}
                              disabled={index === 0}
                              className="rounded-lg border border-outline-variant px-3 py-1 text-xs font-medium text-on-surface-variant disabled:opacity-40"
                            >
                              Subir
                            </button>
                            <button
                              type="button"
                              onClick={() => moveGalleryImage(index, 1)}
                              disabled={index === galleryImages.length - 1}
                              className="rounded-lg border border-outline-variant px-3 py-1 text-xs font-medium text-on-surface-variant disabled:opacity-40"
                            >
                              Bajar
                            </button>
                            <button
                              type="button"
                              onClick={() => removeGalleryImage(index)}
                              className="rounded-lg bg-error-container px-3 py-1 text-xs font-medium text-error"
                            >
                              Quitar
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {tab === 'empleadas' && (
        <div className="space-y-6">
          <div className="rounded-[16px] border border-primary-container bg-background p-6 shadow-sm">
            <h2 className="mb-4 font-serif text-[18px] text-primary">{editingEmployeeId ? 'Editar empleada' : 'Nueva empleada'}</h2>
            <div className="space-y-4">
              {employeeSaveNotice && (
                <div role="status" className="rounded-xl border border-primary-container bg-primary-container px-4 py-3 text-sm text-primary">
                  {employeeSaveNotice}
                </div>
              )}
              {employeeSaveError && (
                <div role="alert" className="rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
                  {employeeSaveError}
                </div>
              )}
              <input
                type="text"
                aria-label="Nombre de la empleada"
                placeholder="Nombre de la empleada"
                maxLength={MAX_EMPLOYEE_NAME_LENGTH}
                value={employeeNameDraft}
                onChange={(event) => { setEmployeeNameDraft(event.target.value); setEmployeeSaveError(''); setEmployeeSaveNotice(''); }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void saveEmployee();
                  }
                }}
                className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
              />
              <div className="flex gap-3">
                <button type="button" onClick={() => void saveEmployee()} disabled={savingEmployee} className="rounded-xl bg-primary-dim px-6 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-60">
                  {savingEmployee ? 'Guardando...' : 'Guardar'}
                </button>
                {editingEmployeeId && (
                  <button type="button" onClick={resetEmployeeForm} className="rounded-xl bg-surface-container-highest px-6 py-2 font-medium text-on-surface">
                    Cancelar
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {employeeOptions.map((employee) => {
              const assignedServicesCount = services.filter((service) => getEmployeeIdWithFallback(service) === employee.id).length;
              const isDefaultEmployee = employee.id === DEFAULT_EMPLOYEE_ID;

              return (
                <div key={employee.id} className="flex items-center justify-between gap-4 rounded-[16px] border border-primary-container bg-background p-4">
                  <div>
                    <div className="mb-1 flex items-center gap-2">
                      <h3 className="font-sans text-[15px] font-medium text-primary">{employee.name}</h3>
                      {isDefaultEmployee && (
                        <span className="rounded bg-primary-container px-2 py-1 text-[10px] font-bold uppercase tracking-[1px] text-primary">Principal</span>
                      )}
                    </div>
                    <span className="text-[12px] font-light text-on-surface-variant">
                      {pluralize(assignedServicesCount, 'servicio asignado', 'servicios asignados')}
                    </span>
                  </div>
                  {!isDefaultEmployee && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        aria-label={`Editar a ${employee.name}`}
                        onClick={() => beginEmployeeEdit(employee)}
                        className="rounded-lg bg-primary-container p-2 text-primary-dim transition-colors hover:text-primary"
                      >
                        <span className="material-symbols-outlined text-[18px]">edit</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Eliminar a ${employee.name}`}
                        onClick={() => void deleteEmployee(employee)}
                        className="rounded-lg bg-error-container p-2 text-error"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'servicios' && (
        <div>
          <div className="mb-6 flex flex-wrap gap-4">
            <button
              type="button"
              onClick={() => { setEditingService(toEditingService()); setServiceSaveError(''); }}
              className="rounded-lg bg-primary px-6 py-2 font-medium text-on-primary"
            >
              + Nuevo servicio
            </button>
            {servicesLoaded && services.length === 0 && (
              <button
                type="button"
                onClick={() => void populateBaseData()}
                disabled={populatingBaseData}
                className="rounded-lg bg-secondary-container px-6 py-2 font-medium text-on-secondary-container shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
              >
                {populatingBaseData ? 'Cargando...' : 'Cargar catálogo base'}
              </button>
            )}
          </div>

          {serviceListError && (
            <div role="alert" className="mb-6 rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
              {serviceListError}
            </div>
          )}

          {editingService && (
            <div className="mb-8 rounded-[16px] border border-primary-container bg-background p-6 shadow-sm">
              <h3 className="mb-4 font-serif text-[18px] text-primary">{editingService.id ? 'Editar' : 'Nuevo'} servicio</h3>
              <div className="mb-4 space-y-4">
                {serviceSaveError && (
                  <div role="alert" className="rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
                    {serviceSaveError}
                  </div>
                )}
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-primary">Nombre</span>
                  <input
                    type="text"
                    placeholder="Ej.: Esmaltado"
                    maxLength={MAX_SERVICE_NAME_LENGTH}
                    value={editingService.name || ''}
                    onChange={(event) => { setEditingService({ ...editingService, name: event.target.value }); setServiceSaveError(''); }}
                    className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-primary">Atiende</span>
                  <select
                    value={editingService.employeeId || DEFAULT_EMPLOYEE_ID}
                    onChange={(event) => {
                      const selectedEmployee = findEmployee(event.target.value) || DEFAULT_EMPLOYEE;
                      setEditingService({
                        ...editingService,
                        employeeId: selectedEmployee.id,
                        employeeName: selectedEmployee.name,
                      });
                      setServiceSaveError('');
                    }}
                    className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                  >
                    {employeeOptions.map((employee) => (
                      <option key={employee.id} value={employee.id}>{employee.name}</option>
                    ))}
                  </select>
                </label>
                <div className="flex gap-4">
                  <label className="block w-1/2">
                    <span className="mb-2 block text-sm font-medium text-primary">Duración (min)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Ej.: 35"
                      value={editingService.durationMinutes || ''}
                      onChange={(event) => { setEditingService({ ...editingService, durationMinutes: event.target.value }); setServiceSaveError(''); }}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                    />
                  </label>
                  <label className="block w-1/2">
                    <span className="mb-2 block text-sm font-medium text-primary">Precio ($)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Ej.: 5000"
                      value={editingService.price || ''}
                      onChange={(event) => { setEditingService({ ...editingService, price: event.target.value }); setServiceSaveError(''); }}
                      className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingService.isActive ?? true}
                    onChange={(event) => setEditingService({ ...editingService, isActive: event.target.checked })}
                    className="rounded text-primary focus:ring-primary"
                  />
                  <span className="text-sm">Activo (se puede reservar)</span>
                </label>
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => void saveService()} disabled={savingService} className="rounded-xl bg-primary-dim px-6 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-60">
                  {savingService ? 'Guardando...' : 'Guardar'}
                </button>
                <button type="button" onClick={() => { setEditingService(null); setServiceSaveError(''); }} className="rounded-xl bg-surface-container-highest px-6 py-2 font-medium text-on-surface">
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {servicesLoaded && services.length === 0 && (
            <p className="mb-4 rounded-xl border border-outline-variant bg-white p-4 text-center text-on-surface-variant">
              Todavía no hay servicios. Creá uno o cargá el catálogo base.
            </p>
          )}

          <div className="space-y-4">
            {sortedServices.map((service) => (
              <div key={service.id} className="flex items-center justify-between gap-4 rounded-[16px] border border-primary-container bg-background p-4">
                <div className="min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <h3 className="font-sans text-[15px] font-medium text-primary">{service.name}</h3>
                    {!service.isActive && (
                      <span className="rounded bg-surface-container-highest px-2 py-1 text-[10px] font-bold uppercase tracking-[1px] text-on-surface-variant">Oculto</span>
                    )}
                  </div>
                  <p className="text-[12px] font-light text-on-surface-variant">Atiende: {resolveEmployeeName(employeeOptions, service)}</p>
                  <span className="text-[12px] font-light text-on-surface-variant">
                    {formatDuration(service.durationMinutes)} · {formatCurrency(service.price)}
                  </span>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    aria-label={`Editar ${service.name}`}
                    onClick={() => { setEditingService(toEditingService(service)); setServiceSaveError(''); }}
                    className="rounded-lg bg-primary-container p-2 text-primary-dim transition-colors hover:text-primary"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Eliminar ${service.name}`}
                    onClick={() => void deleteService(service)}
                    className="rounded-lg bg-error-container p-2 text-error"
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          {services.length > 0 && (
            <div className="mt-8 rounded-[16px] border border-primary-container bg-background p-6 shadow-sm">
              <h3 className="mb-4 font-serif text-[18px] text-primary">Imágenes por servicio</h3>
              {serviceImageNotice && (
                <div role="status" className="mb-4 rounded-xl border border-primary-container bg-primary-container px-4 py-3 text-sm text-primary">
                  {serviceImageNotice}
                </div>
              )}

              <div className="divide-y divide-outline-variant border-y border-outline-variant">
                {sortedServices.map((service) => {
                  const draft = serviceImageDrafts[service.id] || getInitialImageDraft(service);
                  const savedImageUrl = (service.imageUrl || '').trim();
                  const previewUrl = draft.mode === 'url' ? draft.url.trim() : savedImageUrl;
                  const showPreview = isValidHttpUrl(previewUrl);
                  const isSaving = savingImageFor === service.id;
                  const saveLabel = draft.mode === 'upload'
                    ? (isSaving ? 'Subiendo...' : 'Subir y guardar')
                    : (isSaving ? 'Guardando...' : 'Guardar imagen');

                  return (
                    <div key={service.id} className="py-5">
                      <div className="flex flex-col gap-4 md:flex-row md:items-start">
                        <div className="h-28 w-full shrink-0 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-highest md:h-24 md:w-28">
                          {showPreview ? (
                            <img src={previewUrl} alt={service.name} className="h-full w-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-on-surface-variant">
                              <span className="material-symbols-outlined text-[32px]">image</span>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-3">
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <h4 className="font-sans text-[15px] font-medium text-primary">{service.name}</h4>
                              <p className="text-[12px] text-on-surface-variant">{formatDuration(service.durationMinutes)} · {formatCurrency(service.price)}</p>
                            </div>
                            <div className="inline-flex w-full rounded-xl border border-outline-variant bg-white p-1 sm:w-auto">
                              <button
                                type="button"
                                onClick={() => updateServiceImageDraft(service.id, { mode: 'url', file: null })}
                                className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all sm:flex-none ${draft.mode === 'url' ? 'bg-primary-container text-primary' : 'text-on-surface-variant'}`}
                              >
                                Link
                              </button>
                              <button
                                type="button"
                                onClick={() => updateServiceImageDraft(service.id, { mode: 'upload' })}
                                className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-all sm:flex-none ${draft.mode === 'upload' ? 'bg-primary-container text-primary' : 'text-on-surface-variant'}`}
                              >
                                Subir foto
                              </button>
                            </div>
                          </div>

                          {draft.mode === 'url' ? (
                            <input
                              type="url"
                              aria-label={`Link de la imagen de ${service.name}`}
                              value={draft.url}
                              onChange={(event) => updateServiceImageDraft(service.id, { url: event.target.value })}
                              className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-on-surface focus:border-primary focus:ring-0"
                              placeholder="https://..."
                            />
                          ) : (
                            <div className="space-y-2">
                              <input
                                type="file"
                                aria-label={`Foto de ${service.name}`}
                                accept={IMAGE_ACCEPT}
                                onChange={(event) => updateServiceImageDraft(service.id, { file: event.target.files?.[0] || null })}
                                className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3 text-sm text-on-surface file:mr-4 file:rounded-lg file:border-0 file:bg-primary-container file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary"
                              />
                              {draft.file && (
                                <p className="text-xs text-on-surface-variant">{draft.file.name}</p>
                              )}
                            </div>
                          )}

                          {serviceImageErrors[service.id] && (
                            <div role="alert" className="rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
                              {serviceImageErrors[service.id]}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => void saveServiceImage(service)}
                            disabled={isSaving}
                            className="w-full rounded-xl bg-primary-dim px-6 py-3 font-medium text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                          >
                            {saveLabel}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'turnos' && (
        <div className="space-y-4">
          <div className="rounded-[16px] border border-primary-container bg-background p-5 shadow-sm">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="font-serif text-[20px] text-primary">Turnos del día</h2>
                <p className="mt-1 text-sm text-on-surface-variant">
                  {pluralize(selectedDateAppointments.length, 'turno', 'turnos')} para el {selectedAppointmentsDateLabel}.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="inline-flex items-center rounded-xl border border-outline-variant bg-white p-1">
                  <button
                    type="button"
                    aria-label="Día anterior"
                    onClick={() => changeSelectedAppointmentsDate(shiftDateKey(selectedAppointmentsDate, -1))}
                    className="rounded-lg px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-highest"
                  >
                    <span className="material-symbols-outlined align-middle text-[18px]">chevron_left</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => changeSelectedAppointmentsDate(getTodayDateKey())}
                    className="rounded-lg px-3 py-2 text-sm font-medium text-primary hover:bg-primary-container"
                  >
                    Hoy
                  </button>
                  <button
                    type="button"
                    aria-label="Día siguiente"
                    onClick={() => changeSelectedAppointmentsDate(shiftDateKey(selectedAppointmentsDate, 1))}
                    className="rounded-lg px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-highest"
                  >
                    <span className="material-symbols-outlined align-middle text-[18px]">chevron_right</span>
                  </button>
                </div>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-primary">Fecha</span>
                  <input
                    type="date"
                    value={selectedAppointmentsDate}
                    onChange={(event) => changeSelectedAppointmentsDate(event.target.value || getTodayDateKey())}
                    className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                  />
                </label>
              </div>
            </div>
          </div>

          {appointmentActionError && (
            <div role="alert" className="rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
              {appointmentActionError}
            </div>
          )}

          {selectedDateAppointments.map((appointment) => {
            const isEditing = editingAppointmentId === appointment.id && editingAppointmentDraft !== null;
            const draft = isEditing ? editingAppointmentDraft : null;
            const draftService = draft ? resolveDraftService(draft, appointment) : null;
            const draftEmployee = draft ? resolveDraftEmployee(draft, appointment) : null;
            const selectedServiceMissing = Boolean(draft && draftService && !services.some((service) => service.id === draft.serviceId));
            const selectedEmployeeMissing = Boolean(draft && draftEmployee && !employeeOptions.some((employee) => employee.id === draft.employeeId));
            const draftKeepsService = Boolean(draft && draft.serviceId === appointment.serviceId);
            const draftDuration = draftService ? (draftKeepsService ? appointment.durationMinutes : draftService.durationMinutes) : null;
            const draftPrice = draftService ? (draftKeepsService ? appointment.price : draftService.price) : null;
            const draftEndTime = draft && draftDuration && isValidTimeValue(draft.startTime)
              ? addMinutesToTime(draft.startTime, draftDuration)
              : null;
            const isUpdating = updatingAppointmentId === appointment.id;

            return (
              <div key={appointment.id} className={`rounded-[16px] border p-4 ${appointment.status === 'pending' ? 'border-outline-variant bg-background shadow-sm' : appointment.status === 'confirmed' ? 'border-primary-dim bg-primary-container' : 'border-transparent bg-surface-container-highest opacity-80'}`}>
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <p className="font-serif text-[18px] tracking-tight text-primary">{appointment.clientFirstName} {appointment.clientLastName}</p>
                    <p className="text-[13px] font-medium text-on-surface-variant">{appointment.serviceName}</p>
                    <p className="text-[12px] text-on-surface-variant">Atiende: {resolveEmployeeName(employeeOptions, appointment)}</p>
                  </div>
                  <div className="md:text-right">
                    <p className="text-[14px] font-bold text-primary">{formatDateKeyShort(appointment.date)}</p>
                    <p className="text-[12px] font-medium text-on-surface-variant">{appointment.startTime} a {appointment.endTime}</p>
                    <p className="text-[12px] text-on-surface-variant">
                      {formatCurrency(appointment.price)}
                      {appointment.depositAmount > 0 ? ` · Seña ${formatCurrency(appointment.depositAmount)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <span className="w-fit rounded bg-white px-2 py-1 text-[10px] font-bold uppercase tracking-[2px] text-primary">
                    {APPOINTMENT_STATUS_LABELS[appointment.status]}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(['pending', 'confirmed', 'cancelled'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => void actAppt(appointment.id, status)}
                        disabled={appointment.status === status || isUpdating}
                        className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${appointment.status === status ? 'border border-outline-variant bg-white text-on-surface' : status === 'confirmed' ? 'bg-primary-dim text-white hover:opacity-90' : status === 'cancelled' ? 'border border-outline-variant bg-white text-on-surface hover:bg-surface-container-highest' : 'bg-secondary-container text-on-secondary-container hover:opacity-90'}`}
                      >
                        {APPOINTMENT_STATUS_LABELS[status]}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => (isEditing ? resetAppointmentEditor() : beginAppointmentEdit(appointment))}
                      className="rounded-lg bg-primary-container px-4 py-2 text-xs font-medium text-primary transition-opacity hover:opacity-90"
                    >
                      {isEditing ? 'Cerrar' : 'Editar'}
                    </button>
                  </div>
                </div>

                {isEditing && draft && (
                  <div className="mt-4 space-y-4 border-t border-outline-variant pt-4">
                    {appointmentSaveError && (
                      <div role="alert" className="rounded-xl border border-error-container bg-error-container px-4 py-3 text-sm text-error">
                        {appointmentSaveError}
                      </div>
                    )}

                    <div className="grid gap-4 md:grid-cols-2">
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-primary">Nombre</span>
                        <input
                          type="text"
                          maxLength={MAX_CLIENT_NAME_LENGTH}
                          value={draft.clientFirstName}
                          onChange={(event) => updateAppointmentDraft({ clientFirstName: event.target.value })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-primary">Apellido</span>
                        <input
                          type="text"
                          maxLength={MAX_CLIENT_NAME_LENGTH}
                          value={draft.clientLastName}
                          onChange={(event) => updateAppointmentDraft({ clientLastName: event.target.value })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        />
                      </label>
                      <label className="block md:col-span-2">
                        <span className="mb-2 block text-sm font-medium text-primary">Servicio</span>
                        <select
                          value={draft.serviceId}
                          onChange={(event) => updateAppointmentDraft({ serviceId: event.target.value })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        >
                          {selectedServiceMissing && draftService && (
                            <option value={draft.serviceId}>{draftService.name} (fuera del catálogo)</option>
                          )}
                          {sortedServices.map((service) => (
                            <option key={service.id} value={service.id}>{service.name}{service.isActive ? '' : ' (oculto)'}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-primary">Atiende</span>
                        <select
                          value={draft.employeeId}
                          onChange={(event) => updateAppointmentDraft({ employeeId: event.target.value })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        >
                          {selectedEmployeeMissing && draftEmployee && (
                            <option value={draft.employeeId}>{draftEmployee.name} (ya no está en Empleadas)</option>
                          )}
                          {employeeOptions.map((employee) => (
                            <option key={employee.id} value={employee.id}>{employee.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-primary">Estado</span>
                        <select
                          value={draft.status}
                          onChange={(event) => updateAppointmentDraft({ status: event.target.value as Appointment['status'] })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        >
                          {(['pending', 'confirmed', 'cancelled'] as const).map((status) => (
                            <option key={status} value={status}>{APPOINTMENT_STATUS_LABELS[status]}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-primary">Fecha</span>
                        <input
                          type="date"
                          value={draft.date}
                          onChange={(event) => updateAppointmentDraft({ date: event.target.value })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-primary">Hora de inicio</span>
                        <input
                          type="time"
                          step={900}
                          value={draft.startTime}
                          onChange={(event) => updateAppointmentDraft({ startTime: event.target.value })}
                          className="w-full rounded-xl border border-outline-variant bg-white px-4 py-3"
                        />
                      </label>
                    </div>

                    {draftDuration !== null && draftEndTime && (
                      <div className="rounded-xl border border-outline-variant bg-white px-4 py-3 text-sm text-on-surface-variant">
                        Termina a las <span className="font-medium text-on-surface">{draftEndTime}</span> · {formatDuration(draftDuration)} · {formatCurrency(draftPrice)}
                        {!draftKeepsService && <span className="block text-xs">Al cambiar el servicio se actualizan el precio y la duración.</span>}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => void saveAppointment()}
                        disabled={savingAppointment}
                        className="rounded-xl bg-primary-dim px-6 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingAppointment ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                      <button
                        type="button"
                        onClick={resetAppointmentEditor}
                        className="rounded-xl bg-surface-container-highest px-6 py-2 font-medium text-on-surface"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {selectedDateAppointments.length === 0 && (
            <p className="rounded-xl border border-outline-variant bg-white p-4 text-center text-on-surface-variant">
              No hay turnos para el {selectedAppointmentsDateLabel}.
            </p>
          )}
        </div>
      )}
    </Layout>
  );
}
