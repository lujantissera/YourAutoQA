# Configurar el login con Google

El login con Google es **opcional**: sin las tres variables de abajo no hay botón de Google y todo sigue
como antes. La aplicación solo le pide a Google quién eres (`openid`, `email` y `profile`); no accede a
nada más de tu cuenta.

> **Importante:** las claves de este paso son secretos. Van solo en el `.env` (local) o en el
> `.env.prod` del servidor. Nunca en git, en un chat ni en una captura de pantalla.

## 1. Crear el proyecto y la pantalla de consentimiento

1. Entra en <https://console.cloud.google.com/> con la cuenta que administrará esto (te conviene
   `yourautoqa@gmail.com`, la del negocio).
2. Arriba, en el selector de proyectos, **Proyecto nuevo** → nómbralo `YourAutoQA` → Crear.
3. Con el proyecto seleccionado, ve a **APIs y servicios → Pantalla de consentimiento de OAuth**
   (en algunas cuentas se llama **Google Auth Platform**).
4. Tipo de usuario: **Externos**. Rellena nombre de la app (`YourAutoQA`), tu correo de asistencia y el
   correo de contacto del desarrollador.
5. En **Ámbitos** añade solo `openid`, `.../auth/userinfo.email` y `.../auth/userinfo.profile`.
6. **Publicar la aplicación** (pasar de "Pruebas" a "En producción"). Con ámbitos básicos de identidad
   no hace falta verificación de Google. Si la dejas en "Pruebas", solo podrán entrar las cuentas que
   añadas a mano como usuarios de prueba (máximo 100).

## 2. Crear las credenciales

1. **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**.
2. Tipo de aplicación: **Aplicación web**.
3. **URIs de redireccionamiento autorizados** (tienen que coincidir **exactos**, sin barra final):
   - Producción: `https://yourautoqa.app/api/auth/google/callback`
   - Local (si quieres probarlo en tu equipo): `http://localhost:3001/api/auth/google/callback`
4. Crear. Google te muestra el **ID de cliente** y el **secreto**. Cópialos a un sitio seguro.

> A diferencia de Atlassian, Google **sí admite varias URIs de redireccionamiento** en la misma
> aplicación, así que producción y local pueden convivir.

## 3. Poner las variables

En el `.env` local (o en el `.env.prod` del servidor):

```
GOOGLE_CLIENT_ID=<el ID de cliente>
GOOGLE_CLIENT_SECRET=<el secreto>
GOOGLE_REDIRECT_URI=https://yourautoqa.app/api/auth/google/callback
```

Las tres o ninguna: si pones solo algunas, el servidor **no arranca** y te dice cuál falta.

## 4. Reiniciar y comprobar

En el servidor, después de editar el `.env.prod`:

```bash
cd /opt/yourautoqa-src
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d
```

Como solo cambió una variable de entorno, no hace falta `--build`. Después:

1. Abre `https://yourautoqa.app/login` en una ventana de incógnito: debe aparecer **"Iniciar sesión
   con Google"** debajo del de Atlassian.
2. Pulsa el botón, elige una cuenta y vuelve a la aplicación.
3. Una cuenta nueva entra como **Pending** (pendiente de aprobación). Un Admin le da el rol desde
   `/admin`.

## Cosas que conviene saber

- **Admin por correo**: `ADMIN_EMAILS` también funciona con Google, pero solo si Google confirma que el
  correo está verificado.
- **No se fusionan cuentas**: si la misma persona entra con Atlassian y con Google, serán dos
  usuarios distintos, cada uno con su rol. (D-75)
- **Si algo falla**: la pantalla de login vuelve con "No se pudo completar el inicio de sesión
  con el proveedor". Revisa que la URI de redireccionamiento coincida exacta con la de la consola de Google.
