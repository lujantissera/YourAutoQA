# YourAutoQA

Agente de IA que genera tests de **Robot Framework** a partir de una User Story de **Jira**, los ejecuta y, si fallan, analiza el error y los corrige de forma iterativa hasta que pasan (PASS) o se agota el máximo de intentos.

Trabajo Final de Máster (TFM) del Máster de Desarrollo con IA de BIG school.

## Enlaces de la entrega

| Recurso                  | Enlace                                                  |
| ------------------------ | ------------------------------------------------------- |
| Aplicación desplegada    | **https://yourautoqa.app**                              |
| Repositorio              | https://github.com/lujantissera/YourAutoQA              |
| Slides de la presentación | https://docs.google.com/presentation/d/1xBTfULcoKl3C9MMVKQ60vRGuz1nHxkZr6ytvN41QhH0/edit?usp=sharing |
| Vídeo explicativo        | En 3 partes, ver [Vídeo](#vídeo)                        |

## Vídeo

La explicación del proyecto, con captura de pantalla, está dividida en **tres partes consecutivas** (la herramienta de grabación limita cada vídeo a 5 minutos). Se ven en este orden:

1. [Parte 1](https://www.loom.com/share/bbebc90dcf744f8c995bc4860d5f20d0)
2. [Parte 2](https://www.loom.com/share/f5f6b9b3bd164cb2aeb136677e2e4635)
3. [Parte 3](https://www.loom.com/share/e57d41e7d25b434d81adf7ed800c1ff8)

## Usuario y contraseña de prueba

La aplicación exige iniciar sesión con una cuenta de **Atlassian**. Hay dos formas de entrar:

### Opción 1: cuenta de prueba (la más rápida)

|            |                                                                  |
| ---------- | ---------------------------------------------------------------- |
| Usuario    | `tisseramlujan+PruebaProfesor@gmail.com`                         |
| Contraseña | `correccionTFM`                                 |
| Rol        | **QA Controller** (crea tests y responde al agente; no administra usuarios) |

Se recomienta primero iniciar sesion en esta cuenta de atlassian y luego abrir la app

Atlassian puede pedir un **código de verificación por correo** cuando detecta un navegador o dispositivo nuevo, y ese paso no se puede desactivar. El código llega al correo de la autora. Si te lo pide, escribe a **tisseramlujan@gmail.com** y se te enviará el código.

### Opción 2: tu propia cuenta de Atlassian

Crea una cuenta gratuita en https://id.atlassian.com/signup (el código de verificación te llegará a ti). La cuenta necesita tener acceso a **algún sitio de Atlassian** (por ejemplo, un Jira gratuito). Si no lo tiene, Atlassian muestra «Access denied: This app requires access to a User identity site» y no deja entrar; en ese caso usa la opción 1.

### Modo evaluación

Durante la corrección, el servidor está en **modo evaluación** ([D-73](context/04-decisiones.md)): quien entra por primera vez recibe directamente el rol **QA Controller**, sin esperar a que nadie lo apruebe. Fuera de la corrección ese modo se apaga y los usuarios nuevos quedan pendientes de aprobación.

**Cómo probarla:**

1. Abre https://yourautoqa.app y pulsa **Iniciar sesión con Atlassian**.
2. Entra con la cuenta de prueba (o con la tuya) y acepta el permiso de Atlassian.
3. Ve a **Crear test**, escribe una clave de historia de Jira (por ejemplo `YAQ-1`) y pulsa **Generar test**.
4. En **Control de tests** verás el progreso en directo: cada intento, el código generado y el resultado.

Las historias de ejemplo, con lo que se espera de cada una, están en [`docs/desarrollo/historias-de-prueba.md`](docs/desarrollo/historias-de-prueba.md). Todas usan el sitio de práctica [Sauce Demo](https://www.saucedemo.com).

## Descripción general

YourAutoQA es una herramienta pensada para reducir el tiempo que un Dev o un QA dedica a crear tests automáticos a partir de una tarea, una User Story o un caso de prueba de Jira. El test generado se puede ejecutar después a diario (por ejemplo, en un CI) para mantener el control de la calidad del software. Sustituye el trabajo de escribir el test, analizar la pantalla y obtener los identificadores de los elementos, y deja al QA tiempo para dedicarlo a tareas de más valor.

Elegí Robot Framework porque se entiende casi como lenguaje humano, y eso lo hace más escalable para equipos que no son técnicos y aun así quieren usar la herramienta.

Hoy está pensada para una sola compañía. La idea a futuro es convertirla en un SaaS, en el que cada compañía conecte su propia instancia de Atlassian.

### Cómo funciona

1. El usuario introduce el ID de una User Story de Jira.
2. El agente (LangGraph.js + OpenAI) lee la historia y genera un test `.robot`.
3. Un runner de Robot Framework en un contenedor Docker aislado lo ejecuta, con un tiempo máximo.
4. Si falla, el agente analiza el error y corrige el test. El máximo de intentos es configurable (por defecto 5).
5. Si el fallo se debe a que **falta información** en la historia, el agente **pausa y pregunta** al usuario en lugar de seguir a ciegas; al recibir la respuesta, el contador de intentos se reinicia.

## Funcionalidades principales

- **Generación de tests desde Jira**: lee la User Story y sus criterios de aceptación.
- **Ciclo automático de corrección**: genera, ejecuta, analiza el fallo y corrige, hasta PASS o hasta agotar los intentos.
- **Aclaraciones del agente**: si la historia es ambigua o incompleta, pregunta antes de generar (y el usuario responde desde la propia interfaz).
- **Ejecución aislada y asíncrona**: cada test corre en su propio contenedor (sin secretos, con límites de memoria, CPU y procesos) y "Generar test" nunca bloquea la interfaz.
- **Inicio de sesión con Atlassian (OAuth 2.0)** y **roles**: Admin, QA Controller, QA Executer y Pending (acceso pendiente de aprobación).
- **Panel de Inicio**: resumen de tests superados, fallidos y pendientes de respuesta.
- **Control de tests**: lista con filtros por estado y detalle de cada intento (código, logs y resultado).
- **Administración** (solo Admin): gestión de usuarios y roles, y aprobación de accesos pendientes.
- **Límites configurables**: intentos, tiempo de ejecución y tokens, siempre por variables de entorno.

## Stack tecnológico

| Capa                  | Tecnología                                                     |
| --------------------- | -------------------------------------------------------------- |
| Frontend              | Next.js 16 + React 19 + TypeScript                             |
| Backend / orquestador | Node.js 22 + Express + TypeScript + LangGraph.js               |
| LLM                   | OpenAI API                                                     |
| Jira                  | API REST de Atlassian                                          |
| Autenticación         | OAuth 2.0 (3LO) con Atlassian                                  |
| Ejecución de tests    | Robot Framework (librería Browser) en un contenedor Docker     |
| Base de datos         | PostgreSQL 17                                                  |
| Despliegue            | Docker Compose + Caddy (HTTPS automático) en un servidor Hetzner |
| Infraestructura       | Terraform (proveedor Hetzner Cloud)                            |
| CI                    | GitHub Actions                                                 |
| Calidad local         | Husky + lint-staged + ESLint + Prettier + Vitest               |

## Estructura del proyecto

```
YourAutoQA/
├── backend/               # API + grafo del agente (LangGraph.js)
│   ├── src/agent/         #   nodos y grafo del agente
│   ├── src/runner/        #   ejecución de Robot Framework en Docker
│   ├── src/auth/          #   login con Atlassian, sesiones y roles
│   ├── src/jobs/          #   jobs, intentos y su persistencia
│   ├── src/jira/          #   lectura de User Stories
│   ├── src/llm/           #   cliente de OpenAI
│   ├── src/db/            #   conexión y migraciones de PostgreSQL
│   ├── migrations/        #   SQL de las migraciones
│   └── Dockerfile
├── frontend/              # Next.js (interfaz)
│   ├── app/               #   pantallas
│   ├── components/
│   └── Dockerfile
├── rf-runner/             # Ejemplos de tests de Robot Framework
├── infra/                 # Terraform: servidor, cortafuegos y cloud-init
├── context/               # Requisitos, arquitectura, plan y decisiones (ADR)
├── docs/                  # Guías de desarrollo e historias de prueba
├── docker-compose.yml     # Desarrollo: PostgreSQL
├── docker-compose.prod.yml# Producción: Postgres + backend + frontend + Caddy
└── Caddyfile
```

## Instalación y ejecución en local

### Requisitos previos

- **Node.js 22 LTS** y npm.
- **Docker** (para PostgreSQL y para el runner de Robot Framework).
- Una clave de **OpenAI**.
- Una **app OAuth de Atlassian** y un token de API para leer Jira. Guía paso a paso: [`docs/desarrollo/configurar-jira.md`](docs/desarrollo/configurar-jira.md).

### Pasos

```bash
git clone https://github.com/lujantissera/YourAutoQA.git
cd YourAutoQA
npm install
cp .env.example .env     # rellena los valores; .env nunca se commitea
docker compose up -d     # PostgreSQL
```

En dos terminales:

```bash
npm run dev -w backend   # API en http://127.0.0.1:3000 (aplica las migraciones al arrancar)
npm run dev -w frontend  # interfaz en http://localhost:3001
```

Abre http://localhost:3001. Para que el login funcione en local, la _Callback URL_ de tu app de Atlassian debe ser `http://localhost:3001/api/auth/callback`.

### Variables de entorno

Documentadas, una a una, en [`.env.example`](.env.example). Los límites del agente (`MAX_ATTEMPTS`, `EXECUTION_TIMEOUT_SECONDS`, `MAX_TOKENS`) son configurables y nunca están fijados en el código.

### Tests y calidad

```bash
npm test                  # tests unitarios (backend y frontend)
npm run test:integration  # integración con PostgreSQL (necesita docker compose up -d)
npm run lint              # ESLint
npm run format:check      # Prettier
```

En cada `git commit`, **Husky** ejecuta **lint-staged** sobre los archivos del commit; si falla, el commit se cancela. El proyecto no usa `--no-verify`. La integración continua (GitHub Actions) repite lint, tipos y tests en cada Pull Request.

> Los tests de la aplicación (`*.test.ts`) son distintos de los tests `.robot` que la aplicación genera.

## Despliegue

La aplicación está desplegada en **https://yourautoqa.app**, en un servidor **Hetzner Cloud** (Ubuntu 24.04, 2 vCPU, 4 GB) creado con **Terraform** (`infra/`):

- **Terraform** crea la clave SSH, el cortafuegos (puertos 80, 443 y 22) y el servidor. Un script `cloud-init` instala Docker y prepara las carpetas.
- **Docker Compose** (`docker-compose.prod.yml`) levanta PostgreSQL, backend, frontend y **Caddy**, que sirve HTTPS con certificado automático. Solo Caddy expone puertos.
- El backend lanza cada test en un contenedor aislado hablando con el Docker del servidor (decisión y su coste de seguridad en `context/04-decisiones.md`, D-68).

Actualizar el servidor:

```bash
cd /opt/yourautoqa-src && git pull
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

Los secretos viven solo en el `.env.prod` del servidor (nunca en el repositorio).

## Documentación detallada

La carpeta [`context/`](context/) es la fuente de verdad del proyecto:

| Documento                                                    | Contenido                                   |
| ------------------------------------------------------------ | ------------------------------------------- |
| [`00-vision-y-alcance.md`](context/00-vision-y-alcance.md)   | Qué se construye y alcance del MVP          |
| [`01-requisitos.md`](context/01-requisitos.md)               | Requisitos funcionales y no funcionales     |
| [`02-arquitectura.md`](context/02-arquitectura.md)           | Arquitectura y diseño del agente            |
| [`03-plan-y-estado.md`](context/03-plan-y-estado.md)         | Fases y estado                              |
| [`04-decisiones.md`](context/04-decisiones.md)               | Decisiones de arquitectura (ADR) y su porqué |
| [`06-user-stories.md`](context/06-user-stories.md)           | User Stories y criterios de aceptación      |

## Autora

Lujan Tissera, Máster de Desarrollo con IA de BIG school.
