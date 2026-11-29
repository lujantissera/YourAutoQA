# Registra tu clave SSH pública en Hetzner. El servidor la recibirá al crearse y te dejará
# entrar sin contraseña usando la clave privada correspondiente.
resource "hcloud_ssh_key" "main" {
  # Etiqueta con la que aparecerá en la consola de Hetzner.
  name = "yourautoqa"
  # file() lee el contenido del archivo; pathexpand() convierte "~" en tu carpeta de usuario
  # (file() por sí solo no entiende "~", sobre todo en Windows).
  public_key = file(pathexpand(var.ssh_public_key_path))
}
