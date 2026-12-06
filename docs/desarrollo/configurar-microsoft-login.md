# Configurar el login con Microsoft

El login con Microsoft es **opcional**: sin las variables de abajo no hay botón de Microsoft. La
aplicación solo pide quién eres (`openid`, `email` y `profile`).

> **Importante:** el secreto del cliente va solo en el `.env` (local) o en el `.env.prod` del servidor.
> Nunca en git, en un chat ni en una captura.

## 1. Registrar la aplicación

1. Entra en <https://entra.microsoft.com> (con una cuenta personal sirve: se crea un directorio gratis).
2. **Aplicaciones → Registros de aplicaciones → Nuevo registro**.
3. Nombre: `YourAutoQA`.
4. **Tipos de cuenta compatibles**: elige *Cuentas en cualquier directorio organizativo y cuentas
   Microsoft personales* (es el tenant `common`).
5. **URI de redirección**: plataforma *Web* y `https://yourautoqa.app/api/auth/microsoft/callback`.
   Después puedes añadir la de local: `http://localhost:3001/api/auth/microsoft/callback`.
6. Registrar. Copia el **Id. de aplicación (cliente)**.

## 2. Crear el secreto

**Certificados y secretos → Nuevo secreto de cliente**. Copia el **Valor** en ese momento (luego no
se vuelve a ver; no copies el "Id. de secreto"). Caduca: apunta la fecha para renovarlo.

## 3. Variables

```
MICROSOFT_CLIENT_ID=<Id. de aplicación>
MICROSOFT_CLIENT_SECRET=<Valor del secreto>
MICROSOFT_REDIRECT_URI=https://yourautoqa.app/api/auth/microsoft/callback
# Opcional. Por defecto common. Para limitar a una empresa: su id de directorio o su dominio.
MICROSOFT_TENANT=common
```

Las tres primeras o ninguna: con alguna sola el servidor no arranca y dice cuál falta. El
`MICROSOFT_TENANT` solo admite letras, números, puntos y guiones.

## 4. Reiniciar y comprobar

```bash
cd /opt/yourautoqa-src
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d
```

En incógnito, `https://yourautoqa.app/login` debe mostrar **Iniciar sesión con Microsoft**.

## Nota de seguridad

Microsoft no garantiza que el correo sea del usuario, así que **un login con Microsoft nunca te hace
Admin por `ADMIN_EMAILS`** (D-75). Si entras con Microsoft, un Admin existente te sube el rol desde
Administración.
