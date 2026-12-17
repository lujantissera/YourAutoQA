import { describe, expect, it } from 'vitest';
import type { AgentConfig } from './config.js';
import {
  limitReason,
  routeAfterClassify,
  routeAfterExplain,
  routeAfterFix,
  routeAfterGenerate,
  routeAfterRun,
  routeAfterStoryCheck,
} from './routing.js';
import type { AgentStateType, AttemptRecord } from './state.js';

const config: AgentConfig = {
  maxAttempts: 5,
  maxTokens: 50_000,
  executionTimeoutSeconds: 120,
  maxClarifications: 3,
  storyCheck: false,
  explainFailures: false,
};

// Historial con `rounds` preguntas ya hechas al usuario (cada ronda = un mensaje del agente + la respuesta).
const withRounds = (rounds: number): AgentStateType['clarifications'] =>
  Array.from({ length: rounds }, (_, i) => [
    { role: 'agent' as const, message: `pregunta ${i + 1}` },
    { role: 'user' as const, message: `respuesta ${i + 1}` },
  ]).flat();

// Construye un estado válido y deja cambiar solo lo que cada test necesita.
function makeState(overrides: Partial<AgentStateType>): AgentStateType {
  return {
    usText: 'Como usuario quiero iniciar sesión',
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

// US-07: ciclo de corrección y límite de intentos.
describe('routeAfterRun', () => {
  it('termina en done cuando el test pasa (US-07.2)', () => {
    const state = makeState({ lastRun: { result: 'PASS', logs: 'ok', timedOut: false } });
    expect(routeAfterRun(state, config)).toBe('done');
  });

  it('termina en done aunque pase justo en el último intento', () => {
    const state = makeState({
      attempt: 5,
      lastRun: { result: 'PASS', logs: 'ok', timedOut: false },
    });
    expect(routeAfterRun(state, config)).toBe('done');
  });

  it('clasifica el fallo cuando aún quedan intentos (US-07.1)', () => {
    const state = makeState({ attempt: 4 });
    expect(routeAfterRun(state, config)).toBe('classify');
  });

  it('termina en fail al agotar los intentos y no lanza uno más (US-07.3, US-07.7)', () => {
    const state = makeState({ attempt: 5 });
    expect(routeAfterRun(state, config)).toBe('fail');
  });

  it('respeta un máximo de intentos distinto del por defecto (US-07.6)', () => {
    const state = makeState({ attempt: 2 });
    expect(routeAfterRun(state, { ...config, maxAttempts: 2 })).toBe('fail');
  });

  it('termina en fail al alcanzar el límite de tokens (TS-02.4)', () => {
    const state = makeState({ attempt: 1, tokensUsed: 50_000 });
    expect(routeAfterRun(state, config)).toBe('fail');
  });

  it('trata un timeout como un fallo normal (RNF-2)', () => {
    const state = makeState({
      attempt: 1,
      lastRun: { result: 'FAIL', logs: '', timedOut: true },
    });
    expect(routeAfterRun(state, config)).toBe('classify');
  });
});

// D-40: antes de generar, si la comprobación de la US dejó una pregunta, se pausa para aclararla.
describe('routeAfterStoryCheck', () => {
  it('genera el test si la US está lista (sin pregunta pendiente)', () => {
    expect(routeAfterStoryCheck(makeState({ question: null }), config)).toBe('generate');
  });

  it('pide aclaración si la comprobación dejó una pregunta', () => {
    const state = makeState({ question: '¿Qué credenciales uso?' });
    expect(routeAfterStoryCheck(state, config)).toBe('ask');
  });

  it('aborta si ya se alcanzó el límite de preguntas (D-42)', () => {
    const state = makeState({ question: '¿Otra más?', clarifications: withRounds(3) });
    expect(routeAfterStoryCheck(state, config)).toBe('abort');
  });
});

// D-41: al corregir, el modelo puede devolver una pregunta en vez de código.
describe('routeAfterFix', () => {
  it('vuelve a ejecutar el test corregido si no hay pregunta pendiente', () => {
    expect(routeAfterFix(makeState({ question: null }), config)).toBe('run');
  });

  it('pide aclaración si el modelo devolvió una pregunta en vez de código', () => {
    const state = makeState({ question: '¿Dónde está la baja?' });
    expect(routeAfterFix(state, config)).toBe('ask');
  });

  it('aún pregunta si quedan rondas disponibles (2 de 3)', () => {
    const state = makeState({ question: '¿Dónde?', clarifications: withRounds(2) });
    expect(routeAfterFix(state, config)).toBe('ask');
  });

  it('aborta en vez de preguntar si ya se alcanzó el límite de preguntas (D-42)', () => {
    const state = makeState({ question: '¿Dónde?', clarifications: withRounds(3) });
    expect(routeAfterFix(state, config)).toBe('abort');
  });

  it('respeta un límite distinto del por defecto', () => {
    const state = makeState({ question: '¿Dónde?', clarifications: withRounds(1) });
    expect(routeAfterFix(state, { ...config, maxClarifications: 1 })).toBe('abort');
  });

  it('aborta si el modelo declaró que no se puede probar (CANNOT_TEST)', () => {
    const state = makeState({ failureKind: 'cannot_test', failureReason: 'La web no tiene baja' });
    expect(routeAfterFix(state, config)).toBe('abort');
  });
});

// US-10: tras clasificar, un fallo técnico se corrige y la falta de información se pregunta.
describe('routeAfterClassify', () => {
  it('manda a corregir un fallo técnico (US-10.2)', () => {
    const state = makeState({ failureKind: 'technical' });
    expect(routeAfterClassify(state, config)).toBe('fix');
  });

  it('manda a pedir aclaración si falta información (US-10.4)', () => {
    const state = makeState({ failureKind: 'missing_info' });
    expect(routeAfterClassify(state, config)).toBe('ask');
  });

  it('aborta en vez de preguntar si ya se alcanzó el límite de preguntas (D-42)', () => {
    const state = makeState({ failureKind: 'missing_info', clarifications: withRounds(3) });
    expect(routeAfterClassify(state, config)).toBe('abort');
  });

  it('reintenta el mismo test ante un primer fallo de entorno, sin pasar por el LLM', () => {
    const state = makeState({ failureKind: 'environment', failureReason: null });
    expect(routeAfterClassify(state, config)).toBe('retry');
  });

  it('aborta si el fallo de entorno ya trae un motivo (era el segundo seguido)', () => {
    const state = makeState({ failureKind: 'environment', failureReason: 'App unreachable' });
    expect(routeAfterClassify(state, config)).toBe('abort');
  });

  it('lanza un error si el fallo no fue clasificado (bug del programa)', () => {
    const state = makeState({ failureKind: null });
    expect(() => routeAfterClassify(state, config)).toThrow();
  });
});

// TS-02.4 / US-07.3: cuando el job termina por un límite, el usuario debe saber CUÁL.
describe('limitReason', () => {
  it('explica que se agotaron los intentos, con el máximo configurado', () => {
    const state = makeState({ attempt: 5 });
    expect(limitReason(state, config)).toMatch(/maximum number of attempts \(5\)/i);
  });

  it('explica que se alcanzó el límite de tokens', () => {
    const state = makeState({ attempt: 1, tokensUsed: 50_000 });
    expect(limitReason(state, config)).toMatch(/token limit \(50000\)/i);
  });

  it('respeta un máximo de intentos distinto del por defecto', () => {
    const state = makeState({ attempt: 2 });
    expect(limitReason(state, { ...config, maxAttempts: 2 })).toMatch(/attempts \(2\)/i);
  });

  it('si se cumplen los dos límites, gana el de intentos (mismo orden que routeAfterRun)', () => {
    const state = makeState({ attempt: 5, tokensUsed: 50_000 });
    expect(limitReason(state, config)).toMatch(/attempts/i);
  });

  it('devuelve null si no se ha alcanzado ningún límite', () => {
    const state = makeState({ attempt: 1, tokensUsed: 100 });
    expect(limitReason(state, config)).toBeNull();
  });
});

// D-77: `explainFailure` se ejecuta por dos caminos. Tras `classifyFailure` el rombo de siempre
// decide; tras un fallo que agotó un límite (`runTest` -> fail) el intento NO está clasificado y
// solo queda cerrar el job.
describe('routeAfterExplain', () => {
  const record = (failureKind: AttemptRecord['failureKind']): AttemptRecord => ({
    id: 1,
    attempt: 1,
    robotCode: '*** Test Cases ***',
    run: { result: 'FAIL', logs: 'error', timedOut: false },
    failureKind,
    explanation: null,
  });

  it('cierra el job si el último intento no se clasificó (llegó por un límite)', () => {
    const state = makeState({ attempts: [record(null)], failureKind: 'technical' });
    expect(routeAfterExplain(state, config)).toBe('abort');
  });

  it('si el intento está clasificado, sigue el mismo camino que routeAfterClassify', () => {
    const state = makeState({ attempts: [record('technical')], failureKind: 'technical' });
    expect(routeAfterExplain(state, config)).toBe('fix');
  });

  it('un fallo de entorno sin motivo de aborto se reintenta', () => {
    const state = makeState({ attempts: [record('environment')], failureKind: 'environment' });
    expect(routeAfterExplain(state, config)).toBe('retry');
  });
});

// D-81: tras generar, un CANNOT_TEST (solo posible si el usuario ya contestó) cierra el job.
describe('routeAfterGenerate', () => {
  it('cierra el job si el modelo declaró que la US no se puede cumplir', () => {
    expect(routeAfterGenerate(makeState({ failureKind: 'cannot_test' }))).toBe('abort');
  });

  it('ejecuta el test generado en cualquier otro caso', () => {
    expect(routeAfterGenerate(makeState({ failureKind: null }))).toBe('run');
    expect(routeAfterGenerate(makeState({ failureKind: 'technical' }))).toBe('run');
  });
});
