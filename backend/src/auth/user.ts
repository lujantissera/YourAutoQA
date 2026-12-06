import type { Role } from './roles.js';

// Una persona que usa YourAutoQA. No guarda contraseña (US-01.6): quién es lo dice Atlassian.
export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
  createdAt: Date;
}

// Los proveedores con los que se puede entrar. Cada uno es un valor de `linked_accounts.provider`.
export const PROVIDERS = ['atlassian', 'google', 'microsoft'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const isProviderId = (value: string): value is ProviderId =>
  (PROVIDERS as readonly string[]).includes(value);

// Lo que un proveedor de identidad cuenta sobre quien acaba de iniciar sesión.
// `provider` + `providerAccountId` identifican la cuenta.
export interface ExternalProfile {
  provider: ProviderId;
  providerAccountId: string;
  email: string;
  /**
   * ¿El proveedor garantiza que esta persona es dueña de ese correo? Si es false, el correo solo se
   * muestra: no se usa para decidir nada de seguridad (por ejemplo, ser Admin por ADMIN_EMAILS).
   */
  emailVerified: boolean;
  displayName: string;
  avatarUrl: string | null;
}
