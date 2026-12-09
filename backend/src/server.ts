// Punto de entrada del servidor: aquí se conectan las piezas REALES (Jira, OpenAI, Docker) a la API.
// No lleva tests porque solo cablea lo que ya está probado por separado con dobles; se verifica
// arrancándolo (`npm run dev` desde backend/) y haciendo peticiones con curl.
import { fileURLToPath } from 'node:url';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import OpenAI from 'openai';
import { Pool } from 'pg';
import { loadAgentConfig } from './agent/config.js';
import { AtlassianOAuth } from './auth/atlassian-oauth.js';
import { AuthService } from './auth/auth-service.js';
import { loadAuthConfig } from './auth/config.js';
import { createGoogleOAuth } from './auth/google-oauth.js';
import { createMicrosoftOAuth } from './auth/microsoft-oauth.js';
import { PostgresAuthRepository } from './auth/postgres-auth-repository.js';
import { buildGraph } from './agent/graph.js';
import { loadDatabaseUrl } from './db/config.js';
import { migrate } from './db/migrate.js';
import { createApp } from './http/app.js';
import { loadJiraConfig } from './jira/config.js';
import { RestJira } from './jira/rest-jira.js';
import { JobService } from './jobs/job-service.js';
import { PostgresJobRepository } from './jobs/postgres-job-repository.js';
import { loadOpenAiConfig } from './llm/config.js';
import { LlmError, OpenAiLlm } from './llm/openai-llm.js';
import { loadRunnerConfig } from './runner/config.js';
import { DockerRunner } from './runner/docker-runner.js';

// El .env está en la raíz del repo, fuera de backend/.
try {
  process.loadEnvFile('../.env');
} catch {
  // sin .env: puede que las variables ya vengan del entorno
}

// La API exige login (Fase 5). Hoy escucha solo en este equipo (127.0.0.1), pero dentro de un
// contenedor eso la haría inalcanzable para el resto del compose.
// HOST se configura por entorno; por defecto 127.0.0.1 (seguro por defecto). Si viene vacía el
// servidor no arranca: Node interpretaría '' como "todas las interfaces" y abriría la API a la red.
const HOST = (process.env.HOST ?? '127.0.0.1').trim();
if (HOST === '') {
  throw new Error('HOST must not be empty (leave it unset to use 127.0.0.1)');
}
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

// Un error de OpenAI ya trae un mensaje limpio: se imprime en una línea, sin el volcado completo.
const logError = (error: unknown): void => {
  if (error instanceof LlmError) {
    console.error(`LLM error (${error.kind}): ${error.message}`);
  } else {
    console.error('Unexpected error:', error);
  }
};

// Los jobs se guardan en PostgreSQL (D-47): sobreviven a un reinicio del servidor. Al arrancar se
// aplican las migraciones pendientes, así no hay que acordarse de `npm run migrate`. (En
// producción, con varias copias arrancando a la vez, esto se hará como un paso aparte.)
const databaseUrl = loadDatabaseUrl(process.env);
const pool = new Pool({ connectionString: databaseUrl });
await migrate(pool, fileURLToPath(new URL('../migrations', import.meta.url)));

// Dónde LangGraph guarda "en qué paso va cada job" (D-32): en Postgres, para que un job pausado
// esperando una respuesta se pueda reanudar aunque el servidor se reinicie. Crea sus propias tablas.
const checkpointer = PostgresSaver.fromConnString(databaseUrl);
await checkpointer.setup();

const openAi = loadOpenAiConfig(process.env);
const graph = buildGraph(
  {
    llm: new OpenAiLlm(new OpenAI({ apiKey: openAi.apiKey }), openAi.models),
    runner: new DockerRunner(loadRunnerConfig(process.env)),
    config: loadAgentConfig(process.env),
  },
  checkpointer,
);
const jobService = new JobService({
  jira: new RestJira(loadJiraConfig(process.env)),
  repository: new PostgresJobRepository(pool),
  graph,
  onError: logError,
});

const interrupted = await jobService.recoverInterrupted();
if (interrupted > 0) {
  process.stdout.write(`Marked ${interrupted} interrupted job(s) as failed.
`);
}

// Login con Atlassian (OAuth 2.0 3LO). El secreto solo sale del entorno (.env), nunca del código.
const authConfig = loadAuthConfig(process.env);
const authService = new AuthService({
  repository: new PostgresAuthRepository(pool),
  // Cada proveedor solo si están sus variables (si no, ni botón ni rutas: 404).
  providers: {
    ...(authConfig.atlassian && { atlassian: new AtlassianOAuth(authConfig.atlassian) }),
    ...(authConfig.google && { google: createGoogleOAuth(authConfig.google) }),
    ...(authConfig.microsoft && { microsoft: createMicrosoftOAuth(authConfig.microsoft) }),
  },
  sessionTtlHours: authConfig.sessionTtlHours,
  adminEmails: authConfig.adminEmails,
  defaultRole: authConfig.defaultNewUserRole,
});

createApp({
  jobService,
  authService,
  cookieSecure: authConfig.cookieSecure,
  onError: logError,
}).listen(port, HOST, () => {
  process.stdout.write(`API listening on http://${HOST}:${port}\n`);
});
