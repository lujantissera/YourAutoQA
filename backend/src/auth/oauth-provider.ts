import type { ExternalProfile } from './user.js';

// Puerto: lo que la aplicación necesita de CUALQUIER proveedor de identidad (Atlassian, Google,
// Microsoft). Los tests usan un doble; en producción, una clase que habla con el proveedor real.
// Así el servicio de login no sabe con quién habla y ningún test sale a internet.
export interface OAuthProviderPort {
  /** La URL a la que se manda al usuario para que autorice. `state` protege contra CSRF. */
  authorizeUrl(state: string): string;
  /** Cambia el código que devuelve el proveedor por el perfil del usuario. Lanza AuthError. */
  fetchProfile(code: string): Promise<ExternalProfile>;
}

// Las credenciales de la aplicación que se registra en cada proveedor (viven en el entorno).
export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}
