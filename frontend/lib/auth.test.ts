import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setUnauthorizedHandler } from './api';
import {
  getProviders,
  getSession,
  hasPermission,
  providerLabel,
  providerLoginPath,
  loginErrorMessage,
  logout,
  roleLabel,
  routeAccess,
} from './auth';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('getSession', () => {
  it('devuelve el usuario y sus permisos', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        user: { id: 'u1', email: 'a@x.com', displayName: 'Ana', avatarUrl: null, role: 'Admin' },
        permissions: ['job:read', 'admin:manage'],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const session = await getSession();

    expect(session?.user.displayName).toBe('Ana');
    expect(session?.permissions).toEqual(['job:read', 'admin:manage']);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me', { cache: 'no-store' });
  });

  it('sin sesión (401) devuelve null y NO dispara el aviso de sesión caducada', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal('fetch', async () =>
      jsonResponse({ error: { code: 'unauthorized', message: 'You must sign in.' } }, 401),
    );

    expect(await getSession()).toBeNull();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('un fallo del servidor es un ApiError', async () => {
    vi.stubGlobal('fetch', async () =>
      jsonResponse({ error: { code: 'internal_error', message: 'Internal server error.' } }, 500),
    );
    await expect(getSession()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('proveedores de login', () => {
  it('getProviders devuelve los que el backend tiene configurados, en su orden', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ providers: ['atlassian', 'google'] }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await getProviders()).toEqual(['atlassian', 'google']);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/providers', { cache: 'no-store' });
  });

  it('getProviders descarta lo que no conoce: la interfaz nunca pinta un nombre que venga de fuera', async () => {
    vi.stubGlobal('fetch', async () =>
      jsonResponse({ providers: ['google', '<img src=x>', 'facebook', 42] }),
    );
    expect(await getProviders()).toEqual(['google']);
  });

  it('getProviders lanza ApiError si el servidor falla', async () => {
    vi.stubGlobal('fetch', async () =>
      jsonResponse({ error: { code: 'internal_error', message: 'Internal server error.' } }, 500),
    );
    await expect(getProviders()).rejects.toBeInstanceOf(ApiError);
  });

  it('Atlassian conserva su ruta de siempre y el resto usa /api/auth/<proveedor>/login', () => {
    expect(providerLoginPath('atlassian')).toBe('/api/auth/login');
    expect(providerLoginPath('google')).toBe('/api/auth/google/login');
    expect(providerLoginPath('microsoft')).toBe('/api/auth/microsoft/login');
  });

  it('cada proveedor tiene un nombre para mostrar', () => {
    expect(providerLabel('atlassian')).toBe('Atlassian');
    expect(providerLabel('google')).toBe('Google');
    expect(providerLabel('microsoft')).toBe('Microsoft');
  });
});

describe('logout', () => {
  it('hace POST a /api/auth/logout', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    await logout();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
  });
});

describe('roleLabel', () => {
  it('Pending se muestra como "Sin acceso (pendiente)" y el resto con su nombre', () => {
    expect(roleLabel('Pending')).toBe('Sin acceso (pendiente)');
    expect(roleLabel('Admin')).toBe('Admin');
    expect(roleLabel('QA Executer')).toBe('QA Executer');
  });
});

describe('hasPermission', () => {
  it('comprueba si la acción está entre los permisos', () => {
    expect(hasPermission(['job:read'], 'job:read')).toBe(true);
    expect(hasPermission(['job:read'], 'job:create')).toBe(false);
  });
});

describe('loginErrorMessage', () => {
  it('traduce cada código a un mensaje claro (US-01.4)', () => {
    expect(loginErrorMessage('cancelled')).toMatch(/cancelaste/i);
    expect(loginErrorMessage('expired')).toMatch(/caducado/i);
    expect(loginErrorMessage('state')).toBeTruthy();
    expect(loginErrorMessage('failed')).toBeTruthy();
  });

  it('sin código o con uno desconocido no muestra nada', () => {
    expect(loginErrorMessage(undefined)).toBeNull();
    expect(loginErrorMessage('<script>')).toBeNull();
  });
});

describe('routeAccess (la puerta de proxy.ts, US-01.1)', () => {
  it('sin cookie de sesión, la raíz enseña la portada pública (en la misma URL)', () => {
    expect(routeAccess('/', false)).toBe('landing');
  });

  it('sin cookie de sesión, el resto de pantallas privadas lleva al login', () => {
    expect(routeAccess('/jobs/abc', false)).toBe('login');
    expect(routeAccess('/admin', false)).toBe('login');
    expect(routeAccess('/crear', false)).toBe('login');
  });

  it('/login es pública, con o sin cookie', () => {
    expect(routeAccess('/login', false)).toBe('allow');
    expect(routeAccess('/login', true)).toBe('allow');
  });

  it('una ruta solo es pública si coincide entera, no por el principio del nombre', () => {
    expect(routeAccess('/login-secreto', false)).toBe('login');
    expect(routeAccess('/loginx/abc', false)).toBe('login');
  });

  it('la ruta interna de la portada no se puede abrir a mano: sin sesión va al login', () => {
    expect(routeAccess('/portada', false)).toBe('login');
  });

  it('con cookie de sesión se deja pasar todo (el backend comprueba que sea válida)', () => {
    expect(routeAccess('/', true)).toBe('allow');
    expect(routeAccess('/jobs/abc', true)).toBe('allow');
  });
});
