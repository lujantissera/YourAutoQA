import { rm } from 'node:fs/promises';

// Limpieza "best-effort" de la carpeta de trabajo de un job: un fallo al limpiar NUNCA debe tapar
// el resultado del test. En Linux el runner crea `results/` con su propio usuario (pwuser) y el
// backend puede no tener permiso para borrarla; la basura la recoge después una tarea del servidor.
// `remove` y `warn` se pueden inyectar para testear sin tocar el disco.
export async function removeWorkDir(
  dir: string,
  remove: typeof rm = rm,
  warn: (message: string) => void = console.warn,
): Promise<void> {
  try {
    await remove(dir, { recursive: true, force: true });
  } catch (error) {
    // El error llega como `unknown`: solo se puede leer .message si de verdad es un Error.
    const reason = error instanceof Error ? error.message : String(error);
    warn(`Could not remove work dir ${dir}: ${reason}`);
  }
}
