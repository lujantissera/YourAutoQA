export type JobErrorKind =
  | 'job_not_found'
  | 'not_awaiting_clarification'
  // El agente está trabajando en el job: no se puede volver a lanzar, regenerar ni borrar.
  | 'job_busy'
  // "Volver a lanzar" necesita un test ya generado, y un job que espera respuesta aún no lo tiene.
  | 'nothing_to_rerun';

// Error propio del servicio de jobs, igual que JiraError: la capa HTTP lo traduce a un código y no
// necesita conocer los detalles internos. Los mensajes son siempre nuestros y limpios (US-04.6).
export class JobError extends Error {
  constructor(
    readonly kind: JobErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'JobError';
  }
}
