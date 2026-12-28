/** Foto de avance. `url` es una ruta relativa, sin el prefijo /api/v1, igual que en Go. */
export interface PhotoResponse {
  id: string;
  logId: string;
  url: string;
  caption: string;
  createdAt: string;
}

/** Entrada de bitácora (DailyLogResponse de Go). */
export interface DailyLogResponse {
  id: string;
  projectId: string;
  date: string;
  weather: string;
  officialsCount: number;
  helpersCount: number;
  totalWorkers: number;
  downtimeHours: number;
  downtimeReason: string;
  notes: string;
  visibleToClient: boolean;
  authorName: string;
  authorRole: string;
  photos: PhotoResponse[];
  createdAt: string;
  /** Entrada generada por un acta de entrega; no se edita ni se borra. */
  deliveryActId: string | null;
  deliveryActNumber: string | null;
}

export interface PhotoFile {
  contentType: string;
  data: Buffer;
}

/** Entrada ya normalizada (SaveDailyLogInput de Go tras normalizeDailyLogInput). */
export interface NormalizedDailyLogInput {
  date: string;
  weather: string;
  officialsCount: number;
  helpersCount: number;
  downtimeHours: number;
  downtimeReason: string;
  notes: string;
  visibleToClient: boolean | null;
  authorName: string;
  authorRole: string;
}

/** Fila de `project_daily_logs` (SELECT de Go). `date` llega como texto `YYYY-MM-DD` por to_char. */
export interface DailyLogRow {
  id: string;
  project_id: string;
  log_date: string;
  weather: string;
  officials_count: number;
  helpers_count: number;
  downtime_hours: number;
  downtime_reason: string;
  notes: string;
  visible_to_client: boolean;
  author_name: string;
  author_role: string;
  created_at: string;
  delivery_act_id: string | null;
  delivery_act_number: string | null;
}
