import { describe, expect, it } from 'vitest';
import type { StudioSettings } from '../types';
import {
  buildSettingsDocument,
  DEFAULT_DEPOSIT_ALIAS,
  DEFAULT_WHATSAPP_PHONE,
  getAvailabilityWindow,
  getContactWhatsAppPhone,
  getEmployeeAvailabilityWindow,
  getSettingsIssues,
  getSettingsKey,
  normalizeStudioSettings,
} from './studioSettings';

const LEGACY_MARKER_ALT = '__mini_milagros_share_settings_v1__';

const legacyMarker = (settings: Partial<StudioSettings>) => ({
  alt: LEGACY_MARKER_ALT,
  src: `data:application/json,${encodeURIComponent(JSON.stringify(settings))}`,
});

const baseSettings = (overrides: Partial<StudioSettings> = {}): Partial<StudioSettings> => ({
  depositAmount: 5000,
  updatedAt: '2026-12-01T10:00:00.000Z',
  galleryImages: [{ src: 'https://example.com/a.jpg', alt: 'Kapping' }],
  ...overrides,
});

describe('normalizeStudioSettings', () => {
  it('usa valores por defecto si no hay documento', () => {
    const settings = normalizeStudioSettings(null);

    expect(settings.depositAmount).toBe(0);
    expect(settings.galleryImages).toEqual([]);
    expect(settings.whatsappPhone).toBe(DEFAULT_WHATSAPP_PHONE);
    expect(settings.depositAlias).toBe(DEFAULT_DEPOSIT_ALIAS);
    expect(getAvailabilityWindow(null)).toEqual({ startTime: '08:00', endTime: '19:00' });
  });

  it('migra los ajustes de Compartir guardados en el marcador viejo (el marcador gana)', () => {
    const settings = normalizeStudioSettings(baseSettings({
      availabilityStartTime: '09:00',
      shareBackgroundOverlayOpacity: 10,
      galleryImages: [
        { src: 'https://example.com/a.jpg', alt: 'Kapping' },
        legacyMarker({
          availabilityStartTime: '10:00',
          availabilityEndTime: '20:30',
          shareBackgroundImageUrl: 'https://example.com/fondo.jpg',
          shareBackgroundImageSourceType: 'url',
          shareBackgroundOverlayOpacity: 50,
        }),
      ],
    }));

    expect(settings.availabilityStartTime).toBe('10:00');
    expect(settings.availabilityEndTime).toBe('20:30');
    expect(settings.shareBackgroundImageUrl).toBe('https://example.com/fondo.jpg');
    expect(settings.shareBackgroundOverlayOpacity).toBe(50);
    expect(settings.galleryImages).toEqual([{ src: 'https://example.com/a.jpg', alt: 'Kapping' }]);
  });

  it('normaliza el WhatsApp a solo números', () => {
    expect(normalizeStudioSettings({ ...baseSettings(), whatsappPhone: '+54 9 11 3924-4063' }).whatsappPhone)
      .toBe('5491139244063');
  });

  it('vuelve al horario por defecto si el guardado es inválido', () => {
    expect(getAvailabilityWindow({ ...baseSettings(), availabilityStartTime: '20:00', availabilityEndTime: '10:00' }))
      .toEqual({ startTime: '08:00', endTime: '19:00' });
  });
});

describe('buildSettingsDocument', () => {
  it('guarda campos reales y nunca el marcador viejo', () => {
    const document = buildSettingsDocument(baseSettings({
      galleryImages: [
        { src: 'https://example.com/a.jpg', alt: 'Kapping' },
        legacyMarker({ shareBackgroundOverlayOpacity: 40 }),
      ],
    }));

    expect(document.galleryImages).toEqual([{ src: 'https://example.com/a.jpg', alt: 'Kapping' }]);
    expect(JSON.stringify(document)).not.toContain(LEGACY_MARKER_ALT);
    expect(document.shareBackgroundOverlayOpacity).toBe(40);
  });

  it('no incluye valores undefined ni campos de fondo vacíos', () => {
    const document = buildSettingsDocument(baseSettings());

    expect(Object.values(document).every((value) => value !== undefined)).toBe(true);
    expect(document).not.toHaveProperty('shareBackgroundImageUrl');
    expect(document).not.toHaveProperty('shareBackgroundImageSourceType');
    expect(document).not.toHaveProperty('shareBackgroundImageStoragePath');
  });

  it('permite una galería vacía', () => {
    expect(buildSettingsDocument(baseSettings({ galleryImages: [] })).galleryImages).toEqual([]);
  });

  it('guarda los días cerrados solo si hay alguno (sin cierres pasa las reglas viejas)', () => {
    expect(buildSettingsDocument(baseSettings())).not.toHaveProperty('closedDays');
    expect(buildSettingsDocument(baseSettings({ closedDays: [] }))).not.toHaveProperty('closedDays');

    const document = buildSettingsDocument(baseSettings({
      closedDays: [{ date: '2026-12-26', employeeId: 'ana' }, { date: '2026-12-24' }, { date: '2026-12-24' }],
    }));

    expect(document.closedDays).toEqual([{ date: '2026-12-24' }, { date: '2026-12-26', employeeId: 'ana' }]);
  });

  it('guarda los horarios cerrados con su horario', () => {
    const document = buildSettingsDocument(baseSettings({
      closedDays: [{ date: '2026-12-28', startTime: '14:00', endTime: '16:00' }],
    }));

    expect(document.closedDays).toEqual([{ date: '2026-12-28', startTime: '14:00', endTime: '16:00' }]);
  });
});

describe('getEmployeeAvailabilityWindow', () => {
  it('suma al horario los días y horarios cerrados del estudio y de esa empleada', () => {
    const settings = baseSettings({
      availabilityStartTime: '09:00',
      availabilityEndTime: '18:00',
      closedDays: [
        { date: '2026-12-24' },
        { date: '2026-12-26', employeeId: 'ana' },
        { date: '2026-12-28', startTime: '14:00', endTime: '16:00' },
        { date: '2026-12-29', employeeId: 'ana', startTime: '09:00', endTime: '11:00' },
      ],
    });

    expect(getEmployeeAvailabilityWindow(settings, 'ana')).toEqual({
      startTime: '09:00',
      endTime: '18:00',
      closedDates: ['2026-12-24', '2026-12-26'],
      closedRanges: [
        { date: '2026-12-28', startTime: '14:00', endTime: '16:00' },
        { date: '2026-12-29', startTime: '09:00', endTime: '11:00' },
      ],
    });
    expect(getEmployeeAvailabilityWindow(settings, 'milagros')).toMatchObject({
      closedDates: ['2026-12-24'],
      closedRanges: [{ date: '2026-12-28', startTime: '14:00', endTime: '16:00' }],
    });
    expect(getEmployeeAvailabilityWindow(null, 'milagros')).toMatchObject({ closedDates: [], closedRanges: [] });
  });
});

describe('getSettingsKey', () => {
  it('ignora updatedAt', () => {
    expect(getSettingsKey(baseSettings({ updatedAt: 'a' }))).toBe(getSettingsKey(baseSettings({ updatedAt: 'b' })));
  });

  it('cambia si cambia el contenido', () => {
    expect(getSettingsKey(baseSettings())).not.toBe(getSettingsKey(baseSettings({ depositAmount: 6000 })));
  });

  it('cambia al cerrar un día y no distingue una lista vacía de una ausente', () => {
    expect(getSettingsKey(baseSettings())).not.toBe(getSettingsKey(baseSettings({ closedDays: [{ date: '2026-12-24' }] })));
    expect(getSettingsKey(baseSettings())).toBe(getSettingsKey(baseSettings({ closedDays: [] })));
  });
});

describe('getSettingsIssues', () => {
  it('no informa problemas con valores válidos', () => {
    expect(getSettingsIssues(normalizeStudioSettings(baseSettings()))).toEqual({ errors: [], warnings: [] });
  });

  it('bloquea el guardado con horario, WhatsApp, seña o links inválidos', () => {
    expect(getSettingsIssues(baseSettings({ availabilityStartTime: '19:00', availabilityEndTime: '08:00' })).errors).toHaveLength(1);
    expect(getSettingsIssues(baseSettings({ whatsappPhone: '1234' })).errors).toHaveLength(1);
    expect(getSettingsIssues(baseSettings({ depositAmount: -1 })).errors).toHaveLength(1);
    expect(getSettingsIssues(baseSettings({ shareBackgroundImageUrl: 'fondo.jpg' })).errors).toHaveLength(1);
    expect(getSettingsIssues(baseSettings({ galleryImages: [{ src: 'ftp://x', alt: '' }] })).errors).toHaveLength(1);
  });

  it('los horarios de la placa fuera del horario de atención son solo una advertencia', () => {
    const issues = getSettingsIssues(baseSettings({
      availabilityStartTime: '08:00',
      availabilityEndTime: '18:00',
      shareSlotTimes: ['08:00', '18:00'],
    }));

    expect(issues.errors).toEqual([]);
    expect(issues.warnings).toHaveLength(1);
    expect(issues.warnings[0]).toContain('18hs');
  });
});

describe('getContactWhatsAppPhone', () => {
  it('usa el número guardado si es válido y si no el de respaldo', () => {
    expect(getContactWhatsAppPhone({ whatsappPhone: '5491112345678' })).toBe('5491112345678');
    expect(getContactWhatsAppPhone({ whatsappPhone: '12' })).toBe(DEFAULT_WHATSAPP_PHONE);
    expect(getContactWhatsAppPhone(null)).toBe(DEFAULT_WHATSAPP_PHONE);
  });
});
