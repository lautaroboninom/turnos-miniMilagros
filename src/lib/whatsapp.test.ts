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

describe('teléfono', () => {
  it('deja solo números y valida el largo', () => {
    expect(normalizeWhatsAppPhone('+54 9 (11) 3924-4063')).toBe('5491139244063');
    expect(isValidWhatsAppPhone('+54 9 11 3924-4063')).toBe(true);
    expect(isValidWhatsAppPhone('1234')).toBe(false);
    expect(isValidWhatsAppPhone(undefined)).toBe(false);
  });
});

describe('buildReservationMessage', () => {
  it('incluye los datos de la reserva', () => {
    const message = buildReservationMessage(reservation).replace(/\s/g, ' ');

    expect(message).toContain('Cliente: Ana Pérez');
    expect(message).toContain('Servicio: Kapping');
    expect(message).toContain('Atiende: Milagros');
    expect(message).toContain('Fecha: martes 8 de diciembre');
    expect(message).toContain('Horario: 10:00 hs');
    expect(message).toContain('Duración: 1 h');
    expect(message).toContain('Total: $ 7.000');
    expect(message).toContain('Seña sugerida: $ 2.000');
  });

  it('no menciona la seña si es 0', () => {
    expect(buildReservationMessage({ ...reservation, depositAmount: 0 })).not.toContain('Seña');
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
    const message = buildClientMessage({ ...base, status: 'pending', depositAmount: 2000, depositAlias: 'mini.milagros' }).replace(/\s/g, ' ');
    expect(message).toContain('¡Hola Ana!');
    expect(message).toContain('seña de $ 2.000 al alias mini.milagros');
  });

  it('recuerda el turno si está confirmado', () => {
    expect(buildClientMessage({ ...base, status: 'confirmed' })).toContain('para recordarte tu turno de Kapping el martes 8 de diciembre a las 10:00 hs');
  });
});
