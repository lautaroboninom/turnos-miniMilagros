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

export interface Appointment {
  id: string;
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  price: number;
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

/** Resumen que la reserva pública le pasa a la pantalla de confirmación. */
export interface ReservationSummary {
  clientFirstName: string;
  serviceName: string;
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

export interface StudioSettings {
  depositAmount: number;
  updatedAt: string;
  galleryImages?: GalleryImage[];
  shareSlotTimes?: string[];
  availabilityStartTime?: string;
  availabilityEndTime?: string;
  shareBackgroundImageUrl?: string;
  shareBackgroundImageSourceType?: ShareBackgroundImageSourceType;
  shareBackgroundImageStoragePath?: string;
  shareBackgroundOverlayOpacity?: number;
  /** WhatsApp del estudio, solo números con código de país (ej. 5491112345678). */
  whatsappPhone?: string;
  /** Alias para transferir la seña. */
  depositAlias?: string;
}
