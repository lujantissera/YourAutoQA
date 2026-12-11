import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '../agent/config.js';
import { buildGraph } from '../agent/graph.js';
import type { JiraPort, RunnerPort, RunResult, UserStory } from '../agent/ports.js';
import { FakeLlm, FakeRunner } from '../agent/testing/fakes.js';
import { AuthService } from '../auth/auth-service.js';
import { InMemoryAuthRepository } from '../auth/in-memory-auth-repository.js';
import { FakeAtlassian } from '../auth/testing/fakes.js';
import { JiraError, type JiraErrorKind } from '../jira/errors.js';
import { FakeJira } from '../jira/testing/fakes.js';
import { InMemoryJobRepository } from '../jobs/in-memory-job-repository.js';
import { JobService } from '../jobs/job-service.js';
import { createApp } from './app.js';
import { SESSION_COOKIE } from './cookies.js';

const story: UserStory = {
  key: 'YAQ-1',
  summary: 'Iniciar sesión con credenciales válidas',
  description: 'Como usuario registrado quiero iniciar sesión.',
  acceptanceCriteria: 'Dado un usuario en el login\nEntonces ve la página de productos',
};

const config: AgentConfig = {
  maxAttempts: 5,
  maxTokens: 50_000,
  executionTimeoutSeconds: 120,
  maxClarifications: 3,
  storyCheck: false,
  explainFailures: false,
};
const pass: RunResult = { result: 'PASS', logs: 'ok', timedOut: false };

interface SetupOptions {
  jira?: JiraPort;
  onError?: (error: unknown) => void;
  /** Respuestas guionizadas del LLM (por defecto, un .robot válido). */
  llmTexts?: string[];
  /** Resultados guionizados del runner (por defecto, un solo PASS). */
  runs?: RunResult[];
  /** Un runner propio (por ejemplo, uno que no termina) en lugar del guionizado. */
  runner?: RunnerPort;
  config?: Partial<AgentConfig>;
}

// La aplicación completa con el servicio real y dobles de Jira, LLM y runner. `supertest` hace las
// peticiones directamente a `app`, sin abrir ningún puerto.
async function setup(options: SetupOptions = {}) {
  const graph = buildGraph({
    llm: new FakeLlm(options.llmTexts ?? ['*** Test Cases ***\nTest 1']),
    runner: options.runner ?? new FakeRunner(options.runs ?? [pass]),
    config: { ...config, ...options.config },
  });
  const jobService = new JobService({
    jira: options.jira ?? new FakeJira({ 'YAQ-1': story }),
    repository: new InMemoryJobRepository(),
    graph,
  });
  // Estos tests son de los jobs, no del login: hay un usuario con rol QA Controller ya con sesión y
  // un envoltorio que añade su cookie a cada petición. (Los permisos se prueban en auth.test.ts.)
  const authRepository = new InMemoryAuthRepository();
  const authService = new AuthService({
    repository: authRepository,
    providers: {
      atlassian: new FakeAtlassian({
        tester: {
          provider: 'atlassian',
          providerAccountId: 'tester',
          email: 'tester@x.com',
          emailVerified: true,
          displayName: 'Tester',
          avatarUrl: null,
        },
      }),
    },
    sessionTtlHours: 12,
    adminEmails: [],
  });
  const { token, user } = await authService.completeLogin('tester');
  await authRepository.setRole(user.id, 'QA Controller');
  const inner = createApp({ jobService, authService, onError: options.onError });
  const app = express().use((req, _res, next) => {
    req.headers.cookie = `${SESSION_COOKIE}=${token}`;
    next();
  }, inner);
  return { app, jobService };
}

// Un Jira que falla siempre con el error que se le diga.
const failingJira = (error: unknown): JiraPort => ({
  getUserStory: async () => {
    throw error;
  },
});

describe('POST /jobs (RF-3, RNF-3)', () => {
  it('con una clave válida responde 202 con el job y la cabecera Location', async () => {
    const { app, jobService } = await setup();

    const response = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await jobService.idle();

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({
      issueKey: 'YAQ-1',
      summary: 'Iniciar sesión con credenciales válidas',
      status: 'generating',
    });
    expect(response.headers.location).toBe(`/jobs/${response.body.id}`);
  });

  it('una clave con formato inválido responde 400 invalid_key (US-03.4)', async () => {
    const { app } = await setup();

    const response = await request(app).post('/jobs').send({ issueKey: 'no es una clave' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_key');
  });

  it('una US que no existe responde 404 not_found (US-04.1)', async () => {
    const { app } = await setup();

    const response = await request(app).post('/jobs').send({ issueKey: 'YAQ-999' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it.each<[JiraErrorKind, number]>([
    ['forbidden', 403],
    ['unavailable', 502],
  ])(
    'un error de Jira %s responde %i con nuestro mensaje (US-04.2, US-04.5)',
    async (kind, status) => {
      const { app } = await setup({ jira: failingJira(new JiraError(kind, 'Mensaje limpio')) });

      const response = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });

      expect(response.status).toBe(status);
      expect(response.body).toEqual({ error: { code: kind, message: 'Mensaje limpio' } });
    },
  );

  it.each([{}, { issueKey: 42 }, { issueKey: null }, undefined])(
    'un cuerpo sin issueKey de texto responde 400 invalid_request: %j',
    async (body) => {
      const { app } = await setup();

      const response = await request(app).post('/jobs').send(body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    },
  );

  it('un JSON mal formado responde 400 invalid_request', async () => {
    const { app } = await setup();

    const response = await request(app)
      .post('/jobs')
      .set('Content-Type', 'application/json')
      .send('{esto no es json');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_request');
  });

  it('una excepción inesperada responde 500 con un mensaje genérico y avisa a onError (US-04.6)', async () => {
    const original = new Error('boom: secret-detail');
    const onError = vi.fn();
    const { app } = await setup({ jira: failingJira(original), onError });

    const response = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('internal_error');
    expect(JSON.stringify(response.body)).not.toContain('secret-detail');
    expect(onError).toHaveBeenCalledWith(original);
  });
});

describe('GET /jobs/:id', () => {
  it('devuelve el job con su estado actual (US-07.5)', async () => {
    const { app, jobService } = await setup();
    const created = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await jobService.idle();

    const response = await request(app).get(`/jobs/${created.body.id}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: created.body.id, issueKey: 'YAQ-1', status: 'done' });
    expect(response.body.attempts).toHaveLength(1);
  });

  it('con un id desconocido responde 404 job_not_found', async () => {
    const { app } = await setup();

    const response = await request(app).get('/jobs/no-existe');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('job_not_found');
  });
});

describe('GET /jobs', () => {
  it('sin jobs responde 200 con una lista vacía', async () => {
    const { app } = await setup();

    const response = await request(app).get('/jobs');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ jobs: [] });
  });

  it('devuelve los jobs del más reciente al más antiguo, solo con el resumen', async () => {
    const robot = '*** Test Cases ***\nTest 1';
    const { app, jobService } = await setup({ llmTexts: [robot, robot], runs: [pass, pass] });
    const first = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    const second = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await jobService.idle();

    const response = await request(app).get('/jobs');

    expect(response.status).toBe(200);
    expect(response.body.jobs.map((job: { id: string }) => job.id)).toEqual([
      second.body.id,
      first.body.id,
    ]);
    expect(response.body.jobs[0]).toMatchObject({
      issueKey: 'YAQ-1',
      summary: 'Iniciar sesión con credenciales válidas',
      status: 'done',
      attemptCount: 1,
    });
    expect(response.body.jobs[0]).not.toHaveProperty('attempts');
  });
});

describe('acciones sobre un test ya lanzado: rerun, regenerate y delete', () => {
  const fail: RunResult = { result: 'FAIL', logs: 'Element not found', timedOut: false };
  const missing = '22222222-2222-4222-8222-222222222222';

  // Un job que ya terminó en fail (un único intento permitido); el siguiente resultado del runner es PASS.
  async function failedJob() {
    const context = await setup({
      llmTexts: ['*** Test Cases ***\nTest 1', '*** Test Cases ***\nTest 2'],
      runs: [fail, pass],
      config: { maxAttempts: 1 },
    });
    const created = await request(context.app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await context.jobService.idle();
    const id = created.body.id as string;
    expect((await request(context.app).get(`/jobs/${id}`)).body.status).toBe('fail');
    return { ...context, id };
  }

  it('POST /jobs/:id/rerun responde 202 con el job en marcha y acaba en done sin llamar de nuevo al LLM', async () => {
    const { app, jobService, id } = await failedJob();

    const response = await request(app).post(`/jobs/${id}/rerun`);
    await jobService.idle();

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ id, status: 'running', attempts: [] });
    const finished = await request(app).get(`/jobs/${id}`);
    expect(finished.body).toMatchObject({ status: 'done' });
  });

  it('POST /jobs/:id/regenerate responde 202 con el job reiniciado y acaba en done', async () => {
    const { app, jobService, id } = await failedJob();

    const response = await request(app).post(`/jobs/${id}/regenerate`);
    await jobService.idle();

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ id, status: 'generating', attempts: [] });
    expect((await request(app).get(`/jobs/${id}`)).body.status).toBe('done');
  });

  it('DELETE /jobs/:id responde 204 y el job desaparece', async () => {
    const { app, id } = await failedJob();

    const response = await request(app).delete(`/jobs/${id}`);

    expect(response.status).toBe(204);
    expect((await request(app).get(`/jobs/${id}`)).status).toBe(404);
    expect((await request(app).get('/jobs')).body.jobs).toEqual([]);
  });

  it.each([
    ['post', 'rerun'],
    ['post', 'regenerate'],
    ['delete', ''],
  ] as const)(
    '%s /jobs/:id/%s con un id que no existe responde 404 job_not_found',
    async (method, action) => {
      const { app } = await setup();

      const response = await request(app)[method](`/jobs/${missing}${action && '/' + action}`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('job_not_found');
    },
  );

  it('con el job en marcha responde 409 job_busy (en las tres acciones)', async () => {
    // El runner no termina nunca: el job se queda en marcha todo el test.
    const neverEnds: RunnerPort = { run: () => new Promise<RunResult>(() => undefined) };
    const { app } = await setup({ runner: neverEnds });
    const created = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    const id = created.body.id as string;
    expect(created.body.status).toBe('generating');

    for (const [method, url] of [
      ['post', `/jobs/${id}/rerun`],
      ['post', `/jobs/${id}/regenerate`],
      ['delete', `/jobs/${id}`],
    ] as const) {
      const response = await request(app)[method](url);
      expect(response.status, `${method} ${url}`).toBe(409);
      expect(response.body.error.code).toBe('job_busy');
    }
  });

  it('un job que espera respuesta no se puede volver a lanzar: 409 nothing_to_rerun', async () => {
    const { app, jobService } = await setup({
      llmTexts: [JSON.stringify({ ready: false, question: '¿Qué credenciales?' })],
      config: { storyCheck: true },
    });
    const created = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await jobService.idle();

    const response = await request(app).post(`/jobs/${created.body.id}/rerun`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('nothing_to_rerun');
  });
});

describe('POST /jobs/:id/clarify (RF-9, US-11)', () => {
  const notReady = JSON.stringify({ ready: false, question: '¿Qué credenciales hay que usar?' });
  const answer = 'Con el usuario standard_user y la contraseña secret_sauce';

  // Un job que el agente ha pausado para preguntar (storyCheck dice que falta información).
  async function pausedJob() {
    const context = await setup({
      llmTexts: [notReady, '*** Test Cases ***\nTest 1'],
      config: { storyCheck: true },
    });
    const created = await request(context.app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await context.jobService.idle();
    return { ...context, id: created.body.id as string };
  }

  it('con una respuesta válida responde 202 con el job reanudado', async () => {
    const { app, jobService, id } = await pausedJob();

    const response = await request(app).post(`/jobs/${id}/clarify`).send({ answer });
    await jobService.idle();

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ id, status: 'generating', question: null });
    const finished = await request(app).get(`/jobs/${id}`);
    expect(finished.body.status).toBe('done');
  });

  it('acepta una respuesta de exactamente 2.000 caracteres', async () => {
    const { app, jobService, id } = await pausedJob();

    const response = await request(app)
      .post(`/jobs/${id}/clarify`)
      .send({ answer: 'x'.repeat(2000) });
    await jobService.idle();

    expect(response.status).toBe(202);
  });

  it('con un id desconocido responde 404 job_not_found', async () => {
    const { app } = await setup();

    const response = await request(app).post('/jobs/no-existe/clarify').send({ answer });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('job_not_found');
  });

  it('si el job no está esperando una respuesta responde 409 not_awaiting_clarification', async () => {
    const { app, jobService } = await setup();
    const created = await request(app).post('/jobs').send({ issueKey: 'YAQ-1' });
    await jobService.idle(); // este job termina en done sin preguntar nada

    const response = await request(app).post(`/jobs/${created.body.id}/clarify`).send({ answer });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('not_awaiting_clarification');
  });

  it.each([
    ['sin answer', {}],
    ['answer que no es texto', { answer: 42 }],
    ['answer vacío', { answer: '' }],
    ['answer solo con espacios', { answer: '   ' }],
    ['answer de más de 2.000 caracteres', { answer: 'x'.repeat(2001) }],
    ['sin cuerpo', undefined],
  ])('cuerpo inválido (%s): responde 400 invalid_request', async (_label, body) => {
    const { app, id } = await pausedJob();

    const response = await request(app).post(`/jobs/${id}/clarify`).send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_request');
  });
});
