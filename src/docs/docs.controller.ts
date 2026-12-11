import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../security/decorators.js';
import { type M } from './openapi-helpers.js';
import { cachedSpec, swaggerUIHTML } from './openapi.js';

@Controller()
export class DocsController {
  @Public()
  @Get('docs')
  @Header('Content-Type', 'text/html; charset=utf-8')
  ui(): string {
    return swaggerUIHTML;
  }

  @Public()
  @Get('docs-json')
  spec(): M {
    return cachedSpec;
  }
}
