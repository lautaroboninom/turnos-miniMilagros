import { describe, expect, it } from 'vitest';
import { getImageFileError, getScaledSize, makeSafePathSegment } from './images';

describe('getScaledSize', () => {
  it('achica manteniendo la proporción', () => {
    expect(getScaledSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200, scaled: true });
    expect(getScaledSize(3000, 4000, 800)).toEqual({ width: 600, height: 800, scaled: true });
  });

  it('nunca agranda una imagen chica', () => {
    expect(getScaledSize(640, 480, 1600)).toEqual({ width: 640, height: 480, scaled: false });
  });
});

describe('getImageFileError', () => {
  const fileOfSize = (bytes: number, type = 'image/jpeg') => (
    new File([new Uint8Array(bytes)], 'foto.jpg', { type })
  );

  it('acepta fotos grandes de celular (se achican antes de subir)', () => {
    expect(getImageFileError(fileOfSize(12 * 1024 * 1024))).toBe('');
  });

  it('rechaza formatos no soportados y archivos enormes', () => {
    expect(getImageFileError(fileOfSize(10, 'image/gif'))).toContain('JPG, PNG o WEBP');
    expect(getImageFileError(fileOfSize(26 * 1024 * 1024))).toContain('25 MB');
  });
});

describe('makeSafePathSegment', () => {
  it('limpia tildes y símbolos para el nombre del archivo', () => {
    expect(makeSafePathSegment('Uñas esculpidas ✨ (francés)')).toBe('unas-esculpidas-frances');
    expect(makeSafePathSegment('***', 'servicio')).toBe('servicio');
  });
});
