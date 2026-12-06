import { OidcOAuth, stringField } from './oidc-oauth.js';
import type { OAuthClientConfig } from './oauth-provider.js';
import type { ExternalProfile } from './user.js';

// Traduce lo que Microsoft devuelve en su endpoint "userinfo" a nuestro perfil (o null si no trae lo
// imprescindible). Mira microsoft-oauth.test.ts: ahí están, una a una, las reglas que tiene que cumplir.
//
// `info` es lo que llega de fuera: puede traer cualquier tipo y campos que no esperas. Usa
// `stringField(info, 'clave')`, que devuelve el texto o `undefined`, y compara con mapGoogleProfile
// (google-oauth.ts) para ver cómo se hace allí.
export function mapMicrosoftProfile(info: Record<string, unknown>): ExternalProfile | null {
  // `sub` identifica la cuenta de forma estable (para esta aplicación). Sin él no hay login.
  const sub = stringField(info, 'sub')?.trim();
  if (!sub) return null;
  const email = stringField(info, 'email')?.trim() ?? '';
  return {
    provider: 'microsoft',
    providerAccountId: sub,
    email,
    // Nunca verificado: el correo de Microsoft puede ser editable por el dueño de un tenant (nOAuth),
    // así que no puede darle a nadie el rol Admin vía ADMIN_EMAILS.
    emailVerified: false,
    displayName: stringField(info, 'name')?.trim() || email || 'Microsoft user',
    // La foto de Graph exige el token para descargarse: no se puede mostrar en el navegador.
    avatarUrl: null,
  };
}

// Microsoft Entra ID (cuentas de trabajo y personales). Igual que Google: solo se pide quién es.
// `tenant` va dentro de la URL, por eso la configuración (config.ts) solo acepta valores seguros.
export function createMicrosoftOAuth(
  config: OAuthClientConfig & { tenant: string },
  fetchFn?: typeof fetch,
): OidcOAuth {
  const base = `https://login.microsoftonline.com/${config.tenant}/oauth2/v2.0`;
  return new OidcOAuth(
    {
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
      provider: 'microsoft',
      authorizeUrl: `${base}/authorize`,
      tokenUrl: `${base}/token`,
      userinfoUrl: 'https://graph.microsoft.com/oidc/userinfo',
      scope: 'openid email profile',
      extraAuthorizeParams: { prompt: 'select_account' },
      mapProfile: mapMicrosoftProfile,
    },
    fetchFn,
  );
}
