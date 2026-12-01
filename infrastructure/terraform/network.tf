############################################
# VPC used for private Cloud SQL / Memorystore access and Cloud Run egress
############################################

resource "google_compute_network" "vpc" {
  name                    = "${var.name_prefix}-vpc"
  auto_create_subnetworks = false
  routing_mode            = "REGIONAL"

  depends_on = [google_project_service.apis]
}

resource "google_compute_subnetwork" "run" {
  name                     = "${var.name_prefix}-${var.region}"
  ip_cidr_range            = var.vpc_subnet_cidr
  region                   = var.region
  network                  = google_compute_network.vpc.id
  private_ip_google_access = true
}

# Private Service Access: Cloud SQL private IP + Memorystore share this peering range.
resource "google_compute_global_address" "private_service_range" {
  name          = "${var.name_prefix}-psa-range"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = var.private_service_range_prefix_length
  network       = google_compute_network.vpc.id
}

resource "google_service_networking_connection" "private_service_access" {
  network                 = google_compute_network.vpc.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_service_range.name]
}

# Optional Serverless VPC Access connector (vpc_egress_mode = "connector").
resource "google_vpc_access_connector" "run" {
  count = var.vpc_egress_mode == "connector" ? 1 : 0

  name          = "ogl-run-connector"
  region        = var.region
  network       = google_compute_network.vpc.name
  ip_cidr_range = var.vpc_connector_cidr
  machine_type  = var.vpc_connector_machine_type
  min_instances = var.vpc_connector_min_instances
  max_instances = var.vpc_connector_max_instances

  depends_on = [google_project_service.apis]
}

# Optional static egress IP (Cloud NAT) for allow-listed third parties (RabbitMQ broker, payment APIs).
resource "google_compute_router" "nat" {
  count = var.enable_static_egress_ip ? 1 : 0

  name    = "${var.name_prefix}-router"
  region  = var.region
  network = google_compute_network.vpc.id
}

resource "google_compute_address" "nat" {
  count = var.enable_static_egress_ip ? 1 : 0

  name   = "${var.name_prefix}-egress-ip"
  region = var.region
}

resource "google_compute_router_nat" "nat" {
  count = var.enable_static_egress_ip ? 1 : 0

  name                               = "${var.name_prefix}-nat"
  router                             = google_compute_router.nat[0].name
  region                             = var.region
  nat_ip_allocate_option             = "MANUAL_ONLY"
  nat_ips                            = [google_compute_address.nat[0].self_link]
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"
  min_ports_per_vm                   = 1024

  log_config {
    enable = true
    filter = "ERRORS_ONLY"
  }
}
