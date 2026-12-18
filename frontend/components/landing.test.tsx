import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Landing } from './landing';

describe('Landing (portada pública)', () => {
  it('explica qué hace la plataforma y lleva a iniciar sesión', () => {
    render(<Landing demoHref={null} />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/ticket de Jira/i);
    const enter = screen.getAllByRole('link', { name: 'Iniciar sesión' });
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

  it('marca RAG y CI/CD como parte del plan Pro a medida y lo que ya existe como disponible', () => {
    render(<Landing demoHref={null} />);

    const pro = screen.getByRole('region', { name: /Pro:/ });
    expect(within(pro).getAllByText('Plan Pro · a medida')).toHaveLength(2);
    // No se promete como producto terminado lo que se monta bajo contrato (D-74, D-81).
    expect(within(pro).queryByText('Próximamente')).not.toBeInTheDocument();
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

  it('enseña un vídeo de la aplicación después de los pasos, sin reproducirse solo', () => {
    render(<Landing demoHref={null} />);

    const section = screen.getByRole('region', { name: 'Míralo en acción' });
    const video = section.querySelector('video');
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute('controls');
    expect(video).not.toHaveAttribute('autoplay');
    // No se descarga el vídeo entero hasta que alguien lo pida (US-15.2).
    expect(video?.getAttribute('preload')).toBe('none');
    expect(video).toHaveAttribute('poster', '/demo/yourautoqa-demo-poster.jpg');
    expect(video?.querySelector('source')).toHaveAttribute('src', '/demo/yourautoqa-demo.mp4');
    // Los rótulos ya van grabados: se evita una pista de subtítulos que los duplicaría y se ofrece
    // la transcripción como texto (US-15.4).
    expect(video?.querySelector('track')).toBeNull();
    expect(screen.getByRole('link', { name: 'transcripción en texto' })).toHaveAttribute(
      'href',
      '/demo/yourautoqa-demo.es.vtt',
    );

    const steps = screen.getByRole('region', { name: 'Cómo funciona' });
    expect(section.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('ofrece el vídeo como enlace por si el navegador no lo reproduce', () => {
    render(<Landing demoHref={null} />);
    const link = screen.getByRole('link', { name: /descargar el vídeo/i });
    expect(link).toHaveAttribute('href', '/demo/yourautoqa-demo.mp4');
  });

  it('el diagrama de ejemplo es una ilustración y se avisa de ello', () => {
    render(<Landing demoHref={null} />);
    expect(screen.getByText('Ejemplo ilustrativo del ciclo del agente.')).toBeInTheDocument();
  });
});
