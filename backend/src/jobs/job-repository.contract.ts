import { afterEach, describe, expect, it } from 'vitest';
import type { AttemptRecord } from '../agent/state.js';
import type { JobRepository } from './job-repository.js';

// El "contrato" de JobRepository: lo que debe cumplir CUALQUIER implementación (en memoria,
// Postgres...). Cada implementación tiene su archivo de test que llama a esta función; si todas
// pasan lo mismo, son intercambiables y quien las usa no nota la diferencia.

export interface RepositoryOptions {
  newId?: () => string;
  now?: () => Date;
}

export interface RepositoryHarness {
  repository: JobRepository;
  /** Limpieza al terminar cada test (p. ej. borrar el schema de la base de datos). */
  dispose?: () => Promise<void>;
}

export type CreateHarness = (
  options: RepositoryOptions,
) => RepositoryHarness | Promise<RepositoryHarness>;

// Un UUID válido y fijo: Postgres no aceptaría un id cualquiera como 'job-1'.
const JOB_ID = '11111111-1111-4111-8111-111111111111';
const input = { issueKey: 'YAQ-1', summary: 'Iniciar sesión con credenciales válidas' };
const createdAt = new Date('2026-11-10T10:00:00Z');

const attempt = (id: number, overrides: Partial<AttemptRecord> = {}): AttemptRecord => ({
  id,
  attempt: id,
  robotCode: `*** Test Cases ***\nTest ${id}`,
  run: { result: 'FAIL', logs: `error ${id}`, timedOut: false },
  failureKind: null,
  explanation: null,
  ...overrides,
});

export function describeJobRepositoryContract(name: string, createHarness: CreateHarness): void {
  describe(`${name} (contrato de JobRepository)`, () => {
    // Cada test abre su propio repositorio; al terminar se limpia todo lo que se abrió.
    const opened: RepositoryHarness[] = [];
    const open = async (options: RepositoryOptions = {}): Promise<JobRepository> => {
      const harness = await createHarness(options);
      opened.push(harness);
      return harness.repository;
    };
    // Con id y hora fijos los resultados son predecibles.
    const openFixed = () => open({ newId: () => JOB_ID, now: () => createdAt });

    afterEach(async () => {
      for (const harness of opened.splice(0)) await harness.dispose?.();
    });

    it('create asigna id y fecha, guarda la clave y el título, y deja el resto en su valor inicial', async () => {
      const repository = await openFixed();

      expect(await repository.create(input)).toEqual({
        id: JOB_ID,
        issueKey: 'YAQ-1',
        summary: 'Iniciar sesión con credenciales válidas',
        status: 'generating',
        attempts: [],
        tokensUsed: 0,
        question: null,
        failureReason: null,
        createdAt,
      });
    });

    it('dos jobs reciben ids distintos con formato UUID', async () => {
      const repository = await open();

      const first = await repository.create(input);
      const second = await repository.create(input);

      expect(first.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      expect(second.id).not.toBe(first.id);
    });

    it('get devuelve el job creado y undefined si el id no existe', async () => {
      const repository = await openFixed();
      const created = await repository.create(input);

      expect(await repository.get(created.id)).toEqual(created);
      expect(await repository.get('22222222-2222-4222-8222-222222222222')).toBeUndefined();
    });

    // En la base de datos `id` es de tipo uuid: sin una comprobación previa, Postgres lanzaría un
    // error en vez de "no existe", y GET /jobs/no-existe acabaría en un 500 en lugar de un 404.
    it('un id que no tiene formato de UUID es "no existe": get devuelve undefined y update falla', async () => {
      const repository = await openFixed();

      expect(await repository.get('no-existe')).toBeUndefined();
      await expect(repository.update('no-existe', { status: 'done' })).rejects.toThrow(/no-existe/);
    });

    it('update mezcla los cambios, devuelve el job actualizado y conserva lo que no se toca', async () => {
      const repository = await openFixed();
      await repository.create(input);

      const updated = await repository.update(JOB_ID, { status: 'running', tokensUsed: 1200 });

      expect(updated).toMatchObject({
        status: 'running',
        tokensUsed: 1200,
        issueKey: 'YAQ-1',
        createdAt,
      });
      expect(await repository.get(JOB_ID)).toEqual(updated);
    });

    it('update con un UUID que no existe falla', async () => {
      const repository = await openFixed();

      await expect(
        repository.update('22222222-2222-4222-8222-222222222222', { status: 'done' }),
      ).rejects.toThrow(/22222222-2222-4222-8222-222222222222/);
    });

    it('devuelve copias: modificar el job recibido no cambia lo guardado', async () => {
      const repository = await openFixed();
      const created = await repository.create(input);

      created.tokensUsed = 99;
      created.status = 'done';

      expect(await repository.get(JOB_ID)).toMatchObject({ tokensUsed: 0, status: 'generating' });
    });

    it('update guarda los intentos y se leen idénticos (US-07.4)', async () => {
      const repository = await openFixed();
      await repository.create(input);
      const attempts = [
        attempt(1, { failureKind: 'technical' }),
        attempt(2, { run: { result: 'PASS', logs: 'ok', timedOut: false } }),
      ];

      const updated = await repository.update(JOB_ID, { attempts });

      expect(updated.attempts).toEqual(attempts);
      expect((await repository.get(JOB_ID))?.attempts).toEqual(attempts);
    });

    // D-77: la explicación del fallo se guarda con su intento y se puede añadir después de crearlo
    // (el intento nace sin ella y el nodo `explainFailure` se la pone).
    it('guarda la explicación de un intento y la actualiza después (D-77)', async () => {
      const repository = await openFixed();
      await repository.create(input);
      await repository.update(JOB_ID, { attempts: [attempt(1)] });

      const explained = attempt(1, { explanation: 'La página no tiene un campo de búsqueda.' });
      await repository.update(JOB_ID, { attempts: [explained] });

      expect((await repository.get(JOB_ID))?.attempts).toEqual([explained]);
    });

    it('un segundo update con la lista de intentos actualiza los existentes y añade los nuevos, sin duplicar', async () => {
      const repository = await openFixed();
      await repository.create(input);
      await repository.update(JOB_ID, { attempts: [attempt(1), attempt(2)] });

      // El servicio manda la lista completa tras cada paso: el 1 cambia, el 2 igual, el 3 es nuevo.
      const next = [
        attempt(1, { failureKind: 'technical' }),
        attempt(2),
        attempt(3, { run: { result: 'PASS', logs: 'ok', timedOut: false } }),
      ];
      await repository.update(JOB_ID, { attempts: next });

      expect((await repository.get(JOB_ID))?.attempts).toEqual(next);
    });

    it('un update sin intentos conserva los que ya había', async () => {
      const repository = await openFixed();
      await repository.create(input);
      await repository.update(JOB_ID, { attempts: [attempt(1)] });

      await repository.update(JOB_ID, { status: 'running' });

      expect((await repository.get(JOB_ID))?.attempts).toEqual([attempt(1)]);
    });

    it('la pregunta y el motivo del fallo se pueden poner y volver a dejar en null', async () => {
      const repository = await openFixed();
      await repository.create(input);

      await repository.update(JOB_ID, {
        question: '¿Qué credenciales uso?',
        failureReason: 'Motivo',
      });
      expect(await repository.get(JOB_ID)).toMatchObject({
        question: '¿Qué credenciales uso?',
        failureReason: 'Motivo',
      });

      await repository.update(JOB_ID, { question: null, failureReason: null });
      expect(await repository.get(JOB_ID)).toMatchObject({ question: null, failureReason: null });
    });

    // Un reloj que avanza un segundo en cada llamada: así el orden por fecha es siempre el mismo.
    const steppingClock = () => {
      let step = 0;
      return () => new Date(createdAt.getTime() + step++ * 1000);
    };

    it('list devuelve una lista vacía si no hay jobs', async () => {
      const repository = await open();

      expect(await repository.list()).toEqual([]);
    });

    it('list devuelve del más reciente al más antiguo, solo con los campos del resumen', async () => {
      const repository = await open({ now: steppingClock() });
      const first = await repository.create({ issueKey: 'YAQ-1', summary: 'Primero' });
      const second = await repository.create({ issueKey: 'YAQ-2', summary: 'Segundo' });

      expect(await repository.list()).toEqual([
        {
          id: second.id,
          issueKey: 'YAQ-2',
          summary: 'Segundo',
          status: 'generating',
          tokensUsed: 0,
          attemptCount: 0,
          createdAt: second.createdAt,
        },
        {
          id: first.id,
          issueKey: 'YAQ-1',
          summary: 'Primero',
          status: 'generating',
          tokensUsed: 0,
          attemptCount: 0,
          createdAt: first.createdAt,
        },
      ]);
    });

    it('list refleja el estado, los tokens y el número de intentos guardados', async () => {
      const repository = await open({ now: steppingClock() });
      const job = await repository.create(input);
      await repository.update(job.id, {
        status: 'running',
        tokensUsed: 500,
        attempts: [attempt(1), attempt(2)],
      });

      expect(await repository.list()).toMatchObject([
        { id: job.id, status: 'running', tokensUsed: 500, attemptCount: 2 },
      ]);
    });

    // Al arrancar el servidor, los jobs que estaban en marcha se quedaron sin quien los ejecute.
    // Los pausados esperando respuesta NO: esos se pueden reanudar (D-32).
    it('failInterrupted pasa a fail los jobs en marcha, con el motivo, y no toca el resto', async () => {
      const repository = await open({ now: steppingClock() });
      const generating = await repository.create(input);
      const running = await repository.create(input);
      const waiting = await repository.create(input);
      const done = await repository.create(input);
      await repository.update(running.id, { status: 'running' });
      await repository.update(waiting.id, { status: 'awaiting_clarification', question: '¿?' });
      await repository.update(done.id, { status: 'done' });

      const count = await repository.failInterrupted('Server restarted');

      expect(count).toBe(2);
      expect(await repository.get(generating.id)).toMatchObject({
        status: 'fail',
        failureReason: 'Server restarted',
      });
      expect(await repository.get(running.id)).toMatchObject({ status: 'fail' });
      expect(await repository.get(waiting.id)).toMatchObject({
        status: 'awaiting_clarification',
        failureReason: null,
      });
      expect(await repository.get(done.id)).toMatchObject({ status: 'done' });
    });

    it('failInterrupted devuelve 0 si no hay jobs en marcha', async () => {
      const repository = await open();

      expect(await repository.failInterrupted('Server restarted')).toBe(0);
    });

    it('reset deja el job como recién creado (sin intentos, tokens, pregunta ni motivo) y conserva id, clave y fecha', async () => {
      const repository = await openFixed();
      const { id } = await repository.create(input);
      await repository.update(id, {
        status: 'fail',
        attempts: [attempt(1), attempt(2)],
        tokensUsed: 500,
        question: '¿?',
        failureReason: 'Too many attempts',
      });

      const reset = await repository.reset(id);

      expect(reset).toEqual({
        id: JOB_ID,
        issueKey: 'YAQ-1',
        summary: 'Iniciar sesión con credenciales válidas',
        status: 'generating',
        attempts: [],
        tokensUsed: 0,
        question: null,
        failureReason: null,
        createdAt,
      });
      expect(await repository.get(id)).toEqual(reset);
    });

    it('reset de un id que no existe falla', async () => {
      const repository = await open();

      await expect(repository.reset(JOB_ID)).rejects.toThrow();
    });

    it('delete borra el job y sus intentos, y devuelve false si no existía', async () => {
      const repository = await openFixed();
      const { id } = await repository.create(input);
      await repository.update(id, { attempts: [attempt(1)] });

      expect(await repository.delete(id)).toBe(true);
      expect(await repository.get(id)).toBeUndefined();
      expect(await repository.list()).toEqual([]);
      expect(await repository.delete(id)).toBe(false);
      expect(await repository.delete('no-es-un-uuid')).toBe(false);
    });

    it('list devuelve como máximo 100 jobs, los más recientes', async () => {
      const repository = await open({ now: steppingClock() });
      const created: string[] = [];
      for (let index = 0; index < 101; index++) {
        created.push((await repository.create(input)).id);
      }

      const jobs = await repository.list();

      expect(jobs).toHaveLength(100);
      expect(jobs[0]?.id).toBe(created[100]); // el último creado, primero
      expect(jobs.map((job) => job.id)).not.toContain(created[0]); // el más antiguo queda fuera
    });
  });
}
