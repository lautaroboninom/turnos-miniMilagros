import { formatCurrency, formatDuration } from './format';

export const normalizeWhatsAppPhone = (value: unknown) => (
  typeof value === 'string' ? value.replace(/\D/g, '') : ''
);

export const isValidWhatsAppPhone = (value: unknown) => /^[0-9]{8,15}$/.test(normalizeWhatsAppPhone(value));

export const buildWhatsAppWebUrl = (phone: string, text = '') => {
  const normalizedPhone = normalizeWhatsAppPhone(phone);
  return text
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${normalizedPhone}`;
};

export const buildWhatsAppAppUrl = (phone: string, text = '') => {
  const normalizedPhone = normalizeWhatsAppPhone(phone);
  return text
    ? `whatsapp://send?phone=${normalizedPhone}&text=${encodeURIComponent(text)}`
    : `whatsapp://send?phone=${normalizedPhone}`;
};

/** Ruta interna que abre WhatsApp con el mensaje armado. */
export const buildWhatsAppRedirectPath = (phone: string, text: string) => {
  const search = new URLSearchParams({
    phone: normalizeWhatsAppPhone(phone),
    text,
  });

  return `/redirigir-whatsapp?${search.toString()}`;
};

export type ReservationMessageInput = {
  clientName: string;
  clientPhone?: string;
  serviceName: string;
  employeeName?: string;
  dateLabel: string;
  startTime: string;
  durationMinutes: number;
  price: number;
  depositAmount: number;
};

export const buildReservationMessage = ({
  clientName,
  clientPhone,
  serviceName,
  employeeName,
  dateLabel,
  startTime,
  durationMinutes,
  price,
  depositAmount,
}: ReservationMessageInput) => {
  const lines = [
    '¡Hola MiniMilagros! Te llegó una nueva reserva.',
    '',
    `Cliente: ${clientName.trim()}`,
  ];

  if (clientPhone?.trim()) lines.push(`Teléfono: ${clientPhone.trim()}`);

  lines.push(`Servicio: ${serviceName}`);
  if (employeeName?.trim()) lines.push(`Atiende: ${employeeName.trim()}`);
  lines.push(
    `Fecha: ${dateLabel}`,
    `Horario: ${startTime} hs`,
    `Duración: ${formatDuration(durationMinutes)}`,
    `Total: ${formatCurrency(price)}`,
  );

  if (depositAmount > 0) lines.push(`Seña sugerida: ${formatCurrency(depositAmount)}`);

  return lines.join('\n');
};
