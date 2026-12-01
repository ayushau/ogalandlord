############################################
# Global external HTTPS Load Balancer + Serverless NEGs + Google-managed SSL + Cloud Armor
############################################

resource "google_compute_global_address" "lb" {
  count = var.enable_load_balancer ? 1 : 0

  name       = "${var.name_prefix}-lb-ip"
  depends_on = [google_project_service.apis]
}

resource "google_compute_managed_ssl_certificate" "domains" {
  count = var.enable_load_balancer ? 1 : 0

  name = "${var.name_prefix}-managed-cert"
  managed {
    domains = [var.api_domain, var.app_domain, var.admin_domain]
  }
}

resource "google_compute_security_policy" "armor" {
  count = var.enable_load_balancer && var.enable_cloud_armor ? 1 : 0

  name        = "${var.name_prefix}-armor"
  description = "Edge WAF + per-IP rate-limit shield in front of OgaLandLord API"

  rule {
    action   = "allow"
    priority = 2147483647
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    description = "Default allow"
  }

  rule {
    action   = "throttle"
    priority = 1000
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = var.cloud_armor_rate_limit_per_minute
        interval_sec = 60
      }
    }
    description = "Per-IP burst protection"
  }

  rule {
    action   = "deny(403)"
    priority = 1100
    match {
      expr {
        expression = "evaluatePreconfiguredWaf('sqli-v33-stable') || evaluatePreconfiguredWaf('xss-v33-stable')"
      }
    }
    description = "Block common SQLi and XSS payloads at the edge"
  }
}

resource "google_compute_region_network_endpoint_group" "run" {
  for_each = var.enable_load_balancer ? {
    api   = google_cloud_run_v2_service.api.name
    web   = google_cloud_run_v2_service.web.name
    admin = google_cloud_run_v2_service.admin.name
  } : {}

  name                  = "${var.name_prefix}-${each.key}-neg"
  network_endpoint_type = "SERVERLESS"
  region                = var.region

  cloud_run {
    service = each.value
  }
}

resource "google_compute_backend_service" "run" {
  for_each = var.enable_load_balancer ? {
    api   = "api"
    web   = "web"
    admin = "admin"
  } : {}

  name                  = "${var.name_prefix}-${each.key}-backend"
  protocol              = "HTTP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  security_policy       = (var.enable_cloud_armor && each.key == "api") ? google_compute_security_policy.armor[0].id : null

  backend {
    group = google_compute_region_network_endpoint_group.run[each.key].id
  }
}

resource "google_compute_url_map" "https" {
  count = var.enable_load_balancer ? 1 : 0

  name            = "${var.name_prefix}-https-map"
  default_service = google_compute_backend_service.run["web"].id

  host_rule {
    hosts        = [var.api_domain]
    path_matcher = "api"
  }

  host_rule {
    hosts        = [var.app_domain]
    path_matcher = "web"
  }

  host_rule {
    hosts        = [var.admin_domain]
    path_matcher = "admin"
  }

  path_matcher {
    name            = "api"
    default_service = google_compute_backend_service.run["api"].id
  }

  path_matcher {
    name            = "web"
    default_service = google_compute_backend_service.run["web"].id
  }

  path_matcher {
    name            = "admin"
    default_service = google_compute_backend_service.run["admin"].id
  }
}

resource "google_compute_target_https_proxy" "https" {
  count = var.enable_load_balancer ? 1 : 0

  name             = "${var.name_prefix}-https-proxy"
  url_map          = google_compute_url_map.https[0].id
  ssl_certificates = [google_compute_managed_ssl_certificate.domains[0].id]
}

resource "google_compute_global_forwarding_rule" "https" {
  count = var.enable_load_balancer ? 1 : 0

  name                  = "${var.name_prefix}-https-fwd"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  port_range            = "443"
  target                = google_compute_target_https_proxy.https[0].id
  ip_address            = google_compute_global_address.lb[0].id
}

# HTTP -> HTTPS redirect
resource "google_compute_url_map" "http_redirect" {
  count = var.enable_load_balancer ? 1 : 0

  name = "${var.name_prefix}-http-redirect"
  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "http_redirect" {
  count = var.enable_load_balancer ? 1 : 0

  name    = "${var.name_prefix}-http-proxy"
  url_map = google_compute_url_map.http_redirect[0].id
}

resource "google_compute_global_forwarding_rule" "http_redirect" {
  count = var.enable_load_balancer ? 1 : 0

  name                  = "${var.name_prefix}-http-fwd"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  port_range            = "80"
  target                = google_compute_target_http_proxy.http_redirect[0].id
  ip_address            = google_compute_global_address.lb[0].id
}
