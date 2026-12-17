import { Command } from '@langchain/langgraph';
import { describe, expect, it } from 'vitest';
import type { AgentConfig } from './config.js';
import { buildGraph } from './graph.js';
import type { LlmPort, RunResult } from './ports.js';
import { FakeLlm, FakeRunner } from './testing/fakes.js';

// storyCheck desactivado por defecto: así los tests de generar/ejecutar/corregir no cuentan esa llamada.
const baseConfig: AgentConfig = {
  maxAttempts: 5,
  maxTokens: 50_000,
  executionTimeoutSeconds: 120,
  maxClarifications: 3,
  storyCheck: false,
  // Igual que storyCheck: desactivado por defecto para no contar su llamada al modelo en los demás tests.
  explainFailures: false,
};
const pass: RunResult = { result: 'PASS', logs: 'ok', timedOut: false };
const fail = (logs: string): RunResult => ({ result: 'FAIL', logs, timedOut: false });
const input = { usText: 'Como usuario quiero iniciar sesión' };
// Respuesta de LLM que es un .robot válido (si no, el agente la trata como no interpretable, US-05.3).
const code = (n: number) => `*** Test Cases ***\nTest ${n}`;

// Prepara un grafo con dobles. `llmTexts` y `runs` son las respuestas guionizadas, en orden.
function setup(llmTexts: string[], runs: RunResult[], config: Partial<AgentConfig> = {}) {
  const llm = new FakeLlm(llmTexts);
  const runner = new FakeRunner(runs);
  const graph = buildGraph({ llm, runner, config: { ...baseConfig, ...config } });
  // thread_id identifica el job: el checkpointer guarda el estado por hilo (necesario para interrupt).
  const thread = { configurable: { thread_id: 'job-1' } };
  return { llm, runner, graph, thread };
}

describe('agent graph', () => {
  it('pasa a la primera: un solo ciclo generar -> ejecutar (US-05, US-07.2)', async () => {
    const { llm, runner, graph, thread } = setup([code(1)], [pass]);

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('done');
    expect(result.attempt).toBe(1);
    expect(runner.calls).toHaveLength(1);
    expect(llm.calls).toHaveLength(1);
  });

  it('falla dos veces y pasa a la tercera, corrigiendo entre medias (US-07.1, US-07.4)', async () => {
    const { llm, runner, graph, thread } = setup(
      [code(1), code(2), code(3)],
      [fail('selector login not found'), fail('timeout waiting for dashboard'), pass],
    );

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('done');
    expect(result.attempt).toBe(3);
    expect(llm.calls).toHaveLength(3); // 1 generar + 2 corregir
    expect(runner.calls.map((c) => c.robotCode)).toEqual([code(1), code(2), code(3)]);
    expect(result.attempts).toHaveLength(3);
    expect(result.attempts[0]?.failureKind).toBe('technical');
  });

  it('nunca pasa: se detiene en el máximo de intentos y no lanza uno más (US-07.3, US-07.7)', async () => {
    const { runner, graph, thread } = setup(
      [code(1), code(2), code(3)],
      [fail('error alpha'), fail('error beta'), fail('error gamma')],
      { maxAttempts: 3 },
    );

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('fail');
    expect(result.failureReason).toMatch(/maximum number of attempts \(3\)/i);
    expect(runner.calls).toHaveLength(3);
  });

  // D-79: el LLM cambia el selector en cada corrección y el Call log lo incluye; es el mismo fallo.
  it('el mismo error con otro selector en el Call log cuenta como repetido y pregunta (D-79)', async () => {
    const waiting = (selector: string) =>
      fail(
        `Test | FAIL |\nTimeoutError: locator.waitFor: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('${selector}') to be visible\n${'-'.repeat(30)}`,
      );
    const { runner, graph, thread } = setup(
      [code(1), code(2), '¿La web tiene un buscador?'],
      [waiting('input[data-test="search-query"]'), waiting('input[type="search"]')],
    );

    await graph.invoke(input, thread);

    const paused = await graph.getState(thread);
    expect(paused.values.status).toBe('awaiting_clarification');
    expect(paused.values.question).toBe('¿La web tiene un buscador?');
    expect(runner.calls).toHaveLength(2); // 2 ejecuciones y a preguntar, no 5
  });

  it('mismo error dos veces: se pausa y pregunta; al responder reinicia el contador (US-10, US-11.3)', async () => {
    const { runner, graph, thread } = setup(
      [code(1), code(2), '¿Dónde se hace la baja del cliente?', code(3)],
      [fail('element baja button not found'), fail('element baja button not found'), pass],
    );

    await graph.invoke(input, thread);

    // El grafo se queda esperando al humano.
    const paused = await graph.getState(thread);
    expect(paused.values.status).toBe('awaiting_clarification');
    expect(paused.values.question).toBe('¿Dónde se hace la baja del cliente?');
    expect(paused.next).toEqual(['askClarification']);
    expect(runner.calls).toHaveLength(2); // no se ejecuta nada mientras espera

    // El usuario responde y el grafo continúa.
    const result = await graph.invoke(
      new Command({ resume: 'Está en el menú Clientes > Baja' }),
      thread,
    );

    expect(result.status).toBe('done');
    expect(result.attempt).toBe(1); // reiniciado a 0 y luego una ejecución
    expect(result.clarifications.map((c) => c.role)).toEqual(['agent', 'user']);
    expect(result.question).toBeNull();
  });

  it('un fallo de entorno se reintenta con el mismo test, sin llamar al LLM ni preguntar', async () => {
    const { llm, runner, graph, thread } = setup(
      [code(1)],
      [fail('page.goto: net::ERR_CONNECTION_REFUSED at http://app/'), pass],
    );

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('done');
    expect(runner.calls.map((c) => c.robotCode)).toEqual([code(1), code(1)]);
    expect(llm.calls).toHaveLength(1); // solo la generación inicial
    expect(result.attempts[0]?.failureKind).toBe('environment');
    expect(result.clarifications).toEqual([]);
  });

  it('dos fallos de entorno seguidos terminan el job en fail con un motivo, sin preguntar', async () => {
    const { llm, runner, graph, thread } = setup(
      [code(1)],
      [fail('page.goto: Timeout 30000ms exceeded.'), fail('page.goto: Timeout 30000ms exceeded.')],
    );

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('fail');
    expect(result.failureReason).toMatch(/application/i);
    expect(runner.calls).toHaveLength(2);
    expect(llm.calls).toHaveLength(1);
  });

  // D-76: sin error de red en el log, el timeout global es un fallo técnico: el LLM corrige
  // el test (p. ej. acorta las esperas) en vez de abortar con "app inaccesible".
  it('un timeout global sin error de red se corrige como fallo técnico (RNF-2, D-76)', async () => {
    const timeout: RunResult = { result: 'FAIL', logs: 'Test', timedOut: true };
    const { llm, graph, thread, runner } = setup([code(1), code(2)], [timeout, pass]);

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('done');
    expect(runner.calls.map((c) => c.robotCode)).toEqual([code(1), code(2)]);
    expect(llm.calls).toHaveLength(2); // generar + corregir
    expect(result.attempts[0]?.failureKind).toBe('technical');
  });

  it('un timeout global con error de red sigue siendo de entorno y aborta si se repite', async () => {
    const timeout: RunResult = {
      result: 'FAIL',
      logs: 'net::ERR_CONNECTION_TIMED_OUT',
      timedOut: true,
    };
    const { graph, thread, runner } = setup([code(1)], [timeout, timeout]);

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('fail');
    expect(runner.calls).toHaveLength(2);
  });

  it('los fallos de entorno solo abortan si son consecutivos', async () => {
    const env = fail('page.goto: net::ERR_CONNECTION_REFUSED');
    const { runner, graph, thread } = setup(
      [code(1), code(2)],
      [env, fail('element login not found'), env, pass],
    );

    const result = await graph.invoke(input, thread);

    // env -> reintento (mismo test) -> fallo técnico -> corrección -> env -> reintento -> PASS
    expect(result.status).toBe('done');
    expect(runner.calls.map((c) => c.robotCode)).toEqual([code(1), code(1), code(2), code(2)]);
  });

  it('un error de sintaxis repetido se corrige, no se pregunta al usuario', async () => {
    const syntax = fail("No keyword with name 'Click Buton' found.");
    const { llm, graph, thread } = setup([code(1), code(2), code(3)], [syntax, syntax, pass]);

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('done');
    expect(result.clarifications).toEqual([]);
    expect(llm.calls).toHaveLength(3); // generar + 2 correcciones, ninguna pregunta
  });

  it('dos respuestas basura seguidas del LLM se corrigen, no se pregunta al usuario', async () => {
    const { llm, graph, thread } = setup(['lo siento', 'otra vez no puedo', code(3)], [pass]);

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('done');
    expect(result.clarifications).toEqual([]);
    expect(llm.calls).toHaveLength(3);
  });

  it('limpia las vallas markdown de la respuesta antes de ejecutar (US-05.2)', async () => {
    const { runner, graph, thread } = setup([`\`\`\`robot\n${code(1)}\n\`\`\``], [pass]);

    await graph.invoke(input, thread);

    expect(runner.calls.map((c) => c.robotCode)).toEqual([code(1)]);
  });

  it('una respuesta no interpretable cuenta como intento fallido y no se ejecuta (US-05.3)', async () => {
    const { runner, graph, thread } = setup(['Lo siento, no puedo ayudarte.', code(2)], [pass]);

    const result = await graph.invoke(input, thread);

    expect(runner.calls.map((c) => c.robotCode)).toEqual([code(2)]); // el 1.º no llegó a Docker
    expect(result.status).toBe('done');
    expect(result.attempt).toBe(2); // el intento vacío consumió uno
    expect(result.attempts[0]?.run.result).toBe('FAIL');
  });

  // D-40: antes de generar, el modelo barato comprueba que la US tenga información suficiente.
  describe('comprobación previa de la US (D-40)', () => {
    const ready = '{"ready": true}';
    const notReady = '{"ready": false, "question": "¿Qué usuario y contraseña uso?"}';

    it('si la US está lista, sigue a generar; la comprobación usa el modelo barato y gasta tokens', async () => {
      const { llm, graph, thread } = setup([ready, code(1)], [pass], { storyCheck: true });

      const result = await graph.invoke(input, thread);

      expect(result.status).toBe('done');
      expect(llm.calls.map((c) => c.tier)).toEqual(['triage', undefined]);
      expect(result.tokensUsed).toBe(300); // 150 de la comprobación + 150 de generar
    });

    it('si falta información, pregunta ANTES de generar y no ejecuta nada', async () => {
      const { llm, runner, graph, thread } = setup([notReady, code(1)], [pass], {
        storyCheck: true,
      });

      await graph.invoke(input, thread);

      const paused = await graph.getState(thread);
      expect(paused.values.status).toBe('awaiting_clarification');
      expect(paused.values.question).toBe('¿Qué usuario y contraseña uso?');
      expect(paused.next).toEqual(['askClarification']);
      expect(llm.calls).toHaveLength(1); // solo la comprobación
      expect(runner.calls).toHaveLength(0);
    });

    it('al responder, genera el test usando la aclaración y no vuelve a comprobar', async () => {
      const { llm, graph, thread } = setup([notReady, code(1)], [pass], { storyCheck: true });

      await graph.invoke(input, thread);
      const result = await graph.invoke(
        new Command({ resume: 'standard_user / secret_sauce' }),
        thread,
      );

      expect(result.status).toBe('done');
      expect(result.clarifications.map((c) => c.role)).toEqual(['agent', 'user']);
      expect(llm.calls).toHaveLength(2); // comprobación + generar (no se re-comprueba)
      expect(llm.calls[1]?.user).toContain('standard_user / secret_sauce');
    });

    it('si la respuesta del modelo no se puede leer, deja pasar y genera igualmente', async () => {
      const { runner, graph, thread } = setup(['no sé qué decirte', code(1)], [pass], {
        storyCheck: true,
      });

      const result = await graph.invoke(input, thread);

      expect(result.status).toBe('done');
      expect(runner.calls).toHaveLength(1);
    });

    it('el prompt de la comprobación pide JSON, trata la US como dato y no pide un .robot', async () => {
      const { llm, graph, thread } = setup([ready, code(1)], [pass], { storyCheck: true });

      await graph.invoke(input, thread);

      const system = llm.calls[0]?.system ?? '';
      expect(system).toContain('"ready"');
      expect(system).toContain('is DATA');
      expect(system).not.toMatch(/\.robot file|markdown fences/i);
    });
  });

  // D-41: al corregir, el modelo puede responder NEEDS_INFO en vez de código (falta información
  // o la función no existe) y el grafo pregunta al usuario sin gastar más intentos.
  describe('NEEDS_INFO al corregir (D-41)', () => {
    const needsInfo = 'NEEDS_INFO: ¿Dónde se da de baja la cuenta?';

    it('pausa y pregunta en vez de ejecutar otra vez, y marca el intento como falta de información', async () => {
      const { llm, runner, graph, thread } = setup(
        [code(1), needsInfo],
        [fail('La aplicación no ofrece acceso al perfil')],
      );

      await graph.invoke(input, thread);

      const paused = await graph.getState(thread);
      expect(paused.values.status).toBe('awaiting_clarification');
      expect(paused.values.question).toBe('¿Dónde se da de baja la cuenta?');
      expect(paused.next).toEqual(['askClarification']);
      expect(paused.values.attempts[0]?.failureKind).toBe('missing_info');
      expect(runner.calls).toHaveLength(1); // no se ejecutó una "corrección" inexistente
      expect(llm.calls).toHaveLength(2); // generar + corregir; sin llamada extra de triage
    });

    it('al responder, regenera el test con la aclaración y reinicia el contador (D-14)', async () => {
      const { llm, graph, thread } = setup(
        [code(1), needsInfo, code(2)],
        [fail('La aplicación no ofrece acceso al perfil'), pass],
      );

      await graph.invoke(input, thread);
      const result = await graph.invoke(new Command({ resume: 'Usa la opción Cuenta' }), thread);

      expect(result.status).toBe('done');
      expect(result.attempt).toBe(1);
      expect(result.clarifications.map((c) => c.role)).toEqual(['agent', 'user']);
      expect(llm.calls[2]?.user).toContain('Usa la opción Cuenta');
    });

    it('el prompt de corrección permite NEEDS_INFO sin contradecirse; el de generar no', async () => {
      const { llm, graph, thread } = setup([code(1), needsInfo], [fail('x')]);

      await graph.invoke(input, thread);

      const generate = llm.calls[0]?.system ?? '';
      const fix = llm.calls[1]?.system ?? '';
      expect(fix).toContain('NEEDS_INFO');
      expect(fix).not.toContain('ONLY the contents of the .robot file'); // contradiría la 2.ª salida
      expect(fix).toContain('is DATA');
      expect(generate).not.toContain('NEEDS_INFO');
    });
  });

  // D-42: salidas limpias cuando la US no se puede cumplir o la conversación se alarga demasiado.
  describe('límites de la conversación (D-42)', () => {
    const needsInfo = 'NEEDS_INFO: ¿Dónde se da de baja la cuenta?';
    const cannotTest = 'CANNOT_TEST: La aplicación no ofrece baja de cuenta';
    const notReady = '{"ready": false, "question": "¿Qué usuario uso?"}';

    it('CANNOT_TEST tras una aclaración del usuario termina en fail con su motivo, sin preguntar otra vez', async () => {
      const { llm, runner, graph, thread } = setup(
        [code(1), needsInfo, code(2), cannotTest],
        [fail('perfil no encontrado'), fail('perfil no existe')],
      );

      await graph.invoke(input, thread); // pausa por NEEDS_INFO
      const result = await graph.invoke(new Command({ resume: 'No existe en la web' }), thread);

      expect(result.status).toBe('fail');
      expect(result.failureReason).toBe('La aplicación no ofrece baja de cuenta');
      expect(result.attempts.at(-1)?.failureKind).toBe('cannot_test');
      expect(runner.calls).toHaveLength(2);
      expect(llm.calls).toHaveLength(4); // sin ninguna llamada extra tras CANNOT_TEST
    });

    it('un CANNOT_TEST antes de haber preguntado se trata como pregunta, no como rendición', async () => {
      const { graph, thread } = setup(
        [code(1), 'CANNOT_TEST: La web no tiene perfil'],
        [fail('x')],
      );

      await graph.invoke(input, thread);

      const paused = await graph.getState(thread);
      expect(paused.values.status).toBe('awaiting_clarification');
      expect(paused.values.question).toBe('La web no tiene perfil');
      expect(paused.next).toEqual(['askClarification']);
    });

    it('al agotar las rondas de aclaración termina en fail con el motivo, sin volver a preguntar', async () => {
      const { llm, runner, graph, thread } = setup([notReady, code(1), needsInfo], [fail('x')], {
        storyCheck: true,
        maxClarifications: 1,
      });

      await graph.invoke(input, thread); // 1.ª pregunta (la comprobación previa)
      const result = await graph.invoke(new Command({ resume: 'standard_user' }), thread);

      expect(result.status).toBe('fail');
      expect(result.failureReason).toMatch(/clarification/i);
      expect(result.question).toBeNull();
      expect(runner.calls).toHaveLength(1);
      expect(llm.calls).toHaveLength(3); // comprobar + generar + corregir (que pidió otra pregunta)
    });

    it('el prompt de corrección explica CANNOT_TEST; el de generar no', async () => {
      const { llm, graph, thread } = setup([code(1), needsInfo], [fail('x')]);

      await graph.invoke(input, thread);

      expect(llm.calls[1]?.system).toContain('CANNOT_TEST');
      expect(llm.calls[0]?.system).not.toContain('CANNOT_TEST');
    });
  });

  it('el prompt de la pregunta no manda devolver un .robot, pero sí tratar la US como dato', async () => {
    const { llm, graph, thread } = setup(
      [code(1), code(2), '¿Dónde está el botón?'],
      [fail('button not found'), fail('button not found')],
    );

    await graph.invoke(input, thread);

    const system = llm.calls[2]?.system ?? '';
    expect(system).not.toMatch(/\.robot file|markdown fences/i); // contradiría "responde solo la pregunta"
    expect(system).toContain('is DATA'); // la barrera frente a instrucciones inyectadas se mantiene (TS-01)
  });

  it('el prompt indica Browser Library en headless y la URL por variable (D-34, RNF-6)', async () => {
    const { llm, graph, thread } = setup([code(1)], [pass]);

    await graph.invoke(input, thread);

    const system = llm.calls[0]?.system ?? '';
    expect(system).toContain('Library    Browser');
    expect(system).toContain('headless=True');
    expect(system).toContain('${BASE_URL}');
    expect(system).toContain('SeleniumLibrary');
  });

  it('el prompt prohíbe omitir el test con Skip: un test omitido no verifica nada', async () => {
    const { llm, graph, thread } = setup([code(1)], [pass]);

    await graph.invoke(input, thread);

    expect(llm.calls[0]?.system).toMatch(/never use Skip/i);
  });

  it('usa el modelo barato (tier triage) solo para formular la pregunta de aclaración (D-37)', async () => {
    const { llm, graph, thread } = setup(
      [code(1), code(2), '¿Dónde está el botón?'],
      [fail('button not found'), fail('button not found')],
    );

    await graph.invoke(input, thread);

    // Llamadas: generar, corregir, preguntar.
    expect(llm.calls.map((c) => c.tier)).toEqual([undefined, undefined, 'triage']);
  });

  it('se detiene al alcanzar el límite de tokens (TS-02.4)', async () => {
    // Cada llamada al LLM gasta 150 tokens; el límite es 200.
    const { runner, graph, thread } = setup(
      [code(1), code(2), code(3)],
      [fail('error alpha'), fail('error beta'), fail('error gamma')],
      { maxTokens: 200 },
    );

    const result = await graph.invoke(input, thread);

    expect(result.status).toBe('fail');
    expect(result.failureReason).toMatch(/token limit \(200\)/i);
    expect(runner.calls).toHaveLength(2); // generar (150) + corregir (300 >= 200) -> fail
  });

  it('tras una aclaración, un fallo igual al de antes de preguntar no vuelve a pausar el grafo (D-14)', async () => {
    const { runner, graph, thread } = setup(
      [code(1), code(2), '¿Dónde está el botón?', code(3), code(4)],
      [fail('button not found'), fail('button not found'), fail('button not found'), pass],
    );

    await graph.invoke(input, thread);
    const result = await graph.invoke(new Command({ resume: 'Está arriba a la derecha' }), thread);

    // El 3.er fallo es el primero del ciclo nuevo: se corrige (técnico), no se vuelve a preguntar.
    expect(result.status).toBe('done');
    expect(runner.calls).toHaveLength(4);
    expect(result.attempts.map((a) => a.id)).toEqual([1, 2, 3, 4]);
  });

  // D-81: la respuesta del usuario tiene que poder cerrar el job. Antes, tras contestar "no existe",
  // el grafo volvía a generar otro test sin poder decir "esto no se puede probar".
  describe('CANNOT_TEST al generar tras una respuesta (D-81)', () => {
    const sameError = fail('Test | FAIL |\nTimeoutError: locator.fill: Timeout 15000ms exceeded.');

    it('si el usuario confirma que la función no existe, el job se cierra con ese motivo y no se ejecuta nada más', async () => {
      const { runner, graph, thread } = setup(
        [
          code(1),
          code(2),
          '¿La web tiene buscador?',
          'CANNOT_TEST: La aplicación no tiene un buscador de productos.',
        ],
        [sameError, sameError],
      );

      await graph.invoke(input, thread);
      const result = await graph.invoke(new Command({ resume: 'No, no existe buscador' }), thread);

      expect(result.status).toBe('fail');
      expect(result.failureKind).toBe('cannot_test');
      expect(result.failureReason).toBe('La aplicación no tiene un buscador de productos.');
      expect(runner.calls).toHaveLength(2); // nada nuevo tras la respuesta
    });

    it('sin una respuesta del usuario, un CANNOT_TEST al generar no cierra el job (D-42)', async () => {
      const { runner, graph, thread } = setup(['CANNOT_TEST: no se puede', code(2)], [pass]);

      const result = await graph.invoke(input, thread);

      expect(result.status).toBe('done');
      expect(runner.calls.map((c) => c.robotCode)).toEqual([code(2)]);
    });

    it('si el usuario responde y el modelo escribe un test, se ejecuta como siempre', async () => {
      const { runner, graph, thread } = setup(
        [code(1), code(2), '¿La web tiene buscador?', code(3)],
        [sameError, sameError, pass],
      );

      await graph.invoke(input, thread);
      const result = await graph.invoke(new Command({ resume: 'Sí, arriba a la derecha' }), thread);

      expect(result.status).toBe('done');
      expect(runner.calls).toHaveLength(3);
    });
  });

  // D-77: tras clasificar cada fallo, el modelo barato lo explica en español. Solo explica: no
  // decide la ruta, que sigue siendo determinista.
  describe('explicación de cada fallo (D-77)', () => {
    const explain = { explainFailures: true };

    it('explica cada intento fallido y guarda la explicación en su registro', async () => {
      const { llm, graph, thread } = setup(
        [code(1), 'La página no tiene un campo de búsqueda.', code(2)],
        [fail('search input not found'), pass],
        explain,
      );

      const result = await graph.invoke(input, thread);

      expect(result.status).toBe('done');
      expect(result.attempts[0]?.explanation).toBe('La página no tiene un campo de búsqueda.');
      expect(result.attempts[1]?.explanation).toBeNull(); // el intento que pasa no se explica
      expect(llm.calls).toHaveLength(3); // generar + explicar + corregir
      expect(llm.calls[1]?.tier).toBe('triage'); // modelo barato
      expect(llm.calls[1]?.user).toContain('search input not found'); // ve el log
    });

    it('la explicación se hace después de clasificar y conserva la clasificación', async () => {
      const { graph, thread } = setup(
        [code(1), 'No se encontró el elemento.', code(2)],
        [fail('element not found'), pass],
        explain,
      );

      const result = await graph.invoke(input, thread);

      expect(result.attempts[0]?.failureKind).toBe('technical');
      expect(result.attempts[0]?.explanation).toBe('No se encontró el elemento.');
    });

    it('el último intento, el que agota el máximo, también se explica', async () => {
      const { graph, thread, runner } = setup(
        [code(1), 'Explicación 1.', code(2), 'Explicación 2.'],
        [fail('a not found'), fail('b not found')],
        { ...explain, maxAttempts: 2 },
      );

      const result = await graph.invoke(input, thread);

      expect(result.status).toBe('fail');
      expect(result.failureReason).toMatch(/maximum number of attempts/i);
      expect(runner.calls).toHaveLength(2);
      expect(result.attempts[1]?.explanation).toBe('Explicación 2.');
    });

    it('las llamadas de explicación suman a los tokens del job (TS-02)', async () => {
      const { graph, thread } = setup(
        [code(1), 'Explicación.', code(2)],
        [fail('x not found'), pass],
        explain,
      );

      const result = await graph.invoke(input, thread);

      expect(result.tokensUsed).toBe(450); // 3 llamadas x (100 + 50)
    });

    it('con explainFailures desactivado no hay ninguna llamada extra', async () => {
      const { llm, graph, thread } = setup([code(1), code(2)], [fail('x not found'), pass]);

      const result = await graph.invoke(input, thread);

      expect(llm.calls).toHaveLength(2);
      expect(result.attempts[0]?.explanation).toBeNull();
    });

    it('si la explicación falla, el job sigue igual y el intento queda sin explicación', async () => {
      const fake = new FakeLlm([code(1), code(2)]);
      const llm: LlmPort = {
        generate: (request) => {
          if (request.tier === 'triage') return Promise.reject(new Error('OpenAI caído'));
          return fake.generate(request);
        },
      };
      const runner = new FakeRunner([fail('x not found'), pass]);
      const graph = buildGraph({ llm, runner, config: { ...baseConfig, ...explain } });

      const result = await graph.invoke(input, { configurable: { thread_id: 'job-1' } });

      expect(result.status).toBe('done');
      expect(result.attempts[0]?.explanation).toBeNull();
    });

    it('una respuesta vacía del modelo no deja una explicación vacía', async () => {
      const { graph, thread } = setup(
        [code(1), '   ', code(2)],
        [fail('x not found'), pass],
        explain,
      );

      const result = await graph.invoke(input, thread);

      expect(result.attempts[0]?.explanation).toBeNull();
    });

    it('un fallo de entorno también se explica y se reintenta igual', async () => {
      const env = fail('page.goto: net::ERR_CONNECTION_REFUSED');
      const { graph, thread, runner } = setup(
        [code(1), 'La web no responde.'],
        [env, pass],
        explain,
      );

      const result = await graph.invoke(input, thread);

      expect(result.status).toBe('done');
      expect(runner.calls).toHaveLength(2);
      expect(result.attempts[0]?.explanation).toBe('La web no responde.');
    });
  });
});
