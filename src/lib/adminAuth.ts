import type { User } from 'firebase/auth';

// Mantener sincronizado con firestore.rules y storage.rules (función isAdmin).
// Estos emails no se muestran en pantalla.
export const ADMIN_EMAILS = ['milagrosisas34@gmail.com', 'lautaroboninom@gmail.com'] as const;
export const ADMIN_ACCESS_ERROR_CODE = 'auth/admin-email-not-authorized';
export const ADMIN_ACCESS_ERROR_MESSAGE = 'Esta cuenta no tiene permisos para entrar al panel de gestión.';

const ADMIN_EMAIL_SET = new Set<string>(ADMIN_EMAILS);

export const normalizeEmail = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

export const isAdminEmail = (value: string | null | undefined) => ADMIN_EMAIL_SET.has(normalizeEmail(value));

export const isAdminUser = (user: Pick<User, 'email'> | null | undefined) => isAdminEmail(user?.email);
