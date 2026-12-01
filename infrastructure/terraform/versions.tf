terraform {
  # >= 1.7 is required for for_each on import blocks (see imports.tf).
  required_version = ">= 1.7.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }

  # Remote state in a pre-created, versioned GCS bucket (see README "Bootstrap").
  # Supply the bucket at init time so it is never hard-coded:
  #   terraform init -backend-config="bucket=oga-landlord-515908-tfstate"
  backend "gcs" {
    prefix = "ogalandlord/prod"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}
