# Tiny real Terraform config for the "replace" recording: changing the zone forces a replacement.
variable "zone" { default = "1" }
resource "terraform_data" "database" {
  input            = { name = "psql-orders-prod", zone = var.zone }
  triggers_replace = [var.zone]
}
