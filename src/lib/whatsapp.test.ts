import { describe, expect, it } from 'vitest';
import {
  buildClientMessage,
  buildReservationMessage,
  buildWhatsAppRedirectPath,
  buildWhatsAppWebUrl,
  isValidClientPhone,
  isValidWhatsAppPhone,
  normalizeWhatsAppPhone,
  toWhatsAppNumber,
} from './whatsapp';

const reservation = {
  clientName: 'Ana Pérez',
  serviceName: 'Kapping',
  employeeName: 'Milagros',
  dateLabel: 'martes 8 de diciembre',
  startTime: '10:00',
  durationMinutes: 60,
  price: 7000,
  depositAmount: 2000,
};

/** Pasa los espacios especiales del formato de moneda a espacios comunes, sin tocar los saltos de línea. */
const plain = (text: string) => text.replace(/[^\S\n]/g, ' ');

describe('teléfono', () => {
  it('deja solo números y valida el largo', () => {
    expect(normalizeWhatsAppPhone('+54 9 (11) 3924-4063')).toBe('5491139244063');
    expect(isValidWhatsAppPhone('+54 9 11 3924-4063')).toBe(true);
    expect(isValidWhatsAppPhone('1234')).toBe(false);
    expect(isValidWhatsAppPhone(undefined)).toBe(false);
  });
});

describe('buildReservationMessage', () => {
  it('habla en primera persona y pone cada dato en su renglón', () => {
    const message = buildReservationMessage({ ...reservation, clientPhone: '11 2345 6789', depositAlias: 'mini.milagros' });

    expect(plain(message).split('\n')).toEqual([
      '¡Hola, MiniMilagros! 💖',
      'Soy *Ana Pérez* y acabo de reservar mi turno por la web:',
      '',
      '✨ *Kapping*',
      '📅 *Martes 8 de diciembre*',
      '⏰ *10:00 a 11:00 hs*',
      '👩 Me atiende Milagros',
      '💰 Total: $ 7.000',
      '📱 Mi celu: 11 2345 6789',
      '',
      'Para confirmarlo te transfiero la seña de *$ 2.000* al alias *mini.milagros* y te mando el comprobante por acá 🧾',
      '',
      '¡Gracias! 🌸',
    ]);
  });

  it('pide el alias si no está configurado', () => {
    expect(plain(buildReservationMessage(reservation))).toContain('¿me pasás el alias para transferirte la seña de *$ 2.000*? 🧾');
  });

  it('sin seña pide que le confirmen el turno', () => {
    const message = buildReservationMessage({ ...reservation, depositAmount: 0 });
    expect(message).not.toContain('seña');
    expect(message).toContain('¿Me lo confirmás? ¡Gracias! 🌸');
  });

  it('omite los renglones opcionales que no tiene', () => {
    const message = buildReservationMessage({ ...reservation, employeeName: ' ', clientPhone: '' });
    expect(message).not.toContain('Me atiende');
    expect(message).not.toContain('Mi celu');
  });

  it('en un turno combinado pone un renglón por servicio y el horario completo', () => {
    const message = buildReservationMessage({
      ...reservation,
      serviceName: 'Semipermanente + Belleza de pies + spa',
      serviceNames: ['Semipermanente', 'Belleza de pies + spa'],
      durationMinutes: 70,
      price: 52000,
    });

    expect(plain(message).split('\n').slice(3, 9)).toEqual([
      '✨ *Semipermanente*',
      '✨ *Belleza de pies + spa*',
      '📅 *Martes 8 de diciembre*',
      '⏰ *10:00 a 11:10 hs*',
      '👩 Me atiende Milagros',
      '💰 Total: $ 52.000',
    ]);
  });

  it('con un solo nombre en la lista usa el nombre del servicio', () => {
    const message = buildReservationMessage({ ...reservation, serviceNames: ['Kapping'] });
    expect(message.match(/✨/g)).toHaveLength(1);
    expect(message).toContain('✨ *Kapping*');
  });
});

describe('links', () => {
  it('arma el link de wa.me con el texto codificado', () => {
    expect(buildWhatsAppWebUrl('+54 9 11 1234-5678', 'Hola & chau')).toBe('https://wa.me/5491112345678?text=Hola%20%26%20chau');
    expect(buildWhatsAppWebUrl('5491112345678')).toBe('https://wa.me/5491112345678');
  });

  it('arma la ruta interna de redirección', () => {
    const path = buildWhatsAppRedirectPath('5491112345678', 'Hola\nchau');
    const params = new URLSearchParams(path.split('?')[1]);

    expect(path.startsWith('/redirigir-whatsapp?')).toBe(true);
    expect(params.get('phone')).toBe('5491112345678');
    expect(params.get('text')).toBe('Hola\nchau');
  });

  it('conserva emojis, negritas y saltos de línea en los links', () => {
    const text = buildReservationMessage(reservation);
    const redirectParams = new URLSearchParams(buildWhatsAppRedirectPath('5491112345678', text).split('?')[1]);
    const webUrl = new URL(buildWhatsAppWebUrl('5491112345678', text));

    expect(redirectParams.get('text')).toBe(text);
    expect(webUrl.searchParams.get('text')).toBe(text);
  });
});

describe('teléfono de la clienta', () => {
  it('pide al menos 10 números', () => {
    expect(isValidClientPhone('11 2345-6789')).toBe(true);
    expect(isValidClientPhone('2345-6789')).toBe(false);
  });

  it('convierte números argentinos al formato de wa.me', () => {
    expect(toWhatsAppNumber('11 2345-6789')).toBe('5491123456789');
    expect(toWhatsAppNumber('011 15 2345-6789')).toBe('5491123456789');
    expect(toWhatsAppNumber('0351 15 234-5678')).toBe('5493512345678');
    expect(toWhatsAppNumber('+54 9 11 2345 6789')).toBe('5491123456789');
    expect(toWhatsAppNumber('+54 11 2345 6789')).toBe('5491123456789');
    expect(toWhatsAppNumber('2966 15 12-3456')).toBe('5492966123456');
    expect(toWhatsAppNumber('+34 612 345 678')).toBe('34612345678');
  });
});

describe('buildClientMessage', () => {
  const base = {
    clientFirstName: 'Ana',
    serviceName: 'Kapping',
    dateLabel: 'martes 8 de diciembre',
    startTime: '10:00',
  };

  it('pide la seña si el turno está pendiente', () => {
    const message = buildClientMessage({ ...base, status: 'pending', depositAmount: 2000, depositAlias: 'mini.milagros' });

    expect(plain(message).split('\n')).toEqual([
      '¡Hola, Ana! 💖 Te escribo de MiniMilagros por tu turno:',
      '',
      '✨ *Kapping*',
      '📅 *Martes 8 de diciembre*',
      '⏰ *10:00 hs*',
      '',
      'Para dejarlo confirmado te pido una seña de *$ 2.000*. Te paso mi alias: *mini.milagros*',
      'Cuando transfieras, mandame el comprobante por acá 🧾',
      '',
      '¡Gracias! 🌸',
    ]);
  });

  it('avisa que pasa los datos si no hay alias', () => {
    expect(plain(buildClientMessage({ ...base, status: 'pending', depositAmount: 2000 }))).toContain('te pido una seña de *$ 2.000*. Ahora te paso mi alias 🧾');
  });

  it('pregunta si viene cuando no hay seña', () => {
    expect(buildClientMessage({ ...base, status: 'pending' })).toContain('¿Me confirmás que venís? 🌸');
  });

  it('recuerda el turno si está confirmado', () => {
    const message = buildClientMessage({ ...base, status: 'confirmed' });

    expect(message).toContain('Te escribo de MiniMilagros para recordarte tu turno:');
    expect(message).toContain('⏰ *10:00 hs*');
    expect(message.endsWith('¡Te esperamos! 🌸')).toBe(true);
  });

  it('en un turno combinado nombra cada servicio en su renglón', () => {
    const message = buildClientMessage({
      ...base,
      serviceName: 'Kapping + Cejas',
      serviceNames: ['Kapping', 'Cejas'],
      status: 'confirmed',
    });

    expect(message.split('\n').slice(2, 6)).toEqual([
      '✨ *Kapping*',
      '✨ *Cejas*',
      '📅 *Martes 8 de diciembre*',
      '⏰ *10:00 hs*',
    ]);
  });

  it('ofrece otro horario si el turno se canceló', () => {
    const message = buildClientMessage({ ...base, status: 'cancelled' });

    expect(message).toContain('por tu turno de *Kapping* del *martes 8 de diciembre* a las *10:00 hs*, que quedó cancelado.');
    expect(message).toContain('¿Querés que te busque otro día y horario? 📅');
  });
});
