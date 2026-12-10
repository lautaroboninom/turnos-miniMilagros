import { addMinutesToTime } from './availability';
import { capitalize, formatCurrency } from './format';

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

/** Un renglón por servicio: en un turno combinado se leen mejor que el nombre unido. */
const buildServiceLines = (serviceName: string, serviceNames?: readonly string[]) => {
  const names = (serviceNames ?? []).map((name) => name.trim()).filter(Boolean);
  return (names.length > 1 ? names : [serviceName.trim()]).map((name) => `✨ *${name}*`);
};

export type ReservationMessageInput = {
  clientName: string;
  clientPhone?: string;
  serviceName: string;
  /** Un nombre por servicio, si el turno combina varios. */
  serviceNames?: readonly string[];
  employeeName?: string;
  dateLabel: string;
  startTime: string;
  durationMinutes: number;
  price: number;
  depositAmount: number;
  depositAlias?: string;
};

/**
 * Mensaje que la clienta le manda al estudio al reservar. Está en primera persona porque sale
 * de su WhatsApp, y los datos van uno por renglón con un ícono, para leerlos de un vistazo.
 * Los *asteriscos* son negrita en WhatsApp.
 */
export const buildReservationMessage = ({
  clientName,
  clientPhone,
  serviceName,
  serviceNames,
  employeeName,
  dateLabel,
  startTime,
  durationMinutes,
  price,
  depositAmount,
  depositAlias = '',
}: ReservationMessageInput) => {
  const hasDuration = Number.isFinite(durationMinutes) && durationMinutes > 0;
  const timeRange = hasDuration ? `${startTime} a ${addMinutesToTime(startTime, durationMinutes)} hs` : `${startTime} hs`;

  const details = [
    ...buildServiceLines(serviceName, serviceNames),
    `📅 *${capitalize(dateLabel.trim())}*`,
    `⏰ *${timeRange}*`,
  ];
  if (employeeName?.trim()) details.push(`👩 Me atiende ${employeeName.trim()}`);
  details.push(`💰 Total: ${formatCurrency(price)}`);
  if (clientPhone?.trim()) details.push(`📱 Mi celu: ${clientPhone.trim()}`);

  const deposit = formatCurrency(depositAmount);
  const alias = depositAlias.trim();
  const closing = depositAmount > 0
    ? [
      alias
        ? `Para confirmarlo te transfiero la seña de *${deposit}* al alias *${alias}* y te mando el comprobante por acá 🧾`
        : `Para confirmarlo, ¿me pasás el alias para transferirte la seña de *${deposit}*? 🧾`,
      '',
      '¡Gracias! 🌸',
    ]
    : ['¿Me lo confirmás? ¡Gracias! 🌸'];

  return [
    '¡Hola, MiniMilagros! 💖',
    `Soy *${clientName.trim()}* y acabo de reservar mi turno por la web:`,
    '',
    ...details,
    '',
    ...closing,
  ].join('\n');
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
  /** Un nombre por servicio, si el turno combina varios. */
  serviceNames?: readonly string[];
  dateLabel: string;
  startTime: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  depositAmount?: number;
  depositAlias?: string;
};

/**
 * Mensaje prearmado para escribirle a la clienta desde el panel. Habla quien escribe desde el
 * estudio ("te escribo") y los datos del turno van uno por renglón, igual que en la reserva.
 */
export const buildClientMessage = ({
  clientFirstName,
  serviceName,
  serviceNames,
  dateLabel,
  startTime,
  status,
  depositAmount = 0,
  depositAlias = '',
}: ClientMessageInput) => {
  const name = clientFirstName.trim();
  const greeting = `¡Hola${name ? `, ${name}` : ''}! 💖 Te escribo de MiniMilagros`;
  const service = serviceName.trim();
  const date = dateLabel.trim();

  if (status === 'cancelled') {
    return [
      `${greeting} por tu turno de *${service}* del *${date}* a las *${startTime} hs*, que quedó cancelado.`,
      '',
      '¿Querés que te busque otro día y horario? 📅',
    ].join('\n');
  }

  const details = [
    ...buildServiceLines(service, serviceNames),
    `📅 *${capitalize(date)}*`,
    `⏰ *${startTime} hs*`,
  ];

  if (status === 'confirmed') {
    return [`${greeting} para recordarte tu turno:`, '', ...details, '', '¡Te esperamos! 🌸'].join('\n');
  }

  const deposit = formatCurrency(depositAmount);
  const alias = depositAlias.trim();
  const closing = depositAmount > 0
    ? [
      alias
        ? `Para dejarlo confirmado te pido una seña de *${deposit}*. Te paso mi alias: *${alias}*\nCuando transfieras, mandame el comprobante por acá 🧾`
        : `Para dejarlo confirmado te pido una seña de *${deposit}*. Ahora te paso mi alias 🧾`,
      '',
      '¡Gracias! 🌸',
    ]
    : ['¿Me confirmás que venís? 🌸'];

  return [`${greeting} por tu turno:`, '', ...details, '', ...closing].join('\n');
};
