/**
 * OgaLandLord — 5,000 concurrent user load test (k6).
 *
 * Usage (staging, never production):
 *   k6 run -e BASE_URL=https://staging-api.ogalandlord.ng/api/v1 \
 *          -e LANDLORD_TOKENS=tok1,tok2 -e TENANT_TOKENS=tok3,tok4 \
 *          infrastructure/loadtest/k6-5000-concurrent-users.js
 *
 * Token pools: issue access tokens for a pool of dedicated load-test accounts beforehand
 * (logging 5,000 users in from one generator IP would - correctly - trip the auth-strict limiter).
 * Each token is shared by several virtual users, so raise RateLimiting:AuthenticatedPerMinute on the
 * staging environment, or provide >= 1 token per ~10 VUs to stay inside the per-user quota.
 *
 * Profile: 60% anonymous visitors (landing, plans, lookups), 25% landlords, 15% tenants.
 * Each VU "thinks" 4-10 s between page loads, so 5,000 concurrent users ≈ 700-1,200 req/s.
 */
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Counter, Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:5088/api/v1';
const LANDLORD_TOKENS = (__ENV.LANDLORD_TOKENS || '').split(',').filter(Boolean);
const TENANT_TOKENS = (__ENV.TENANT_TOKENS || '').split(',').filter(Boolean);
const PEAK = Number(__ENV.PEAK_USERS || 5000);

const throttled = new Counter('throttled_429');
const serverErrors = new Rate('server_errors_5xx');

export const options = {
  scenarios: {
    anonymous: {
      executor: 'ramping-vus',
      exec: 'anonymousVisitor',
      startVUs: 0,
      stages: [
        { duration: '3m', target: Math.round(PEAK * 0.6) },
        { duration: '10m', target: Math.round(PEAK * 0.6) },
        { duration: '2m', target: 0 },
      ],
    },
    landlords: {
      executor: 'ramping-vus',
      exec: 'landlordUser',
      startVUs: 0,
      stages: [
        { duration: '3m', target: Math.round(PEAK * 0.25) },
        { duration: '10m', target: Math.round(PEAK * 0.25) },
        { duration: '2m', target: 0 },
      ],
    },
    tenants: {
      executor: 'ramping-vus',
      exec: 'tenantUser',
      startVUs: 0,
      stages: [
        { duration: '3m', target: Math.round(PEAK * 0.15) },
        { duration: '10m', target: Math.round(PEAK * 0.15) },
        { duration: '2m', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    server_errors_5xx: ['rate<0.005'],
    'http_req_duration{kind:public}': ['p(95)<300'],
    'http_req_duration{kind:portal}': ['p(95)<800', 'p(99)<1500'],
  },
};

function think() {
  sleep(4 + Math.random() * 6);
}

function record(res) {
  if (res.status === 429) throttled.add(1);
  serverErrors.add(res.status >= 500);
}

function authed(token) {
  return { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, tags: { kind: 'portal' } };
}

function pick(pool) {
  return pool[(__VU - 1) % pool.length];
}

export function anonymousVisitor() {
  const pub = { tags: { kind: 'public' } };
  group('landing', () => {
    const r = http.batch([
      ['GET', `${BASE}/subscriptions/plans`, null, pub],
      ['GET', `${BASE}/ai-credits/config`, null, pub],
      ['GET', `${BASE}/lookups/states`, null, pub],
    ]);
    r.forEach(record);
    check(r[0], { 'plans 200': (x) => x.status === 200 });
  });
  think();
  group('browse-lookups', () => {
    const r = http.get(`${BASE}/lookups/bootstrap`, pub);
    record(r);
    check(r, { 'bootstrap 200': (x) => x.status === 200 });
  });
  think();
}

export function landlordUser() {
  if (LANDLORD_TOKENS.length === 0) return anonymousVisitor();
  const p = authed(pick(LANDLORD_TOKENS));
  group('landlord-dashboard', () => {
    const r = http.batch([
      ['GET', `${BASE}/auth/me`, null, p],
      ['GET', `${BASE}/landlord/dashboard`, null, p],
      ['GET', `${BASE}/notifications`, null, p],
    ]);
    r.forEach(record);
    check(r[1], { 'dashboard 200': (x) => x.status === 200 });
  });
  think();
  group('landlord-messages', () => {
    const r = http.get(`${BASE}/conversations`, p);
    record(r);
  });
  think();
}

export function tenantUser() {
  if (TENANT_TOKENS.length === 0) return anonymousVisitor();
  const p = authed(pick(TENANT_TOKENS));
  group('tenant-portal', () => {
    const r = http.batch([
      ['GET', `${BASE}/auth/me`, null, p],
      ['GET', `${BASE}/tenant-portal/summary`, null, p],
      ['GET', `${BASE}/tenant-portal/upcoming-bills`, null, p],
    ]);
    r.forEach(record);
    check(r[1], { 'summary 200': (x) => x.status === 200 });
  });
  think();
  group('tenant-notifications', () => {
    const r = http.get(`${BASE}/notifications`, p);
    record(r);
  });
  think();
}
