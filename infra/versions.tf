# Le dice a Terraform QUÉ proveedores necesita y con qué versiones. `terraform init` los descarga.
terraform {
  required_version = ">= 1.6"

  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      # Rango de versiones: acepta mejoras menores pero no un salto a la 2.x (que podría romper cosas).
      version = ">= 1.49, < 2.0"
    }
  }
}

# El token NO se escribe aquí: el proveedor lee por sí solo la variable de entorno HCLOUD_TOKEN.
# Así ningún archivo del repo (ni siquiera uno ignorado por git) contiene el secreto.
provider "hcloud" {}
