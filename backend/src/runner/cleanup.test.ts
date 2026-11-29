import { describe, expect, it, vi } from 'vitest';
import { removeWorkDir } from './cleanup.js';

// Bug visto en producción (Linux): el runner crea `results/` con su propio usuario (pwuser, uid 1001)
// y el backend (uid 1000) no puede borrarlo. Un fallo al LIMPIAR nunca debe tapar el resultado del test.
describe('removeWorkDir', () => {
  it('borra la carpeta de trabajo de forma recursiva', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);

    await removeWorkDir('/srv/yaqa-work/yaqa-abc', remove, vi.fn());

    expect(remove).toHaveBeenCalledWith('/srv/yaqa-work/yaqa-abc', {
      recursive: true,
      force: true,
    });
  });

  it('si no puede borrar (EACCES), no lanza error: el resultado del test se conserva', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('EACCES: permission denied'));

    await expect(
      removeWorkDir('/srv/yaqa-work/yaqa-abc', remove, vi.fn()),
    ).resolves.toBeUndefined();
  });

  it('si no puede borrar, avisa con la ruta para poder limpiarla después', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('EACCES: permission denied'));
    const warn = vi.fn();

    await removeWorkDir('/srv/yaqa-work/yaqa-abc', remove, warn);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('/srv/yaqa-work/yaqa-abc');
  });
});
