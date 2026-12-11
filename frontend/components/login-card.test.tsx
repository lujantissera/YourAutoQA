import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ProviderId } from '../lib/auth';
import { LoginCard } from './login-card';

// Un "backend" que ya respondió con estos proveedores (o que falló).
const providers = (list: ProviderId[]) => async () => list;
const failing = async (): Promise<ProviderId[]> => {
  throw new Error('network down');
};

describe('LoginCard', () => {
  it('ofrece iniciar sesión con Atlassian con un enlace (navegación completa, no fetch)', async () => {
    render(<LoginCard loadProviders={providers(['atlassian'])} />);
    const link = await screen.findByRole('link', { name: /iniciar sesión con atlassian/i });
    expect(link).toHaveAttribute('href', '/api/auth/login');
  });

  it('mientras no sabe qué proveedores hay, no enseña ningún botón (podría no funcionar)', () => {
    // Una carga que nunca termina: ni siquiera Atlassian se da por supuesto.
    render(<LoginCard loadProviders={() => new Promise(() => {})} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si el backend tiene Google configurado, ofrece también entrar con Google', async () => {
    render(<LoginCard loadProviders={providers(['atlassian', 'google'])} />);
    const link = await screen.findByRole('link', { name: /iniciar sesión con google/i });
    expect(link).toHaveAttribute('href', '/api/auth/google/login');
    expect(screen.getByRole('link', { name: /atlassian/i })).toBeInTheDocument();
  });

  it('sin Google configurado no hay botón de Google', async () => {
    render(<LoginCard loadProviders={providers(['atlassian'])} />);
    await screen.findByRole('link', { name: /atlassian/i });
    expect(screen.queryByRole('link', { name: /google/i })).not.toBeInTheDocument();
  });

  it('una instalación sin Atlassian no enseña su botón', async () => {
    render(<LoginCard loadProviders={providers(['google'])} />);
    await screen.findByRole('link', { name: /google/i });
    expect(screen.queryByRole('link', { name: /atlassian/i })).not.toBeInTheDocument();
  });

  it('si no se puede consultar qué proveedores hay, lo dice y no inventa botones', async () => {
    render(<LoginCard loadProviders={failing} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/no pudimos cargar/i);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('si el backend no ofrece ningún proveedor, da el mismo aviso', async () => {
    render(<LoginCard loadProviders={providers([])} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/no pudimos cargar/i);
  });

  it('no pide contraseñas propias y lo dice (US-01.6)', () => {
    render(<LoginCard loadProviders={providers(['atlassian'])} />);
    expect(screen.queryByLabelText(/contraseña/i)).not.toBeInTheDocument();
    expect(screen.getByText(/no guardamos contraseñas/i)).toBeInTheDocument();
  });

  it('sin error no muestra ningún aviso', () => {
    render(<LoginCard loadProviders={providers(['atlassian'])} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si el usuario canceló en el proveedor lo explica (US-01.4)', () => {
    render(<LoginCard errorCode="cancelled" loadProviders={providers(['atlassian'])} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/cancelaste/i);
  });

  it('un código de error desconocido no muestra nada', () => {
    render(<LoginCard errorCode="<img src=x>" loadProviders={providers(['atlassian'])} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
