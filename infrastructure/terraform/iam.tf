############################################
# Runtime service accounts (least privilege)
############################################

resource "google_service_account" "api" {
  account_id   = "ogl-api"
  display_name = "OgaLandLord API (Cloud Run)"
}

resource "google_service_account" "workers" {
  account_id   = "ogl-workers"
  display_name = "OgaLandLord Workers (Cloud Run)"
}

resource "google_service_account" "frontend" {
  account_id   = "ogl-frontend"
  display_name = "OgaLandLord web/admin static SPAs (Cloud Run, no GCP access)"
}

resource "google_service_account" "deployer" {
  account_id   = "ogl-deployer"
  display_name = "OgaLandLord GitHub Actions deployer (WIF)"
}

locals {
  backend_sas = {
    api     = google_service_account.api.email
    workers = google_service_account.workers.email
  }

  backend_project_roles = [
    "roles/cloudsql.client",
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
    "roles/cloudtrace.agent",
  ]

  backend_role_bindings = {
    for pair in setproduct(keys(local.backend_sas), local.backend_project_roles) :
    "${pair[0]}-${pair[1]}" => { sa = local.backend_sas[pair[0]], role = pair[1] }
  }

  backend_secret_bindings = {
    for pair in setproduct(keys(local.backend_sas), var.secret_ids) :
    "${pair[0]}-${pair[1]}" => { sa = local.backend_sas[pair[0]], secret = pair[1] }
  }

  frontend_project_roles = [
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
  ]
}

resource "google_project_iam_member" "backend" {
  for_each = local.backend_role_bindings

  project = var.project_id
  role    = each.value.role
  member  = "serviceAccount:${each.value.sa}"
}

resource "google_project_iam_member" "frontend" {
  for_each = toset(local.frontend_project_roles)

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.frontend.email}"
}

# secretAccessor scoped to each individual secret (not project-wide).
resource "google_secret_manager_secret_iam_member" "backend" {
  for_each = local.backend_secret_bindings

  secret_id = google_secret_manager_secret.app[each.value.secret].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${each.value.sa}"
}

# Object admin on the media bucket only.
resource "google_storage_bucket_iam_member" "backend" {
  for_each = local.backend_sas

  bucket = var.manage_gcs_bucket ? google_storage_bucket.media[0].name : var.gcs_bucket_name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${each.value}"
}

# Keyless V4 signed URLs: the runtime SA signs via IAM signBlob on ITSELF only.
resource "google_service_account_iam_member" "self_token_creator" {
  for_each = {
    api     = google_service_account.api.name
    workers = google_service_account.workers.name
  }

  service_account_id = each.value
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${local.backend_sas[each.key]}"
}

############################################
# Optional bucket (if not pre-existing)
############################################

resource "google_storage_bucket" "media" {
  count = var.manage_gcs_bucket ? 1 : 0

  name                        = var.gcs_bucket_name
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  labels                      = local.labels

  versioning {
    enabled = true
  }

  lifecycle {
    prevent_destroy = true
  }
}

############################################
# GitHub Actions deployer: Workload Identity Federation (no JSON keys)
############################################

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = var.wif_pool_id
  display_name              = "GitHub Actions"
  description               = "OIDC federation for GitHub Actions deployments"

  depends_on = [google_project_service.apis]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = var.wif_provider_id
  display_name                       = "GitHub OIDC"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
    "attribute.ref"        = "assertion.ref"
    "attribute.actor"      = "assertion.actor"
  }

  # Only tokens minted for this repository can be exchanged.
  attribute_condition = "assertion.repository == \"${var.github_repository}\""

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "deployer_wif" {
  service_account_id = google_service_account.deployer.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${var.github_repository}"
}

# Deploy revisions + execute jobs (no IAM-policy changes; Terraform owns invoker bindings).
resource "google_project_iam_member" "deployer_run" {
  project = var.project_id
  role    = "roles/run.developer"
  member  = "serviceAccount:${google_service_account.deployer.email}"
}

resource "google_artifact_registry_repository_iam_member" "deployer_push" {
  location   = google_artifact_registry_repository.docker.location
  repository = google_artifact_registry_repository.docker.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${google_service_account.deployer.email}"
}

# The deployer must be able to "actAs" the runtime SAs it deploys revisions as.
resource "google_service_account_iam_member" "deployer_act_as" {
  for_each = {
    api      = google_service_account.api.name
    workers  = google_service_account.workers.name
    frontend = google_service_account.frontend.name
  }

  service_account_id = each.value
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deployer.email}"
}
