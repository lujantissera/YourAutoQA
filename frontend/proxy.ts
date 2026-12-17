import { NextResponse, type NextRequest } from 'next/server';
import { LANDING_PATH, routeAccess } from './lib/auth';

// Nombre de la cookie de sesión que pone el backend (http/cookies.ts).
const SESSION_COOKIE = 'yaqa_session';

// Se ejecuta ANTES de pintar cada pantalla (US-01.1). Solo comprueba que la cookie exista; si fuera
// falsa o hubiera caducado, el backend responde 401 y AuthProvider lleva al login.
// (En Next 16 "middleware" se llama "proxy".)
//   - Sin cookie en "/"  → REESCRIBE a la portada: el navegador sigue viendo "/" pero Next sirve
//     otra pantalla. (Un redirect cambiaría la URL y la portada no estaría en la raíz.)
//   - Sin cookie en otra pantalla privada → REDIRIGE a /login.
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has(SESSION_COOKIE);
  const access = routeAccess(request.nextUrl.pathname, hasSession);

  if (access === 'landing') {
    return NextResponse.rewrite(new URL(LANDING_PATH, request.url));
  }
  if (access === 'login') {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // No se aplica a la API (/api/*, que reenvía al backend), a los archivos de Next ni a imágenes.
  // Los iconos de la pestaña (icon.svg y apple-icon) también quedan fuera: sin esto, quien aún no
  // tiene sesión recibiría el HTML del login en lugar del icono.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|icon\\.svg|apple-icon|demo/).*)'],
};
