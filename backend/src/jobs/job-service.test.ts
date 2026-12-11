import { describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '../agent/config.js';
import { buildGraph } from '../agent/graph.js';
import {
  RunnerUnavailableError,
  type LlmPort,
  type RunnerPort,
  type RunResult,
  type UserStory,
} from '../agent/ports.js';
import { FakeLlm, FakeRunner } from '../agent/testing/fakes.js';
import { LlmError, type LlmErrorKind } from '../llm/openai-llm.js';
import { FakeJira } from '../jira/testing/fakes.js';
import { storyToPrompt } from '../jira/story-text.js';
import { InMemoryJobRepository } from './in-memory-job-repository.js';
import { JobService } from './job-service.js';

const story: UserStory = {
  key: 'YAQ-1',
  summary: 'Iniciar sesión con credenciales válidas',
  description: 'Como usuario registrado quiero iniciar sesión.',
  acceptanceCriteria: 'Dado un usuario en el login\nEntonces ve la página de productos',
};

// storyCheck desactivado por defecto: así los tests no cuentan esa llamada al LLM.
const baseConfig: AgentConfig = {
  maxAttempts: 5,
  maxTokens: 50_000,
  executionTimeoutSeconds: 120,
  maxClarifications: 3,
  storyCheck: false,
  explainFailures: false,
};
const pass: RunResult = { result: 'PASS', logs: 'ok', timedOut: false };
// Respuesta de LLM que es un .robot válido (si no, el agente la trata como no interpretable).
const code = (n: number) => `*** Test Cases ***\nTest ${n}`;

interface SetupOptions {
  llm?: LlmPort;
  config?: Partial<AgentConfig>;
  runner?: RunnerPort;
  onError?: (error: unknown) => void;
}

// Prepara el servicio con el grafo real y dobles de Jira, LLM y runner (nunca OpenAI ni Docker).
function setup(llmTexts: string[], runs: RunResult[], options: SetupOptions = {}) {
  const llm = new FakeLlm(llmTexts);
  const runner = options.runner ?? new FakeRunner(runs);
  const graph = buildGraph({
    llm: options.llm ?? llm,
    runner,
    config: { ...baseConfig, ...options.config },
  });
  const repository = new InMemoryJobRepository();
  const jira = new FakeJira({ 'YAQ-1': story });
  const service = new JobService({ jira, repository, graph, onError: options.onError });
  return { llm, jira, repository, service };
}

describe('JobService (RF-3, RNF-3)', () => {
  it('createJob pide la US a Jira y devuelve un job nuevo sin esperar al agente', async () => {
    const { jira, service } = setup([code(1)], [pass]);

    const job = await service.createJob('YAQ-1');
    await service.idle();

    expect(jira.calls).toEqual(['YAQ-1']);
    expect(job).toMatchObject({
      issueKey: 'YAQ-1',
      summary: 'Iniciar sesión con credenciales válidas',
      status: 'generating',
    });
  });

  it('el agente recibe el texto de la historia: clave, descripción y criterios', async () => {
    const { llm, service } = setup([code(1)], [pass]);

    await service.createJob('YAQ-1');
    await service.idle();

    expect(llm.calls[0]?.user).toContain(storyToPrompt(story));
  });

  it('al terminar con PASS, el job queda en done con su intento y los tokens', async () => {
    const { service } = setup([code(1)], [pass]);

    const { id } = await service.createJob('YAQ-1');
    await service.idle();

    const job = await service.getJob(id);
    expect(job?.status).toBe('done');
    expect(job?.attempts).toHaveLength(1);
    expect(job?.attempts[0]?.run.result).toBe('PASS');
    expect(job?.tokensUsed).toBeGreaterThan(0);
  });

  it('una US poco clara deja el job en awaiting_clarification con la pregunta (US-10)', async () => {
    const question = '¿Qué credenciales hay que usar?';
    const { service } = setup([JSON.stringify({ ready: false, question })], [], {
      config: { storyCheck: true },
    });

    const { id } = await service.createJob('YAQ-1');
    await service.idle();

    expect(await service.getJob(id)).toMatchObject({ status: 'awaiting_clarification', question });
  });

  it('guarda el progreso mientras el agente trabaja (US-07.5)', async () => {
    let release: (result: RunResult) => void = () => undefined;
    const blockedRunner: RunnerPort = {
      run: () =>
        new Promise<RunResult>((resolve) => {
          release = resolve;
        }),
    };
    const { service } = setup([code(1)], [], { runner: blockedRunner });

    const { id } = await service.createJob('YAQ-1');

    // El runner sigue bloqueado, pero la generación ya terminó y sus tokens ya están en el job.
    await vi.waitFor(async () => {
      expect((await service.getJob(id))?.tokensUsed).toBeGreaterThan(0);
    });
    expect((await service.getJob(id))?.status).toBe('generating');

    release(pass);
    await service.idle();
    expect((await service.getJob(id))?.status).toBe('done');
  });

  it('si Jira falla, createJob rechaza con ese error y no crea el job ni llama al LLM (RF-3, US-04.4)', async () => {
    const { llm, repository, service } = setup([code(1)], [pass]);
    const create = vi.spyOn(repository, 'create');

    await expect(service.createJob('YAQ-999')).rejects.toMatchObject({
      name: 'JiraError',
      kind: 'not_found',
    });

    expect(create).not.toHaveBeenCalled();
    expect(llm.calls).toHaveLength(0);
  });

  it('si el agente lanza una excepción, el job pasa a fail con un motivo limpio y se avisa con onError', async () => {
    const original = new Error('docker exploded: secret-detail');
    const brokenRunner: RunnerPort = {
      run: async () => {
        throw original;
      },
    };
    const onError = vi.fn();
    const { service } = setup([code(1)], [], { runner: brokenRunner, onError });

    const { id } = await service.createJob('YAQ-1');
    await service.idle();

    const job = await service.getJob(id);
    expect(job?.status).toBe('fail');
    expect(job?.failureReason).toMatch(/internal error/i);
    expect(job?.failureReason).not.toContain('secret-detail');
    expect(onError).toHaveBeenCalledWith(original);
  });

  it('getJob devuelve el job y, con un id desconocido, undefined', async () => {
    const { service } = setup([code(1)], [pass]);

    const { id } = await service.createJob('YAQ-1');
    await service.idle();

    expect(await service.getJob(id)).toMatchObject({ id, issueKey: 'YAQ-1' });
    expect(await service.getJob('no-existe')).toBeUndefined();
  });
});

describe('JobService.clarify (RF-9, US-11)', () => {
  const question = '¿Qué credenciales hay que usar?';
  const notReady = JSON.stringify({ ready: false, question });
  const answer = 'Con el usuario standard_user y la contraseña secret_sauce';

  // Un job que el agente ha pausado para preguntar: el comprobador de la US (storyCheck) dice
  // que falta información. Tras la respuesta, el agente genera el test y lo ejecuta.
  async function pausedJob() {
    const context = setup([notReady, code(1)], [pass], { config: { storyCheck: true } });
    const { id } = await context.service.createJob('YAQ-1');
    await context.service.idle();
    expect((await context.service.getJob(id))?.status).toBe('awaiting_clarification');
    return { ...context, id };
  }

  it('reanuda el job pausado con la respuesta del usuario y llega a done', async () => {
    const { llm, service, id } = await pausedJob();

    await service.clarify(id, answer);
    await service.idle();

    expect(await service.getJob(id)).toMatchObject({ status: 'done', question: null });
    // Las llamadas al LLM: 0 = comprobar la US, 1 = generar el test, ya con la respuesta dentro.
    expect(llm.calls[1]?.user).toContain(answer);
  });

  it('devuelve el job al instante, en generating y sin la pregunta antigua', async () => {
    const { service, id } = await pausedJob();

    const job = await service.clarify(id, answer);
    await service.idle();

    expect(job).toMatchObject({ id, status: 'generating', question: null });
  });

  it('con un id que no existe falla con job_not_found', async () => {
    const { service } = await pausedJob();

    await expect(
      service.clarify('22222222-2222-4222-8222-222222222222', answer),
    ).rejects.toMatchObject({ name: 'JobError', kind: 'job_not_found' });
  });

  it('si el job no está esperando una respuesta falla con not_awaiting_clarification y no reanuda al agente', async () => {
    const { llm, service } = setup([code(1)], [pass]);
    const { id } = await service.createJob('YAQ-1');
    await service.idle(); // el job termina en done sin preguntar nada

    await expect(service.clarify(id, answer)).rejects.toMatchObject({
      name: 'JobError',
      kind: 'not_awaiting_clarification',
    });
    expect(llm.calls).toHaveLength(1); // solo la generación original
  });

  it('dos respuestas seguidas: la segunda se rechaza y el agente se reanuda una sola vez', async () => {
    const { llm, service, id } = await pausedJob();

    const first = service.clarify(id, answer);
    await expect(service.clarify(id, 'otra respuesta')).rejects.toMatchObject({
      kind: 'not_awaiting_clarification',
    });
    await first;
    await service.idle();

    expect(llm.calls).toHaveLength(2); // comprobar la US + generar: ninguna llamada de más
  });
});

describe('JobService.rerun / regenerate / delete (acciones sobre un test ya lanzado)', () => {
  const fail: RunResult = { result: 'FAIL', logs: 'Element not found', timedOut: false };
  const notReady = JSON.stringify({ ready: false, question: '¿Qué credenciales?' });
  const ready = JSON.stringify({ ready: true });
  const missing = '22222222-2222-4222-8222-222222222222';

  // Un job que agotó su único intento (maxAttempts: 1): termina en fail con el código ya generado.
  async function failedJob(llmTexts = [code(1)], runs = [fail, pass]) {
    const context = setup(llmTexts, runs, { config: { maxAttempts: 1 } });
    const { id } = await context.service.createJob('YAQ-1');
    await context.service.idle();
    expect((await context.service.getJob(id))?.status).toBe('fail');
    return { ...context, id };
  }

  // Un runner que no termina hasta que se le diga: deja el job "en marcha" todo el rato que haga falta.
  function blockedJob() {
    let release: (result: RunResult) => void = () => undefined;
    const runner: RunnerPort = {
      run: () =>
        new Promise<RunResult>((resolve) => {
          release = resolve;
        }),
    };
    return { runner, release: (result: RunResult) => release(result) };
  }

  describe('rerun', () => {
    it('vuelve a ejecutar el mismo código sin llamar al LLM y deja el job en done con un único intento', async () => {
      const { llm, repository, service, id } = await failedJob();

      const job = await service.rerun(id);
      await service.idle();

      expect(job).toMatchObject({ id, status: 'running', attempts: [], tokensUsed: 0 });
      expect(llm.calls).toHaveLength(1); // solo la generación original
      const after = await repository.get(id);
      expect(after).toMatchObject({ status: 'done', failureReason: null });
      expect(after?.attempts).toHaveLength(1);
      expect(after?.attempts[0]).toMatchObject({ id: 1, attempt: 1, robotCode: code(1) });
      expect(after?.attempts[0]?.run.result).toBe('PASS');
    });

    it('vuelve a pedir la US a Jira (por si cambió)', async () => {
      const { jira, service, id } = await failedJob();

      await service.rerun(id);
      await service.idle();

      expect(jira.calls).toEqual(['YAQ-1', 'YAQ-1']);
    });

    it('si vuelve a fallar, empieza un ciclo nuevo de intentos (no arrastra los antiguos)', async () => {
      const { repository, service, id } = await failedJob([code(1)], [fail, fail]);

      await service.rerun(id);
      await service.idle();

      const after = await repository.get(id);
      expect(after?.status).toBe('fail');
      expect(after?.attempts).toHaveLength(1);
    });

    it('con un id que no existe falla con job_not_found', async () => {
      const { service } = setup([], []);

      await expect(service.rerun(missing)).rejects.toMatchObject({
        name: 'JobError',
        kind: 'job_not_found',
      });
    });

    it('con el job en marcha falla con job_busy y no toca nada', async () => {
      const { runner } = blockedJob();
      const { service, repository } = setup([code(1)], [], { runner });
      const { id } = await service.createJob('YAQ-1');
      await vi.waitFor(async () =>
        expect((await repository.get(id))?.tokensUsed).toBeGreaterThan(0),
      );

      await expect(service.rerun(id)).rejects.toMatchObject({ kind: 'job_busy' });
    });

    it('si el job espera una respuesta no hay nada que volver a lanzar: nothing_to_rerun', async () => {
      const { service } = setup([notReady], [], { config: { storyCheck: true } });
      const { id } = await service.createJob('YAQ-1');
      await service.idle();

      await expect(service.rerun(id)).rejects.toMatchObject({ kind: 'nothing_to_rerun' });
    });

    it('dos pulsaciones seguidas: la segunda se rechaza y el runner se usa una sola vez más', async () => {
      const { service, id } = await failedJob();

      const first = service.rerun(id);
      await expect(service.rerun(id)).rejects.toMatchObject({ kind: 'job_busy' });
      await first;
      await service.idle();

      expect((await service.getJob(id))?.attempts).toHaveLength(1);
    });
  });

  describe('regenerate', () => {
    it('lanza el grafo desde el principio: el LLM genera de nuevo y el job se rehace', async () => {
      const { llm, jira, service, id } = await failedJob([code(1), code(2)], [fail, pass]);

      const job = await service.regenerate(id);
      await service.idle();

      expect(job).toMatchObject({ id, status: 'generating', attempts: [], tokensUsed: 0 });
      expect(jira.calls).toEqual(['YAQ-1', 'YAQ-1']);
      expect(llm.calls).toHaveLength(2);
      const after = await service.getJob(id);
      expect(after).toMatchObject({ id, status: 'done', failureReason: null });
      expect(after?.attempts).toHaveLength(1);
      expect(after?.attempts[0]?.robotCode).toBe(code(2));
    });

    it('también vale para un job que espera una respuesta: empieza de cero y descarta la pausa', async () => {
      const { llm, service } = setup([notReady, ready, code(1)], [pass], {
        config: { storyCheck: true },
      });
      const { id } = await service.createJob('YAQ-1');
      await service.idle();
      expect((await service.getJob(id))?.status).toBe('awaiting_clarification');

      await service.regenerate(id);
      await service.idle();

      expect(await service.getJob(id)).toMatchObject({ status: 'done', question: null });
      expect(llm.calls).toHaveLength(3);
    });

    it('no arrastra las aclaraciones de la ejecución anterior', async () => {
      const { llm, service } = setup([notReady, code(1), ready, code(2)], [pass, pass], {
        config: { storyCheck: true },
      });
      const { id } = await service.createJob('YAQ-1');
      await service.idle();
      await service.clarify(id, 'Con standard_user');
      await service.idle();

      await service.regenerate(id);
      await service.idle();

      expect(llm.calls.at(-1)?.user).not.toContain('Con standard_user');
    });

    it('si Jira falla, rechaza con ese error y el job queda como estaba', async () => {
      const { jira, service, repository, id } = await failedJob();
      const before = await repository.get(id);
      vi.spyOn(jira, 'getUserStory').mockRejectedValueOnce(new Error('jira down'));

      await expect(service.regenerate(id)).rejects.toThrow('jira down');

      expect(await repository.get(id)).toEqual(before);
    });

    it('con un id que no existe falla con job_not_found', async () => {
      const { service } = setup([], []);

      await expect(service.regenerate(missing)).rejects.toMatchObject({ kind: 'job_not_found' });
    });

    it('con el job en marcha falla con job_busy', async () => {
      const { runner } = blockedJob();
      const { service, repository } = setup([code(1)], [], { runner });
      const { id } = await service.createJob('YAQ-1');
      await vi.waitFor(async () =>
        expect((await repository.get(id))?.tokensUsed).toBeGreaterThan(0),
      );

      await expect(service.regenerate(id)).rejects.toMatchObject({ kind: 'job_busy' });
    });
  });

  describe('delete', () => {
    it('borra el job y ya no se puede consultar ni sale en la lista', async () => {
      const { service, id } = await failedJob();

      await service.delete(id);

      expect(await service.getJob(id)).toBeUndefined();
      expect(await service.listJobs()).toEqual([]);
    });

    it('con un id que no existe falla con job_not_found', async () => {
      const { service } = setup([], []);

      await expect(service.delete(missing)).rejects.toMatchObject({ kind: 'job_not_found' });
    });

    it('con el job en marcha falla con job_busy y no lo borra', async () => {
      const { runner } = blockedJob();
      const { service, repository } = setup([code(1)], [], { runner });
      const { id } = await service.createJob('YAQ-1');
      await vi.waitFor(async () =>
        expect((await repository.get(id))?.tokensUsed).toBeGreaterThan(0),
      );

      await expect(service.delete(id)).rejects.toMatchObject({ kind: 'job_busy' });
      expect(await repository.get(id)).toBeDefined();
    });

    it('un job pausado esperando respuesta sí se puede borrar', async () => {
      const { service } = setup([notReady], [], { config: { storyCheck: true } });
      const { id } = await service.createJob('YAQ-1');
      await service.idle();

      await service.delete(id);

      expect(await service.getJob(id)).toBeUndefined();
    });
  });
});

describe('JobService.recoverInterrupted (3d)', () => {
  it('marca como fail los jobs que se quedaron en marcha y devuelve cuántos eran', async () => {
    const { repository, service } = setup([], []);
    const stuck = await repository.create({ issueKey: 'YAQ-1', summary: 'Colgado' });
    const finished = await repository.create({ issueKey: 'YAQ-2', summary: 'Terminado' });
    await repository.update(finished.id, { status: 'done' });

    const count = await service.recoverInterrupted();

    expect(count).toBe(1);
    expect(await service.getJob(stuck.id)).toMatchObject({
      status: 'fail',
      failureReason: 'The server restarted while the agent was running.',
    });
    expect((await service.getJob(finished.id))?.status).toBe('done');
  });
});

describe('JobService cuando el runner no está disponible (3d)', () => {
  it('el job pasa a fail con un motivo claro de Docker, sin preguntar al usuario', async () => {
    const runner: RunnerPort = {
      run: () => Promise.reject(new RunnerUnavailableError('daemon is down')),
    };
    const { service } = setup([code(1)], [], { runner });

    const job = await service.createJob('YAQ-1');
    await service.idle();

    expect(await service.getJob(job.id)).toMatchObject({
      status: 'fail',
      question: null,
      failureReason: 'Docker is not available. Start Docker and try again.',
    });
  });
});

describe('JobService cuando falla OpenAI (3d)', () => {
  const cases: [LlmErrorKind, string][] = [
    ['auth', 'OpenAI rejected the API key. Check OPENAI_API_KEY and restart the server.'],
    ['quota', 'OpenAI credit exhausted. Add credit and try again.'],
    ['rate_limit', 'OpenAI rate limit reached. Try again in a moment.'],
    ['network', 'Could not reach OpenAI. Check the connection and try again.'],
    ['unknown', 'The agent stopped because of an internal error.'],
  ];

  it.each(cases)('un error %s deja el job en fail con su motivo claro', async (kind, reason) => {
    const llm: LlmPort = { generate: () => Promise.reject(new LlmError(kind, 'detalle')) };
    const { service } = setup([], [], { llm });

    const job = await service.createJob('YAQ-1');
    await service.idle();

    expect(await service.getJob(job.id)).toMatchObject({ status: 'fail', failureReason: reason });
  });
});
