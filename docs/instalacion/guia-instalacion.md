# Guía de instalación de YourAutoQA (instalación dedicada)

Esta guía instala YourAutoQA en **un servidor propio**: la aplicación, la base de datos y el entorno
donde se ejecutan los tests viven en vuestra máquina, y las credenciales de Jira y de OpenAI no salen
de ella.

> **Estado de esta guía:** describe la instalación tal y como funciona hoy. Tres puntos se simplificarán
> en próximas versiones y se marcan con ⚠️: el código se obtiene del repositorio y el HTTPS necesita un
> dominio con DNS público.

## 1. Qué se instala

Cuatro contenedores, orquestados con Docker Compose (`docker-compose.prod.yml`):

| Contenedor | Para qué sirve |
|---|---|
| `caddy` | Recibe el tráfico de internet, gestiona el certificado HTTPS y lo reenvía al frontend. Es el único que abre puertos (80 y 443). |
| `frontend` | La web (Next.js). Reenvía `/api/*` al backend. |
| `backend` | La API, el agente que genera y corrige tests, y el lanzador de ejecuciones. |
| `postgres` | Usuarios, roles, jobs y el estado de cada ejecución. |

Cada test de Robot Framework se ejecuta además en **un contenedor temporal aislado**, que el backend crea
y destruye (imagen del runner).

## 2. Requisitos

**Servidor**
- Linux (probado en Ubuntu 24.04), 2 vCPU y **4 GB de RAM** como mínimo, 20 GB de disco libres.
- Acceso `root` o un usuario con `sudo`.
- Puertos **80 y 443** abiertos hacia internet (el 80 lo usa Caddy para obtener el certificado).
- ⚠️ Un **dominio** (por ejemplo `qa.miempresa.com`) cuyo DNS apunte a la IP del servidor *antes* de
  arrancar. Sin DNS público, Caddy no puede obtener el certificado.

**Cuentas y claves**
- Una clave de **OpenAI** (el gasto de los tests corre por vuestra cuenta).
- Un **token de API de Jira** de solo lectura, preferiblemente de una cuenta de servicio
  ([cómo crearlo](../desarrollo/configurar-jira.md)).
- **Al menos un proveedor de login** (si no hay ninguno, el servidor no arranca). Elegid el que ya
  use vuestra empresa: una aplicación OAuth de Atlassian, de
  [Google](../desarrollo/configurar-google-login.md) o de
  [Microsoft](../desarrollo/configurar-microsoft-login.md). Podéis configurar varios.
- Que el login sea de Google o Microsoft **no cambia cómo se lee Jira**: eso se hace siempre con el token
  de API de arriba.

**Recomendación de seguridad.** El backend lanza los tests hablando con el Docker del servidor, y eso
equivale a darle permisos de administrador sobre la máquina. Por eso conviene una **máquina dedicada**
(o una máquina virtual) y no un servidor que ya aloje otras cosas.

## 3. Preparar el servidor

Una sola vez. Estos comandos instalan Docker y dejan listas las carpetas del runner.

```bash
# Docker y el plugin de compose (script oficial)
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

# Carpeta de trabajo compartida entre el backend y los tests. El backend corre como el usuario
# `node` (uid 1000) y necesita poder escribir ahí.
mkdir -p /srv/yaqa-work
chown 1000:1000 /srv/yaqa-work

# Imagen del runner (pesa varios GB). Se descarga ahora: si no, el primer test gastaría su tiempo
# límite descargándola.
docker pull marketsquare/robotframework-browser:20.6.0
```

**Limpieza automática.** Los tests dejan carpetas de trabajo que el backend no puede borrar. Esta tarea
programada las elimina cada 30 minutos cuando tienen más de una hora:

```bash
cat > /etc/cron.d/yaqa-work-cleanup <<'EOF'
*/30 * * * * root find /srv/yaqa-work -mindepth 1 -maxdepth 1 -mmin +60 -exec rm -rf {} +
EOF
```

## 4. Obtener el código

⚠️ Hoy la aplicación se construye desde el código fuente, así que el servidor necesita el repositorio
(quien os entregue la instalación os dará acceso):

```bash
git clone <URL-del-repositorio> /opt/yourautoqa-src
cd /opt/yourautoqa-src
git checkout <versión, p. ej. v0.2.0>
```

## 5. Configurar

```bash
cp .env.prod.example .env.prod
chmod 600 .env.prod          # solo el propietario puede leerlo
nano .env.prod
```

Rellena cada bloque (el archivo explica cada variable). Lo mínimo para arrancar:

- `DOMAIN`, `POSTGRES_PASSWORD` (aleatoria y larga) y `DOCKER_GID`
  (`getent group docker | cut -d: -f3`).
- `OPENAI_API_KEY`.
- `ATLASSIAN_EMAIL`, `ATLASSIAN_API_TOKEN` y `ATLASSIAN_CLOUD_ID`.
- **Un proveedor de login** completo (las tres variables), por ejemplo Atlassian:
  `ATLASSIAN_CLIENT_ID`, `ATLASSIAN_CLIENT_SECRET` y `ATLASSIAN_REDIRECT_URI`
  (`https://<vuestro-dominio>/api/auth/callback`, igual que en la aplicación de Atlassian). Para Google
  o Microsoft, sus variables equivalentes.
- `ADMIN_EMAILS`: vuestro correo. **Sin al menos un Admin nadie podrá asignar roles.**

> Las claves son secretos: solo en `.env.prod`. Nunca en git, en un chat ni en una captura.

## 6. Arrancar

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

La primera vez tarda varios minutos (construye el frontend y el backend). Después, comprueba:

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml ps
docker compose --env-file .env.prod -f docker-compose.prod.yml logs backend --tail 20
```

- **Bien:** los cuatro servicios en `running` y en el log `API listening on http://0.0.0.0:3000`.
- **Mal:** un error `Missing required environment variable: ...` indica qué variable falta o está
  vacía; corrígela en `.env.prod` y repite el `up -d`.

## 7. Primer acceso y roles

1. Abre `https://<vuestro-dominio>/login` y entra con una cuenta cuyo correo esté en `ADMIN_EMAILS`.
   Esa cuenta nace como **Admin**.
2. El resto de personas entran por primera vez como **Pending** (no pueden hacer nada). El Admin les
   asigna un rol en **Administración**: `QA Controller` (lanza y gestiona jobs), `QA Executer` o `Admin`.
3. Los roles son **de YourAutoQA**, no de Atlassian: no hace falta que la persona tenga cuenta en
   vuestro Jira. Pero ojo: los tickets que se pueden usar son los que lee el token de Jira configurado.

## 8. Actualizar

```bash
cd /opt/yourautoqa-src
git fetch --tags
git checkout <nueva-versión>
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

Las migraciones de la base de datos se aplican solas al arrancar. **Haz una copia de seguridad antes**
(sección 9). Para volver atrás, restaura esa copia y haz `git checkout` de la versión anterior.

Si solo cambias una variable de `.env.prod`, basta `up -d` (sin `--build`).

## 9. Copias de seguridad

Todo lo importante está en la base de datos: usuarios, roles, jobs y su estado.

```bash
# Crear la copia
docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U youautoqa youautoqa | gzip > backup-$(date +%F).sql.gz
```

Programadla (por ejemplo con `cron`, a diario) y guardad las copias **fuera del servidor**. Una copia que
vive solo en la máquina que se rompe no sirve.

```bash
# Restaurar (sobre una base vacía): parar el backend, cargar, volver a arrancar
docker compose --env-file .env.prod -f docker-compose.prod.yml stop backend
gunzip -c backup-AAAA-MM-DD.sql.gz | docker compose --env-file .env.prod \
  -f docker-compose.prod.yml exec -T postgres psql -U youautoqa youautoqa
docker compose --env-file .env.prod -f docker-compose.prod.yml start backend
```

Probad la restauración al menos una vez en una máquina de pruebas: una copia que nunca se ha restaurado
no se sabe si funciona.

## 10. Qué datos salen de vuestra red

- Los textos de las historias de usuario (y los errores de los tests) **se envían a OpenAI** para generar y
  corregir los tests. Si hay información que no debe salir, no la pongáis en las historias.
- Las credenciales de Jira y de OpenAI no salen del servidor: viven en `.env.prod`.
- Los tests se ejecutan con salida a internet y pueden llegar a las webs que probáis. Si la aplicación bajo
  test es interna, el servidor tiene que tener red hacia ella.

## 11. Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| Compose se niega a arrancar y dice `... is required` | Falta `DOMAIN`, `POSTGRES_PASSWORD` o `DOCKER_GID` en `.env.prod`. |
| El navegador avisa de certificado no válido | El DNS del dominio aún no apunta al servidor, o los puertos 80/443 están cerrados. |
| El backend no arranca y nombra una variable | Falta o está a medias una configuración. En Google y Microsoft son las tres variables o ninguna. |
| `redirect_uri_mismatch` al entrar | La URL de retorno de `.env.prod` no coincide **letra por letra** con la registrada en el proveedor. |
| Los tests fallan al lanzarse (`permission denied` sobre el socket de Docker) | `DOCKER_GID` no es el del servidor. |
| El primer test agota el tiempo | No se descargó antes la imagen del runner (sección 3). |
