import { ApiError } from '../common/http/api-error.js';

export const roleInactiveError = () =>
  new ApiError(409, 'ROLE_INACTIVE', 'El rol está desactivado; reactívalo o elige otro.');
