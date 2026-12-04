import type { Metadata } from 'next';
import { Landing } from '../../components/landing';
import { DEMO_REQUEST_EMAIL, demoRequestHref } from '../../lib/landing';
import './landing.css';

export const metadata: Metadata = {
  title: 'YourAutoQA: del ticket de Jira a un test que pasa',
  description:
    'Genera, ejecuta y corrige tests de Robot Framework a partir de una User Story de Jira, y pregunta cuando falta información.',
};

// La portada pública. No se abre en /portada: proxy.ts la sirve en "/" a quien no tiene sesión
// (reescribe la URL), y quien sí la tiene ve el panel en esa misma dirección.
export default function LandingPage() {
  return <Landing demoHref={demoRequestHref(DEMO_REQUEST_EMAIL)} />;
}
