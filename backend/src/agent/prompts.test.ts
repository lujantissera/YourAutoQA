import { describe, expect, it } from 'vitest';
import { buildFixRequest, buildGenerateRequest } from './prompts.js';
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
