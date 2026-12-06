import { Router, type CookieOptions, type Request, type Response } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { AuthError } from '../auth/errors.js';
import { ACTIONS, can } from '../auth/roles.js';
import { isProviderId, type ProviderId, type User } from '../auth/user.js';
import { currentUser } from './auth-middleware.js';
import { SESSION_COOKIE, STATE_COOKIE, readCookie } from './cookies.js';
import { errorBody } from './error-body.js';

// Lo que se muestra de un usuario: nunca nada del token ni de la sesión.
export const toPublicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  displayName: user.displayName,
  avatarUrl: user.avatarUrl,
  role: user.role,
});

const STATE_MAX_AGE_MS = 10 * 60 * 1000; // el usuario tiene 10 minutos para autorizar en el proveedor

// Dónde vuelve el navegador si el login no se completa. La pantalla /login (frontend) muestra un
// mensaje según el código. Rutas relativas: el navegador las resuelve contra el mismo origen.
const loginError = (code: 'state' | 'cancelled' | 'failed') => `/login?error=${code}`;

// El proveedor viene de la URL (/auth/:provider/login), es decir, de fuera: se comprueba antes de usarlo.
// Un nombre inventado y un proveedor sin configurar dan la misma respuesta (404), para no contar
// qué hay instalado más allá de lo que ya enseña /auth/providers.
function providerFromUrl(value: string): ProviderId {
  if (!isProviderId(value)) {
    throw new AuthError('provider_unavailable', 'Login with this provider is not available.');
  }
  return value;
}

export function authRoutes(auth: AuthService, options: { cookieSecure: boolean }): Router {
  const router = Router();

  // SameSite=Lax: la cookie viaja al volver del proveedor (navegación de primer nivel) pero NO en
  // peticiones POST hechas desde otras webs, lo que frena el CSRF.
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.cookieSecure,
    path: '/',
  };

  // 1) El navegador llega aquí; guardamos el `state` en una cookie y lo mandamos al proveedor.
  const startLogin = (provider: ProviderId) => (_req: Request, res: Response) => {
    const { state, url } = auth.startLogin(provider);
    res.cookie(STATE_COOKIE, state, { ...cookieOptions, maxAge: STATE_MAX_AGE_MS });
    res.redirect(url);
  };

  // 2) El proveedor devuelve al usuario aquí con ?code=...&state=... (o ?error=access_denied).
  const callback = (provider: ProviderId) => async (req: Request, res: Response) => {
    const expectedState = readCookie(req.headers.cookie, STATE_COOKIE);
    res.clearCookie(STATE_COOKIE, cookieOptions); // se usa una sola vez

    const { state, code, error } = req.query;
    if (!expectedState || typeof state !== 'string' || state !== expectedState) {
      res.redirect(loginError('state'));
      return;
    }
    if (error !== undefined) {
      res.redirect(loginError(error === 'access_denied' ? 'cancelled' : 'failed'));
      return;
    }
    if (typeof code !== 'string' || code === '') {
      res.redirect(loginError('failed'));
      return;
    }

    try {
      const { token } = await auth.completeLogin(code, provider);
      res.cookie(SESSION_COOKIE, token, {
        ...cookieOptions,
        maxAge: auth.sessionTtlSeconds * 1000,
      });
      res.redirect('/');
    } catch (caught) {
      // Un código rechazado por el proveedor es un caso normal; cualquier otro fallo (base de datos
      // caída...) sube al manejador de errores para que se registre.
      if (!(caught instanceof AuthError)) throw caught;
      res.redirect(loginError('failed'));
    }
  };

  // Atlassian conserva sus rutas de siempre: su "Callback URL" ya está registrada en su consola y
  // cambiarla rompería el login que funciona en producción.
  router.get('/login', startLogin('atlassian'));
  router.get('/callback', callback('atlassian'));

  // Con qué proveedores se puede entrar en esta instalación: la pantalla de login pinta un botón por
  // cada uno. No es secreto (cualquiera lo ve en la pantalla de login) y no exige sesión.
  router.get('/providers', (_req: Request, res: Response) => {
    res.json({ providers: auth.availableProviders() });
  });

  // El resto (Google, Microsoft): /auth/google/login y /auth/google/callback, etc.
  router.get('/:provider/login', (req: Request<{ provider: string }>, res: Response) => {
    startLogin(providerFromUrl(req.params.provider))(req, res);
  });
  router.get('/:provider/callback', (req: Request<{ provider: string }>, res: Response) =>
    callback(providerFromUrl(req.params.provider))(req, res),
  );

  // POST y no GET: cerrar sesión cambia el estado, y un GET se puede disparar desde cualquier <img>.
  router.post('/logout', async (req: Request, res: Response) => {
    await auth.logout(readCookie(req.headers.cookie, SESSION_COOKIE));
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  // Quién soy y qué puedo hacer. La interfaz usa `permissions` para decidir qué mostrar, pero el
  // backend vuelve a comprobarlo en cada petición.
  router.get('/me', (_req: Request, res: Response) => {
    const user = currentUser(res);
    if (!user) {
      res.status(401).json(errorBody('unauthorized', 'You must sign in.'));
      return;
    }
    res.json({
      user: toPublicUser(user),
      permissions: ACTIONS.filter((action) => can(user.role, action)),
    });
  });

  return router;
}
