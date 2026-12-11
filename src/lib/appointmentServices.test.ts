import { describe, expect, it } from 'vitest';
import type { Service } from '../types';
import {
  buildBookingPath,
  combineServices,
  getAddServiceBlock,
  getAddServiceBlockReason,
  getAppointmentServiceNames,
  getAppointmentServices,
  MAX_SERVICES_PER_APPOINTMENT,
  parseServiceIdsParam,
  pickCombinableServices,
} from './appointmentServices';

const service = (overrides: Partial<Service> & { id: string }): Service => ({
  name: `Servicio ${overrides.id}`,
  durationMinutes: 30,
  price: 1000,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const semi = service({ id: 'semi', name: 'Semipermanente', durationMinutes: 35, price: 25000 });
const cejas = service({ id: 'cejas', name: 'Cejas', durationMinutes: 35, price: 30000 });
const pies = service({ id: 'pies', name: 'Belleza de pies + spa', durationMinutes: 35, price: 27000, employeeId: 'milagros' });
const masajes = service({ id: 'masajes', name: 'Masajes', durationMinutes: 60, price: 35000, employeeId: 'mariel', employeeName: 'Mariel' });
const oculto = service({ id: 'oculto', isActive: false });
const catalog = [semi, cejas, pies, masajes, oculto];

describe('dirección de la reserva', () => {
  it('lee uno o varios servicios, sin vacíos ni repetidos', () => {
    expect(parseServiceIdsParam('semi')).toEqual(['semi']);
    expect(parseServiceIdsParam('semi,cejas, pies ,,semi')).toEqual(['semi', 'cejas', 'pies']);
    expect(parseServiceIdsParam(undefined)).toEqual([]);
    expect(parseServiceIdsParam('')).toEqual([]);
  });

  it('corta en el tope de servicios por turno', () => {
    expect(parseServiceIdsParam('a,b,c,d,e,f')).toHaveLength(MAX_SERVICES_PER_APPOINTMENT);
  });

  it('arma la dirección con los servicios en orden', () => {
    expect(buildBookingPath(['semi'])).toBe('/reservar/semi');
    expect(buildBookingPath(['semi', 'cejas'])).toBe('/reservar/semi,cejas');
    expect(parseServiceIdsParam(buildBookingPath(['semi', 'cejas']).replace('/reservar/', ''))).toEqual(['semi', 'cejas']);
  });
});

describe('pickCombinableServices', () => {
  it('respeta el orden elegido y descarta los que no existen o están ocultos', () => {
    expect(pickCombinableServices(catalog, ['cejas', 'no-existe', 'oculto', 'semi'])).toEqual([cejas, semi]);
  });

  it('solo combina servicios de la misma empleada que el primero', () => {
    // Sin empleada asignada atiende Milagros, igual que los que la tienen explícita.
    expect(pickCombinableServices(catalog, ['semi', 'masajes', 'pies'])).toEqual([semi, pies]);
    expect(pickCombinableServices(catalog, ['masajes', 'semi'])).toEqual([masajes]);
  });

  it('no supera el tope', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((id) => service({ id }));
    expect(pickCombinableServices(many, many.map((entry) => entry.id))).toHaveLength(MAX_SERVICES_PER_APPOINTMENT);
  });
});

describe('getAddServiceBlock', () => {
  it('permite sumar un servicio de la misma empleada', () => {
    expect(getAddServiceBlock([semi], cejas)).toBeNull();
  });

  it('explica por qué no se puede sumar', () => {
    expect(getAddServiceBlock([semi], semi)).toBe('selected');
    expect(getAddServiceBlock([semi], masajes)).toBe('employee');
    expect(getAddServiceBlock(['a', 'b', 'c', 'd'].map((id) => service({ id })), cejas)).toBe('limit');
  });
});

describe('getAddServiceBlockReason', () => {
  it('no pone reparos si se puede sumar, si ya está elegido o si es el primero', () => {
    expect(getAddServiceBlockReason([semi], cejas)).toBe('');
    expect(getAddServiceBlockReason([semi], semi)).toBe('');
    expect(getAddServiceBlockReason([], masajes, 30)).toBe('');
  });

  it('avisa quién atiende cuando es de otra profesional', () => {
    expect(getAddServiceBlockReason([semi], masajes)).toBe('Atiende Mariel: se reserva en otro turno.');
    // Sin empleada asignada atiende Milagros.
    expect(getAddServiceBlockReason([masajes], semi)).toBe('Atiende Milagros: se reserva en otro turno.');
  });

  it('avisa el tope de servicios por turno', () => {
    const four = ['a', 'b', 'c', 'd'].map((id) => service({ id }));
    expect(getAddServiceBlockReason(four, cejas)).toBe(`Hasta ${MAX_SERVICES_PER_APPOINTMENT} servicios por turno.`);
  });

  it('avisa cuando todo junto no entra en la jornada', () => {
    // 35 + 35 minutos: entran justo en 70, no en 69.
    expect(getAddServiceBlockReason([semi], cejas, 70)).toBe('');
    expect(getAddServiceBlockReason([semi], cejas, 69)).toBe('No entra en el mismo día junto con lo que ya elegiste.');
  });
});

describe('combineServices', () => {
  it('con un solo servicio deja el turno como siempre, sin detalle', () => {
    expect(combineServices([semi])).toEqual({
      serviceId: 'semi',
      serviceName: 'Semipermanente',
      durationMinutes: 35,
      price: 25000,
    });
  });

  it('con varios suma duración y precio y guarda el detalle', () => {
    expect(combineServices([semi, cejas])).toEqual({
      serviceId: 'semi',
      serviceName: 'Semipermanente + Cejas',
      durationMinutes: 70,
      price: 55000,
      services: [
        { id: 'semi', name: 'Semipermanente', durationMinutes: 35, price: 25000 },
        { id: 'cejas', name: 'Cejas', durationMinutes: 35, price: 30000 },
      ],
    });
  });

  it('no arrastra campos del catálogo al detalle', () => {
    const [detail] = combineServices([pies, semi]).services ?? [];
    expect(Object.keys(detail).sort()).toEqual(['durationMinutes', 'id', 'name', 'price']);
  });
});

describe('getAppointmentServices', () => {
  const single = { serviceId: 'semi', serviceName: 'Semipermanente', durationMinutes: 35, price: 25000 };

  it('un turno de un servicio (o uno viejo) devuelve ese servicio', () => {
    expect(getAppointmentServices(single)).toEqual([
      { id: 'semi', name: 'Semipermanente', durationMinutes: 35, price: 25000 },
    ]);
  });

  it('un turno combinado devuelve su detalle', () => {
    const combined = combineServices([semi, cejas]);
    expect(getAppointmentServices(combined)).toEqual(combined.services);
    expect(getAppointmentServiceNames(combined)).toEqual(['Semipermanente', 'Cejas']);
  });

  it('ignora un detalle incompleto o mal guardado', () => {
    const broken = { ...single, services: [{ id: 'semi' }, null] as never };
    expect(getAppointmentServiceNames(broken)).toEqual(['Semipermanente']);
  });
});
