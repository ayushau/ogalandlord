/**
 * Runtime API & SignalR Hub URL resolver.
 * Allows editing `dist/config.js` (`window.__OGL_CONFIG__`) directly on the production
 * server without rebuilding the Vite bundle.
 */

export interface OgaRuntimeConfig {
  API_BASE_URL?: string;
  HUB_URL?: string;
}

declare global {
  interface Window {
    __OGL_CONFIG__?: OgaRuntimeConfig;
  }
}

function getWindowConfig(): OgaRuntimeConfig | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.__OGL_CONFIG__;
}

export function resolveRuntimeApiBase(
  envApiBase: string | undefined,
  fallback: string
): string {
  const runtimeVal = getWindowConfig()?.API_BASE_URL?.trim();
  if (runtimeVal) return runtimeVal.replace(/\/$/, '');

  const envVal = envApiBase?.trim();
  if (envVal) return envVal.replace(/\/$/, '');

  return fallback.replace(/\/$/, '');
}

export function resolveRuntimeHubUrl(
  envHubUrl: string | undefined,
  envApiBase: string | undefined,
  fallback: string
): string {
  const cfg = getWindowConfig();
  const runtimeHub = cfg?.HUB_URL?.trim();
  if (runtimeHub) return runtimeHub.replace(/\/$/, '');

  // If the server admin set API_BASE_URL in config.js (e.g. https://api.domain.com/api/v1),
  // automatically derive the matching SignalR hub URL so only one line needs editing.
  const runtimeApi = cfg?.API_BASE_URL?.trim();
  if (runtimeApi) {
    const stripped = runtimeApi.replace(/\/+$/, '');
    if (stripped.endsWith('/api/v1')) {
      return `${stripped.slice(0, -'/api/v1'.length)}/hubs/communications`;
    }
    return `${stripped}/hubs/communications`;
  }

  const envHub = envHubUrl?.trim();
  if (envHub) return envHub.replace(/\/$/, '');

  const envApi = envApiBase?.trim();
  if (envApi) {
    const stripped = envApi.replace(/\/+$/, '');
    if (stripped.endsWith('/api/v1')) {
      return `${stripped.slice(0, -'/api/v1'.length)}/hubs/communications`;
    }
  }

  return fallback.replace(/\/$/, '');
}
