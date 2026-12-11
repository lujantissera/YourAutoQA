import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type JobSummary } from '../lib/api';
import { JobActions, type JobActionsApi } from './job-actions';

const job = (status: JobSummary['status'] = 'fail'): JobSummary => ({
  id: 'job-1',
  issueKey: 'YAQ-11',
  summary: 'Buscar un producto y añadirlo al carrito',
  status,
  tokensUsed: 0,
  attemptCount: 5,
  createdAt: new Date('2026-11-20T10:00:00Z'),
});

const fakeApi = (): { [K in keyof JobActionsApi]: ReturnType<typeof vi.fn> } => ({
  rerun: vi.fn().mockResolvedValue(undefined),
  regenerate: vi.fn().mockResolvedValue(undefined),
  remove: vi.fn().mockResolvedValue(undefined),
});

const setup = (status: JobSummary['status'] = 'fail', api = fakeApi()) => {
  const onChanged = vi.fn();
  render(<JobActions job={job(status)} api={api as JobActionsApi} onChanged={onChanged} />);
  return { api, onChanged };
};

describe('JobActions', () => {
  it('ofrece volver a lanzar, regenerar y eliminar, nombrando el test', () => {
    setup();

    expect(screen.getByRole('button', { name: /volver a lanzar yaq-11/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /regenerar yaq-11/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /eliminar yaq-11/i })).toBeEnabled();
  });

  it('"Volver a lanzar" llama a la API con el id y avisa de que cambió', async () => {
    const { api, onChanged } = setup();

    await userEvent.click(screen.getByRole('button', { name: /volver a lanzar/i }));

    expect(api.rerun).toHaveBeenCalledWith('job-1');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('"Regenerar" llama a la API con el id y avisa de que cambió', async () => {
    const { api, onChanged } = setup();

    await userEvent.click(screen.getByRole('button', { name: /regenerar/i }));

    expect(api.regenerate).toHaveBeenCalledWith('job-1');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('"Eliminar" pide confirmación y no borra hasta confirmar', async () => {
    const { api, onChanged } = setup();

    await userEvent.click(screen.getByRole('button', { name: /eliminar yaq-11/i }));
    expect(api.remove).not.toHaveBeenCalled();
    expect(screen.getByText(/¿eliminar yaq-11\?/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /sí, eliminar/i }));

    expect(api.remove).toHaveBeenCalledWith('job-1');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('cancelar la confirmación no borra nada y vuelve a los tres botones', async () => {
    const { api } = setup();

    await userEvent.click(screen.getByRole('button', { name: /eliminar yaq-11/i }));
    await userEvent.click(screen.getByRole('button', { name: /cancelar/i }));

    expect(api.remove).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /volver a lanzar/i })).toBeInTheDocument();
  });

  it.each(['generating', 'running'] as const)(
    'con el agente trabajando (%s) los tres botones están desactivados',
    (status) => {
      setup(status);

      expect(screen.getByRole('button', { name: /volver a lanzar/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /regenerar/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /eliminar/i })).toBeDisabled();
    },
  );

  it('si el job espera una respuesta no se puede volver a lanzar, pero sí regenerar o eliminar', () => {
    setup('awaiting_clarification');

    expect(screen.getByRole('button', { name: /volver a lanzar/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /regenerar/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /eliminar/i })).toBeEnabled();
  });

  it('mientras la petición está en curso los botones se desactivan (sin doble clic)', async () => {
    let finish: () => void = () => undefined;
    const api = fakeApi();
    api.rerun.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    setup('fail', api);

    await userEvent.click(screen.getByRole('button', { name: /volver a lanzar/i }));

    expect(screen.getByRole('button', { name: /regenerar/i })).toBeDisabled();
    finish();
    expect(await screen.findByRole('button', { name: /regenerar/i })).toBeEnabled();
  });

  it('si la API falla enseña el motivo y no avisa de ningún cambio', async () => {
    const api = fakeApi();
    api.rerun.mockRejectedValue(new ApiError('job_busy', 'The agent is still working.'));
    const { onChanged } = setup('fail', api);

    await userEvent.click(screen.getByRole('button', { name: /volver a lanzar/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /sigue trabajando|aún está trabajando/i,
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('si no hay conexión lo dice', async () => {
    const api = fakeApi();
    api.regenerate.mockRejectedValue(new TypeError('fetch failed'));
    setup('fail', api);

    await userEvent.click(screen.getByRole('button', { name: /regenerar/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo conectar/i);
  });
});
