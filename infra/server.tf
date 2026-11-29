# El servidor: la máquina Linux donde corre el docker-compose.prod.yml.
resource "hcloud_server" "main" {
  name        = "yourautoqa"
  server_type = var.server_type
  image       = "ubuntu-24.04"
  location    = var.location

  # Las piezas de antes se conectan aquí por referencia: Terraform entiende el orden solo
  # (crea la clave y el cortafuegos primero, y luego el servidor).
  ssh_keys     = [hcloud_ssh_key.main.id]
  firewall_ids = [hcloud_firewall.main.id]

  # Script de primer arranque. OJO: cambiar este archivo hace que Terraform quiera RECREAR el
  # servidor (y su IP cambiaría); user_data solo se lee al crearse.
  user_data = file("${path.module}/cloud-init.yaml")

  public_net {
    ipv4_enabled = true
    ipv6_enabled = true
  }

  labels = {
    project = "yourautoqa"
  }
}
