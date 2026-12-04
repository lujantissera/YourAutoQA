import { describe, expect, it } from 'vitest';
import { demoRequestHref } from './landing';

describe('demoRequestHref (botón "Solicitar una demo")', () => {
  it('sin correo configurado no hay enlace (la portada ofrece entrar en su lugar)', () => {
    expect(demoRequestHref('')).toBeNull();
    expect(demoRequestHref('   ')).toBeNull();
  });

  it('con un correo válido abre el correo con el asunto ya escrito', () => {
    const href = demoRequestHref('ventas@ejemplo.com');
    expect(href).toMatch(/^mailto:ventas@ejemplo\.com\?/);
    const params = new URL(href!).searchParams;
    expect(params.get('subject')).toBe('Solicitud de demo de YourAutoQA');
  });

  it('el mensaje trae huecos para los datos que hacen falta para contactar', () => {
    const body = new URL(demoRequestHref('ventas@ejemplo.com')!).searchParams.get('body');
    expect(body).toMatch(/Nombre:/);
    expect(body).toMatch(/Empresa:/);
    expect(body).toMatch(/Qué queréis probar/);
    // Los saltos de línea tienen que sobrevivir al enlace para que los huecos salgan uno por línea.
    expect(body?.split('\n').length).toBeGreaterThan(3);
  });

  it('ignora los espacios alrededor del correo', () => {
    expect(demoRequestHref('  ventas@ejemplo.com  ')).toMatch(/^mailto:ventas@ejemplo\.com\?/);
  });

  it('rechaza lo que no parece un correo, incluidos intentos de colar cabeceras', () => {
    expect(demoRequestHref('no-es-un-correo')).toBeNull();
    expect(demoRequestHref('a@b.com?bcc=otro@x.com')).toBeNull();
    expect(demoRequestHref('a@b.com\nBcc: otro@x.com')).toBeNull();
    expect(demoRequestHref('a b@c.com')).toBeNull();
  });
});
