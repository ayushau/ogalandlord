# OgaLandLord — Google Cloud Infrastructure (Terraform)

Provisions the production topology sized for **5,000 concurrent users**:

- **Cloud Run** (Gen2, Direct VPC egress):
  - `ogalandlord-api`: 3–6 instances, 2 vCPU / 2 GiB, concurrency 250, CPU always allocated, session affinity enabled (SignalR/SSE).
  - `ogalandlord-workers`: 1 always-on internal instance (Hangfire server + RabbitMQ event consumers + Redis realtime relay).
  - `ogalandlord-web` and `ogalandlord-admin`: nginx-unprivileged SPA containers.
  - `ogalandlord-db-init`: Cloud Run Job running the API image with `--init-only` (EF Core migrations + seed + recurring job registration) before every API rollout.
- **Cloud SQL PostgreSQL 17** (`db-custom-4-16384`, SSD, HA, PITR, `max_connections = 400`, private IP only).
- **Memorystore for Redis 7** (1 GiB, AUTH enabled) — distributed cache, SignalR backplane, and worker realtime/revocation relay.
- **Global External HTTPS Load Balancer** with Google-managed SSL certificates and **Cloud Armor** (per-IP rate limit + SQLi/XSS WAF).
- **Artifact Registry**, **Secret Manager** containers (no values in state), least-privilege service accounts, and **GitHub Actions Workload Identity Federation** (no JSON keys).

## Bootstrap (one-time)

1. **Create the Terraform state bucket** (versioned, uniform access):
   ```bash
   gcloud storage buckets create gs://oga-landlord-515908-tfstate \
     --project=oga-landlord-515908 --location=africa-south1 --uniform-bucket-level-access
   gcloud storage buckets update gs://oga-landlord-515908-tfstate --versioning
   ```

2. **Copy and edit variables**:
   ```bash
   cp terraform.tfvars.example terraform.tfvars
   ```
   If any `ogl-*` secrets already exist in Secret Manager, list their IDs in `existing_secret_ids` so Terraform adopts them cleanly.

3. **Initialize and apply**:
   ```bash
   terraform init -backend-config="bucket=oga-landlord-515908-tfstate"
   terraform plan -out=tfplan
   terraform apply tfplan
   ```

4. **Create the Cloud SQL application user** (outside Terraform so the password never enters state):
   ```bash
   gcloud sql users create ogalandlord_app \
     --instance=ogalandlord-pg17 --password="<STRONG_PASSWORD>"
   ```

5. **Populate Secret Manager versions** (use `cloud_sql_private_ip` and `redis_host` from `terraform output`):
   ```bash
   printf '%s' "Host=<SQL_IP>;Port=5432;Database=ogalandlord;Username=ogalandlord_app;Password=<PW>;SSL Mode=Require" \
     | gcloud secrets versions add ogl-postgres-connection --data-file=-

   REDIS_AUTH=$(gcloud redis instances get-auth-string ogalandlord-redis --region=africa-south1 --format='value(authString)')
   printf '%s' "<REDIS_HOST>:6379,password=${REDIS_AUTH}" \
     | gcloud secrets versions add ogl-redis-connection --data-file=-
   ```
   Repeat `gcloud secrets versions add` for the remaining `ogl-*` secrets (JWT key, share signing key, SMTP, OpenAI, Paystack, Flutterwave, RabbitMQ, Termii, Expo).

6. **Configure GitHub Actions** repository secrets/variables from `terraform output`:
   - Secret `GCP_WIF_PROVIDER` = `github_wif_provider`
   - Secret `GCP_DEPLOYER_SA` = `github_deployer_sa`
   - Variable `GCP_PROJECT_ID` = `oga-landlord-515908`
   - Variable `GCP_REGION` = `africa-south1`
   - Variable `VITE_API_BASE_URL` = `https://api.ogalandlord.ng/api/v1`
   - Variable `VITE_HUB_URL` = `https://api.ogalandlord.ng/hubs/communications`

7. **Point DNS**: create `A` records for `api.ogalandlord.ng`, `app.ogalandlord.ng`, and `admin.ogalandlord.ng` pointing to `load_balancer_ip`. Google-managed certificates provision automatically once DNS resolves.

8. **Trigger the first rollout** via Actions → **Deploy to Google Cloud (Cloud Run)** (`workflow_dispatch`) or push a `v*` tag.
