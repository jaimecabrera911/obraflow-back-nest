import type { PipeTransform } from '@nestjs/common';
import { parseUuid } from '../common/http/helpers.js';

/**
 * Valida un UUID de la ruta con el mensaje de Go (httpx.ParseUUID). Se declara antes del
 * @Body en el handler: Nest ejecuta los pipes en orden de parámetro, como el Go.
 */
export class ParseUuidPipe implements PipeTransform<string, string> {
  constructor(private readonly message: string) {}

  transform(value: string): string {
    return parseUuid(value, this.message);
  }
}
