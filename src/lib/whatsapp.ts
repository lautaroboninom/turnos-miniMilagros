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

/** Teléfono de la clienta: entre 10 y 15 números (con código de área). */
export const isValidClientPhone = (value: unknown) => /^[0-9]{10,15}$/.test(normalizeWhatsAppPhone(value));

/**
 * Convierte un teléfono argentino como lo escribe la gente (011 15 2345-6789, 11 2345 6789,
 * +54 11 ...) al formato que usa wa.me (549 + código de área + número). Si no lo reconoce,
 * lo devuelve solo con números.
 */
export const toWhatsAppNumber = (value: unknown) => {
  let digits = normalizeWhatsAppPhone(value);
  if (digits.startsWith('00')) digits = digits.slice(2);

  if (digits.startsWith('54')) {
    const rest = digits.slice(2).replace(/^0/, '');
    if (rest.startsWith('9')) return `54${rest}`;
    digits = rest;
  }

  digits = digits.replace(/^0/, '');

  // Código de área (2 a 4 números) + 15 + número local: se quita el 15.
  if (digits.length === 12) {
    const areaLength = digits.startsWith('11') ? 2 : [3, 4, 2].find((length) => digits.slice(length, length + 2) === '15');
    if (areaLength && digits.slice(areaLength, areaLength + 2) === '15') {
      digits = digits.slice(0, areaLength) + digits.slice(areaLength + 2);
    }
  }

  return digits.length === 10 ? `549${digits}` : digits;
};

export type ClientMessageInput = {
  clientFirstName: string;
  serviceName: string;
  dateLabel: string;
  startTime: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  depositAmount?: number;
  depositAlias?: string;
};

/** Mensaje prearmado para escribirle a la clienta desde el panel. */
export const buildClientMessage = ({
  clientFirstName,
  serviceName,
  dateLabel,
  startTime,
  status,
  depositAmount = 0,
  depositAlias = '',
}: ClientMessageInput) => {
  const greeting = `¡Hola ${clientFirstName.trim()}! Te escribimos de MiniMilagros`;
  const turn = `tu turno de ${serviceName} el ${dateLabel} a las ${startTime} hs`;

  if (status === 'pending') {
    const lines = [`${greeting} por ${turn}.`];
    if (depositAmount > 0) {
      lines.push(`Para confirmarlo te pedimos una seña de ${formatCurrency(depositAmount)}${depositAlias.trim() ? ` al alias ${depositAlias.trim()}` : ''}.`);
    } else {
      lines.push('¿Nos confirmás que venís?');
    }
    return lines.join('\n');
  }

  if (status === 'confirmed') return `${greeting} para recordarte ${turn}. ¡Te esperamos!`;

  return `${greeting} por ${turn}.`;
};
