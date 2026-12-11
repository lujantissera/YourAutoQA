import { describe, expect, it } from 'vitest';
import { cleanExplanation, MAX_EXPLANATION_CHARS } from './explanation.js';

// D-77: la respuesta del modelo se guarda y se muestra tal cual, así que se normaliza antes.
describe('cleanExplanation', () => {
  it('quita espacios y saltos de línea de los extremos', () => {
    expect(cleanExplanation('  La página no tiene buscador.\n')).toBe(
      'La página no tiene buscador.',
    );
  });

  it('devuelve null si no queda texto', () => {
    expect(cleanExplanation('')).toBeNull();
    expect(cleanExplanation('  \n ')).toBeNull();
  });

  it('quita las vallas de markdown si el modelo las puso', () => {
    expect(cleanExplanation('```\nNo existe el botón.\n```')).toBe('No existe el botón.');
  });

  it('recorta una respuesta demasiado larga y lo indica con puntos suspensivos', () => {
    const long = 'a'.repeat(MAX_EXPLANATION_CHARS + 100);
    const cleaned = cleanExplanation(long);
    expect(cleaned).not.toBeNull();
    expect(cleaned!.length).toBe(MAX_EXPLANATION_CHARS);
    expect(cleaned!.endsWith('…')).toBe(true);
  });
});
