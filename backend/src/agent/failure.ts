// Reglas deterministas para clasificar fallos (D-21, US-10.3). No usan el LLM: son gratis y testeables.
import type { RunResult } from './ports.js';
import { EMPTY_TEST_LOGS } from './robot-code.js';

// Fallos de entorno: la app no carga o no responde. Cambiar el test no los arregla y el usuario
// no tiene nada que aclarar. Solo cuentan los timeouts de NAVEGACIÓN (`page.goto`) y los errores
// de red: un "Timeout esperando un selector" NO está aquí porque ahí el selector puede estar mal,
// es decir, puede faltar información.
// D-76: el timeout global del runner NO basta por sí solo. Un test que acumula esperas (o busca
// algo que la web no tiene) también lo agota, y el log queda cortado sin ningún error. Eso es un
// fallo técnico: el LLM debe verlo y acortar el test. Solo es de entorno si el log lo confirma.
const ENVIRONMENT_PATTERNS = [
  /net::err_[a-z_]+/i,
  /page\.goto: timeout/i,
  /econnrefused|econnreset|enotfound|getaddrinfo/i,
  // El propio runner no está disponible (Docker apagado): tampoco lo arregla ni el LLM ni el usuario.
  /failed to connect to the docker api/i,
  /cannot connect to the docker daemon/i,
];

export function isEnvironmentFailure(run: RunResult): boolean {
  return ENVIRONMENT_PATTERNS.some((pattern) => pattern.test(run.logs));
}

// Errores del código generado (sintaxis, keyword inexistente, librería mal importada, respuesta
// vacía del LLM). Aunque se repitan, el culpable es el modelo y no la US: se corrigen, no se preguntan.
const CODE_ERROR_PATTERNS = [
  /no keyword with name/i,
  /error in file/i,
  /importing library .* failed/i,
];

export function isCodeError(logs: string): boolean {
  return (
    logs.includes(EMPTY_TEST_LOGS) || CODE_ERROR_PATTERNS.some((pattern) => pattern.test(logs))
  );
}

// Deja el error en una forma comparable: dos fallos por el mismo motivo casi nunca son
// idénticos carácter a carácter (cambian tiempos, líneas, mayúsculas, espacios).
export function normalizeError(logs: string): string {
  return logs.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

// D-79: la "firma" de un fallo es la primera línea de su mensaje, normalizada. Playwright añade debajo
// un "Call log" con el selector que se esperaba, y el LLM cambia ese selector en cada corrección:
// comparar el mensaje entero haría que el mismo fallo ("no aparece el elemento") nunca pareciera
// repetido y el agente gastaría todos los intentos sin preguntar. Si el log no tiene la forma de
// Robot (p. ej. un error de Docker) no hay primera línea fiable y se compara entero.
//
// D-80: dos ajustes tras verlo en producción (YAQ-11). (1) Robot antepone "Setup failed:" o
// "Teardown failed:" cuando falla esa fase; esa cabecera no dice la causa, así que se salta y se usa
// la línea siguiente. (2) Playwright nombra en esa línea el verbo que esperaba (`locator.fill`,
// `locator.waitFor`, `locator.click`...) y el LLM cambia el test para que falle en pasos distintos:
// es el mismo fallo ("no aparece el elemento a tiempo"), así que el verbo no entra en la firma.
const PHASE_HEADER = /^(setup|teardown) failed:?$/i;

export function errorSignature(logs: string): string {
  if (!logs.includes('| FAIL |')) return normalizeError(logs);
  const message = extractFailureMessage(logs);
  const lines = message.split(/\r?\n/).filter((line) => line.trim() !== '');
  const cause = lines.find((line) => !PHASE_HEADER.test(line.trim())) ?? lines[0] ?? message;
  return normalizeError(cause).replace(/locator\.[a-z]+/g, 'locator');
}

// `previousLogs` es undefined en el primer fallo: no hay nada con qué comparar.
export function isRepeatedError(previousLogs: string | undefined, currentLogs: string): boolean {
  if (previousLogs === undefined) return false;
  return errorSignature(previousLogs) === errorSignature(currentLogs);
}

// Robot marca el resultado de cada test con una línea "<nombre> | FAIL |" y, debajo, el mensaje
// del error; ese bloque acaba en una línea de guiones o de iguales. Comparar solo el mensaje evita
// falsos "no repetido" cuando cambia algo ajeno al error (el nombre del test, el resumen...).
// Si el log no tiene esa forma (p. ej. un error de Docker) se devuelve entero, para no perder nada.
export function extractFailureMessage(logs: string): string {
  const lines = logs.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes('| FAIL |'));
  if (start === -1) return logs;

  const message: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^[-=]{10,}$/.test(line.trim())) break;
    message.push(line);
  }
  return message.join('\n').trim() || logs;
}
