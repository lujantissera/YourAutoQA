import {
  END,
  MemorySaver,
  START,
  StateGraph,
  type BaseCheckpointSaver,
} from '@langchain/langgraph';
import { createNodes, type AgentDeps } from './nodes.js';
import {
  routeAfterExplain,
  routeAfterFix,
  routeAfterGenerate,
  routeAfterRun,
  routeAfterStoryCheck,
} from './routing.js';
import { AgentState } from './state.js';

// Aquí se "dibuja" el diagrama: nodos (cajas) + aristas (flechas) + aristas condicionales (rombos).
// `checkpointer` es dónde LangGraph guarda "en qué paso va cada job". Por defecto, en memoria (para
// los tests); el servidor le pasa uno de Postgres para que un job pausado sobreviva a un reinicio.
export function buildGraph(deps: AgentDeps, checkpointer: BaseCheckpointSaver = new MemorySaver()) {
  const nodes = createNodes(deps);

  return (
    new StateGraph(AgentState)
      .addNode('checkStory', nodes.checkStory)
      .addNode('generateTest', nodes.generateTest)
      .addNode('runTest', nodes.runTest)
      .addNode('classifyFailure', nodes.classifyFailure)
      .addNode('explainFailure', nodes.explainFailure)
      .addNode('fixTest', nodes.fixTest)
      .addNode('askClarification', nodes.askClarification)
      .addNode('markDone', nodes.markDone)
      .addNode('markFailed', nodes.markFailed)
      .addEdge(START, 'checkStory')
      // Rombo 0 (D-40): ¿tiene la US información suficiente? Si no, se pregunta antes de generar.
      .addConditionalEdges('checkStory', (state) => routeAfterStoryCheck(state, deps.config), {
        generate: 'generateTest',
        ask: 'askClarification',
        abort: 'markFailed', // se agotaron las preguntas (D-42)
      })
      // D-81: tras una respuesta del usuario, generar puede terminar en CANNOT_TEST.
      .addConditionalEdges('generateTest', (state) => routeAfterGenerate(state), {
        run: 'runTest',
        abort: 'markFailed',
      })
      // Rombo 1: la función decide y el mapa traduce su respuesta al nombre del nodo destino.
      .addConditionalEdges('runTest', (state) => routeAfterRun(state, deps.config), {
        done: 'markDone',
        fail: 'explainFailure', // D-77: el último fallo también se explica antes de cerrar
        classify: 'classifyFailure',
      })
      // D-77: cada fallo se explica en lenguaje claro DESPUÉS de clasificarlo. El nodo solo explica;
      // la ruta la sigue decidiendo el rombo 2 (que ahora sale de aquí) y es la de siempre.
      .addEdge('classifyFailure', 'explainFailure')
      // Rombo 2. `retry` vuelve a ejecutar el mismo test sin pasar por el LLM (fallo de entorno).
      // Un intento sin clasificar (llegó por un límite) solo puede cerrar el job.
      .addConditionalEdges('explainFailure', (state) => routeAfterExplain(state, deps.config), {
        fix: 'fixTest',
        ask: 'askClarification',
        retry: 'runTest',
        abort: 'markFailed',
      })
      // Rombo 3 (D-41, D-42): ¿el modelo corrigió el test, pidió información o declaró CANNOT_TEST?
      .addConditionalEdges('fixTest', (state) => routeAfterFix(state, deps.config), {
        run: 'runTest',
        ask: 'askClarification',
        abort: 'markFailed',
      })
      .addEdge('askClarification', 'generateTest')
      .addEdge('markDone', END)
      .addEdge('markFailed', END)
      // El checkpointer guarda el estado por hilo (job). Imprescindible para `interrupt`.
      .compile({ checkpointer })
  );
}
