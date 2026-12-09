'use client';

import { useEffect, useState } from 'react';
import {
  getProviders,
  loginErrorMessage,
  providerLabel,
  providerLoginPath,
  type ProviderId,
} from '../lib/auth';

// La pantalla de login. Cada botón es un enlace normal (<a>), no un fetch: el navegador tiene que
// hacer una navegación completa para ir al proveedor y volver con la cookie puesta. Next reenvía
// /api/* al backend, que redirige al proveedor.
//
// Los botones salen de lo que el backend tiene configurado (GET /auth/providers): una instalación
// sin Google no enseña un botón que no funcionaría. Ningún proveedor se da por supuesto (ni siquiera
// Atlassian, que es opcional): hasta saber la respuesta no hay botones, y si la consulta falla se
// avisa en vez de enseñar botones que quizá no funcionen.
export function LoginCard({
  errorCode,
  loadProviders = getProviders,
}: {
  errorCode?: string;
  loadProviders?: () => Promise<ProviderId[]>;
}) {
  const error = loginErrorMessage(errorCode);
  // null = todavía cargando; [] = la consulta falló o no hay ninguno.
  const [providers, setProviders] = useState<ProviderId[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadProviders().then(
      (list) => {
        if (!cancelled) setProviders(list);
      },
      () => {
        if (!cancelled) setProviders([]);
      },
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

        {providers?.length === 0 && (
          <p role="alert" className="auth-notice" data-tone="fail">
            No pudimos cargar las opciones de acceso. Recarga la página en unos segundos.
          </p>
        )}

        <div className="login-providers" aria-busy={providers === null}>
          {providers?.map((provider) => (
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
