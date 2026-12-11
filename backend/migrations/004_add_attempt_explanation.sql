-- Explicación en lenguaje claro de por qué falló cada intento (D-77).
-- Es opcional: los intentos que ya existen, los que pasan y los que no se pudieron explicar
-- quedan en NULL. Añadir una columna nullable no reescribe la tabla ni bloquea los jobs en curso.
ALTER TABLE job_attempts ADD COLUMN explanation text;
