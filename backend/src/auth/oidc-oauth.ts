import { AuthError } from './errors.js';
import type { OAuthClientConfig, OAuthProviderPort } from './oauth-provider.js';
import type { ExternalProfile, ProviderId } from './user.js';

// Lo que cambia entre un proveedor OpenID Connect y otro: sus direcciones, el ámbito que se pide y
// cómo se traduce lo que devuelven a nuestro perfil. Todo lo demás (el baile del código) es igual.
export interface OidcProviderConfig extends OAuthClientConfig {
  provider: ProviderId;
  authorizeUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
  scope: string;
  /** Parámetros extra de la URL de autorización (por ejemplo `prompt`). */
  extraAuthorizeParams?: Record<string, string>;
  /** Traduce la respuesta de "userinfo" a un perfil, o null si no trae lo imprescindible. */
  mapProfile: (userinfo: Record<string, unknown>) => ExternalProfile | null;
}

type FetchFn = typeof fetch;

// Un solo mensaje para todo fallo: el error original podría contener datos que no deben salir
// (el código, el secreto, la respuesta del proveedor).
const loginFailed = (provider: ProviderId): AuthError =>
  new AuthError('login_failed', `The ${provider} login could not be completed.`);

// Login con OpenID Connect (Google, Microsoft). Sin librerías: el código se cambia por un token
// directamente con el proveedor por HTTPS y los datos de la persona se piden a su endpoint
// "userinfo". Como el token llega por una conexión directa y segura con el proveedor, no hace falta
// validar la firma de un JWT.
export class OidcOAuth implements OAuthProviderPort {
  // `fetch` se inyecta para poder probar sin red.
  constructor(
    private readonly config: OidcProviderConfig,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  authorizeUrl(state: string): string {
    const url = new URL(this.config.authorizeUrl);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      response_type: 'code',
      scope: this.config.scope,
      state,
      ...this.config.extraAuthorizeParams,
    }).toString();
    return url.toString();
  }

  async fetchProfile(code: string): Promise<ExternalProfile> {
    const { provider } = this.config;
    try {
      // OAuth 2.0 estándar: el cuerpo va como formulario, no como JSON.
      const tokenResponse = await this.fetchFn(this.config.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          redirect_uri: this.config.redirectUri,
        }).toString(),
      });
      if (!tokenResponse.ok) throw loginFailed(provider);
      const { access_token: accessToken } = (await tokenResponse.json()) as {
        access_token?: string;
      };
      if (!accessToken) throw loginFailed(provider);

      const infoResponse = await this.fetchFn(this.config.userinfoUrl, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      });
      if (!infoResponse.ok) throw loginFailed(provider);
      const profile = this.config.mapProfile(
        (await infoResponse.json()) as Record<string, unknown>,
      );
      if (!profile) throw loginFailed(provider);
      return profile;
    } catch (error) {
      throw error instanceof AuthError ? error : loginFailed(provider);
    }
  }
}

// Ayudas para leer los campos de "userinfo" sin fiarse de su forma: lo que llega de fuera puede
// traer cualquier tipo.
export const stringField = (info: Record<string, unknown>, key: string): string | undefined => {
  const value = info[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
};
