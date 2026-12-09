import type { OAuthClientConfig } from './oauth-provider.js';
import { DEFAULT_ROLE, isRole, type Role } from './roles.js';

export interface AuthConfig {
  /** Atlassian: opcional como los demás, pero tiene que haber al menos un proveedor (ver abajo). */
  atlassian?: OAuthClientConfig;
  /** Google: solo si están sus tres variables. Sin ellas, no hay botón ni rutas de Google. */
  google?: OAuthClientConfig;
  /** Microsoft: igual que Google, más el `tenant` (qué cuentas pueden entrar). */
  microsoft?: OAuthClientConfig & { tenant: string };
  sessionTtlHours: number;
  /** Correos (en minúsculas) que entran como Admin la primera vez. Ver initial-role.ts. */
  adminEmails: string[];
  /** Rol de los usuarios nuevos (D-73). `Pending` salvo que se configure; nunca `Admin`. */
  defaultNewUserRole: Role;
  /** true en producción (HTTPS): la cookie solo viaja por conexión cifrada. */
  cookieSecure: boolean;
}

const DEFAULT_SESSION_TTL_HOURS = 12;
const DEFAULT_MICROSOFT_TENANT = 'common';

// Recibe el entorno como parámetro (como loadDatabaseUrl) para poder probarlo. Los errores nombran
// la variable, nunca su valor: el secreto no puede acabar en un log.
export function loadAuthConfig(env: Record<string, string | undefined>): AuthConfig {
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Missing required environment variable: ${name}`);
    return value;
  };

  // Un proveedor opcional se configura con tres variables (PREFIJO_CLIENT_ID, _CLIENT_SECRET y
  // _REDIRECT_URI). Ninguna = no está activado. Algunas pero no todas = error que dice cuál falta:
  // si se ignorara en silencio, el botón saldría y el login fallaría sin explicación.
  const optionalClient = (prefix: string): OAuthClientConfig | undefined => {
    const names = [`${prefix}_CLIENT_ID`, `${prefix}_CLIENT_SECRET`, `${prefix}_REDIRECT_URI`];
    if (names.every((name) => !env[name]?.trim())) return undefined;
    const [clientId, clientSecret, redirectUri] = names.map(required) as [string, string, string];
    return { clientId, clientSecret, redirectUri };
  };

  const ttlText = env.SESSION_TTL_HOURS?.trim();
  const sessionTtlHours = ttlText ? Number(ttlText) : DEFAULT_SESSION_TTL_HOURS;
  if (!Number.isFinite(sessionTtlHours) || sessionTtlHours <= 0) {
    throw new Error('SESSION_TTL_HOURS must be a positive number');
  }

  // Admin queda fuera a propósito: un descuido en esta variable no puede convertir en Admin a
  // cualquiera que tenga una cuenta de Atlassian. Los Admin salen solo de ADMIN_EMAILS.
  const roleText = env.DEFAULT_NEW_USER_ROLE?.trim();
  const defaultNewUserRole = roleText ? roleText : DEFAULT_ROLE;
  if (!isRole(defaultNewUserRole) || defaultNewUserRole === 'Admin') {
    throw new Error('DEFAULT_NEW_USER_ROLE must be Pending, QA Controller or QA Executer');
  }

  const atlassian = optionalClient('ATLASSIAN');
  const google = optionalClient('GOOGLE');

  // El `tenant` decide qué cuentas de Microsoft pueden entrar: `common` (de trabajo, de centro
  // educativo y personales), `organizations`, `consumers`, el id de una empresa o su dominio. Se
  // escribe dentro de la URL de Microsoft, así que solo se aceptan letras, números, puntos y guiones:
  // una barra o un signo permitiría desviar la petición a otra dirección.
  const microsoftClient = optionalClient('MICROSOFT');
  let microsoft: AuthConfig['microsoft'];
  if (microsoftClient) {
    const tenant = env.MICROSOFT_TENANT?.trim() || DEFAULT_MICROSOFT_TENANT;
    if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(tenant)) {
      throw new Error(
        'MICROSOFT_TENANT must be common, organizations, consumers, a tenant ID or a domain',
      );
    }
    microsoft = { ...microsoftClient, tenant };
  }

  // Sin ningún proveedor nadie podría iniciar sesión: mejor no arrancar que arrancar una web a la
  // que no entra nadie. (Que Atlassian sea opcional se debe a que el login y la lectura de Jira son
  // cosas distintas: Jira se lee con un token propio, D-45.)
  if (!atlassian && !google && !microsoft) {
    throw new Error(
      'At least one login provider must be configured (ATLASSIAN_*, GOOGLE_* or MICROSOFT_*)',
    );
  }

  return {
    // Solo se añade la clave si el proveedor está: el objeto no lleva `google: undefined`.
    ...(atlassian && { atlassian }),
    ...(google && { google }),
    ...(microsoft && { microsoft }),
    sessionTtlHours,
    adminEmails: (env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email !== ''),
    defaultNewUserRole,
    cookieSecure: env.COOKIE_SECURE?.trim() === 'true',
  };
}
