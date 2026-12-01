############################################
# Memorystore for Redis 7 (cache + SignalR backplane), AUTH enabled
############################################

resource "google_redis_instance" "cache" {
  name               = "${var.name_prefix}-redis"
  region             = var.region
  tier               = var.redis_tier
  memory_size_gb     = var.redis_memory_size_gb
  redis_version      = var.redis_version
  authorized_network = google_compute_network.vpc.id
  connect_mode       = "PRIVATE_SERVICE_ACCESS"
  reserved_ip_range  = google_compute_global_address.private_service_range.name

  auth_enabled            = true
  transit_encryption_mode = var.redis_transit_encryption_mode

  redis_configs = {
    maxmemory-policy = "allkeys-lru"
  }

  maintenance_policy {
    weekly_maintenance_window {
      day = "SUNDAY"
      start_time {
        hours   = 2
        minutes = 0
      }
    }
  }

  labels = local.labels

  depends_on = [google_service_networking_connection.private_service_access]
}
