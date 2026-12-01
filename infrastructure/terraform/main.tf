locals {
  labels = {
    app         = "ogalandlord"
    environment = var.environment
    managed-by  = "terraform"
  }

  registry_url = "${var.region}-docker.pkg.dev/${var.project_id}/${var.artifact_repository_id}"

  # Image references are only used on the first apply; CI (gcloud run deploy) owns them afterwards.
  api_image     = var.api_image != "" ? var.api_image : var.bootstrap_image
  workers_image = var.workers_image != "" ? var.workers_image : var.bootstrap_image
  web_image     = var.web_image != "" ? var.web_image : var.bootstrap_image
  admin_image   = var.admin_image != "" ? var.admin_image : var.bootstrap_image

  required_apis = [
    "artifactregistry.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "cloudtrace.googleapis.com",
    "redis.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "servicenetworking.googleapis.com",
    "sqladmin.googleapis.com",
    "storage.googleapis.com",
    "sts.googleapis.com",
    "vpcaccess.googleapis.com",
  ]
}

resource "google_project_service" "apis" {
  for_each = toset(local.required_apis)

  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}
