import { describe, expect, it } from 'vitest';
import { buildCloseoutView } from '../documents/builders/closeout.builder.js';

describe('notas del acta en el PDF', () => {
  it('limpia el HTML antes de insertarlo sin escapar', () => {
    const row = {
      delivery_notes: '<p><strong>Cocina</strong><script>x()</script></p>',
      delivered_at: '2026-12-27T00:00:00Z',
      warranty_until: '2027-12-27T00:00:00Z',
      warranty_months: 12,
      client_signature: '',
    };
    const data = buildCloseoutView(row as never, {} as never) as { deliveryHtml: string };
    expect(data.deliveryHtml).toBe('<p><strong>Cocina</strong></p>');
  });
});
