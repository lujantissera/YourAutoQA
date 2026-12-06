import { describe, expect, it } from 'vitest';
import { resolveInitialRole } from './initial-role.js';
import type { ExternalProfile } from './user.js';

const profile = (email: string, emailVerified = true): ExternalProfile => ({
  provider: 'atlassian',
  providerAccountId: 'acc-1',
  email,
  emailVerified,
  displayName: 'Ana',
  avatarUrl: null,
});

describe('resolveInitialRole', () => {
  it('un usuario cualquiera entra como Pending, sin acceso (D-64)', () => {
    expect(resolveInitialRole(profile('nadie@x.com'), { adminEmails: [] })).toBe('Pending');
    expect(resolveInitialRole(profile('nadie@x.com'), { adminEmails: ['otro@x.com'] })).toBe(
      'Pending',
    );
  });

  it('un correo de ADMIN_EMAILS entra como Admin, sin importar las mayúsculas', () => {
    const config = { adminEmails: ['lujan@x.com'] };
    expect(resolveInitialRole(profile('lujan@x.com'), config)).toBe('Admin');
    expect(resolveInitialRole(profile('Lujan@X.com'), config)).toBe('Admin');
  });

  it('con defaultRole configurado (D-73), un usuario cualquiera entra con ese rol', () => {
    const config = { adminEmails: [], defaultRole: 'QA Controller' as const };
    expect(resolveInitialRole(profile('profe@x.com'), config)).toBe('QA Controller');
  });

  it('defaultRole no le quita el rol Admin a un correo de ADMIN_EMAILS', () => {
    const config = { adminEmails: ['lujan@x.com'], defaultRole: 'QA Controller' as const };
    expect(resolveInitialRole(profile('lujan@x.com'), config)).toBe('Admin');
  });

  // Seguridad: un proveedor puede dejar que alguien ponga en su cuenta el correo de otra persona sin
  // demostrar que es suyo (la vulnerabilidad "nOAuth" de Microsoft). Si el correo no está verificado,
  // coincidir con ADMIN_EMAILS no basta para ser Admin: sería tomar la cuenta de otra persona.
  it('un correo SIN verificar nunca es Admin, aunque esté en ADMIN_EMAILS', () => {
    const config = { adminEmails: ['lujan@x.com'] };
    expect(resolveInitialRole(profile('lujan@x.com', false), config)).toBe('Pending');
  });

  it('un correo sin verificar recibe el rol por defecto, no se le niega la entrada', () => {
    const config = { adminEmails: ['lujan@x.com'], defaultRole: 'QA Executer' as const };
    expect(resolveInitialRole(profile('lujan@x.com', false), config)).toBe('QA Executer');
  });

  it('un email vacío (el usuario lo oculta en Atlassian) nunca es Admin', () => {
    expect(resolveInitialRole(profile(''), { adminEmails: [''] })).toBe('Pending');
    expect(resolveInitialRole(profile(''), { adminEmails: ['lujan@x.com'] })).toBe('Pending');
  });
});
