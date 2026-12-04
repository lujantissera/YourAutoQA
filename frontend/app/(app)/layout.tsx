import { AppShell } from '../../components/app-shell';
import { AuthProvider } from '../../components/auth-provider';

// El layout de TODO lo que necesita sesión (panel, crear, control, detalle, admin) y de /login.
// "(app)" es un route group: la carpeta con paréntesis NO aparece en la URL, solo sirve para que
// estas pantallas tengan un layout distinto al de la portada pública (app/portada).
//
// AuthProvider pide la sesión: sin ella lleva a /login y no enseña nada de lo privado.
// AppShell pone la barra lateral cuando hay sesión.
export default function PrivateLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
