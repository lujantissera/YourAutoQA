import { describe, expect, it } from 'vitest';
import { loadAuthConfig } from './config.js';

const base = {
  ATLASSIAN_CLIENT_ID: 'client-id',
  ATLASSIAN_CLIENT_SECRET: 'client-secret',
  ATLASSIAN_REDIRECT_URI: 'http://localhost:3001/api/auth/callback',
};

describe('loadAuthConfig', () => {
  it('lee las variables obligatorias y aplica los valores por defecto', () => {
    expect(loadAuthConfig(base)).toEqual({
      atlassian: {
        clientId: 'client-id',
        clientSecret: 'client-secret',
        redirectUri: 'http://localhost:3001/api/auth/callback',
      },
      sessionTtlHours: 12,
      adminEmails: [],
      defaultNewUserRole: 'Pending',
      cookieSecure: false,
    });
  });

  it('DEFAULT_NEW_USER_ROLE fija el rol de los usuarios nuevos (D-73)', () => {
    const config = loadAuthConfig({ ...base, DEFAULT_NEW_USER_ROLE: ' QA Controller ' });
    expect(config.defaultNewUserRole).toBe('QA Controller');
  });

  it('DEFAULT_NEW_USER_ROLE rechaza roles inventados y Admin', () => {
    expect(() => loadAuthConfig({ ...base, DEFAULT_NEW_USER_ROLE: 'Superuser' })).toThrow(
      'DEFAULT_NEW_USER_ROLE',
    );
    expect(() => loadAuthConfig({ ...base, DEFAULT_NEW_USER_ROLE: 'Admin' })).toThrow(
      'DEFAULT_NEW_USER_ROLE',
    );
  });

  it.each(['ATLASSIAN_CLIENT_ID', 'ATLASSIAN_CLIENT_SECRET', 'ATLASSIAN_REDIRECT_URI'])(
    'falla con un mensaje claro si falta %s',
    (name) => {
      expect(() => loadAuthConfig({ ...base, [name]: '  ' })).toThrow(name);
    },
  );

  describe('Atlassian (opcional si hay otro proveedor)', () => {
    const google = {
      GOOGLE_CLIENT_ID: 'g-id',
      GOOGLE_CLIENT_SECRET: 'g-secret',
      GOOGLE_REDIRECT_URI: 'https://qa.example.com/api/auth/google/callback',
    };
    const microsoft = {
      MICROSOFT_CLIENT_ID: 'm-id',
      MICROSOFT_CLIENT_SECRET: 'm-secret',
      MICROSOFT_REDIRECT_URI: 'https://qa.example.com/api/auth/microsoft/callback',
    };

    it('una instalación solo con Google no necesita Atlassian para el login', () => {
      const config = loadAuthConfig(google);
      expect(config.atlassian).toBeUndefined();
      expect(config.google?.clientId).toBe('g-id');
    });

    it('una instalación solo con Microsoft tampoco', () => {
      const config = loadAuthConfig(microsoft);
      expect(config.atlassian).toBeUndefined();
      expect(config.microsoft?.clientId).toBe('m-id');
    });

    it('sin ningún proveedor el servidor no arranca: nadie podría entrar', () => {
      expect(() => loadAuthConfig({})).toThrow(/at least one login provider/i);
    });

    it('una configuración de Atlassian a medias sigue siendo un error aunque haya Google', () => {
      expect(() => loadAuthConfig({ ...google, ATLASSIAN_CLIENT_ID: 'client-id' })).toThrow(
        'ATLASSIAN_CLIENT_SECRET',
      );
    });
  });

  it('el error nunca incluye el valor del secreto', () => {
    expect(() => loadAuthConfig({ ...base, ATLASSIAN_CLIENT_ID: '' })).not.toThrow(/client-secret/);
  });

  it('SESSION_TTL_HOURS tiene que ser un número positivo', () => {
    expect(loadAuthConfig({ ...base, SESSION_TTL_HOURS: '2' }).sessionTtlHours).toBe(2);
    expect(() => loadAuthConfig({ ...base, SESSION_TTL_HOURS: '0' })).toThrow('SESSION_TTL_HOURS');
    expect(() => loadAuthConfig({ ...base, SESSION_TTL_HOURS: 'abc' })).toThrow(
      'SESSION_TTL_HOURS',
    );
  });

  it('ADMIN_EMAILS es una lista separada por comas, sin espacios y en minúsculas', () => {
    const config = loadAuthConfig({ ...base, ADMIN_EMAILS: ' Ana@X.com, ,bob@x.com ' });
    expect(config.adminEmails).toEqual(['ana@x.com', 'bob@x.com']);
  });

  describe('Google (opcional)', () => {
    const google = {
      GOOGLE_CLIENT_ID: 'g-id',
      GOOGLE_CLIENT_SECRET: 'g-secret',
      GOOGLE_REDIRECT_URI: 'https://yourautoqa.app/api/auth/google/callback',
    };

    it('sin ninguna variable de Google no hay Google: el login de Atlassian sigue igual', () => {
      expect(loadAuthConfig(base).google).toBeUndefined();
    });

    it('con las tres variables, Google queda configurado', () => {
      expect(loadAuthConfig({ ...base, ...google }).google).toEqual({
        clientId: 'g-id',
        clientSecret: 'g-secret',
        redirectUri: 'https://yourautoqa.app/api/auth/google/callback',
      });
    });

    it.each(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'])(
      'una configuración a medias es un error que nombra %s (mejor que un botón roto)',
      (missing) => {
        expect(() => loadAuthConfig({ ...base, ...google, [missing]: '  ' })).toThrow(missing);
      },
    );

    it('el error de una configuración a medias nunca incluye el valor del secreto', () => {
      const attempt = () => loadAuthConfig({ ...base, ...google, GOOGLE_CLIENT_ID: '' });
      expect(attempt).toThrow('GOOGLE_CLIENT_ID');
      expect(attempt).not.toThrow(/g-secret/);
    });
  });

  describe('Microsoft (opcional)', () => {
    const microsoft = {
      MICROSOFT_CLIENT_ID: 'm-id',
      MICROSOFT_CLIENT_SECRET: 'm-secret',
      MICROSOFT_REDIRECT_URI: 'https://yourautoqa.app/api/auth/microsoft/callback',
    };

    it('sin ninguna variable de Microsoft no hay Microsoft', () => {
      expect(loadAuthConfig(base).microsoft).toBeUndefined();
    });

    it('con las tres variables queda configurado y el tenant es "common" por defecto', () => {
      expect(loadAuthConfig({ ...base, ...microsoft }).microsoft).toEqual({
        clientId: 'm-id',
        clientSecret: 'm-secret',
        redirectUri: 'https://yourautoqa.app/api/auth/microsoft/callback',
        tenant: 'common',
      });
    });

    it('MICROSOFT_TENANT acepta organizations, consumers, un id de tenant o un dominio', () => {
      for (const tenant of [
        'organizations',
        'consumers',
        '9188040d-6c67-4c5b-b112-36a304b66dad',
        'contoso.onmicrosoft.com',
      ]) {
        const config = loadAuthConfig({ ...base, ...microsoft, MICROSOFT_TENANT: ` ${tenant} ` });
        expect(config.microsoft?.tenant).toBe(tenant);
      }
    });

    // El tenant se escribe dentro de una URL: un valor con barras o signos podría desviarla.
    it.each(['a/b', '../x', 'a b', 'x?y=1', 'x#y', 'https://evil.test'])(
      'MICROSOFT_TENANT rechaza %j porque acabaría dentro de una URL',
      (tenant) => {
        expect(() => loadAuthConfig({ ...base, ...microsoft, MICROSOFT_TENANT: tenant })).toThrow(
          'MICROSOFT_TENANT',
        );
      },
    );

    it.each(['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_REDIRECT_URI'])(
      'una configuración a medias es un error que nombra %s',
      (missing) => {
        expect(() => loadAuthConfig({ ...base, ...microsoft, [missing]: '' })).toThrow(missing);
      },
    );

    it('MICROSOFT_TENANT sin las credenciales no activa Microsoft', () => {
      expect(
        loadAuthConfig({ ...base, MICROSOFT_TENANT: 'organizations' }).microsoft,
      ).toBeUndefined();
    });
  });

  it('COOKIE_SECURE=true activa la cookie segura (HTTPS)', () => {
    expect(loadAuthConfig({ ...base, COOKIE_SECURE: 'true' }).cookieSecure).toBe(true);
    expect(loadAuthConfig({ ...base, COOKIE_SECURE: 'false' }).cookieSecure).toBe(false);
  });
});
