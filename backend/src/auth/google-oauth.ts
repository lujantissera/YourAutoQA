import { OidcOAuth, stringField } from './oidc-oauth.js';
import type { OAuthClientConfig } from './oauth-provider.js';
import type { ExternalProfile } from './user.js';

// Google dice si el correo es de verdad de esa persona con `email_verified`. Solo si lo afirma
// de forma explícita se considera verificado: la ausencia del dato NUNCA cuenta como "sí".
export function mapGoogleProfile(info: Record<string, unknown>): ExternalProfile | null {
  // `sub` es el identificador estable de la cuenta; el correo puede cambiar.
  const sub = stringField(info, 'sub');
  if (!sub) return null;
  const email = stringField(info, 'email') ?? '';
  return {
    provider: 'google',
    providerAccountId: sub,
    email,
    emailVerified: email !== '' && (info.email_verified === true || info.email_verified === 'true'),
    displayName: stringField(info, 'name') ?? (email || 'Google user'),
    avatarUrl: stringField(info, 'picture') ?? null,
  };
}

// Solo se piden los ámbitos de identidad (quién es). No se accede a nada de su cuenta de Google.
export function createGoogleOAuth(config: OAuthClientConfig, fetchFn?: typeof fetch): OidcOAuth {
  return new OidcOAuth(
    {
      ...config,
      provider: 'google',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      userinfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
      scope: 'openid email profile',
      // Deja elegir cuenta aunque haya una sesión de Google abierta (útil con varias cuentas).
      extraAuthorizeParams: { prompt: 'select_account' },
      mapProfile: mapGoogleProfile,
    },
    fetchFn,
  );
}
