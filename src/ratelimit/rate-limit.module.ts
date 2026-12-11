import { Module } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service.js';

/** Contador en memoria. El guard RateLimitGuard lo registra AppModule como APP_GUARD. */
@Module({
  providers: [RateLimitService],
  exports: [RateLimitService],
})
export class RateLimitModule {}
