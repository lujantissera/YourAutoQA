import { describe, expect, it } from 'vitest';
import {
  errorSignature,
  extractFailureMessage,
  isCodeError,
  isEnvironmentFailure,
  isRepeatedError,
  normalizeError,
} from './failure.js';
import type { RunResult } from './ports.js';
import { EMPTY_TEST_LOGS } from './robot-code.js';

const failWith = (logs: string, timedOut = false): RunResult => ({
  result: 'FAIL',
  logs,
  timedOut,
});

// Un fallo de entorno (la web no carga, red caída, timeout global) no se arregla cambiando el
// test ni preguntando al usuario. Ojo: un timeout esperando un SELECTOR no es de entorno.
describe('isEnvironmentFailure', () => {
  // D-76: un timeout global SIN error de red no dice que la app esté caída; suele ser un test
  // que acumula esperas. Si se llamara "entorno", el LLM nunca vería el log y no podría acortarlo.
  it('es falso si el runner cortó por timeout global y el log no muestra ningún error de red (RNF-2)', () => {
    expect(isEnvironmentFailure(failWith('', true))).toBe(false);
    expect(isEnvironmentFailure(failWith('YAQ-11 Search For Hammer', true))).toBe(false);
  });

  it('es verdadero si el timeout global llega con un error de red en el log', () => {
    const logs = 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://example.invalid/';
    expect(isEnvironmentFailure(failWith(logs, true))).toBe(true);
  });

  it('es verdadero si la navegación falla por red (net::ERR_*)', () => {
    const logs = 'page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/';
    expect(isEnvironmentFailure(failWith(logs))).toBe(true);
  });

  it('es verdadero si la página tarda demasiado en cargar (page.goto: Timeout)', () => {
    expect(isEnvironmentFailure(failWith('page.goto: Timeout 30000ms exceeded.'))).toBe(true);
  });

  it('es verdadero con errores de conexión de Node (ECONNREFUSED)', () => {
    expect(isEnvironmentFailure(failWith('Error: connect ECONNREFUSED 127.0.0.1:3000'))).toBe(true);
  });

  it('es verdadero si Docker no está disponible (Docker Desktop apagado en Windows)', () => {
    const logs =
      'failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; ' +
      'check if the path is correct and if the daemon is running';
    expect(isEnvironmentFailure(failWith(logs))).toBe(true);
  });

  it('es verdadero si el demonio de Docker no responde (Linux)', () => {
    const logs = 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock.';
    expect(isEnvironmentFailure(failWith(logs))).toBe(true);
  });

  it('es falso con un timeout esperando un selector: ahí el selector puede estar mal', () => {
    const logs = 'Click: Timeout 10000ms exceeded. waiting for locator("#login")';
    expect(isEnvironmentFailure(failWith(logs))).toBe(false);
  });

  it('es falso con un error de elemento o de valor esperado', () => {
    expect(isEnvironmentFailure(failWith("Element 'id=login' not found"))).toBe(false);
  });
});

// Errores que son culpa del código generado (no de la US): repetirlos no justifica preguntar.
describe('isCodeError', () => {
  it('detecta una keyword inexistente', () => {
    expect(isCodeError("No keyword with name 'Click Buton' found.")).toBe(true);
  });

  it('detecta un error de sintaxis del archivo', () => {
    expect(isCodeError("[ ERROR ] Error in file '/tests/t.robot' on line 4: bad")).toBe(true);
  });

  it('detecta una librería que no se pudo importar', () => {
    expect(isCodeError("Importing library 'Browsr' failed: ModuleNotFoundError")).toBe(true);
  });

  it('detecta que el LLM no devolvió un test usable (US-05.3)', () => {
    expect(isCodeError(EMPTY_TEST_LOGS)).toBe(true);
  });

  it('es falso con un fallo de elemento o de valor (eso sí puede ser falta de información)', () => {
    expect(isCodeError("Element 'id=login' not found")).toBe(false);
  });
});

// US-10.3 / D-21: dos intentos seguidos que fallan por lo mismo => falta información.
describe('isRepeatedError', () => {
  it('es falso si no hay un intento anterior (primer fallo)', () => {
    expect(isRepeatedError(undefined, "Element 'login' not found")).toBe(false);
  });

  it('es verdadero con dos errores idénticos', () => {
    const log = "Element 'id=login' not found";
    expect(isRepeatedError(log, log)).toBe(true);
  });

  it('es verdadero si solo cambian números (tiempos, líneas)', () => {
    const before = "Element 'id=login' not found after 5.2 seconds (line 12)";
    const after = "Element 'id=login' not found after 5.4 seconds (line 14)";
    expect(isRepeatedError(before, after)).toBe(true);
  });

  it('ignora mayúsculas y espacios de más', () => {
    expect(isRepeatedError("Element  'Login' NOT found", "element 'login' not   found")).toBe(true);
  });

  it('es falso si el error es distinto de verdad', () => {
    const before = "Element 'id=login' not found";
    const after = "Element 'id=password' not found";
    expect(isRepeatedError(before, after)).toBe(false);
  });
});

describe('normalizeError', () => {
  it('sustituye los números por # y pasa a minúsculas', () => {
    expect(normalizeError('Timeout after 5.2 SECONDS at line 12')).toBe(
      'timeout after #.# seconds at line #',
    );
  });
});

// Un log real de Robot: el ERROR está bajo la línea "| FAIL |"; lo demás (nombre del test,
// resumen, rutas de salida) puede cambiar entre intentos aunque el error sea el mismo.
const robotLog = (testName: string, message: string): string =>
  [
    '==============================================================================',
    `${testName.padEnd(70)}| FAIL |`,
    message,
    '------------------------------------------------------------------------------',
    `${'Suite'.padEnd(70)}| FAIL |`,
    '1 test, 0 passed, 1 failed',
    '==============================================================================',
    'Output:  /work/results/output.xml',
  ].join('\n');

describe('extractFailureMessage', () => {
  it('se queda con el mensaje bajo la primera línea | FAIL |', () => {
    const logs = robotLog('Login', "Element 'login' not found");
    expect(extractFailureMessage(logs)).toBe("Element 'login' not found");
  });

  it('conserva un mensaje de varias líneas (p. ej. el Call log de Playwright)', () => {
    const message = 'TimeoutError: waiting\nCall log:\n  - waiting for locator("#login")';
    expect(extractFailureMessage(robotLog('Login', message))).toBe(message);
  });

  it('si el log no tiene esa forma (p. ej. un error de Docker), devuelve el log entero', () => {
    const logs = 'failed to connect to the docker API';
    expect(extractFailureMessage(logs)).toBe(logs);
  });
});

describe('isRepeatedError con logs reales de Robot', () => {
  it('es verdadero si el error es el mismo aunque cambie el nombre del test', () => {
    const before = robotLog('Login Test', "Element 'login' not found");
    const after = robotLog('Otro Nombre Distinto', "Element 'login' not found");
    expect(isRepeatedError(before, after)).toBe(true);
  });

  it('es falso si el error cambia aunque todo lo demás sea igual', () => {
    const before = robotLog('Login Test', "Element 'login' not found");
    const after = robotLog('Login Test', "Element 'password' not found");
    expect(isRepeatedError(before, after)).toBe(false);
  });
});

// D-79: el LLM cambia el selector en cada corrección, y el Call log de Playwright lo incluye. Si se
// compara el mensaje entero, el MISMO fallo ("no aparece el elemento") nunca parece repetido y el
// agente gasta todos los intentos sin preguntar. Se compara solo la primera línea del error.
const waitingFor = (selector: string): string =>
  `TimeoutError: locator.waitFor: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('${selector}') to be visible`;

describe('errorSignature (D-79)', () => {
  it('es la primera línea del mensaje de fallo, normalizada', () => {
    const logs = robotLog('Login', waitingFor('#search'));
    expect(errorSignature(logs)).toBe('timeouterror: locator: timeout #ms exceeded.');
  });

  it('con un mensaje de una sola línea es ese mensaje', () => {
    expect(errorSignature(robotLog('Login', "Element 'id=login' not found"))).toBe(
      "element 'id=login' not found",
    );
  });

  it('ignora las líneas en blanco iniciales', () => {
    expect(errorSignature(robotLog('Login', '\nTimeout agotado\nDetalle'))).toBe('timeout agotado');
  });
});

describe('isRepeatedError cuando solo cambia el selector (D-79)', () => {
  it('es verdadero si el error es el mismo y solo cambia el selector del Call log', () => {
    const before = robotLog('Test', waitingFor('input[data-test="search-query"]'));
    const after = robotLog('Test', waitingFor('input[type="search"], input#q'));
    expect(isRepeatedError(before, after)).toBe(true);
  });

  it('es falso si la primera línea del error cambia, aunque el Call log sea igual', () => {
    const call = "Call log:\n  - waiting for locator('#a') to be visible";
    const before = robotLog(
      'Test',
      `TimeoutError: locator.waitFor: Timeout 15000ms exceeded.\n${call}`,
    );
    const after = robotLog('Test', `Error: strict mode violation: 2 elements\n${call}`);
    expect(isRepeatedError(before, after)).toBe(false);
  });
});

// D-80: en producción (YAQ-11) la primera línea cambiaba de intento en intento solo por el verbo de
// Playwright: `locator.fill`, `locator.waitFor`, `locator.click`... Es el mismo fallo (no aparece el
// elemento en el tiempo dado), así que el verbo no forma parte de la firma. Además, Robot antepone
// "Setup failed:" cuando falla el Test Setup: esa cabecera no dice nada de la causa.
describe('errorSignature: verbo de Playwright y cabecera de Setup (D-80)', () => {
  const timeoutOn = (verb: string): string =>
    `TimeoutError: locator.${verb}: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('#x')`;

  it.each(['fill', 'waitFor', 'click', 'press', 'selectOption'])(
    'locator.%s da la misma firma que locator.fill',
    (verb) => {
      expect(errorSignature(robotLog('T', timeoutOn(verb)))).toBe(
        errorSignature(robotLog('T', timeoutOn('fill'))),
      );
    },
  );

  it('saltea la cabecera "Setup failed:" y usa la línea con la causa', () => {
    const logs = robotLog('T', `Setup failed:\n${timeoutOn('fill')}`);
    expect(errorSignature(logs)).toBe('timeouterror: locator: timeout #ms exceeded.');
  });

  it('también saltea "Teardown failed:"', () => {
    expect(errorSignature(robotLog('T', "Teardown failed:\nElement 'x' not found"))).toBe(
      "element 'x' not found",
    );
  });

  it('dos fallos de Setup con causas distintas NO son el mismo error', () => {
    const before = robotLog('T', "Setup failed:\nElement 'a' not found");
    const after = robotLog('T', "Setup failed:\nElement 'b' not found");
    expect(isRepeatedError(before, after)).toBe(false);
  });

  it('un timeout esperando un elemento y un error de otro tipo siguen siendo distintos', () => {
    const before = robotLog('T', timeoutOn('click'));
    const after = robotLog('T', 'Error: strict mode violation: 2 elements');
    expect(isRepeatedError(before, after)).toBe(false);
  });
});
