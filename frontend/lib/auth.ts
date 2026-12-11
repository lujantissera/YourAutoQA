import { readError } from './api';

export const ROLES = ['Admin', 'QA Controller', 'QA Executer', 'Pending'] as const;
export type Role = (typeof ROLES)[number];

// El valor `Pending` es el del backend; a la persona usuaria se le enseña algo que se entienda.
export const roleLabel = (role: Role): string =>
  role === 'Pending' ? 'Sin acceso (pendiente)' : role;
export type Action = 'job:read' | 'job:create' | 'job:clarify' | 'job:manage' | 'admin:manage';

// Lo que devuelve GET /auth/me. `permissions` lo calcula el backend a partir del rol: la interfaz
// solo lo usa para decidir qué mostrar; la seguridad real la aplica el backend en cada petición.
export type CurrentUser = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
};
export type Session = { user: CurrentUser; permissions: Action[] };

// null = no hay sesión (el 401 es el caso esperado aquí, no un error). Cualquier otro fallo sí lanza.
export async function getSession(): Promise<Session | null> {
  const response = await fetch('/api/auth/me', { cache: 'no-store' });
  if (response.status === 401) return null;
  if (!response.ok) throw await readError(response);
  return (await response.json()) as Session;
}

// Con qué proveedores se puede entrar. Los mismos nombres que usa el backend (user.ts).
export const PROVIDERS = ['atlassian', 'google', 'microsoft'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

const PROVIDER_LABELS: Record<ProviderId, string> = {
  atlassian: 'Atlassian',
  google: 'Google',
  microsoft: 'Microsoft',
};

export const providerLabel = (provider: ProviderId): string => PROVIDER_LABELS[provider];

// Atlassian conserva su ruta de siempre (su Callback URL ya está registrada); el resto cuelga de
// /api/auth/<proveedor>/login. Es un enlace normal, no un fetch: hace falta una navegación completa.
export const providerLoginPath = (provider: ProviderId): string =>
  provider === 'atlassian' ? '/api/auth/login' : `/api/auth/${provider}/login`;

// Qué proveedores tiene configurados el backend. Solo se quedan los que conocemos: lo que llegue de
// fuera nunca se pinta tal cual.
export async function getProviders(): Promise<ProviderId[]> {
  const response = await fetch('/api/auth/providers', { cache: 'no-store' });
  if (!response.ok) throw await readError(response);
  const { providers } = (await response.json()) as { providers?: unknown };
  if (!Array.isArray(providers)) return [];
  return providers.filter((p): p is ProviderId => PROVIDERS.some((known) => known === p));
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

export const hasPermission = (permissions: readonly Action[], action: Action): boolean =>
  permissions.includes(action);

// Por qué ha vuelto el navegador a /login. Solo se aceptan nuestros códigos: lo que venga en la URL
// nunca se pinta tal cual.
const LOGIN_ERRORS: Record<string, string> = {
  cancelled: 'Cancelaste la autorización, así que no se ha iniciado sesión.',
  expired: 'Tu sesión ha caducado. Inicia sesión de nuevo.',
  state: 'No pudimos verificar el inicio de sesión. Inténtalo de nuevo.',
  failed:
    'No se pudo completar el inicio de sesión con el proveedor. Inténtalo de nuevo en un momento.',
};

export function loginErrorMessage(code: string | undefined): string | null {
  return code !== undefined && Object.hasOwn(LOGIN_ERRORS, code) ? LOGIN_ERRORS[code]! : null;
}

// Pantallas que se pueden abrir sin haber entrado. Se comparan enteras (o como carpeta: "/demo/x"),
// nunca por el principio del nombre, para que "/login-secreto" no cuele como pública.
const PUBLIC_PATHS = ['/login'];

// Dónde está la portada pública. Es una ruta interna: las personas visitantes la ven en "/"
// (proxy.ts reescribe la URL, no redirige), y por eso aquí NO es pública a mano.
export const LANDING_PATH = '/portada';

export type RouteAccess = 'allow' | 'login' | 'landing';

// La regla de proxy.ts: ¿qué hacemos con esta pantalla? Solo mira si existe la cookie de sesión
// (no puede validarla: eso lo hace el backend). Sirve para no enseñar ni un destello de contenido
// privado a quien claramente no ha entrado.
//   allow   → seguir (hay sesión, o la pantalla es pública)
//   landing → es la raíz y no hay sesión: enseñar la portada
//   login   → pantalla privada sin sesión: mandar a /login
export function routeAccess(pathname: string, hasSessionCookie: boolean): RouteAccess {
  if (PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return 'allow';
  }
  if (hasSessionCookie) return 'allow';
  return pathname === '/' ? 'landing' : 'login';
}
