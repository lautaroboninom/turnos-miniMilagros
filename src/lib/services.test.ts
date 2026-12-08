import { describe, expect, it } from 'vitest';
import { getNextSortOrder, getSortOrderUpdates, sortServices } from './services';

const service = (id: string, name: string, sortOrder?: number) => ({ id, name, sortOrder });
const names = (list: Array<{ name: string }>) => list.map((entry) => entry.name);

describe('sortServices', () => {
  it('sin orden elegido, ordena por nombre (con acentos y sin distinguir mayúsculas)', () => {
    const list = [service('a', 'Soft gel'), service('b', 'esculpidas'), service('c', 'Alisado'), service('d', 'Ésmaltado')];
    expect(names(sortServices(list))).toEqual(['Alisado', 'esculpidas', 'Ésmaltado', 'Soft gel']);
  });

  it('respeta el orden elegido y deja al final, por nombre, los que no tienen lugar', () => {
    const list = [
      service('a', 'Alisado'),
      service('b', 'Kapping', 1),
      service('c', 'Masajes'),
      service('d', 'Soft gel', 0),
      service('e', 'Belleza de pies'),
    ];
    expect(names(sortServices(list))).toEqual(['Soft gel', 'Kapping', 'Alisado', 'Belleza de pies', 'Masajes']);
  });

  it('ignora lugares inválidos y desempata por nombre', () => {
    const list = [service('a', 'Masajes', 2), service('b', 'Kapping', 2), service('c', 'Alisado', Number.NaN)];
    expect(names(sortServices(list))).toEqual(['Kapping', 'Masajes', 'Alisado']);
  });

  it('no modifica la lista original', () => {
    const list = [service('a', 'B'), service('b', 'A')];
    sortServices(list);
    expect(names(list)).toEqual(['B', 'A']);
  });
});

describe('getSortOrderUpdates', () => {
  it('la primera vez le da lugar a todos', () => {
    const list = [service('a', 'Alisado'), service('b', 'Kapping'), service('c', 'Masajes')];
    expect(getSortOrderUpdates(list, ['c', 'a', 'b'])).toEqual([
      { id: 'c', sortOrder: 0 },
      { id: 'a', sortOrder: 1 },
      { id: 'b', sortOrder: 2 },
    ]);
  });

  it('solo cambia los que se movieron', () => {
    const list = [service('a', 'A', 0), service('b', 'B', 1), service('c', 'C', 2), service('d', 'D', 3)];
    // "C" pasa al segundo lugar: "B" baja uno; "A" y "D" quedan igual.
    expect(getSortOrderUpdates(list, ['a', 'c', 'b', 'd'])).toEqual([
      { id: 'c', sortOrder: 1 },
      { id: 'b', sortOrder: 2 },
    ]);
  });

  it('acomoda los lugares salteados (por ejemplo, después de borrar uno)', () => {
    const list = [service('a', 'A', 0), service('c', 'C', 2), service('d', 'D', 3)];
    expect(getSortOrderUpdates(list, ['a', 'c', 'd'])).toEqual([
      { id: 'c', sortOrder: 1 },
      { id: 'd', sortOrder: 2 },
    ]);
  });

  it('pone al final los servicios que faltan en el orden nuevo e ignora los que ya no existen', () => {
    const list = [service('a', 'A', 0), service('b', 'B', 1), service('n', 'Nuevo')];
    expect(getSortOrderUpdates(list, ['b', 'borrado', 'a'])).toEqual([
      { id: 'b', sortOrder: 0 },
      { id: 'a', sortOrder: 1 },
      { id: 'n', sortOrder: 2 },
    ]);
  });

  it('no devuelve nada si el orden no cambia', () => {
    const list = [service('a', 'A', 0), service('b', 'B', 1)];
    expect(getSortOrderUpdates(list, ['a', 'b'])).toEqual([]);
  });
});

describe('getNextSortOrder', () => {
  it('manda el servicio nuevo al final', () => {
    expect(getNextSortOrder([service('a', 'A', 0), service('b', 'B', 4), service('c', 'C')])).toBe(5);
  });

  it('sin orden elegido no le da lugar (sigue el orden por nombre)', () => {
    expect(getNextSortOrder([service('a', 'A'), service('b', 'B')])).toBeNull();
    expect(getNextSortOrder([])).toBeNull();
  });
});
