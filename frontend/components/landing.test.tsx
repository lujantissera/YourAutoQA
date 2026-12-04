import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Landing } from './landing';

describe('Landing (portada pública)', () => {
  it('explica qué hace la plataforma y lleva a entrar con Atlassian', () => {
    render(<Landing demoHref={null} />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/ticket de Jira/i);
    const enter = screen.getAllByRole('link', { name: 'Entrar con Atlassian' });
    expect(enter.length).toBeGreaterThan(0);
    for (const link of enter) expect(link).toHaveAttribute('href', '/login');
  });

  it('describe el flujo en cuatro pasos, incluido el de preguntar cuando falta información', () => {
    render(<Landing demoHref={null} />);

    const steps = within(screen.getByRole('region', { name: 'Cómo funciona' })).getAllByRole(
      'listitem',
    );
    expect(steps).toHaveLength(4);
    expect(steps[3]).toHaveTextContent(/te lo pregunta/i);
  });

  it('marca RAG y CI/CD como próximamente y lo que ya existe como disponible', () => {
    render(<Landing demoHref={null} />);

    const pro = screen.getByRole('region', { name: /Pro:/ });
    expect(within(pro).getAllByText('Próximamente')).toHaveLength(2);
    expect(within(pro).getByText(/Disponible/)).toBeInTheDocument();
    expect(within(pro).getByRole('heading', { name: 'Conocimiento de tu empresa' })).toBeVisible();
    expect(within(pro).getByRole('heading', { name: 'Integración con tu CI/CD' })).toBeVisible();
  });

  it('sin correo de demo configurado no enseña "Solicitar una demo"', () => {
    render(<Landing demoHref={null} />);
    expect(screen.queryByRole('link', { name: 'Solicitar una demo' })).not.toBeInTheDocument();
  });

  it('con correo de demo configurado enseña el enlace en el hero y en el cierre', () => {
    render(<Landing demoHref="mailto:ventas@ejemplo.com?subject=Demo" />);

    const links = screen.getAllByRole('link', { name: 'Solicitar una demo' });
    expect(links).toHaveLength(2);
    for (const link of links)
      expect(link).toHaveAttribute('href', expect.stringMatching(/^mailto:/));
  });

  it('el diagrama de ejemplo es una ilustración y se avisa de ello', () => {
    render(<Landing demoHref={null} />);
    expect(screen.getByText('Ejemplo ilustrativo del ciclo del agente.')).toBeInTheDocument();
  });
});
