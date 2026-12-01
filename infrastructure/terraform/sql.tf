############################################
# Cloud SQL for PostgreSQL 17 (private IP only)
#
# PostGIS: Cloud SQL ships the extension; it is enabled per database with
#   CREATE EXTENSION IF NOT EXISTS postgis;
# which the app's DB init (Cloud Run job "ogalandlord-db-init") runs as the app
# user (member of cloudsqlsuperuser). See README.
#
# The application DB user is intentionally NOT created here so its password never
# lands in Terraform state — create it with gcloud (README step 5).
############################################

resource "google_sql_database_instance" "postgres" {
  name                = var.sql_instance_name
  database_version    = "POSTGRES_17"
  region              = var.region
  deletion_protection = var.sql_deletion_protection

  settings {
    # db-custom-* tiers require the ENTERPRISE edition (PG16+ defaults to ENTERPRISE_PLUS).
    edition           = "ENTERPRISE"
    tier              = var.sql_tier
    availability_type = var.sql_availability_type
    disk_type         = "PD_SSD"
    disk_size         = var.sql_disk_size_gb
    disk_autoresize   = true
    user_labels       = local.labels

    ip_configuration {
      ipv4_enabled                                  = false
      private_network                               = google_compute_network.vpc.id
      enable_private_path_for_google_cloud_services = true
      ssl_mode                                      = var.sql_ssl_mode
    }

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      start_time                     = "01:00" # UTC (02:00 WAT)
      transaction_log_retention_days = var.sql_pitr_log_retention_days

      backup_retention_settings {
        retained_backups = var.sql_backup_retained_count
        retention_unit   = "COUNT"
      }
    }

    maintenance_window {
      day          = 7 # Sunday
      hour         = 2 # UTC
      update_track = "stable"
    }

    insights_config {
      query_insights_enabled  = true
      query_string_length     = 2048
      record_application_tags = true
      record_client_address   = false
    }

    database_flags {
      name  = "max_connections"
      value = tostring(var.sql_max_connections)
    }

    database_flags {
      name  = "log_min_duration_statement"
      value = "500"
    }

    database_flags {
      name  = "idle_in_transaction_session_timeout"
      value = "60000"
    }

    database_flags {
      name  = "random_page_cost"
      value = "1.1"
    }
  }

  depends_on = [google_service_networking_connection.private_service_access]
}

resource "google_sql_database" "app" {
  name     = var.sql_database_name
  instance = google_sql_database_instance.postgres.name
}
