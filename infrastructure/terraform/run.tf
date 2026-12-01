############################################
# Cloud Run: API (x3-6), Workers (x1), Web, Admin, DB-init job
# Images are owned by CI (`gcloud run deploy --image`), so Terraform ignores image drift.
############################################

locals {
  # Ingress for public services: everything, or only the external HTTPS LB (blocks *.run.app).
  public_ingress = (var.enable_load_balancer && var.restrict_ingress_to_load_balancer
    ? "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  : "INGRESS_TRAFFIC_ALL")

  # With Cloud NAT every egress uses the static IP; otherwise only private ranges go through the VPC.
  vpc_egress = var.enable_static_egress_ip ? "ALL_TRAFFIC" : "PRIVATE_RANGES_ONLY"

  cors_origins = ["https://${var.app_domain}", "https://${var.admin_domain}"]

  common_backend_env = merge(
    {
      ASPNETCORE_ENVIRONMENT                         = var.aspnetcore_environment
      DOTNET_ENVIRONMENT                             = var.aspnetcore_environment
      GoogleSecretManager__Enabled                   = "true"
      GoogleSecretManager__ProjectId                 = var.project_id
      GoogleSecretManager__AutoSyncLocalSecretsOnStartup = "false"
      GoogleCloudStorage__BucketName                 = var.gcs_bucket_name
      GoogleCloudStorage__ProjectId                  = var.project_id
      RabbitMq__Host                                 = var.rabbitmq_host
      RabbitMq__Port                                 = tostring(var.rabbitmq_port)
      RabbitMq__VirtualHost                          = var.rabbitmq_virtual_host
      RabbitMq__UseSsl                               = tostring(var.rabbitmq_use_ssl)
      Database__MaxPoolSize                          = tostring(var.db_max_pool_size)
      Database__AutoInitialiseOnStartup              = "false"
      Hangfire__RunServerInApi                       = "false"
      Frontend__WebBaseUrl                           = "https://${var.app_domain}"
      Frontend__AdminBaseUrl                         = "https://${var.admin_domain}"
    },
    var.otel_exporter_otlp_endpoint == "" ? {} : { OTEL_EXPORTER_OTLP_ENDPOINT = var.otel_exporter_otlp_endpoint }
  )

  api_env = merge(
    local.common_backend_env,
    {
      Networking__ForwardLimit              = "2"
      Networking__EnforceHttpsRedirection   = "false" # TLS terminates at Google's front end
      Hangfire__RegisterRecurringJobs       = "true"
      SignalR__UseRedisBackplane            = "true"
      Auth__RefreshCookieSameSite           = "Strict"
      OTEL_SERVICE_NAME                     = "ogalandlord-api"
    },
    { for i, cidr in var.known_networks : "Networking__KnownNetworks__${i}" => cidr },
    { for i, origin in local.cors_origins : "Cors__AllowedOrigins__${i}" => origin },
    var.api_extra_env
  )

  workers_env = merge(
    local.common_backend_env,
    {
      RabbitMq__ConsumersEnabled = "true"
      OTEL_SERVICE_NAME          = "ogalandlord-workers"
    },
    var.workers_extra_env
  )

  db_init_env = merge(local.common_backend_env, {
    Database__AutoInitialiseOnStartup = "true"
    Database__MaxPoolSize             = "5"
  })
}

resource "google_cloud_run_v2_service" "api" {
  name                = "${var.name_prefix}-api"
  location            = var.region
  ingress             = local.public_ingress
  deletion_protection = var.run_deletion_protection
  labels              = local.labels

  template {
    service_account                  = google_service_account.api.email
    timeout                          = var.api_request_timeout
    session_affinity                 = true # keeps SignalR negotiate + WebSocket on one instance
    max_instance_request_concurrency = var.api_concurrency
    execution_environment            = "EXECUTION_ENVIRONMENT_GEN2"

    scaling {
      min_instance_count = var.api_min_instances
      max_instance_count = var.api_max_instances
    }

    dynamic "vpc_access" {
      for_each = var.vpc_egress_mode == "direct" ? [1] : []
      content {
        egress = local.vpc_egress
        network_interfaces {
          network    = google_compute_network.vpc.id
          subnetwork = google_compute_subnetwork.run.id
        }
      }
    }

    dynamic "vpc_access" {
      for_each = var.vpc_egress_mode == "connector" ? [1] : []
      content {
        connector = google_vpc_access_connector.run[0].id
        egress    = local.vpc_egress
      }
    }

    containers {
      image = local.api_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = var.api_cpu
          memory = var.api_memory
        }
        cpu_idle          = false # CPU always allocated: SignalR, relay subscriber, outbox
        startup_cpu_boost = true
      }

      dynamic "env" {
        for_each = local.api_env
        content {
          name  = env.key
          value = env.value
        }
      }

      startup_probe {
        http_get {
          path = "/api/v1/health/live"
        }
        initial_delay_seconds = 5
        period_seconds        = 5
        timeout_seconds       = 3
        failure_threshold     = 24
      }

      liveness_probe {
        http_get {
          path = "/api/v1/health/live"
        }
        period_seconds    = 30
        timeout_seconds   = 5
        failure_threshold = 3
      }
    }
  }

  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      client,
      client_version,
    ]
  }

  depends_on = [google_project_service.apis, google_secret_manager_secret_iam_member.backend]
}

resource "google_cloud_run_v2_service" "workers" {
  name                = "${var.name_prefix}-workers"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  deletion_protection = var.run_deletion_protection
  labels              = local.labels

  template {
    service_account       = google_service_account.workers.email
    execution_environment = "EXECUTION_ENVIRONMENT_GEN2"

    # Hangfire uses distributed locks, but one always-on instance is enough; raise max for HA.
    scaling {
      min_instance_count = 1
      max_instance_count = 1
    }

    dynamic "vpc_access" {
      for_each = var.vpc_egress_mode == "direct" ? [1] : []
      content {
        egress = local.vpc_egress
        network_interfaces {
          network    = google_compute_network.vpc.id
          subnetwork = google_compute_subnetwork.run.id
        }
      }
    }

    dynamic "vpc_access" {
      for_each = var.vpc_egress_mode == "connector" ? [1] : []
      content {
        connector = google_vpc_access_connector.run[0].id
        egress    = local.vpc_egress
      }
    }

    containers {
      image = local.workers_image

      # The Workers host answers GET / on $PORT (health listener) so Cloud Run can probe it.
      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = var.workers_cpu
          memory = var.workers_memory
        }
        cpu_idle = false # background jobs + consumers must keep running without requests
      }

      dynamic "env" {
        for_each = local.workers_env
        content {
          name  = env.key
          value = env.value
        }
      }

      startup_probe {
        tcp_socket {
          port = 8080
        }
        period_seconds    = 5
        failure_threshold = 24
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }

  depends_on = [google_project_service.apis, google_secret_manager_secret_iam_member.backend]
}

resource "google_cloud_run_v2_service" "web" {
  name                = "${var.name_prefix}-web"
  location            = var.region
  ingress             = local.public_ingress
  deletion_protection = var.run_deletion_protection
  labels              = local.labels

  template {
    service_account                  = google_service_account.frontend.email
    max_instance_request_concurrency = 500

    scaling {
      min_instance_count = var.frontend_min_instances
      max_instance_count = var.frontend_max_instances
    }

    containers {
      image = local.web_image
      ports {
        container_port = 8080
      }
      resources {
        limits = {
          cpu    = "1"
          memory = "256Mi"
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }

  depends_on = [google_project_service.apis]
}

resource "google_cloud_run_v2_service" "admin" {
  name                = "${var.name_prefix}-admin"
  location            = var.region
  ingress             = local.public_ingress
  deletion_protection = var.run_deletion_protection
  labels              = local.labels

  template {
    service_account                  = google_service_account.frontend.email
    max_instance_request_concurrency = 250

    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    containers {
      image = local.admin_image
      ports {
        container_port = 8080
      }
      resources {
        limits = {
          cpu    = "1"
          memory = "256Mi"
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }

  depends_on = [google_project_service.apis]
}

# One-off release job: schema migrations + seed, run by the pipeline BEFORE rolling out the API.
# The API container exits after initialisation when started with --init-only.
resource "google_cloud_run_v2_job" "db_init" {
  name                = "${var.name_prefix}-db-init"
  location            = var.region
  deletion_protection = var.run_deletion_protection
  labels              = local.labels

  template {
    task_count = 1

    template {
      service_account = google_service_account.api.email
      timeout         = "900s"
      max_retries     = 1

      dynamic "vpc_access" {
        for_each = var.vpc_egress_mode == "direct" ? [1] : []
        content {
          egress = "PRIVATE_RANGES_ONLY"
          network_interfaces {
            network    = google_compute_network.vpc.id
            subnetwork = google_compute_subnetwork.run.id
          }
        }
      }

      dynamic "vpc_access" {
        for_each = var.vpc_egress_mode == "connector" ? [1] : []
        content {
          connector = google_vpc_access_connector.run[0].id
          egress    = "PRIVATE_RANGES_ONLY"
        }
      }

      containers {
        image = local.api_image
        args  = ["--init-only"]

        resources {
          limits = {
            cpu    = "1"
            memory = "1Gi"
          }
        }

        dynamic "env" {
          for_each = local.db_init_env
          content {
            name  = env.key
            value = env.value
          }
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].template[0].containers[0].image, client, client_version]
  }

  depends_on = [google_project_service.apis, google_secret_manager_secret_iam_member.backend]
}

# Public invokers (authentication is enforced by the application, not by Cloud Run IAM).
resource "google_cloud_run_v2_service_iam_member" "public_invoker" {
  for_each = {
    api   = google_cloud_run_v2_service.api.name
    web   = google_cloud_run_v2_service.web.name
    admin = google_cloud_run_v2_service.admin.name
  }

  location = var.region
  name     = each.value
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Optional Cloud Run domain mappings (only in regions that support them).
resource "google_cloud_run_domain_mapping" "mapped" {
  for_each = var.enable_domain_mappings ? {
    (var.api_domain)   = google_cloud_run_v2_service.api.name
    (var.app_domain)   = google_cloud_run_v2_service.web.name
    (var.admin_domain) = google_cloud_run_v2_service.admin.name
  } : {}

  location = var.region
  name     = each.key

  metadata {
    namespace = var.project_id
  }

  spec {
    route_name = each.value
  }
}
