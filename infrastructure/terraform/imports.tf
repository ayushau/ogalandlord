# Adopt secrets that already exist in the project (the app has been using
# Secret Manager before Terraform). List them in var.existing_secret_ids.
# Requires Terraform >= 1.7 (for_each on import blocks).
import {
  for_each = toset(var.existing_secret_ids)

  to = google_secret_manager_secret.app[each.value]
  id = "projects/${var.project_id}/secrets/${each.value}"
}
