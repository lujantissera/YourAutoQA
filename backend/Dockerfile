# Imagen del backend de YouAutoQA. IMPORTANTE: el contexto de build es la RAÍZ del repo
# (docker build -f backend/Dockerfile .), porque el package-lock.json del monorepo vive en la raíz.

# ---------- Etapa 1: compilar TypeScript ----------
# Se separa en dos etapas para que la imagen final NO lleve el compilador, los tests ni las
# devDependencies: menos tamaño y menos superficie de ataque.
FROM node:22-slim AS build
WORKDIR /app

# Se copian primero solo los package*.json: Docker guarda en caché esta capa y no reinstala
# dependencias mientras no cambien. frontend/package.json hace falta porque el lock lo menciona.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/

# `-w backend` instala solo lo del backend. --ignore-scripts evita el script "prepare" de la raíz
# (instala Husky, que aquí no existe ni hace falta: no se hacen commits dentro de la imagen).
RUN npm ci -w backend --ignore-scripts

COPY backend/ backend/
RUN npm run build -w backend

# ---------- Etapa 2: imagen final ----------
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production

# El backend ejecuta los tests de Robot con `docker run` (DockerRunner), así que necesita el CLIENTE
# de Docker (no el motor). Se copia el binario estático de la imagen oficial `docker:cli`, con
# versión fija para que el build sea reproducible.
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker

COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
# --omit=dev: solo dependencias de producción.
RUN npm ci -w backend --omit=dev --ignore-scripts

# Lo compilado y las migraciones SQL (server.ts las busca en ../migrations respecto a dist/).
COPY --from=build /app/backend/dist backend/dist
COPY backend/migrations backend/migrations

# Se ejecuta como el usuario `node` (sin root). El acceso al socket de Docker se concede en el
# compose con `group_add`.
USER node
WORKDIR /app/backend
EXPOSE 3000
CMD ["node", "dist/server.js"]
