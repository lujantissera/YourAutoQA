'use client';

import { useEffect, useState } from 'react';
import {
  getProviders,
  loginErrorMessage,
  providerLabel,
  providerLoginPath,
  type ProviderId,
} from '../lib/auth';

// Mientras no sabemos qué más hay, solo se ofrece Atlassian: es el que siempre está configurado y
// así el botón de siempre sale al instante.
const DEFAULT_PROVIDERS: ProviderId[] = ['atlassian'];

// La pantalla de login. Cada botón es un enlace normal (<a>), no un fetch: el navegador tiene que
// hacer una navegación completa para ir al proveedor y volver con la cookie puesta. Next reenvía
// /api/* al backend, que redirige al proveedor.
//
// Los botones salen de lo que el backend tiene configurado (GET /auth/providers): una instalación
// sin Google no enseña un botón que no funcionaría.
export function LoginCard({
  errorCode,
  loadProviders = getProviders,
}: {
  errorCode?: string;
  loadProviders?: () => Promise<ProviderId[]>;
}) {
  const error = loginErrorMessage(errorCode);
  const [providers, setProviders] = useState<ProviderId[]>(DEFAULT_PROVIDERS);

  useEffect(() => {
    let cancelled = false;
    loadProviders().then(
      (list) => {
        if (!cancelled && list.length > 0) setProviders(list);
      },
      // Si no se puede consultar, se queda lo de siempre: no es un error que la persona deba ver.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [loadProviders]);

  return (
    <main className="page login-page">
      <section className="card login-card" aria-labelledby="login-title">
        <h1 id="login-title">Iniciar sesión</h1>
        <p className="page-sub">
          Entra con tu cuenta para generar y revisar tests de Robot Framework.
        </p>

        {error && (
          <p role="alert" className="auth-notice" data-tone="fail">
            {error}
          </p>
        )}

        <div className="login-providers">
          {providers.map((provider) => (
            <a
              key={provider}
              className="login-button"
              data-provider={provider}
              href={providerLoginPath(provider)}
            >
              Iniciar sesión con {providerLabel(provider)}
            </a>
          ))}
        </div>
        <p className="login-hint">
          No guardamos contraseñas: tu identidad la verifica el proveedor con el que entras.
        </p>
      </section>
    </main>
  );
}
