import { AuthError } from '../errors.js';
import type { OAuthProviderPort } from '../oauth-provider.js';
import type { ExternalProfile } from '../user.js';

// Doble de un proveedor de identidad (como FakeJira): "canjea" cada código por el perfil que se le
// haya dado y rechaza los demás. Nunca sale a internet: los tests no hablan con proveedores reales.
export class FakeProvider implements OAuthProviderPort {
  constructor(
    private readonly label: string,
    private readonly profiles: Record<string, ExternalProfile>,
  ) {}

  authorizeUrl(state: string): string {
    return `https://fake.${this.label}.test/authorize?state=${state}`;
  }

  async fetchProfile(code: string): Promise<ExternalProfile> {
    const profile = this.profiles[code];
    if (!profile) {
      throw new AuthError('login_failed', `The ${this.label} login could not be completed.`);
    }
    return profile;
  }
}

// Atlassian era el único proveedor y muchos tests lo usan con este nombre.
export class FakeAtlassian extends FakeProvider {
  constructor(profiles: Record<string, ExternalProfile>) {
    super('atlassian', profiles);
  }
}
