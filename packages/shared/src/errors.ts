/** Every non-2xx API response has this shape (produced by the API's global exception filter). */
export interface ApiErrorBody {
  statusCode: number;
  /** Stable machine-readable code, e.g. "VALIDATION_FAILED", "AGREEMENT_NOT_ACKNOWLEDGED". */
  code: string;
  /** Human-readable summary in English. The web app maps `code` to an i18n key when it has one. */
  message: string;
  /** Field-level validation errors, when relevant. */
  details?: { field: string; messages: string[] }[];
  /** Extra machine-readable context, e.g. { studentId } for STUDENT_EXISTS. */
  meta?: Record<string, unknown>;
  requestId?: string;
  timestamp: string;
  path: string;
}
