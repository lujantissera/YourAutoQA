// Dónde llegan las solicitudes de demo de la portada: el correo de contacto del negocio (no el
// personal ni el del trabajo). Es PÚBLICO: acaba dentro del HTML de la portada. Si se deja vacío, la
// portada no enseña "Solicitar una demo" y ofrece entrar directamente.
export const DEMO_REQUEST_EMAIL = 'yourautoqa@gmail.com';

const DEMO_SUBJECT = 'Solicitud de demo de YourAutoQA';

// Lo que aparece escrito al abrir el correo. Los huecos son los datos que hacen falta para poder
// contestar y preparar la demo: así quien escribe no tiene que pensar qué contar.
const DEMO_BODY = [
  'Hola, me gustaría ver una demo de YourAutoQA.',
  '',
  'Nombre:',
  'Empresa:',
  'Cargo:',
  'Qué queréis probar (por ejemplo, vuestro Jira y vuestras aplicaciones):',
].join('\n');

// Forma mínima de un correo: algo@algo.algo, sin espacios ni saltos de línea. Es estricta a propósito:
// el valor acaba dentro de un enlace `mailto:`, y un `?` o un salto de línea permitirían añadir
// cabeceras (Bcc, cuerpo...) al mensaje.
const EMAIL_SHAPE = /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/;

// El enlace del botón "Solicitar una demo", o null si no hay un correo utilizable. Se usa `mailto:`
// porque no hace falta backend ni guardar datos de nadie: el correo lo gestiona su propio cliente.
// El asunto y el cuerpo se codifican (encodeURIComponent) para que los espacios y los saltos de
// línea lleguen intactos.
export function demoRequestHref(email: string): string | null {
  const contact = email.trim();
  if (!EMAIL_SHAPE.test(contact)) return null;
  const subject = encodeURIComponent(DEMO_SUBJECT);
  const body = encodeURIComponent(DEMO_BODY);
  return `mailto:${contact}?subject=${subject}&body=${body}`;
}
