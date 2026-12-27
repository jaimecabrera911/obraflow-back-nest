import { createHash, randomBytes } from 'node:crypto';

export const PORTAL_LINK_DAYS = 60;

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** 256 bits en base64url. Solo su hash llega a la base de datos. */
export const newPortalToken = (): string => randomBytes(32).toString('base64url');

export const hashPortalToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const isPortalToken = (value: string): boolean => TOKEN_FORMAT.test(value);
