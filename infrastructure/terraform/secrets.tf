############################################
# Secret Manager — secret CONTAINERS only.
# Values (versions) are added out-of-band with `gcloud secrets versions add`
# so they never appear in Terraform code or state.
############################################

resource "google_secret_manager_secret" "app" {
  for_each = toset(var.secret_ids)

  secret_id = each.value
  labels    = local.labels

  replication {
    auto {}
  }

  depends_on = [google_project_service.apis]
}
