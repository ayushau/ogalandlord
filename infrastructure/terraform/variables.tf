############################################
# Project / location
############################################

variable "project_id" {
  description = "GCP project id that hosts OgaLandLord."
  type        = string
  default     = "oga-landlord-515908"
}

variable "region" {
  description = "Primary region for Cloud Run, Cloud SQL, Memorystore and Artifact Registry."
  type        = string
  default     = "africa-south1"
}

variable "environment" {
  description = "Environment label (prod, staging, ...). Used for labels only."
  type        = string
  default     = "prod"
}

variable "name_prefix" {
  description = "Prefix for resource names."
  type        = string
  default     = "ogalandlord"
}

############################################
# Networking
############################################

variable "vpc_subnet_cidr" {
  description = "Primary CIDR of the regional subnet (also used by Cloud Run Direct VPC egress; must be at least /26)."
  type        = string
  default     = "10.10.0.0/24"
}

variable "private_service_range_prefix_length" {
  description = "Prefix length of the range reserved for Private Service Access (Cloud SQL + Memorystore)."
  type        = number
  default     = 20
}

variable "vpc_egress_mode" {
  description = "How Cloud Run reaches the VPC: \"direct\" (Direct VPC egress, recommended) or \"connector\" (Serverless VPC Access connector)."
  type        = string
  default     = "direct"

  validation {
    condition     = contains(["direct", "connector"], var.vpc_egress_mode)
    error_message = "vpc_egress_mode must be \"direct\" or \"connector\"."
  }
}

variable "vpc_connector_cidr" {
  description = "/28 CIDR for the Serverless VPC Access connector (only used when vpc_egress_mode = \"connector\")."
  type        = string
  default     = "10.8.0.0/28"
}

variable "vpc_connector_machine_type" {
  description = "Machine type for the Serverless VPC Access connector."
  type        = string
  default     = "e2-standard-4"
}

variable "vpc_connector_min_instances" {
  type    = number
  default = 2
}

variable "vpc_connector_max_instances" {
  type    = number
  default = 6
}

variable "enable_static_egress_ip" {
  description = "Route ALL Cloud Run egress through Cloud NAT with a reserved static IP (needed if the external RabbitMQ broker / payment providers require IP allow-listing)."
  type        = bool
  default     = false
}

############################################
# Cloud SQL (PostgreSQL 17 + PostGIS)
############################################

variable "sql_instance_name" {
  type    = string
  default = "ogalandlord-pg17"
}

variable "sql_tier" {
  description = "Cloud SQL machine tier. db-custom-4-16384 = 4 vCPU / 16 GB (ENTERPRISE edition)."
  type        = string
  default     = "db-custom-4-16384"
}

variable "sql_availability_type" {
  description = "ZONAL or REGIONAL (HA with automatic failover)."
  type        = string
  default     = "REGIONAL"
}

variable "sql_disk_size_gb" {
  type    = number
  default = 100
}

variable "sql_max_connections" {
  description = "Postgres max_connections. Keep > (api_max_instances + workers_instances + 1 db-init job) x db_max_pool_size + headroom."
  type        = number
  default     = 400
}

variable "sql_database_name" {
  type    = string
  default = "ogalandlord"
}

variable "sql_ssl_mode" {
  description = "Cloud SQL ssl_mode: ALLOW_UNENCRYPTED_AND_ENCRYPTED, ENCRYPTED_ONLY or TRUSTED_CLIENT_CERTIFICATE_REQUIRED."
  type        = string
  default     = "ENCRYPTED_ONLY"
}

variable "sql_backup_retained_count" {
  type    = number
  default = 14
}

variable "sql_pitr_log_retention_days" {
  type    = number
  default = 7
}

variable "sql_deletion_protection" {
  type    = bool
  default = true
}

############################################
# Memorystore for Redis
############################################

variable "redis_tier" {
  description = "BASIC (single node) or STANDARD_HA (replicated, automatic failover)."
  type        = string
  default     = "BASIC"

  validation {
    condition     = contains(["BASIC", "STANDARD_HA"], var.redis_tier)
    error_message = "redis_tier must be BASIC or STANDARD_HA."
  }
}

variable "redis_memory_size_gb" {
  type    = number
  default = 1
}

variable "redis_version" {
  type    = string
  default = "REDIS_7_2"
}

variable "redis_transit_encryption_mode" {
  description = "DISABLED or SERVER_AUTHENTICATION (TLS; the client must trust the instance CA)."
  type        = string
  default     = "DISABLED"
}

############################################
# Artifact Registry / images
############################################

variable "artifact_repository_id" {
  type    = string
  default = "ogalandlord"
}

variable "bootstrap_image" {
  description = "Placeholder image used on the very first apply, before CI has pushed real images. CI owns the image afterwards (lifecycle.ignore_changes)."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "api_image" {
  description = "Optional explicit API image for the first apply (defaults to bootstrap_image)."
  type        = string
  default     = ""
}

variable "workers_image" {
  type    = string
  default = ""
}

variable "web_image" {
  type    = string
  default = ""
}

variable "admin_image" {
  type    = string
  default = ""
}

############################################
# Cloud Run sizing (5,000 concurrent users)
############################################

variable "api_min_instances" {
  type    = number
  default = 3
}

variable "api_max_instances" {
  type    = number
  default = 6
}

variable "api_cpu" {
  type    = string
  default = "2"
}

variable "api_memory" {
  type    = string
  default = "2Gi"
}

variable "api_concurrency" {
  type    = number
  default = 250
}

variable "api_request_timeout" {
  description = "Max request duration. 3600s keeps SignalR WebSockets / SSE streams alive."
  type        = string
  default     = "3600s"
}

variable "workers_cpu" {
  type    = string
  default = "1"
}

variable "workers_memory" {
  type    = string
  default = "1Gi"
}

variable "frontend_min_instances" {
  type    = number
  default = 1
}

variable "frontend_max_instances" {
  type    = number
  default = 4
}

variable "db_max_pool_size" {
  description = "Database__MaxPoolSize per process (Npgsql pool)."
  type        = number
  default     = 50
}

variable "run_deletion_protection" {
  description = "Cloud Run deletion protection for services/jobs."
  type        = bool
  default     = true
}

variable "restrict_ingress_to_load_balancer" {
  description = "If true (and the load balancer is enabled), public services only accept traffic from the external HTTPS LB (blocks *.run.app)."
  type        = bool
  default     = false
}

############################################
# Application config
############################################

variable "aspnetcore_environment" {
  type    = string
  default = "Production"
}

variable "gcs_bucket_name" {
  type    = string
  default = "ogalandlord-bucket"
}

variable "manage_gcs_bucket" {
  description = "Create the GCS bucket with Terraform. Leave false if ogalandlord-bucket already exists."
  type        = bool
  default     = false
}

variable "rabbitmq_host" {
  description = "Hostname of the external RabbitMQ broker (e.g. CloudAMQP). Credentials live in Secret Manager (ogl-rabbitmq-username / ogl-rabbitmq-password)."
  type        = string
  default     = "CHANGE-ME.rmq.cloudamqp.com"
}

variable "rabbitmq_port" {
  type    = number
  default = 5671
}

variable "rabbitmq_virtual_host" {
  type    = string
  default = "/"
}

variable "rabbitmq_use_ssl" {
  type    = bool
  default = true
}

variable "known_networks" {
  description = "CIDRs trusted for X-Forwarded-For (Networking__KnownNetworks__N). Cloud Run's front end + Google LB ranges."
  type        = list(string)
  default     = ["169.254.0.0/16", "35.191.0.0/16", "130.211.0.0/22"]
}

variable "otel_exporter_otlp_endpoint" {
  description = "Optional OTLP endpoint; empty disables the env var."
  type        = string
  default     = ""
}

variable "api_extra_env" {
  description = "Additional non-secret env vars for the API (ASP.NET double-underscore keys)."
  type        = map(string)
  default     = {}
}

variable "workers_extra_env" {
  description = "Additional non-secret env vars for the Workers host."
  type        = map(string)
  default     = {}
}

############################################
# Secrets (containers only — values are added out-of-band)
############################################

variable "secret_ids" {
  description = "Secret Manager secret ids the app reads at runtime."
  type        = list(string)
  default = [
    "ogl-postgres-connection",
    "ogl-redis-connection",
    "ogl-rabbitmq-username",
    "ogl-rabbitmq-password",
    "ogl-jwt-secret-key",
    "ogl-share-signing-key",
    "ogl-smtp-username",
    "ogl-smtp-password",
    "ogl-openai-api-key",
    "ogl-paystack-secret-key",
    "ogl-paystack-live-secret-key",
    "ogl-flutterwave-secret-key",
    "ogl-flutterwave-live-secret-key",
    "ogl-flutterwave-webhook-hash",
    "ogl-flutterwave-live-webhook-hash",
    "ogl-termii-api-key",
    "ogl-expo-access-token",
  ]
}

variable "existing_secret_ids" {
  description = "Subset of secret_ids that ALREADY exist in the project and must be imported into state instead of created (see imports.tf)."
  type        = list(string)
  default     = []
}

############################################
# Domains / edge
############################################

variable "api_domain" {
  type    = string
  default = "api.ogalandlord.ng"
}

variable "app_domain" {
  type    = string
  default = "app.ogalandlord.ng"
}

variable "admin_domain" {
  type    = string
  default = "admin.ogalandlord.ng"
}

variable "enable_load_balancer" {
  description = "Global external HTTPS LB with serverless NEGs + Google-managed certs (recommended; Cloud Run domain mappings are not available in every region)."
  type        = bool
  default     = true
}

variable "enable_cloud_armor" {
  description = "Attach a Cloud Armor policy (rate limiting + preconfigured WAF rules) to the LB backends."
  type        = bool
  default     = true
}

variable "cloud_armor_rate_limit_per_minute" {
  description = "Per-client-IP request budget per minute before Cloud Armor throttles (applies to API backend)."
  type        = number
  default     = 1200
}

variable "enable_domain_mappings" {
  description = "Use Cloud Run domain mappings instead of / in addition to the LB (only in regions that support them; preview feature)."
  type        = bool
  default     = false
}

############################################
# CI/CD (GitHub Actions Workload Identity Federation)
############################################

variable "github_repository" {
  description = "GitHub repository allowed to deploy, as \"owner/name\"."
  type        = string
  default     = "CHANGE-ME/OgaLandLord"
}

variable "wif_pool_id" {
  type    = string
  default = "github-actions"
}

variable "wif_provider_id" {
  type    = string
  default = "github-oidc"
}
