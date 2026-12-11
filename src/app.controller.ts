import { Controller, Get, Header } from '@nestjs/common';
import { Public } from './security/decorators.js';

@Controller()
export class AppController {
  /** GET /api/v1 -> "Hello World!" (text/plain). Ruta pública, como en Go. */
  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getHello(): string {
    return 'Hello World!';
  }
}
