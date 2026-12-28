import { describe, expect, it } from 'vitest';
import { ChangeStatusBody } from './status.controller.js';

const parse = (note: string) => ChangeStatusBody.safeParse({ status: 'review', note });

describe('nota del cambio de estado', () => {
  it('conserva el texto plano', () => {
    expect(parse('Acta 12 & anexos').data?.note).toBe('Acta 12 & anexos');
  });

  it('limpia el HTML del editor', () => {
    const note = parse('<p><strong>Listo</strong><script>alert(1)</script><img src=x onerror=a></p>').data?.note;
    expect(note).toBe('<p><strong>Listo</strong></p>');
  });

  it('rechaza HTML sin texto visible y notas vacías', () => {
    expect(parse('<p> </p>').success).toBe(false);
    expect(parse('   ').success).toBe(false);
  });
});
