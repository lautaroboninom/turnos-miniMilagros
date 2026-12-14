export const DEFAULT_EMPLOYEE_ID = 'milagros';
export const DEFAULT_EMPLOYEE_NAME = 'Milagros';

export interface Employee {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Service {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
  isActive: boolean;
  createdAt: string;
  employeeId?: string;
  employeeName?: string;
  imageUrl?: string;
  imageSourceType?: 'url' | 'upload';
  imageStoragePath?: string;
  imageUpdatedAt?: string;
  /** Lugar en la lista (0 = primero), elegido arrastrando en el panel. Sin él, va al final por nombre. */
  sortOrder?: number;
}

/** Un servicio dentro de un turno combinado, con los valores del momento de reservar. */
export interface AppointmentService {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface Appointment {
  id: string;
  /** En un turno combinado, el primer servicio. */
  serviceId: string;
  /** En un turno combinado, los nombres unidos con " + ". */
  serviceName: string;
  /** Duración total del turno. */
  durationMinutes: number;
  /** Precio total del turno. */
  price: number;
  /** Detalle de un turno combinado (dos o más servicios seguidos). Un turno de un solo servicio no lo lleva. */
  services?: AppointmentService[];
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  clientFirstName: string;
  clientLastName: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  depositAmount: number;
  createdAt: string;
  employeeId?: string;
  employeeName?: string;
}

export type PaymentAdjustment = 'normal' | 'discount' | 'pay_later' | 'prior_debt';

/** Datos de cobro real y seña de un turno (guardados en `appointmentPrivate`, solo admin). */
export interface AppointmentBilling {
  /** Monto de seña realmente cobrado (0 si no abonó seña). */
  depositPaidAmount: number;
  /** Fecha YYYY-MM-DD en que se cobró realmente la seña ('' si no hay seña cobrada). */
  depositPaidDate: string;
  /** Monto cobrado al trabajar el turno; null si todavía no se registró el cobro. */
  servicePaidAmount: number | null;
  /** Fecha YYYY-MM-DD en que se cobró el turno ('' si no se registró; por defecto la fecha del turno). */
  servicePaidDate: string;
  /** Motivo o tipo de ajuste sobre el cobro del turno. */
  paymentAdjustment: PaymentAdjustment;
  /** Aclaración libre (descuento aplicado, deuda saldada, cuándo paga, etc.). */
  paymentNotes: string;
  /** Fecha YYYY-MM-DD del turno asociado. */
  appointmentDate: string;
  /** Mayor fecha YYYY-MM-DD entre el turno y sus cobros, para consultas por rango. */
  lastBillingDate: string;
}

/** Resumen que la reserva pública le pasa a la pantalla de confirmación. */
export interface ReservationSummary {
  clientFirstName: string;
  serviceName: string;
  /** Un nombre por servicio, si el turno combina varios. */
  serviceNames?: string[];
  employeeName: string;
  dateLabel: string;
  startTime: string;
  durationMinutes: number;
  price: number;
  depositAmount: number;
  depositAlias: string;
}

export interface GalleryImage {
  src: string;
  alt: string;
}

export type ShareBackgroundImageSourceType = 'library' | 'url' | 'upload';

/**
 * Cierre puntual: la web no ofrece turnos. Sin `employeeId` vale para todo el estudio;
 * sin horario cierra el día entero, y con `startTime` y `endTime`, solo ese horario.
 */
export interface ClosedDay {
  date: string; // YYYY-MM-DD
  employeeId?: string;
  /** Desde qué hora (HH:mm) está cerrado. Va siempre junto con `endTime`. */
  startTime?: string;
  /** Hasta qué hora (HH:mm): a esa hora ya se vuelve a atender. */
  endTime?: string;
}

export interface StudioSettings {
  depositAmount: number;
  updatedAt: string;
  galleryImages?: GalleryImage[];
  shareSlotTimes?: string[];
  availabilityStartTime?: string;
  availabilityEndTime?: string;
  /** Días u horarios cerrados puntuales (además de los domingos), elegidos desde Turnos. */
  closedDays?: ClosedDay[];
  shareBackgroundImageUrl?: string;
  shareBackgroundImageSourceType?: ShareBackgroundImageSourceType;
  shareBackgroundImageStoragePath?: string;
  shareBackgroundOverlayOpacity?: number;
  /** WhatsApp del estudio, solo números con código de país (ej. 5491112345678). */
  whatsappPhone?: string;
  /** Alias para transferir la seña. */
  depositAlias?: string;
}
