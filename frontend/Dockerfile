# Imagen del frontend de YourAutoQA. IMPORTANTE: el contexto de build es la RAÍZ del repo
# (docker build -f frontend/Dockerfile .), porque el package-lock.json del monorepo vive en la raíz.

# ---------- Etapa 1: compilar Next.js ----------
FROM node:22-slim AS build
WORKDIR /app

# Primero solo los package*.json: así Docker reutiliza la caché de dependencias si no cambian.
# backend/package.json hace falta porque el lock del monorepo también lo menciona.
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/
RUN npm ci -w frontend --ignore-scripts

COPY frontend/ frontend/

# Los `rewrites` de next.config.ts se fijan al COMPILAR, no al arrancar, así que la dirección del
# backend entra como argumento de build. En el compose será http://backend:3000.
ARG BACKEND_URL=http://backend:3000
ENV BACKEND_URL=$BACKEND_URL
# Next envía telemetría anónima por defecto; en la imagen no aporta nada.
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w frontend

# ---------- Etapa 2: imagen final ----------
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# El servidor standalone lee estas dos variables. 0.0.0.0 es necesario dentro de un contenedor
# (si no, Caddy no podría llegar a él); desde fuera de la red del compose nadie lo ve.
ENV HOSTNAME=0.0.0.0
ENV PORT=3001

# standalone respeta la estructura del monorepo: el servidor queda en frontend/server.js.
COPY --from=build /app/frontend/.next/standalone ./
# Los archivos estáticos NO van dentro de standalone; hay que copiarlos aparte.
COPY --from=build /app/frontend/.next/static frontend/.next/static
# Lo mismo con public/ (el vídeo de la portada en /demo, imágenes...): standalone tampoco lo incluye y
# sin esta línea esos archivos darían 404 en producción.
COPY --from=build /app/frontend/public frontend/public

USER node
EXPOSE 3001
CMD ["node", "frontend/server.js"]
