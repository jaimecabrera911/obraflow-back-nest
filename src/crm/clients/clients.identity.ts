import { ApiError } from '../../common/http/api-error.js';

export type ClientType = 'person' | 'company';

export interface ClientIdentity {
  clientType: ClientType;
  firstName: string | null;
  lastName: string | null;
  name: string;
}

interface IdentityInput {
  name?: string;
  clientType?: ClientType | null;
  firstName?: string | null;
  lastName?: string | null;
}

const bad = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);

/**
 * Empresa: `name` es la razón social. Persona: `name` se deriva de nombres + apellidos (ambos obligatorios si se envía uno).
 * Una persona sin nombres separados conserva su `name` (clientes previos y consumidores antiguos de la API).
 * `current` completa lo que un PATCH no envía.
 */
export function resolveIdentity(input: IdentityInput, current?: ClientIdentity): ClientIdentity {
  const clientType = input.clientType ?? current?.clientType ?? 'person';
  const baseName = (input.name ?? current?.name ?? '').trim();

  if (clientType === 'company') {
    if (baseName.length < 2) throw bad('La razón social es obligatoria');
    return { clientType, firstName: null, lastName: null, name: baseName };
  }

  const firstName = (input.firstName === undefined ? current?.firstName : input.firstName)?.trim() ?? '';
  const lastName = (input.lastName === undefined ? current?.lastName : input.lastName)?.trim() ?? '';
  if (firstName || lastName) {
    if (!firstName || !lastName) throw bad('Los nombres y los apellidos son obligatorios');
    return { clientType, firstName, lastName, name: `${firstName} ${lastName}` };
  }
  if (baseName.length < 2) throw bad('Los nombres y los apellidos son obligatorios');
  return { clientType, firstName: null, lastName: null, name: baseName };
}
