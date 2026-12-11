import { Injectable } from '@nestjs/common';

interface Bucket {
  count: number;
  resetAt: number;
}

const SWEEP_THRESHOLD = 10_000;

/** Ventana fija en memoria (equivalente a ratelimit.Limiter de Go). Estado por proceso. */
@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, Bucket>();

  /** Cuenta un intento para `key` en la ventana. Devuelve false si ya se alcanzó `limit`. */
  allow(
    key: string,
    limit: number,
    windowMs: number,
    now: number = Date.now(),
  ): boolean {
    if (this.buckets.size > SWEEP_THRESHOLD) this.sweep(now);

    const bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (bucket.count >= limit) return false;
    bucket.count++;
    return true;
  }

  private sweep(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) this.buckets.delete(key);
    }
  }
}
