import { describe, expect, it } from 'vitest';
import {
  SURVEY_PHOTO_MAX_BYTES,
  UpsertSurveySchema,
  detectSurveyPhotoType,
  validateSurveyPhotoUpload,
} from './surveys.schemas.js';

const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(8),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.alloc(4),
]);

/** multer entrega el cuerpo de campos sin prototipo, así que lo simulamos igual. */
function multerFields(values: Record<string, string>): Record<string, string> {
  return Object.assign(Object.create(null) as Record<string, string>, values);
}

describe('UpsertSurveySchema (PUT /crm/deals/:dealId/survey)', () => {
  it('fecha mal formada -> issue visitDate con el mensaje de longitud o de calendario de Go', () => {
    // "25-11-2026" tiene 10 bytes: pasa el primer filtro y falla el de calendario, como en Go.
    const result = UpsertSurveySchema.safeParse({ visitDate: '25-11-2026' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(['visitDate']);
      expect(result.error.issues[0].message).toBe(
        'La fecha de visita debe tener formato YYYY-MM-DD válido',
      );
    }
  });

  it('longitud distinta de 10 -> mensaje de formato', () => {
    const result = UpsertSurveySchema.safeParse({ visitDate: '2026-1-5' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe(
        'La fecha de visita debe tener formato YYYY-MM-DD',
      );
    }
  });

  it('fecha inexistente (30 de febrero) falla el calendario', () => {
    const result = UpsertSurveySchema.safeParse({ visitDate: '2026-02-30' });
    expect(result.success).toBe(false);
  });

  it('fecha válida se conserva; vacía o null = NULL; ausente = no tocar', () => {
    expect(
      UpsertSurveySchema.parse({ visitDate: ' 2026-11-25 ' }).visitDate,
    ).toBe('2026-11-25');
    expect(UpsertSurveySchema.parse({ visitDate: '' }).visitDate).toBeNull();
    expect(UpsertSurveySchema.parse({ visitDate: null }).visitDate).toBeNull();
    expect(UpsertSurveySchema.parse({}).visitDate).toBeUndefined();
  });

  it('notas: se recortan, y vacías tras el recorte son NULL', () => {
    expect(UpsertSurveySchema.parse({ notes: '  <p>Notas</p>  ' }).notes).toBe(
      '<p>Notas</p>',
    );
    expect(UpsertSurveySchema.parse({ notes: '   ' }).notes).toBeNull();
  });

  it('notas por encima de 100000 caracteres -> mensaje de Go', () => {
    const result = UpsertSurveySchema.safeParse({ notes: 'x'.repeat(100_001) });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe(
        'Las notas del levantamiento superan el límite permitido',
      );
    }
  });

  it('moveToSiteVisit ausente es false', () => {
    expect(UpsertSurveySchema.parse({}).moveToSiteVisit).toBe(false);
    expect(
      UpsertSurveySchema.parse({ moveToSiteVisit: true }).moveToSiteVisit,
    ).toBe(true);
  });
});

describe('detectSurveyPhotoType', () => {
  it('reconoce JPEG, PNG y WebP por firma', () => {
    expect(detectSurveyPhotoType(JPEG)).toBe('image/jpeg');
    expect(detectSurveyPhotoType(PNG)).toBe('image/png');
    expect(detectSurveyPhotoType(WEBP)).toBe('image/webp');
  });

  it('rechaza texto, GIF y firmas truncadas', () => {
    expect(detectSurveyPhotoType(Buffer.from('not-an-image'))).toBeNull();
    expect(detectSurveyPhotoType(Buffer.from('GIF89a'))).toBeNull();
    expect(detectSurveyPhotoType(Buffer.from([0xff, 0xd8]))).toBeNull();
  });
});

describe('validateSurveyPhotoUpload (POST /crm/deals/:dealId/survey/photos)', () => {
  it('texto plano como fichero -> issue file con el formato permitido', () => {
    const result = validateSurveyPhotoUpload(
      multerFields({ area: 'Cocina', caption: 'Prueba' }),
      { buffer: Buffer.from('not-an-image') },
    );
    expect(result).toEqual({
      ok: false,
      issues: [
        {
          path: 'file',
          message:
            'Formato de imagen no válido; solo se permite JPEG, PNG o WebP',
        },
      ],
    });
  });

  it('área fuera de catálogo -> issue area', () => {
    const result = validateSurveyPhotoUpload(
      multerFields({ area: 'Terraza', caption: 'Prueba' }),
      { buffer: JPEG },
    );
    expect(result).toEqual({
      ok: false,
      issues: [
        {
          path: 'area',
          message: 'El área debe ser Cocina, Baño, Pisos, Fachada o General',
        },
      ],
    });
  });

  it('JPEG válido -> ok con el tipo detectado y el área', () => {
    const result = validateSurveyPhotoUpload(
      multerFields({ area: ' Cocina ', caption: 'Estado actual - Cocina' }),
      { buffer: JPEG },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        area: 'Cocina',
        caption: 'Estado actual - Cocina',
        contentType: 'image/jpeg',
        data: JPEG,
      });
    }
  });

  it('caption vacío es null; más de 255 runas -> issue caption', () => {
    const empty = validateSurveyPhotoUpload(
      multerFields({ area: 'Pisos', caption: '   ' }),
      {
        buffer: PNG,
      },
    );
    expect(empty.ok && empty.value.caption).toBeNull();

    const long = validateSurveyPhotoUpload(
      multerFields({ area: 'Pisos', caption: 'x'.repeat(256) }),
      {
        buffer: PNG,
      },
    );
    expect(long).toEqual({
      ok: false,
      issues: [
        {
          path: 'caption',
          message: 'La descripción de la foto no puede superar 255 caracteres',
        },
      ],
    });
  });

  it('sin campos ni fichero: area, caption omitido y file obligatoria, en ese orden', () => {
    const result = validateSurveyPhotoUpload(multerFields({}), undefined);
    expect(result).toEqual({
      ok: false,
      issues: [
        {
          path: 'area',
          message: 'El área debe ser Cocina, Baño, Pisos, Fachada o General',
        },
        { path: 'file', message: 'La fotografía es obligatoria' },
      ],
    });
  });

  it('fichero vacío -> "La fotografía está vacía"', () => {
    const result = validateSurveyPhotoUpload(
      multerFields({ area: 'General' }),
      {
        buffer: Buffer.alloc(0),
      },
    );
    expect(result).toEqual({
      ok: false,
      issues: [{ path: 'file', message: 'La fotografía está vacía' }],
    });
  });

  it('fichero por encima de 2 MB -> "La imagen no puede superar 2 MB"', () => {
    const result = validateSurveyPhotoUpload(
      multerFields({ area: 'General' }),
      {
        buffer: Buffer.concat([JPEG, Buffer.alloc(SURVEY_PHOTO_MAX_BYTES)]),
      },
    );
    expect(result).toEqual({
      ok: false,
      issues: [{ path: 'file', message: 'La imagen no puede superar 2 MB' }],
    });
  });
});
