import { describe, expect, it } from 'vitest';
import { AuthService } from './auth-service.js';
import { AuthError } from './errors.js';
import { InMemoryAuthRepository } from './in-memory-auth-repository.js';
import { FakeAtlassian, FakeProvider } from './testing/fakes.js';
import type { ExternalProfile, ProviderId } from './user.js';

const ana: ExternalProfile = {
  provider: 'atlassian',
  providerAccountId: 'acc-ana',
  email: 'ana@x.com',
  emailVerified: true,
  displayName: 'Ana',
  avatarUrl: null,
};

// La misma persona (mismo correo) pero entrando con Google: es OTRA cuenta externa.
const anaGoogle: ExternalProfile = {
  provider: 'google',
  providerAccountId: 'g-ana',
  email: 'ana@x.com',
  emailVerified: true,
  displayName: 'Ana (Google)',
  avatarUrl: null,
};

// Alguien que entra por Microsoft con el correo del Admin, sin que Microsoft garantice que es suyo.
const impostor: ExternalProfile = {
  provider: 'microsoft',
  providerAccountId: 'm-impostor',
  email: 'lujan@x.com',
  emailVerified: false,
  displayName: 'Impostor',
  avatarUrl: null,
};

function setup(
  options: {
    adminEmails?: string[];
    now?: () => Date;
    ttlHours?: number;
    /** Qué proveedores están configurados (por defecto, los tres). */
    providers?: ProviderId[];
  } = {},
) {
  const repository = new InMemoryAuthRepository();
  const atlassian = new FakeAtlassian({ good: ana });
  const available = {
    atlassian,
    google: new FakeProvider('google', { 'g-good': anaGoogle }),
    microsoft: new FakeProvider('microsoft', { 'm-impostor': impostor }),
  };
  const enabled = options.providers ?? ['atlassian', 'google', 'microsoft'];
  const service = new AuthService({
    repository,
    providers: Object.fromEntries(enabled.map((id) => [id, available[id]])),
    sessionTtlHours: options.ttlHours ?? 12,
    adminEmails: options.adminEmails ?? [],
    now: options.now,
  });
  return { service, repository, atlassian };
}

describe('AuthService', () => {
  describe('startLogin', () => {
    it('devuelve un state distinto cada vez y la URL de Atlassian que lo lleva', () => {
      const { service } = setup();
      const a = service.startLogin();
      const b = service.startLogin();
      expect(a.state).not.toBe(b.state);
      expect(a.url).toContain(`state=${a.state}`);
    });
  });

  describe('completeLogin', () => {
    it('crea el usuario con rol Pending y abre una sesión (US-01.2, US-01.3)', async () => {
      const { service } = setup();
      const { token, user } = await service.completeLogin('good');

      expect(user).toMatchObject({ email: 'ana@x.com', role: 'Pending' });
      expect((await service.authenticate(token))?.id).toBe(user.id);
    });

    it('un código que Atlassian rechaza no crea ni usuario ni sesión', async () => {
      const { service, repository } = setup();
      await expect(service.completeLogin('bad')).rejects.toBeInstanceOf(AuthError);
      expect(await repository.listUsers()).toEqual([]);
    });

    it('el segundo login reutiliza al usuario y conserva el rol que le dio un Admin', async () => {
      const { service, repository } = setup();
      const first = await service.completeLogin('good');
      await repository.setRole(first.user.id, 'QA Controller');

      const second = await service.completeLogin('good');
      expect(second.user.id).toBe(first.user.id);
      expect(second.user.role).toBe('QA Controller');
      expect(second.token).not.toBe(first.token);
    });
  });

  describe('varios proveedores de identidad', () => {
    it('availableProviders lista solo los configurados, para que la pantalla de login los ofrezca', () => {
      expect(setup().service.availableProviders()).toEqual(['atlassian', 'google', 'microsoft']);
      expect(setup({ providers: ['google'] }).service.availableProviders()).toEqual(['google']);
    });

    it('startLogin sin indicar proveedor sigue siendo Atlassian (no rompe el login de siempre)', () => {
      expect(setup().service.startLogin().url).toContain('fake.atlassian.test');
    });

    it('startLogin("google") manda a Google', () => {
      const { state, url } = setup().service.startLogin('google');
      expect(url).toContain('fake.google.test');
      expect(url).toContain(`state=${state}`);
    });

    it('un proveedor que no está configurado es provider_unavailable, y no crea nada', async () => {
      const { service, repository } = setup({ providers: ['atlassian'] });
      expect(() => service.startLogin('google')).toThrowError(
        expect.objectContaining({ kind: 'provider_unavailable' }),
      );
      await expect(service.completeLogin('g-good', 'google')).rejects.toMatchObject({
        kind: 'provider_unavailable',
      });
      expect(await repository.listUsers()).toEqual([]);
    });

    it('entrar con Google crea un usuario con rol Pending y abre sesión', async () => {
      const { service } = setup();
      const { token, user } = await service.completeLogin('g-good', 'google');
      expect(user).toMatchObject({ email: 'ana@x.com', role: 'Pending' });
      expect((await service.authenticate(token))?.id).toBe(user.id);
    });

    it('el mismo correo en dos proveedores son DOS usuarios: no se fusionan cuentas por correo', async () => {
      const { service, repository } = setup();
      const withAtlassian = (await service.completeLogin('good')).user;
      const withGoogle = (await service.completeLogin('g-good', 'google')).user;

      expect(withGoogle.id).not.toBe(withAtlassian.id);
      expect(await repository.listUsers()).toHaveLength(2);
    });

    it('un código de otro proveedor no vale: cada código solo lo canjea el suyo', async () => {
      const { service } = setup();
      await expect(service.completeLogin('g-good', 'atlassian')).rejects.toBeInstanceOf(AuthError);
    });

    it('un correo de ADMIN_EMAILS verificado por Google entra como Admin', async () => {
      const { service } = setup({ adminEmails: ['ana@x.com'] });
      const { user } = await service.completeLogin('g-good', 'google');
      expect(user.role).toBe('Admin');
    });

    it('el correo del Admin SIN verificar (Microsoft) NO da el rol Admin: entra como Pending', async () => {
      const { service } = setup({ adminEmails: ['lujan@x.com'] });
      const { user } = await service.completeLogin('m-impostor', 'microsoft');
      expect(user.role).toBe('Pending');
    });
  });

  describe('authenticate', () => {
    it('sin token o con un token desconocido no hay usuario', async () => {
      const { service } = setup();
      expect(await service.authenticate(undefined)).toBeNull();
      expect(await service.authenticate('inventado')).toBeNull();
    });

    it('la sesión caduca pasado el tiempo configurado (US-01.5)', async () => {
      let now = new Date('2026-11-25T10:00:00Z');
      const { service } = setup({ ttlHours: 2, now: () => now });
      const { token } = await service.completeLogin('good');

      now = new Date('2026-11-25T11:59:00Z');
      expect(await service.authenticate(token)).not.toBeNull();
      now = new Date('2026-11-25T12:01:00Z');
      expect(await service.authenticate(token)).toBeNull();
    });
  });

  describe('logout', () => {
    it('cierra la sesión: el mismo token deja de valer', async () => {
      const { service } = setup();
      const { token } = await service.completeLogin('good');
      await service.logout(token);
      expect(await service.authenticate(token)).toBeNull();
    });

    it('cerrar sin token no es un error', async () => {
      const { service } = setup();
      await expect(service.logout(undefined)).resolves.toBeUndefined();
    });
  });

  describe('administración de roles', () => {
    it('changeRole cambia el rol de otro usuario', async () => {
      const { service, repository } = setup();
      const actor = (await service.completeLogin('good')).user;
      const target = await repository.upsertUser(
        { ...ana, providerAccountId: 'acc-2' },
        'QA Executer',
      );

      const updated = await service.changeRole(actor.id, target.id, 'QA Controller');
      expect(updated.role).toBe('QA Controller');
    });

    it('un Admin no puede cambiarse el rol a sí mismo (evita quedarse sin Admins)', async () => {
      const { service } = setup();
      const actor = (await service.completeLogin('good')).user;
      await expect(service.changeRole(actor.id, actor.id, 'QA Executer')).rejects.toMatchObject({
        kind: 'cannot_change_own_role',
      });
    });

    it('cambiar el rol de un usuario que no existe es user_not_found', async () => {
      const { service } = setup();
      await expect(
        service.changeRole('quien-sea', '00000000-0000-4000-8000-000000000999', 'Admin'),
      ).rejects.toMatchObject({ kind: 'user_not_found' });
    });

    it('listUsers devuelve los usuarios', async () => {
      const { service } = setup();
      await service.completeLogin('good');
      expect((await service.listUsers()).map((u) => u.email)).toEqual(['ana@x.com']);
    });
  });
});
