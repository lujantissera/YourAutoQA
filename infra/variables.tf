# Variables: los "parámetros" de la infraestructura. Se cambian sin tocar el código de los recursos.

variable "ssh_public_key_path" {
  description = "Ruta a la clave SSH PÚBLICA (.pub) que podrá entrar al servidor"
  type        = string
  default     = "~/.ssh/yourautoqa_hetzner.pub"
}

variable "server_type" {
  description = "Modelo del servidor. cx23 = 2 vCPU x86, 4 GB (plan B: cx33 = 4 vCPU, 8 GB)"
  type        = string
  default     = "cx23"
}

variable "location" {
  description = "Ubicación del servidor. fsn1 = Falkenstein (Alemania), la más cercana a España"
  type        = string
  default     = "fsn1"
}
