import { Module } from '@nestjs/common';
import { ErrorReporter } from './error-reporter.js';

@Module({
  providers: [ErrorReporter],
  exports: [ErrorReporter],
})
export class LoggingModule {}
