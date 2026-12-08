import { describe, expect, it } from 'vitest';
import {
  buildReservationMessage,
  buildWhatsAppRedirectPath,
  buildWhatsAppWebUrl,
  isValidWhatsAppPhone,
  normalizeWhatsAppPhone,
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
