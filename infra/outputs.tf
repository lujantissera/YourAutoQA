# Lo que Terraform te muestra al terminar `apply` (y con `terraform output`).

output "server_ip" {
  description = "IP pública del servidor"
  value       = hcloud_server.main.ipv4_address
}

output "ssh_command" {
  description = "Comando para entrar por SSH"
  value       = "ssh -i ~/.ssh/yourautoqa_hetzner root@${hcloud_server.main.ipv4_address}"
}

output "domain" {
  description = "Dominio con HTTPS (sslip.io convierte la IP en un nombre): va en DOMAIN de .env.prod"
  value       = "${replace(hcloud_server.main.ipv4_address, ".", "-")}.sslip.io"
}
