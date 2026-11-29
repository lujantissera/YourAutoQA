# Cortafuegos de Hetzner: por defecto bloquea TODO el tráfico entrante y solo deja pasar lo que
# se enumera aquí. (El tráfico saliente queda libre: el servidor necesita descargar imágenes de
# Docker, hablar con OpenAI, con Atlassian, etc.)
resource "hcloud_firewall" "main" {
  name = "yourautoqa"

  # Ejemplo ya hecho: HTTPS. Cada `rule` es una puerta que se abre.
  rule {
    description = "HTTPS (Caddy)"
    direction   = "in"
    protocol    = "tcp"
    port        = "443"
    # 0.0.0.0/0 = cualquier IPv4; ::/0 = cualquier IPv6.
    source_ips = ["0.0.0.0/0", "::/0"]
  }

  # HTTP: Let's Encrypt comprueba por aquí que el dominio es tuyo antes de emitir el certificado,
  # y Caddy redirige de 80 a 443.
  rule {
    description = "HTTP (certificate challenge and redirect to HTTPS)"
    direction   = "in"
    protocol    = "tcp"
    port        = "80"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  # SSH abierto a todo internet. Decisión: tu IP cambia (casa, trabajo, móvil) y limitarlo podría
  # dejarte fuera antes de la entrega. Se compensa con acceso SOLO por clave (sin contraseña, ver
  # cloud-init). Endurecimiento posible: sustituir por ["TU.IP/32"].
  rule {
    description = "SSH (key-only access)"
    direction   = "in"
    protocol    = "tcp"
    port        = "22"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }
}
