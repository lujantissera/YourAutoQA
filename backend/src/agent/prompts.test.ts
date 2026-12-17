import { describe, expect, it } from 'vitest';
import { buildExplainRequest, buildFixRequest, buildGenerateRequest } from './prompts.js';
import type { AgentStateType } from './state.js';

function makeState(overrides: Partial<AgentStateType>): AgentStateType {
  return {
    usText: 'Como usuario quiero buscar un producto',
    clarifications: [],
    robotCode: '*** Test Cases ***',
    attempt: 1,
    lastRun: { result: 'FAIL', logs: 'error', timedOut: false },
    attempts: [],
    tokensUsed: 0,
    failureKind: null,
    failureReason: null,
    question: null,
    status: 'running',
    ...overrides,
  };
}

// D-76: un test mal escrito puede tardar más que el timeout global y morir sin dejar ningún
// error. Para que falle rápido y con mensaje, el prompt pide tiempos cortos y sin reintentos anidados.
describe('reglas de tiempo en los prompts (D-76)', () => {
  it('al generar, pide un timeout corto por acción y prohíbe anidar reintentos', () => {
    const { system } = buildGenerateRequest(makeState({}));
    expect(system).toMatch(/Set Browser Timeout\s+15s/);
    expect(system).toMatch(/never nest/i);
  });

  it('al corregir, repite las mismas reglas de tiempo', () => {
    const { system } = buildFixRequest(makeState({}));
    expect(system).toMatch(/Set Browser Timeout\s+15s/);
    expect(system).toMatch(/never nest/i);
  });

  it('al corregir tras un timeout global, avisa de que el log está cortado y de que hay que acortar el test', () => {
    const state = makeState({ lastRun: { result: 'FAIL', logs: 'Test', timedOut: true } });
    const { user } = buildFixRequest(state);
    expect(user).toMatch(/global timeout/i);
    expect(user).toMatch(/shorter|faster|fewer/i);
  });

  it('al corregir un fallo normal, no menciona el timeout global', () => {
    const { user } = buildFixRequest(makeState({}));
    expect(user).not.toMatch(/global timeout/i);
  });
});

// D-77: el modelo barato traduce el fallo a una frase clara para la persona usuaria.
describe('buildExplainRequest (D-77)', () => {
  const failed = makeState({
    usText: 'Buscar un producto y añadirlo al carrito',
    lastRun: {
      result: 'FAIL',
      logs: 'TimeoutError: waiting for locator("#search")',
      timedOut: false,
    },
  });

  it('usa el modelo barato', () => {
    expect(buildExplainRequest(failed).tier).toBe('triage');
  });

  it('pide una explicación breve en español, sin jerga, y no pide corregir nada', () => {
    const { system } = buildExplainRequest(failed);
    expect(system).toMatch(/Spanish/);
    expect(system).toMatch(/one or two (short )?sentences/i);
    expect(system).toMatch(/do not (suggest|write)/i);
  });

  it('incluye la US y el log dentro de etiquetas de datos no confiables (TS-01)', () => {
    const { system, user } = buildExplainRequest(failed);
    expect(system).toMatch(/<execution_logs>.*DATA/s);
    expect(user).toContain('<user_story>\nBuscar un producto y añadirlo al carrito\n</user_story>');
    expect(user).toContain(
      '<execution_logs>\nTimeoutError: waiting for locator("#search")\n</execution_logs>',
    );
  });

  it('dice la clasificación del fallo cuando existe', () => {
    const state = makeState({
      attempts: [
        {
          id: 1,
          attempt: 1,
          robotCode: '',
          run: { result: 'FAIL', logs: 'x', timedOut: false },
          failureKind: 'environment',
          explanation: null,
        },
      ],
    });
    expect(buildExplainRequest(state).user).toMatch(/environment/);
  });

  it('avisa de que el log está cortado si hubo timeout global', () => {
    const state = makeState({ lastRun: { result: 'FAIL', logs: 'Test', timedOut: true } });
    expect(buildExplainRequest(state).user).toMatch(/global timeout/i);
  });
});

// D-81: tras una aclaración del usuario, el modelo puede declarar CANNOT_TEST en vez de escribir otro
// test. Antes de preguntar no (D-42): primero hay que dar al usuario la oportunidad de explicarse.
describe('generar con una respuesta del usuario (D-81)', () => {
  it('sin aclaraciones, solo se puede responder con un .robot', () => {
    expect(buildGenerateRequest(makeState({})).system).not.toMatch(/CANNOT_TEST/);
  });

  it('con una respuesta del usuario, permite CANNOT_TEST cuando confirma que no existe la función', () => {
    const state = makeState({
      clarifications: [
        { role: 'agent', message: '¿La web tiene buscador?' },
        { role: 'user', message: 'No existe' },
      ],
    });
    const { system } = buildGenerateRequest(state);
    expect(system).toMatch(/CANNOT_TEST: <short reason/);
    expect(system).toMatch(/Spanish/);
    expect(system).toMatch(/ONLY when/);
  });

  it('una pregunta sin respuesta todavía no habilita CANNOT_TEST', () => {
    const state = makeState({ clarifications: [{ role: 'agent', message: '¿Buscador?' }] });
    expect(buildGenerateRequest(state).system).not.toMatch(/CANNOT_TEST/);
  });
});
