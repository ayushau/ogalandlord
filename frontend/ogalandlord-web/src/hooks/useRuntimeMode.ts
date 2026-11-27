import { useEffect, useState } from 'react';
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
}

const DEFAULT_RUNTIME: RuntimeModeState = {
  environmentMode: 'Development',
  isLiveMode: false,
  demoLoginsEnabled: true,
  demoFeaturesEnabled: true,
  paymentMode: 'SandboxSimulator',
  activePaymentProvider: 'Paystack',
  livePaymentKeysConfigured: false,
};

let cachedRuntime: RuntimeModeState | null = null;

export function useRuntimeMode() {
  const [runtime, setRuntime] = useState<RuntimeModeState>(cachedRuntime || DEFAULT_RUNTIME);
  const [loaded, setLoaded] = useState<boolean>(Boolean(cachedRuntime));

  const refreshRuntimeMode = async () => {
    try {
      const res = await apiFetch<RuntimeModeState>('/system/runtime-mode');
      if (res) {
        cachedRuntime = res;
        setRuntime(res);
      }
    } catch {
      // Keep safe current state
    } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    refreshRuntimeMode();
  }, []);

  return {
    ...runtime,
    loaded,
    refreshRuntimeMode,
  };
}
