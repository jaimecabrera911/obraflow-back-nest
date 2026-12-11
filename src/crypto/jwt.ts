import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { APP_CONFIG } from '../config/config.js';
import type { AppConfig } from '../config/config.js';

const ISSUER = 'obraflow';
const AUDIENCE = 'obraflow';

/** El token ya no es válido por exp. Equivalente a crypto.ErrTokenExpired. */
export class TokenExpiredError extends Error {
  constructor() {
    super('token expired');
    this.name = 'TokenExpiredError';
  }
}

/** Token malformado, firma no válida, alg distinto de HS256, iss/aud incorrectos o claims vacíos. Equivalente a crypto.ErrTokenInvalid. */
export class TokenInvalidError extends Error {
  constructor() {
    super('token invalid');
    this.name = 'TokenInvalidError';
  }
}

export interface AccessClaims {
  userId: string;
  tenantId: string;
  sessionId: string;
}

/**
 * Firma y verifica access tokens HS256 (claims `sub`, `tid`, `sid`, `iss`/`aud` = "obraflow", `iat`, `exp`).
 * `verify` lanza TokenExpiredError o TokenInvalidError.
 */
@Injectable()
export class JwtManager {
  private readonly jwt: JwtService;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.jwt = new JwtService({
      secret: config.jwtSecret,
      signOptions: { algorithm: 'HS256', issuer: ISSUER, audience: AUDIENCE },
      verifyOptions: {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
      },
    });
  }

  /** Access token para el usuario, tenant activo y sesión. Caduca en JWT_ACCESS_TTL segundos. */
  sign(userId: string, tenantId: string, sessionId: string): string {
    return this.jwt.sign(
      { sub: userId, tid: tenantId, sid: sessionId },
      { expiresIn: this.config.jwtAccessTtl },
    );
  }

  verify(token: string): AccessClaims {
    let payload: { sub?: unknown; tid?: unknown; sid?: unknown };
    try {
      payload = this.jwt.verify(token);
    } catch (err) {
      if (err instanceof Error && err.name === 'TokenExpiredError')
        throw new TokenExpiredError();
      throw new TokenInvalidError();
    }
    if (
      typeof payload.sub !== 'string' ||
      payload.sub === '' ||
      typeof payload.tid !== 'string' ||
      payload.tid === ''
    ) {
      throw new TokenInvalidError();
    }
    return {
      userId: payload.sub,
      tenantId: payload.tid,
      sessionId: typeof payload.sid === 'string' ? payload.sid : '',
    };
  }
}
