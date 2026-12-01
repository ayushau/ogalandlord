import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  RefreshCw,
  Server,
  Shield,
  Zap,
} from 'lucide-react';

interface TelemetryCheck {
  name: string;
  status: 'Healthy' | 'Degraded' | 'Unhealthy' | string;
  description: string;
  durationMs: number;
}

interface SystemTelemetry {
  product: string;
  version: string;
  environment: string;
  instanceName: string;
  dotnetVersion: string;
  overallStatus: string;
  uptimeSeconds: number;
  timestampUtc: string;
  checks: TelemetryCheck[];
  runtime: {
    workingSetMb: number;
    managedHeapMb: number;
    gcGen0: number;
    gcGen1: number;
    gcGen2: number;
    processorCount: number;
    activeWorkerThreads: number;
    minWorkerThreads: number;
    maxWorkerThreads: number;
    activeIoThreads: number;
  };
  traffic: {
    totalRequests: number;
    status2xx: number;
    status4xx: number;
    status429: number;
    status5xx: number;
    avgLatencyMs: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
    maxLatencyMs: number;
    recentLatenciesMs: number[];
  };
  outbox: {
    pending: number;
    deadLetterOrStuck: number;
  };
  rateLimiting: {
    enabled: boolean;
    authenticatedPerMinute: number;
    authenticatedBurst: number;
    anonymousPerMinute: number;
    anonymousBurst: number;
    maxConcurrentRequests: number;
    concurrencyQueueLimit: number;
    authStrictPerMinute: number;
    paymentInitiationPerMinute: number;
    aiPerMinute: number;
    uploadsPerMinute: number;
    expensivePublicPerMinute: number;
  };
  endpoints: {
    readiness: string;
    liveness: string;
    prometheus: string;
    otlpConfigured: boolean;
  };
}

function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function statusPillClasses(status: string): string {
  const s = status.toLowerCase();
  if (s === 'healthy') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (s === 'degraded') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-red-50 text-red-800 border-red-200';
}

export const SystemHealthAndMetricsView: React.FC<{
  adminFetch: <T = any>(path: string, init?: RequestInit) => Promise<T>;
}> = ({ adminFetch }) => {
  const [data, setData] = useState<SystemTelemetry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await adminFetch<SystemTelemetry>('/admin/system/telemetry');
      setData(res);
    } catch (e: any) {
      setError(e?.message || 'Unable to load live telemetry.');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [autoRefresh, load]);

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-[#DCE5E0] p-8 text-center text-sm text-[#65716B]">
        Loading live system health &amp; metrics…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-800 flex items-center justify-between gap-4">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void load()}
          className="px-3.5 py-2 rounded-xl bg-red-700 text-white text-xs font-bold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const spark = data.traffic.recentLatenciesMs || [];
  const maxSpark = Math.max(20, ...spark);

  return (
    <div className="space-y-5">
      {/* Executive Header Banner */}
      <div className="rounded-2xl bg-[#123D32] text-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-extrabold text-[#6EE7B7]">
              <Activity className="w-3.5 h-3.5" />
              LIVE SYSTEM OBSERVABILITY
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold text-emerald-100">
              {data.environment} · .NET {data.dotnetVersion}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold text-emerald-100">
              Uptime: {formatUptime(data.uptimeSeconds)}
            </span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight">
            {data.product} v{data.version} — Instance {data.instanceName}
          </h2>
          <p className="text-xs text-emerald-100/85">
            Visual dashboard over <code>/api/v1/health/ready</code>, OpenTelemetry runtime counters, and 4-layer rate limiting.
            Updated {new Date(data.timestampUtc).toLocaleTimeString()}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold ${statusPillClasses(
              data.overallStatus
            )}`}
          >
            {data.overallStatus === 'Healthy' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            {data.overallStatus.toUpperCase()}
          </span>

          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
              autoRefresh
                ? 'bg-[#16845B] border-[#6EE7B7]/40 text-white'
                : 'bg-white/10 border-white/20 text-emerald-100'
            }`}
          >
            {autoRefresh ? 'Auto-Refresh: 5s' : 'Auto-Refresh: Off'}
          </button>

          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#123D32] text-xs font-extrabold cursor-pointer hover:bg-[#E9F6EE]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Dependency Readiness Cards */}
      <div className="grid sm:grid-cols-3 gap-4">
        {data.checks.map((chk) => {
          const Icon = chk.name === 'postgres' ? Database : chk.name === 'redis' ? Zap : Server;
          return (
            <div
              key={chk.name}
              className="bg-white rounded-2xl border border-[#DCE5E0] p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#E9F6EE] text-[#123D32] flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-[#17211D] capitalize">{chk.name}</div>
                    <div className="text-[11px] text-[#65716B]">{chk.durationMs} ms probe</div>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full border text-[10.5px] font-extrabold ${statusPillClasses(
                    chk.status
                  )}`}
                >
                  {chk.status}
                </span>
              </div>
              <p className="text-xs text-[#4A5550]">{chk.description || 'Connected'}</p>
            </div>
          );
        })}
      </div>

      {/* Traffic & Rate-Limit KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        <div className="bg-white rounded-2xl border border-[#DCE5E0] p-4">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#65716B]">Total Requests</div>
          <div className="text-2xl font-extrabold text-[#123D32] mt-1">
            {data.traffic.totalRequests.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#16845B] font-semibold mt-0.5">
            {data.traffic.status2xx.toLocaleString()} OK (2xx/3xx)
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DCE5E0] p-4">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#65716B]">P95 Latency</div>
          <div className="text-2xl font-extrabold text-[#17211D] mt-1">{data.traffic.p95LatencyMs} ms</div>
          <div className="text-[11px] text-[#65716B] mt-0.5">
            Avg {data.traffic.avgLatencyMs} ms · P50 {data.traffic.p50LatencyMs} ms
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DCE5E0] p-4">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#65716B]">Rate Limited (429)</div>
          <div
            className={`text-2xl font-extrabold mt-1 ${
              data.traffic.status429 > 0 ? 'text-amber-700' : 'text-[#16845B]'
            }`}
          >
            {data.traffic.status429.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#65716B] mt-0.5">
            {data.traffic.status4xx.toLocaleString()} other 4xx
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DCE5E0] p-4">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#65716B]">Server Errors (5xx)</div>
          <div
            className={`text-2xl font-extrabold mt-1 ${
              data.traffic.status5xx > 0 ? 'text-red-700' : 'text-[#16845B]'
            }`}
          >
            {data.traffic.status5xx.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#65716B] mt-0.5">Target &lt; 0.5%</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#DCE5E0] p-4">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#65716B]">Outbox Queue</div>
          <div className="text-2xl font-extrabold text-[#17211D] mt-1">
            {data.outbox.pending.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#65716B] mt-0.5">
            {data.outbox.deadLetterOrStuck} stuck / retries exhausted
          </div>
        </div>
      </div>

      {/* Latency Chart + Runtime Memory & Threads */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#DCE5E0] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-extrabold text-[#123D32] flex items-center gap-1.5">
                <Gauge className="w-4 h-4 text-[#16845B]" />
                Recent Request Latency (Last {spark.length} Requests)
              </div>
              <p className="text-[11px] text-[#65716B]">
                Peak {data.traffic.maxLatencyMs} ms · Public target &lt; 300 ms · Portal target &lt; 800 ms
              </p>
            </div>
          </div>

          {spark.length === 0 ? (
            <div className="h-36 rounded-xl bg-[#F6F7F3] flex items-center justify-center text-xs text-[#65716B]">
              No requests recorded yet since startup.
            </div>
          ) : (
            <div className="h-36 rounded-xl bg-[#F6F7F3] border border-[#E6ECE8] p-3 flex items-end gap-1">
              {spark.map((ms, idx) => {
                const pct = Math.max(6, Math.round((ms / maxSpark) * 100));
                const tone = ms > 800 ? 'bg-red-500' : ms > 300 ? 'bg-amber-500' : 'bg-[#16845B]';
                return (
                  <div
                    key={idx}
                    title={`${ms} ms`}
                    className={`flex-1 rounded-t ${tone} transition-all`}
                    style={{ height: `${pct}%` }}
                  />
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#DCE5E0] p-5 space-y-3.5 tabular-nums">
          <div className="text-sm font-extrabold text-[#123D32] flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-[#16845B]" />
            Process Memory, GC &amp; ThreadPool
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#F6F7F3] p-3">
              <div className="text-[#65716B] font-semibold">Working Set</div>
              <div className="text-lg font-extrabold text-[#123D32]">{data.runtime.workingSetMb} MB</div>
            </div>
            <div className="rounded-xl bg-[#F6F7F3] p-3">
              <div className="text-[#65716B] font-semibold">Managed GC Heap</div>
              <div className="text-lg font-extrabold text-[#123D32]">{data.runtime.managedHeapMb} MB</div>
            </div>
            <div className="rounded-xl bg-[#F6F7F3] p-3">
              <div className="text-[#65716B] font-semibold">Worker Threads</div>
              <div className="text-lg font-extrabold text-[#17211D]">
                {data.runtime.activeWorkerThreads}{' '}
                <span className="text-[11px] font-medium text-[#65716B]">
                  / min {data.runtime.minWorkerThreads}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F7F3] p-3">
              <div className="text-[#65716B] font-semibold">GC Collections</div>
              <div className="text-sm font-extrabold text-[#17211D] mt-1">
                G0: {data.runtime.gcGen0} · G1: {data.runtime.gcGen1} · G2: {data.runtime.gcGen2}
              </div>
            </div>
          </div>

          <div className="text-[11px] text-[#65716B] pt-1 border-t border-[#E6ECE8] flex flex-wrap gap-x-4 gap-y-1">
            <span>CPUs: <strong>{data.runtime.processorCount}</strong></span>
            <span>OTLP Export: <strong>{data.endpoints.otlpConfigured ? 'Active' : 'Local /metrics only'}</strong></span>
          </div>
        </div>
      </div>

      {/* Active Rate-Limiting Policies Table */}
      <div className="bg-white rounded-2xl border border-[#DCE5E0] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6ECE8] flex items-center justify-between">
          <div className="text-sm font-extrabold text-[#123D32] flex items-center gap-1.5">
            <Shield className="w-4 h-4 text-[#16845B]" />
            Active Rate-Limiting Policies (Per API Instance)
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              data.rateLimiting.enabled
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {data.rateLimiting.enabled ? 'Enforced' : 'Disabled'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F6F7F3] text-[#123D32] font-bold uppercase text-[10.5px]">
              <tr>
                <th className="px-4 py-2.5">Policy</th>
                <th className="px-4 py-2.5">Partition Key</th>
                <th className="px-4 py-2.5">Limit</th>
                <th className="px-4 py-2.5">Burst / Queue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6ECE8] tabular-nums">
              <tr>
                <td className="px-4 py-2.5 font-bold text-[#17211D]">In-Flight Concurrency Ceiling</td>
                <td className="px-4 py-2.5 text-[#65716B]">Per Instance (excl. WS / health / webhooks)</td>
                <td className="px-4 py-2.5 font-semibold">{data.rateLimiting.maxConcurrentRequests} active</td>
                <td className="px-4 py-2.5 text-[#65716B]">Queue {data.rateLimiting.concurrencyQueueLimit}</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-bold text-[#17211D]">Authenticated Users</td>
                <td className="px-4 py-2.5 text-[#65716B]">User ID (survives carrier NAT)</td>
                <td className="px-4 py-2.5 font-semibold">{data.rateLimiting.authenticatedPerMinute} / min</td>
                <td className="px-4 py-2.5 text-[#65716B]">Burst {data.rateLimiting.authenticatedBurst}</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-bold text-[#17211D]">Anonymous Visitors</td>
                <td className="px-4 py-2.5 text-[#65716B]">Client IP</td>
                <td className="px-4 py-2.5 font-semibold">{data.rateLimiting.anonymousPerMinute} / min</td>
                <td className="px-4 py-2.5 text-[#65716B]">Burst {data.rateLimiting.anonymousBurst}</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-bold text-[#17211D]">auth-strict · ai-strict · payment-initiation · uploads</td>
                <td className="px-4 py-2.5 text-[#65716B]">IP (auth) / User ID (AI, payments, uploads)</td>
                <td className="px-4 py-2.5 font-semibold">
                  Auth {data.rateLimiting.authStrictPerMinute}/m · Pay {data.rateLimiting.paymentInitiationPerMinute}/m · AI{' '}
                  {data.rateLimiting.aiPerMinute}/m · Uploads {data.rateLimiting.uploadsPerMinute}/m
                </td>
                <td className="px-4 py-2.5 text-[#65716B]">Fixed 1-min window</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
