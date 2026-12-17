import Link from 'next/link';

// La portada pública (lo que ve quien llega sin sesión). Es un componente de servidor: no lleva
// JavaScript al navegador, y la animación del hero es solo CSS (landing.css).

// El retraso de cada paso de la animación del hero. Se pasa como variable CSS (--d) para que el
// orden de la secuencia se lea aquí y el CSS solo tenga una regla.
const delay = (seconds: number) => ({ '--d': `${seconds}s` }) as React.CSSProperties;

const ROBOT_EXAMPLE = `*** Test Cases ***
Login con usuario válido
    New Page    https://tienda.es
    Fill Text   id=user-name   standard_user
    Fill Text   id=password    ${'*'.repeat(8)}
    Click       id=login-button
    Get Url     *=    inventario`;

const STEPS = [
  {
    title: 'Lee la historia',
    text: 'Trae la User Story de Jira con su descripción y sus criterios de aceptación. Si no existe o no tienes permiso para verla, se detiene ahí.',
  },
  {
    title: 'Escribe el test',
    text: 'Genera un test en Robot Framework a partir de los criterios, listo para guardarlo en tu repositorio.',
  },
  {
    title: 'Lo ejecuta aislado',
    text: 'Lo corre en un contenedor con límites de memoria, CPU y tiempo, sin acceso a tus secretos ni a tus archivos.',
  },
  {
    title: 'Corrige o pregunta',
    text: 'Si falla por un error técnico, analiza el fallo y lo arregla, hasta 5 intentos. Si falta información en la historia, se detiene y te lo pregunta en vez de adivinar.',
  },
];

const GUARANTEES = [
  [
    'Roles',
    'Admin, QA Controller y QA Executer. Cada persona ve y hace solo lo que su rol permite.',
  ],
  ['Sin contraseñas', 'Se entra con una cuenta que ya tienes. Nunca guardamos una contraseña.'],
  ['Límites claros', 'Máximo de intentos por test y tiempo máximo por ejecución, configurables.'],
  [
    'Cuentas con aprobación',
    'Quien entra por primera vez no ve nada hasta que un Admin le da acceso.',
  ],
] as const;

function FlowDiagram({ label, nodes }: { label: string; nodes: readonly string[] }) {
  return (
    <ol className="lp-flow" aria-label={label}>
      {nodes.map((node) => (
        <li key={node} className="lp-flow-node">
          {node}
        </li>
      ))}
    </ol>
  );
}

export function Landing({ demoHref }: { demoHref: string | null }) {
  return (
    <div className="lp">
      <header className="lp-header">
        <div className="lp-wrap lp-header-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              QA
            </span>
            YourAutoQA
          </Link>
          <nav aria-label="Secciones">
            <a href="#video">Míralo</a>
            <a href="#como-funciona">Cómo funciona</a>
            <a href="#pro">Pro</a>
            <a href="#seguridad">Seguridad</a>
          </nav>
          <Link href="/login" className="lp-button lp-button-quiet">
            Entrar
          </Link>
        </div>
      </header>

      <main>
        <section className="lp-hero lp-wrap" aria-labelledby="lp-title">
          <div className="lp-hero-copy">
            <h1 id="lp-title">Del ticket de Jira a un test que pasa</h1>
            <p className="lp-lead">
              YourAutoQA lee tu User Story, escribe el test en Robot Framework, lo ejecuta y lo
              corrige hasta que pasa. Si a la historia le falta información, te pregunta.
            </p>
            <div className="lp-actions">
              <Link href="/login" className="lp-button lp-button-primary">
                Iniciar sesión
              </Link>
              {demoHref ? (
                <a href={demoHref} className="lp-button lp-button-quiet">
                  Solicitar una demo
                </a>
              ) : (
                <a href="#como-funciona" className="lp-button lp-button-quiet">
                  Ver cómo funciona
                </a>
              )}
            </div>
          </div>

          <figure
            className="lp-replay"
            aria-label="Ejemplo ilustrativo: la historia YAQ-4 se convierte en un test que falla una vez, se corrige y pasa"
          >
            <div className="lp-replay-head">
              <span className="lp-replay-key">YAQ-4</span>
              <span>Iniciar sesión con un usuario válido</span>
            </div>
            <p className="lp-story lp-rise" style={delay(0.3)}>
              Como cliente quiero iniciar sesión con mi usuario para ver el catálogo de productos.
            </p>
            <pre className="lp-code lp-rise" style={delay(1.1)}>
              <code>{ROBOT_EXAMPLE}</code>
            </pre>
            <ol className="lp-attempts">
              <li className="lp-attempt lp-rise" data-result="fail" style={delay(2.5)}>
                <span className="lp-cell" aria-hidden="true">
                  ✕
                </span>
                <span>
                  <strong>Intento 1: falla.</strong> No encuentra <code>id=user-name</code>.
                </span>
              </li>
              <li className="lp-attempt lp-rise" data-result="fix" style={delay(3.6)}>
                <span className="lp-cell" aria-hidden="true">
                  ↻
                </span>
                <span>
                  <strong>Corrige el selector</strong> y vuelve a ejecutar.
                </span>
              </li>
              <li className="lp-attempt lp-rise" data-result="pass" style={delay(4.7)}>
                <span className="lp-cell" aria-hidden="true">
                  ✓
                </span>
                <span>
                  <strong>Intento 2: pasa.</strong>
                </span>
              </li>
            </ol>
            <figcaption>Ejemplo ilustrativo del ciclo del agente.</figcaption>
          </figure>
        </section>

        <section id="video" className="lp-section lp-wrap" aria-labelledby="lp-video">
          <h2 id="lp-video">Míralo en acción</h2>
          <p className="lp-section-lead">
            Un minuto con la aplicación real: de la clave de Jira al test que pasa, la pregunta del
            agente y el control de tu equipo.
          </p>
          {/* Sin autoplay y con preload="none": no se descarga hasta que se pulsa (US-15.2). El archivo
              sale de nuestro dominio (public/demo), sin YouTube ni cookies de terceros (US-15.8). */}
          <video
            className="lp-video"
            controls
            preload="none"
            playsInline
            poster="/demo/yourautoqa-demo-poster.jpg"
          >
            <source src="/demo/yourautoqa-demo.mp4" type="video/mp4" />
            Tu navegador no puede reproducir este vídeo.
          </video>
          <p className="lp-video-note">
            Datos de prueba. Los rótulos ya van en el vídeo; también tienes la{' '}
            <a href="/demo/yourautoqa-demo.es.vtt">transcripción en texto</a>. ¿No se reproduce?{' '}
            <a href="/demo/yourautoqa-demo.mp4" download>
              Descargar el vídeo
            </a>
            .
          </p>
        </section>

        <section id="como-funciona" className="lp-section lp-wrap" aria-labelledby="lp-how">
          <h2 id="lp-how">Cómo funciona</h2>
          <p className="lp-section-lead">
            Cuatro pasos que se repiten solos hasta que el test pasa o hace falta una persona.
          </p>
          <ol className="lp-steps">
            {STEPS.map((step) => (
              <li key={step.title} className="lp-step">
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="pro" className="lp-section lp-wrap" aria-labelledby="lp-pro">
          <h2 id="lp-pro">Pro: más contexto y más automático</h2>
          <p className="lp-section-lead">
            La aplicación completa se instala en tu servidor con tu propia clave del modelo. El plan
            Pro añade lo siguiente, que montamos a medida para tu equipo.
          </p>

          <article className="lp-feature">
            <div className="lp-feature-copy">
              <p className="lp-status" data-status="pro">
                Plan Pro · a medida
              </p>
              <h3>Conocimiento de tu empresa</h3>
              <p>
                Sube tus manuales, flujos y tests existentes. YourAutoQA los indexa con embeddings y
                se los entrega al modelo al escribir cada test, para que use tus pantallas, tus
                nombres y tu forma de trabajar. Cada empresa solo accede a su propio índice. Lo
                configuramos contigo.
              </p>
            </div>
            <FlowDiagram
              label="De tus documentos al test"
              nodes={['Documentos y tests', 'Índice de embeddings', 'Prompt del test']}
            />
          </article>

          <article className="lp-feature">
            <div className="lp-feature-copy">
              <p className="lp-status" data-status="pro">
                Plan Pro · a medida
              </p>
              <h3>Integración con tu CI/CD</h3>
              <p>
                Lanza YourAutoQA desde tu pipeline: cuando una historia se cierra, genera el test,
                lo ejecuta y publica el resultado en la pull request y en Jira. Lo configuramos con
                tu pipeline.
              </p>
            </div>
            <FlowDiagram
              label="Del pipeline al resultado"
              nodes={['Pull request', 'Pipeline', 'YourAutoQA', 'Resultado en PR y Jira']}
            />
          </article>

          <article className="lp-feature">
            <div className="lp-feature-copy">
              <p className="lp-status" data-status="ready">
                <span aria-hidden="true">✓ </span>Disponible
              </p>
              <h3>En tu propio servidor</h3>
              <p>
                Se instala con Docker Compose en tu infraestructura, con tu Jira, tu dominio y tu
                clave del modelo.
              </p>
            </div>
            <FlowDiagram
              label="Qué se instala"
              nodes={['Interfaz', 'API y agente', 'Ejecutor aislado', 'Base de datos']}
            />
          </article>
        </section>

        <section id="seguridad" className="lp-section lp-wrap" aria-labelledby="lp-security">
          <h2 id="lp-security">Pensado para que lo use un equipo</h2>
          <dl className="lp-guarantees">
            {GUARANTEES.map(([term, text]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="lp-closing" aria-labelledby="lp-closing-title">
          <div className="lp-wrap lp-closing-inner">
            <h2 id="lp-closing-title">Pruébalo con tus propias historias</h2>
            <p>Te lo enseñamos con tu Jira y tus aplicaciones, no con un ejemplo de catálogo.</p>
            <div className="lp-actions">
              {demoHref && (
                <a href={demoHref} className="lp-button lp-button-primary">
                  Solicitar una demo
                </a>
              )}
              <Link
                href="/login"
                className={`lp-button ${demoHref ? 'lp-button-quiet' : 'lp-button-primary'}`}
              >
                Iniciar sesión
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-inner">
          <span>YourAutoQA</span>
          <span>Robot Framework, LangGraph y tu Jira.</span>
        </div>
      </footer>
    </div>
  );
}
