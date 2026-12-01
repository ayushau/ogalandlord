output "artifact_registry_url" {
  description = "Docker repository base URL for CI pushes."
  value       = local.registry_url
}

output "api_service_url" {
  value = google_cloud_run_v2_service.api.uri
}

output "web_service_url" {
  value = google_cloud_run_v2_service.web.uri
}

output "admin_service_url" {
  value = google_cloud_run_v2_service.admin.uri
}

output "db_init_job_name" {
  value = google_cloud_run_v2_job.db_init.name
}

output "load_balancer_ip" {
  description = "Point A records for api/app/admin domains to this IP when enable_load_balancer = true."
  value       = var.enable_load_balancer ? google_compute_global_address.lb[0].address : null
}

output "cloud_sql_private_ip" {
  description = "Use in the ogl-postgres-connection secret (Host=<ip>;Port=5432;Database=ogalandlord;...)."
  value       = google_sql_database_instance.postgres.private_ip_address
}

output "cloud_sql_connection_name" {
  value = google_sql_database_instance.postgres.connection_name
}

output "redis_host" {
  description = "Use in the ogl-redis-connection secret (<host>:<port>,password=<auth_string>)."
  value       = "${google_redis_instance.cache.host}:${google_redis_instance.cache.port}"
}

output "static_egress_ip" {
  value = var.enable_static_egress_ip ? google_compute_address.nat[0].address : null
}

output "github_wif_provider" {
  description = "Set as GitHub Actions secret GCP_WIF_PROVIDER."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "github_deployer_sa" {
  description = "Set as GitHub Actions secret GCP_DEPLOYER_SA."
  value       = google_service_account.deployer.email
}
