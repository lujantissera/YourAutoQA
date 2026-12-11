# Plan v0.2: SaaS multiempresa, piloto con Gamma, landing/demo y RAG

> Borrador de planificación (2026-11-30). Nada de esto está decidido hasta que se registre en `04-decisiones.md`.
> Parte de la Fase 10 de `03-plan-y-estado.md` y de D-44 (single-tenant en el MVP), y la amplía.
> `v0.1.0` (TFM) queda congelada: este trabajo va en ramas nuevas y no toca lo entregado.

## 1. Objetivos

1. **Multiempresa (SaaS)**: varias empresas usan la misma instancia sin ver los datos de las demás.
2. **Piloto con Gamma**: que el equipo de Lujan la use con su propio Jira y sus propias aplicaciones.
3. **Portada pública con demo**: quien llega sin cuenta entiende qué es la plataforma en un minuto.
4. **RAG por empresa**: que el agente conozca la documentación y los tests previos de cada cliente.

## 2. Lo que hay hoy y choca con el multiempresa

| Pieza actual | Problema en multiempresa |
|---|---|
| `ATLASSIAN_EMAIL` / `API_TOKEN` / `CLOUD_ID` en `.env` (D-45) | Un solo Jira para todo el despliegue. Cada empresa necesita el suyo |
| `ADMIN_EMAILS` y `DEFAULT_NEW_USER_ROLE` (D-60, D-73) | Son del despliegue, no de la empresa |
| `users.role` (D-54) | El rol es global; debería ser **por empresa** (una persona puede estar en dos) |
| `jobs` sin `org_id`; `GET /jobs` lista todo | Fuga de datos entre empresas |
| `AUT_BASE_URL` único | Cada empresa/proyecto tiene sus apps bajo test y sus credenciales de prueba |
| Runner con red saliente libre (Abierta, TS-01.2) | Con código de varios clientes en la misma máquina deja de ser un riesgo "asumido" |
| `proxy.ts` manda todo a `/login` | No hay página pública |

## 3. Decisión de fondo: cómo se despliega

D-44 dejaba abierta: un despliegue por empresa o SaaS. Lujan ya decidió SaaS (2026-11-26). Para Gamma hay un matiz:

| Opción | A favor | En contra |
|---|---|---|
| **SaaS único en `yourautoqa.app`** | Una sola cosa que mantener; es lo que se vendería | Las US de Gamma salen a OpenAI y a Hetzner; el runner no llega a apps internas (VPN/staging privado) |
| **Despliegue dedicado en la infra de Gamma** | Datos dentro; llega a sus entornos | Hay que operarlo allí; no prueba el modelo SaaS |

**Propuesta**: código **multiempresa**, pero configurable por entorno para poder desplegarlo también dedicado (el compose actual ya lo permite). El piloto empieza en SaaS con las apps *públicas o accesibles por internet* de Gamma. Si necesitan entornos internos, se plantea el dedicado. **Pregunta previa al piloto**: ¿Gamma permite enviar sus US a OpenAI? (ver riesgos).

## 4. Fases propuestas

Orden pensado para que haya algo enseñable pronto y para que el RAG nazca ya aislado por empresa.

### Fase A: Portada pública y demo (rápida, independiente del resto)
> **Estado (2026-12-02)**: ✅ portada hecha en la rama `feature/rnf-9-landing` (D-74): hero con el ciclo del agente, cómo funciona, Pro (RAG y CI/CD como "Próximamente"), garantías y cierre. **Falta**: `/demo` (reproducción guiada con datos reales), la página "Cómo conectar tu Jira" y poner el correo en `DEMO_REQUEST_EMAIL`. El plan de abajo es el original.

- `/` pública con qué es, cómo funciona (los 4 pasos del flujo), roles y CTA "Entrar con Atlassian".
- **Demo sin coste y sin cuenta**: reproducción guiada de un job real (p. ej. el de `YAQ-4`: pregunta → respuesta → PASS) con datos guardados en el repo, sin llamar a OpenAI ni a Docker. Reutiliza la tira de intentos y el visor de código que ya existen.
- Página "Cómo conectar tu Jira" (hoy en `docs/desarrollo/configurar-jira.md`).
- Cambio técnico: `proxy.ts` pasa de "todo es privado" a "estas rutas son públicas" (`/`, `/demo`, `/login`).
- Es lo que primero puede ver tu jefe.

### Fase B: Base multiempresa
- Tablas nuevas (migración `004`): `organizations`, `memberships (user_id, org_id, role)`, `invitations`. El rol se mueve de `users` a `memberships`.
- `org_id NOT NULL` en `jobs` (y en todo lo que se cree después). Los jobs actuales pasan a una organización "YourAutoQA".
- **Aislamiento en dos capas**: (1) el repositorio recibe siempre el `orgId` de la sesión y filtra; (2) **Row-Level Security de Postgres** como red de seguridad si alguien olvida el filtro. Tests de integración que prueban que la empresa A no ve nada de B.
- Alta: quien registra la empresa es su Admin (sustituye a `ADMIN_EMAILS`); el resto entra por **invitación** (sustituye a `Pending` y `DEFAULT_NEW_USER_ROLE`).
- La sesión lleva la empresa activa; `can(rol, acción)` (D-57) sigue siendo la única tabla de permisos.
- Cuotas por empresa: máximo de jobs simultáneos y presupuesto mensual de tokens (hoy no hay límite, ver 3d).

### Fase C: Jira y proyectos por empresa
- Cada empresa conecta **su** Jira con OAuth 3LO (`read:jira-work` + `offline_access`), reemplazando el token compartido de D-45. Tokens de refresco **cifrados** en BD (clave en `.env`/gestor de secretos), con renovación.
- `JiraPort` recibe la empresa (D-44 ya lo previó; el cambio queda localizado).
- Tabla `projects`: URL de la aplicación bajo test, credenciales de prueba cifradas, perfil de librería (Browser/Selenium, ver Abiertas), y **lista de hosts permitidos** para el runner.
- **Red del runner**: red Docker propia con salida filtrada a los hosts del proyecto. Pasa de "riesgo asumido" a requisito.

### Fase D: RAG por empresa (ver sección 5)

### Fase E: Piloto con Gamma
- Checklist previo: aprobación de uso de OpenAI, apps a probar accesibles, usuarios invitados, cuota.
- Medir: % de US que pasan a la primera, intentos medios, tokens y minutos ahorrados frente a escribirlo a mano. Es material directo para la memoria y para convencer a la empresa.

## 5. RAG: diseño propuesto

**Qué aporta**: hoy el modelo solo ve la US y adivina selectores y flujos (D-40, "alucinó la interfaz"). Con RAG recibe el contexto del cliente.

**Fuentes de conocimiento por empresa** (de más a menos valor/esfuerzo):
1. **Documentos subidos** (md, txt, pdf): manuales, flujos, glosario, datos de prueba.
2. **Tests ya aprobados de esa empresa** (los `.robot` que acabaron en PASS): few-shot automático con su estilo y sus keywords. Se alimenta solo.
3. **Repositorio Robot existente** (resources, keywords, page objects), troceado por keyword. Encaja con la Abierta de SeleniumLibrary.
4. **Confluence** (`read:confluence-content.all`): especificaciones ya escritas.
5. **Instantánea de la aplicación** (árbol de accesibilidad/DOM de las páginas): la idea anotada en la Fase 1; ataca el problema de los selectores inventados.

**Técnica**: `pgvector` en el mismo Postgres (ya previsto), tabla `knowledge_chunks (org_id, project_id, source, content, embedding)` con RLS igual que el resto; embeddings de OpenAI; troceado por estructura (keyword, test, sección), no por tamaño fijo.

**En el grafo**: un nodo `retrieveContext` antes de `generateTest` y de `fixTest`, que consulta un `KnowledgePort` y añade al prompt los *k* fragmentos más relevantes con su origen. Con un doble `FakeKnowledge` los tests del grafo siguen sin llamar a nada real (regla 9).

**Riesgos propios**:
- **Inyección de prompt**: un documento subido puede traer instrucciones. Los fragmentos se tratan como datos no confiables (igual que la respuesta del chat, TS-01).
- **Fuga entre empresas**: es el riesgo nº 1; sin filtro y RLS por `org_id` en la consulta vectorial, el RAG se convierte en un canal de fuga.
- **Contexto que contradice a la US**: la US manda; el RAG complementa.

**Cómo saber si funciona** (evaluación, no intuición): conjunto fijo de ~10 US por empresa y comparar *con RAG* vs *sin RAG* en: PASS a la primera, intentos y tokens. Es también el mejor argumento comercial.

## 6. Otras ideas (por valor/esfuerzo)

| Idea | Valor | Notas |
|---|---|---|
| **Escribir de vuelta en Jira**: comentario con el resultado y `.robot` adjunto | Alto | Pide ámbito de escritura; una acción visible en el equipo |
| **Exportar a Git**: abrir PR con el `.robot` en el repo del cliente | Alto | Cierra el ciclo: el test acaba donde vive su suite |
| **Re-ejecución y regresión programada** de los tests generados (US-02.6) | Alto | Convierte la herramienta en suite viva, no en generador de una vez |
| **Autocuración**: si un test aprobado falla por cambio de UI, el agente lo repara | Alto | Reutiliza el bucle de corrección |
| **Panel de métricas por empresa**: tasa de PASS, coste, tiempo | Medio | Se calcula con `GET /jobs` como hoy (D-65) |
| ~~**Login Google / Microsoft**~~ — hecho (RNF-10, D-75); Atlassian también es ya opcional | Medio | Muchas empresas no usan Atlassian como identidad |
| **Registro de auditoría** (quién hizo qué) | Medio | Lo pedirá cualquier empresa |
| **Notificaciones** (Slack/Teams/correo) cuando un job pide aclaración o termina | Medio | |
| **Planes y facturación** | Bajo ahora | Solo si hay clientes de pago; antes bastan las cuotas |
| **Inglés** en la interfaz | Medio | Gamma puede tener gente fuera de España |
| **Borrado y exportación de datos** por empresa | Medio | RGPD; imprescindible para vender |
| **Estado de Terraform remoto + CD** (Abiertas) | Medio | Antes de tener más de un cliente |

## 7. Riesgos transversales

1. **Datos de clientes → OpenAI**: necesita acuerdo/DPA y que la empresa lo acepte por escrito. Sin eso, no hay piloto.
2. **Aislamiento entre empresas**: un fallo aquí es el peor incidente posible; por eso RLS + tests de "no ver lo ajeno" desde el primer día.
3. **Runner con acceso a `docker.sock`** (D-68) con código de varios clientes: valorar el servicio ejecutor separado (evolución ya anotada) antes de abrir a más empresas.
4. **Coste de OpenAI**: sin cuotas por empresa, un cliente puede gastarse el presupuesto.
5. **Alcance**: Lujan trabaja sola y esto es trabajo de varios meses; cada fase debe dejar algo usable.

## 8. Decisiones pendientes que bloquean

- [ ] ¿Gamma autoriza enviar sus US a OpenAI? ¿Sus apps son accesibles desde internet?
- [ ] ¿SaaS único o dedicado para el piloto? (sección 3)
- [ ] ¿Qué proveedor de identidad usa Gamma? (Atlassian, Microsoft, Google)
- [ ] ¿El piloto es solo de Gamma o hay más empresas en cola? (cambia la urgencia de cuotas y RLS)
- [ ] ¿Se cobra? (decide si hay planes y facturación)
