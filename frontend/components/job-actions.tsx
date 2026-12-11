'use client';

import { useState } from 'react';
import { ApiError, deleteJob, regenerateJob, rerunJob, type JobSummary } from '../lib/api';

// Las tres llamadas a la API. Se pueden sustituir en los tests para no hablar con el backend.
export type JobActionsApi = {
  rerun: (id: string) => Promise<void>;
  regenerate: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

const defaultApi: JobActionsApi = { rerun: rerunJob, regenerate: regenerateJob, remove: deleteJob };

const ERROR_MESSAGES: Record<string, string> = {
  job_busy: 'El agente aún está trabajando en este test. Espera a que termine.',
  nothing_to_rerun: 'Este test todavía no tiene código generado: usa "Regenerar".',
  job_not_found: 'Este test ya no existe.',
};

function messageFor(error: unknown): string {
  if (error instanceof ApiError) return ERROR_MESSAGES[error.code] ?? error.message;
  return 'No se pudo conectar con el servidor.';
}

type JobActionsProps = {
  job: JobSummary;
  /** Se llama tras una acción que salió bien: la pantalla recarga la lista. */
  onChanged: () => void;
  api?: JobActionsApi;
};

// Los tres botones de cada fila del Inicio:
//  - Volver a lanzar: ejecuta otra vez el código ya generado.
//  - Regenerar: el agente vuelve a empezar desde cero con la misma historia.
//  - Eliminar: borra el test (pide confirmación, no se puede deshacer).
export function JobActions({ job, onChanged, api = defaultApi }: JobActionsProps) {
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Con el agente trabajando no se toca el job. Y uno que espera una respuesta aún no tiene un test
  // completo que volver a ejecutar.
  const working = job.status === 'generating' || job.status === 'running';
  const canRerun = !working && job.status !== 'awaiting_clarification';

  async function perform(action: (id: string) => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action(job.id);
      setConfirming(false);
      onChanged();
    } catch (failure) {
      setError(messageFor(failure));
      // Si el job ya no existe, la lista que se ve está desactualizada.
      if (failure instanceof ApiError && failure.code === 'job_not_found') onChanged();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="job-actions">
      {confirming ? (
        <div className="job-confirm" role="group" aria-label={`Confirmar eliminar ${job.issueKey}`}>
          <span>¿Eliminar {job.issueKey}? No se puede deshacer.</span>
          <button
            type="button"
            className="job-action job-action-danger"
            disabled={pending}
            onClick={() => void perform(api.remove)}
          >
            Sí, eliminar
          </button>
          <button
            type="button"
            className="job-action"
            disabled={pending}
            onClick={() => setConfirming(false)}
          >
            Cancelar
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="job-action"
            aria-label={`Volver a lanzar ${job.issueKey}`}
            title="Ejecuta otra vez el código ya generado"
            disabled={pending || !canRerun}
            onClick={() => void perform(api.rerun)}
          >
            ↻ Volver a lanzar
          </button>
          <button
            type="button"
            className="job-action"
            aria-label={`Regenerar ${job.issueKey}`}
            title="El agente empieza de nuevo desde el principio"
            disabled={pending || working}
            onClick={() => void perform(api.regenerate)}
          >
            ✦ Regenerar
          </button>
          <button
            type="button"
            className="job-action job-action-danger"
            aria-label={`Eliminar ${job.issueKey}`}
            title="Borra este test"
            disabled={pending || working}
            onClick={() => setConfirming(true)}
          >
            ✕ Eliminar
          </button>
        </>
      )}
      {error !== null && (
        <p role="alert" className="job-actions-error">
          {error}
        </p>
      )}
    </div>
  );
}
