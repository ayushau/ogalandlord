import { useEffect, useState } from 'react';
import {
  DEFAULT_APPLE_APP_STORE_URL,
  DEFAULT_GOOGLE_PLAY_URL,
} from '@shared-ui/MobileAppStoreBadges';
import { apiFetch } from '../lib/api';

export interface RuntimeModeState {
  environmentMode: 'Development' | 'Live';
  isLiveMode: boolean;
  demoLoginsEnabled: boolean;
  demoFeaturesEnabled: boolean;
  paymentMode: 'SandboxSimulator' | 'LiveGateway';
  activePaymentProvider: 'Paystack' | 'Flutterwave';
  paystackPublicKey?: string | null;
  flutterwavePublicKey?: string | null;
  livePaymentKeysConfigured: boolean;
  paymentCallbackUrl?: string | null;
  googlePlayStoreUrl?: string | null;
  appleAppStoreUrl?: string | null;
}

const DEFAULT_RUNTIME: RuntimeModeState = {
  environmentMode: 'Development',
  isLiveMode: false,
  demoLoginsEnabled: true,
  demoFeaturesEnabled: true,
  paymentMode: 'SandboxSimulator',
  activePaymentProvider: 'Paystack',
  livePaymentKeysConfigured: false,
  googlePlayStoreUrl: DEFAULT_GOOGLE_PLAY_URL,
  appleAppStoreUrl: DEFAULT_APPLE_APP_STORE_URL,
};

let cachedRuntime: RuntimeModeState | null = null;
let cachedRuntimeAt = 0;
let inflightRuntimePromise: Promise<RuntimeModeState | null> | null = null;
const RUNTIME_CACHE_TTL_MS = 30_000;

export function useRuntimeMode() {
  const [runtime, setRuntime] = useState<RuntimeModeState>(cachedRuntime || DEFAULT_RUNTIME);
  const [loaded, setLoaded] = useState<boolean>(Boolean(cachedRuntime));

  const refreshRuntimeMode = async (force = false) => {
    if (!force && cachedRuntime && Date.now() - cachedRuntimeAt < RUNTIME_CACHE_TTL_MS) {
      setRuntime(cachedRuntime);
      setLoaded(true);
      return;
    }

    try {
      if (!inflightRuntimePromise) {
        inflightRuntimePromise = apiFetch<RuntimeModeState>('/system/runtime-mode')
          .then((res) => {
            if (res) {
              cachedRuntime = res;
              cachedRuntimeAt = Date.now();
            }
            return res || null;
          })
          .finally(() => {
            inflightRuntimePromise = null;
          });
      }

      const res = await inflightRuntimePromise;
      if (res) {
        setRuntime(res);
      }
    } catch {
      // Keep safe current state
    } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    refreshRuntimeMode(false);
  }, []);

  return {
    ...runtime,
    loaded,
    refreshRuntimeMode: () => refreshRuntimeMode(true),
  };
}
