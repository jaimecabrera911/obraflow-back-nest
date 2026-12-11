/** Fotografía del levantamiento sin el contenido binario (SurveyPhotoResponse de Go). */
export interface SurveyPhotoResponse {
  id: string;
  dealId: string;
  area: string;
  caption: string | null;
  contentType: string;
  fileSize: number;
  createdAt: string;
}

/** Levantamiento técnico de un trato (TechnicalSurveyResponse de Go). */
export interface TechnicalSurveyResponse {
  dealId: string;
  /** Fecha YYYY-MM-DD tal cual la devuelve PostgreSQL (to_char). */
  visitDate: string | null;
  notes: string | null;
  photos: SurveyPhotoResponse[];
  updatedAt: string | null;
}

/** Datos validados de PUT. undefined = no tocar, null = NULL, valor = valor. */
export interface UpsertSurveyInput {
  visitDate?: string | null;
  notes?: string | null;
  moveToSiteVisit: boolean;
}

/** Fotografía validada y lista para guardar. */
export interface SurveyPhotoInput {
  area: string;
  caption: string | null;
  contentType: string;
  data: Buffer;
}

/** Contenido de una fotografía para la descarga. */
export interface SurveyPhotoFile {
  contentType: string;
  data: Buffer;
}
