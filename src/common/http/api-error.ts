import { HttpException } from '@nestjs/common';

export interface ValidationIssue {
  path: string;
  message: string;
}

/** Error de dominio o HTTP con código estable. El filtro global lo escribe como el envelope de Go. */
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message, status);
  }
}

/** Equivalente a httpx.ValidationError: 400 VALIDATION_ERROR. `details` solo si hay issues. */
export function validationError(
  message?: string,
  issues?: ValidationIssue[],
): ApiError {
  return new ApiError(
    400,
    'VALIDATION_ERROR',
    message || 'Datos inválidos',
    issues?.length ? issues : undefined,
  );
}

export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

/** Envelope JSON de error. `details` aparece solo si tiene valor. */
export function toErrorBody(err: ApiError): ErrorBody {
  const body: ErrorBody = {
    statusCode: err.getStatus(),
    error: err.code,
    message: err.message,
  };
  if (err.details !== undefined && err.details !== null)
    body.details = err.details;
  return body;
}
