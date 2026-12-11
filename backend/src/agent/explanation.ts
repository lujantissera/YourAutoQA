import { extractFenced } from './markdown-fence.js';

// D-77: tope de la explicación de un fallo. Es una frase o dos; si el modelo se enrolla, se recorta
// para que no llene la pantalla ni la base de datos.
export const MAX_EXPLANATION_CHARS = 400;

// La respuesta del modelo se guarda y se muestra tal cual, así que se normaliza antes:
// sin vallas de markdown, sin espacios de más y con un tope. Sin texto útil devuelve null.
export function cleanExplanation(text: string): string | null {
  const cleaned = (extractFenced(text) ?? text).trim();
  if (cleaned === '') return null;
  if (cleaned.length <= MAX_EXPLANATION_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_EXPLANATION_CHARS - 1)}…`;
}
