import { describe, expect, it } from 'vitest';
import {
  SafeHtml,
  escapeHtml,
  filterUrl,
  normalizeUrl,
  renderMail,
  renderTemplate,
} from './html-template.js';

// Valores esperados obtenidos ejecutando html/template de Go 1.27 con mailer.go del origen.

describe('escapeHtml (htmlReplacementTable de Go)', () => {
  it('escapa & " \' + < > y NUL igual que Go', () => {
    expect(escapeHtml(`O'Brien & "Co" + ñ <x>`)).toBe(
      'O&#39;Brien &amp; &#34;Co&#34; &#43; ñ &lt;x&gt;',
    );
    expect(escapeHtml('a\0b')).toBe('a�b');
  });

  it('no toca el texto normal', () => {
    expect(escapeHtml('Ünï ✓ 😀 %zz')).toBe('Ünï ✓ 😀 %zz');
  });
});

describe('filterUrl y normalizeUrl (urlFilter y urlNormalizer de Go)', () => {
  it('sustituye esquemas no permitidos por #ZgotmplZ', () => {
    expect(filterUrl('javascript:alert(1)')).toBe('#ZgotmplZ');
    expect(filterUrl('HTTP://a/b')).toBe('HTTP://a/b');
    expect(filterUrl('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(filterUrl('/a:b/c')).toBe('/a:b/c');
  });

  it('codifica en minúscula lo que no es seguro y conserva los reservados', () => {
    expect(normalizeUrl('http://a.b/"x y\'z(1)[2]{3}|^\\')).toBe(
      'http://a.b/%22x%20y%27z%281%29[2]%7b3%7d%7c%5e%5c',
    );
    expect(normalizeUrl('http://x/r?token=ab+c/d==&x=%41 é')).toBe(
      'http://x/r?token=ab+c/d==&x=%41%20%c3%a9',
    );
  });

  it('conserva %xx válidos y codifica % sueltos', () => {
    expect(normalizeUrl('https://h/p?q=%zz%4')).toBe('https://h/p?q=%25zz%254');
  });
});

describe('renderTemplate', () => {
  it('escapa texto y aplica el pipeline de URL dentro de href', () => {
    const tpl = '<p>Hola {{.Name}},</p><a href="{{.URL}}">x</a>';
    const out = renderTemplate(tpl, {
      Name: 'Ana <script>',
      URL: 'http://localhost:3000/verificar-email?token=abc',
    });
    expect(out).toBe(
      '<p>Hola Ana &lt;script&gt;,</p><a href="http://localhost:3000/verificar-email?token=abc">x</a>',
    );
  });

  it('usa el pipeline de URL con href y bloquea javascript:', () => {
    const out = renderTemplate('<a href="{{.URL}}">', {
      URL: 'javascript:alert(1)',
    });
    expect(out).toBe('<a href="#ZgotmplZ">');
  });

  it('inserta SafeHtml sin escapar', () => {
    expect(
      renderTemplate('[{{.Body}}]', { Body: new SafeHtml('<b>x</b>') }),
    ).toBe('[<b>x</b>]');
  });

  it('lanza error si falta un campo, como Go', () => {
    expect(() => renderTemplate('{{.Nope}}', {})).toThrow(
      "can't evaluate field Nope",
    );
  });
});

describe('renderMail (plantillas de ObraFlow)', () => {
  it('renderiza verify-email con el layout', () => {
    const html = renderMail('verify-email', {
      Name: 'Ana <script>',
      URL: 'http://localhost:3000/verificar-email?token=abc',
    });
    expect(html).toContain('<p>Hola Ana &lt;script&gt;,</p>');
    expect(html).toContain(
      '<p><a href="http://localhost:3000/verificar-email?token=abc">Verificar mi email</a></p>',
    );
    expect(html).toContain(
      '<p style="color: #6b7280; font-size: 13px">ObraFlow</p>',
    );
    expect(html.startsWith('<!DOCTYPE html>\n<html lang="es">')).toBe(true);
  });

  it('renderiza invitation escapando tenant y rol', () => {
    const html = renderMail('invitation', {
      TenantName: 'Acme & <b>"Hijos"</b> +1',
      RoleName: 'owner',
      URL: 'http://x/invitaciones/tok+en/ab',
    });
    expect(html).toContain(
      '<strong>Acme &amp; &lt;b&gt;&#34;Hijos&#34;&lt;/b&gt; &#43;1</strong>',
    );
    expect(html).toContain(
      '<a href="http://x/invitaciones/tok&#43;en/ab">Aceptar invitación</a>',
    );
  });
});
