import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Coins,
  Cpu,
  ExternalLink,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { AdminDataTable } from './AdminDataTable';

interface AiSetupViewProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  onBanner: (msg: string) => void;
  onSaved?: () => void | Promise<void>;
  onOpenUsage?: () => void;
}

function formatPer1mUsd(val: number | undefined | null): string {
  const n = Number(val || 0);
  if (n === 0) return '$0.00';
  if (Number.isInteger(n * 100)) {
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function formatNgnPrecise(val: number | undefined | null): string {
  const n = Number(val || 0);
  if (n === 0) return '₦0.00';
  if (n < 1) return `₦${n.toFixed(4)}`;
  return `₦${n.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const AiSetupView: React.FC<AiSetupViewProps> = ({
  adminFetch,
  onBanner,
  onSaved,
  onOpenUsage,
}) => {
  const [aiSettingsLoading, setAiSettingsLoading] = useState<boolean>(false);
  const [savingAiSettings, setSavingAiSettings] = useState<boolean>(false);
  const [syncingOanda, setSyncingOanda] = useState<boolean>(false);

  const [activeProvider, setActiveProvider] = useState<'OpenAI' | 'Ollama'>('OpenAI');
  const [activeModel, setActiveModel] = useState<string>('gpt-4o-mini');
  const [landlordProvider, setLandlordProvider] = useState<'OpenAI' | 'Ollama'>('OpenAI');
  const [landlordModel, setLandlordModel] = useState<string>('gpt-5-nano');

  const [persistedFxRate, setPersistedFxRate] = useState<number>(1600);
  const [exchangeRateSource, setExchangeRateSource] = useState<string>('OANDA');
  const [oandaDailyBid, setOandaDailyBid] = useState<number | null>(null);
  const [oandaDailyAsk, setOandaDailyAsk] = useState<number | null>(null);
  const [oandaRateDate, setOandaRateDate] = useState<string | null>(null);
  const [fxLastSyncedAt, setFxLastSyncedAt] = useState<string | null>(null);

  const [tenantPricePerCreditNgn, setTenantPricePerCreditNgn] = useState<number>(50);
  const [tenantMinCreditPurchase, setTenantMinCreditPurchase] = useState<number>(10);

  const [openAiCatalog, setOpenAiCatalog] = useState<any[]>([
    {
      provider: 'OpenAI',
      modelName: 'gpt-4o-mini',
      label: 'OpenAI · gpt-4o-mini (Fast & High Precision)',
      inputCostPer1mUsd: 0.15,
      outputCostPer1mUsd: 0.6,
    },
    {
      provider: 'OpenAI',
      modelName: 'gpt-5-nano',
      label: 'OpenAI · gpt-5-nano (Ultra Low-Cost Reasoning)',
      inputCostPer1mUsd: 0.05,
      outputCostPer1mUsd: 0.4,
    },
    {
      provider: 'OpenAI',
      modelName: 'gpt-4.1-mini',
      label: 'OpenAI · gpt-4.1-mini (Balanced Coding & Tooling)',
      inputCostPer1mUsd: 0.4,
      outputCostPer1mUsd: 1.6,
    },
    {
      provider: 'OpenAI',
      modelName: 'gpt-4o',
      label: 'OpenAI · gpt-4o (Flagship Multimodal)',
      inputCostPer1mUsd: 2.5,
      outputCostPer1mUsd: 10.0,
    },
  ]);

  const [ollamaCatalog, setOllamaCatalog] = useState<any[]>([
    {
      provider: 'Ollama',
      modelName: 'qwen3:8b',
      label: 'Ollama Local · qwen3:8b ($0 API Token Cost)',
      inputCostPer1mUsd: 0,
      outputCostPer1mUsd: 0,
    },
    {
      provider: 'Ollama',
      modelName: 'qwen3.5:9b',
      label: 'Ollama Local · qwen3.5:9b ($0 API Token Cost)',
      inputCostPer1mUsd: 0,
      outputCostPer1mUsd: 0,
    },
  ]);

  const applySettingsMetadata = (cfg: any) => {
    if (cfg?.usdToNgnExchangeRate) {
      setPersistedFxRate(Number(cfg.usdToNgnExchangeRate));
    }
    if (cfg?.exchangeRateSource) {
      setExchangeRateSource(String(cfg.exchangeRateSource));
    }
    if (cfg?.oandaDailyBid !== undefined && cfg?.oandaDailyBid !== null) {
      setOandaDailyBid(Number(cfg.oandaDailyBid));
    }
    if (cfg?.oandaDailyAsk !== undefined && cfg?.oandaDailyAsk !== null) {
      setOandaDailyAsk(Number(cfg.oandaDailyAsk));
    }
    if (cfg?.oandaRateDate) {
      setOandaRateDate(String(cfg.oandaRateDate));
    }
    if (cfg?.exchangeRateLastSyncedAtUtc) {
      setFxLastSyncedAt(String(cfg.exchangeRateLastSyncedAtUtc));
    }
    if (cfg?.tenantPricePerCreditNgn !== undefined && cfg?.tenantPricePerCreditNgn !== null) {
      setTenantPricePerCreditNgn(Number(cfg.tenantPricePerCreditNgn));
    }
    if (cfg?.tenantMinCreditPurchase !== undefined && cfg?.tenantMinCreditPurchase !== null) {
      setTenantMinCreditPurchase(Number(cfg.tenantMinCreditPurchase));
    }
  };

  const loadPersistedAiSettings = async () => {
    setAiSettingsLoading(true);
    try {
      const cfg = await adminFetch<any>('/admin/ai-settings');
      const prov =
        String(cfg?.activeAiProvider || 'OpenAI').toLowerCase() === 'ollama'
          ? 'Ollama'
          : 'OpenAI';
      const mdl = cfg?.activeAiModel || (prov === 'Ollama' ? 'qwen3:8b' : 'gpt-4o-mini');
      const llProv =
        String(cfg?.landlordAiProvider || 'OpenAI').toLowerCase() === 'ollama'
          ? 'Ollama'
          : 'OpenAI';
      const llMdl = cfg?.landlordAiModel || (llProv === 'Ollama' ? 'qwen3:8b' : 'gpt-5-nano');

      setActiveProvider(prov);
      setActiveModel(mdl);
      setLandlordProvider(llProv);
      setLandlordModel(llMdl);
      applySettingsMetadata(cfg);

      if (Array.isArray(cfg?.openAiModels) && cfg.openAiModels.length > 0) {
        setOpenAiCatalog(cfg.openAiModels);
      }
      if (Array.isArray(cfg?.ollamaModels) && cfg.ollamaModels.length > 0) {
        setOllamaCatalog(cfg.ollamaModels);
      }
    } catch (err: any) {
      onBanner(err.message || 'Unable to load persisted AI setup configuration.');
    } finally {
      setAiSettingsLoading(false);
    }
  };

  useEffect(() => {
    loadPersistedAiSettings();
  }, []);

  const handleSyncOandaRate = async () => {
    setSyncingOanda(true);
    try {
      const synced = await adminFetch<any>('/admin/ai-settings/sync-oanda-rate', {
        method: 'POST',
      });
      applySettingsMetadata(synced);
      const updatedFx = Number(synced?.usdToNgnExchangeRate || persistedFxRate);
      onBanner(
        `Synced OANDA daily USD → NGN rate: ₦${updatedFx.toLocaleString(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}/$1 (effective ${synced?.oandaRateDate || 'today'}).`
      );
      if (onSaved) await onSaved();
    } catch (err: any) {
      onBanner(err.message || 'Unable to sync daily exchange rate from OANDA.');
    } finally {
      setSyncingOanda(false);
    }
  };

  const handleSavePersistedAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModel.trim() || !landlordModel.trim()) {
      onBanner('Please provide valid AI model names for both Tenant and Landlord assistants.');
      return;
    }
    setSavingAiSettings(true);
    try {
      const saved = await adminFetch<any>('/admin/ai-settings', {
        method: 'PUT',
        body: JSON.stringify({
          activeAiProvider: activeProvider,
          activeAiModel: activeModel.trim(),
          landlordAiProvider: landlordProvider,
          landlordAiModel: landlordModel.trim(),
          tenantPricePerCreditNgn: Number(tenantPricePerCreditNgn),
          tenantMinCreditPurchase: Number(tenantMinCreditPurchase),
        }),
      });
      applySettingsMetadata(saved);
      if (saved?.landlordAiModel) setLandlordModel(String(saved.landlordAiModel));
      const updatedFx = Number(saved?.usdToNgnExchangeRate || persistedFxRate);
      onBanner(
        `Saved AI Setup — Tenant LLM (${activeProvider} · ${activeModel.trim()}), Landlord LLM (${landlordProvider} · ${
          saved?.landlordAiModel || landlordModel.trim()
        }), Credit Rate ₦${Number(tenantPricePerCreditNgn).toLocaleString()}/credit, and OANDA FX ₦${updatedFx.toLocaleString(
          undefined,
          { minimumFractionDigits: 2, maximumFractionDigits: 2 }
        )}/$1.`
      );
      if (onSaved) await onSaved();
    } catch (err: any) {
      onBanner(err.message || 'Unable to save AI setup and pricing configuration.');
    } finally {
      setSavingAiSettings(false);
    }
  };

  const providerModelOptions = activeProvider === 'Ollama' ? ollamaCatalog : openAiCatalog;
  const landlordModelOptions = landlordProvider === 'Ollama' ? ollamaCatalog : openAiCatalog;

  const selectedCatalogEntry = providerModelOptions.find(
    (m) => String(m.modelName).toLowerCase() === activeModel.trim().toLowerCase()
  );
  const selectedLandlordCatalogEntry = landlordModelOptions.find(
    (m) => String(m.modelName).toLowerCase() === landlordModel.trim().toLowerCase()
  );

  // Wholesale cost of 1 Tenant Credit (1,000 input tokens OR 250 output tokens) on the active Tenant LLM
  const tenantIn1mUsd =
    activeProvider === 'Ollama' ? 0 : Number(selectedCatalogEntry?.inputCostPer1mUsd ?? 0.15);
  const tenantOut1mUsd =
    activeProvider === 'Ollama' ? 0 : Number(selectedCatalogEntry?.outputCostPer1mUsd ?? 0.6);
  const wholesalePerCreditInNgn = (tenantIn1mUsd / 1000) * persistedFxRate;
  const wholesalePerCreditOutNgn = (tenantOut1mUsd / 4000) * persistedFxRate;
  const worstCaseWholesalePerCreditNgn = Math.max(
    wholesalePerCreditInNgn,
    wholesalePerCreditOutNgn
  );
  const estimatedNetProfitPerCreditNgn =
    Number(tenantPricePerCreditNgn || 0) - worstCaseWholesalePerCreditNgn;

  const fullCatalog = [...openAiCatalog, ...ollamaCatalog];

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* TOP OVERVIEW & LIVE ENGINE STATUS HEADER                              */}
      {/* ===================================================================== */}
      <div className="bg-[#123D32] text-white rounded-3xl p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#16845B] text-[11px] font-extrabold uppercase tracking-wider">
              <Settings className="w-3.5 h-3.5" /> Centralized AI Engine &amp; Pricing Governance
            </span>
            <h2 className="text-xl font-extrabold">
              AI Setup — Tenant &amp; Landlord LLM Engines, Credit Pricing &amp; OANDA FX
            </h2>
            <p className="text-xs text-emerald-100/85 leading-relaxed">
              Manage independent LLM providers and models for <strong>Tenant AI Services</strong>{' '}
              and the <strong>Landlord Portfolio AI Assistant</strong>, set Pay-As-You-Go{' '}
              <strong>Tenant AI Credit pricing</strong> (1,000 input / 250 output tokens = 1 credit
              at a 4:1 output weight), and synchronize the daily <strong>OANDA USD → NGN</strong>{' '}
              exchange rate.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenUsage && (
              <ActionButton
                type="button"
                variant="mint"
                size="sm"
                onClick={onOpenUsage}
              >
                View AI Usage &amp; Telemetry <ArrowUpRight className="w-3.5 h-3.5 ml-1 inline" />
              </ActionButton>
            )}
            <ActionButton
              type="button"
              variant="outline"
              size="sm"
              loading={aiSettingsLoading}
              loadingText="Reloading…"
              onClick={loadPersistedAiSettings}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Reload Setup
            </ActionButton>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 text-xs tabular-nums">
          <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
            <div className="text-[10.5px] text-emerald-200 font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" /> Active Tenant LLM
            </div>
            <div className="font-mono font-extrabold text-sm text-white mt-1 truncate">
              {activeProvider} · {activeModel}
            </div>
          </div>

          <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
            <div className="text-[10.5px] text-emerald-200 font-semibold flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#FCD34D]" /> Active Landlord LLM
            </div>
            <div className="font-mono font-extrabold text-sm text-white mt-1 truncate">
              {landlordProvider} · {landlordModel}
            </div>
          </div>

          <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
            <div className="text-[10.5px] text-emerald-200 font-semibold flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-[#34D399]" /> Tenant AI Credit Price
            </div>
            <div className="font-extrabold text-sm text-white mt-1">
              ₦{Number(tenantPricePerCreditNgn || 50).toLocaleString()} / Credit{' '}
              <span className="text-[10.5px] font-normal text-emerald-200">
                (Min {tenantMinCreditPurchase})
              </span>
            </div>
          </div>

          <div className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3">
            <div className="text-[10.5px] text-emerald-200 font-semibold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#FCD34D]" /> Daily {exchangeRateSource} FX Rate
            </div>
            <div className="font-extrabold text-sm text-white mt-1">
              ₦
              {Number(persistedFxRate || 1600).toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              / $1
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* PERSISTED AI SETTINGS & PRICING FORM                                  */}
      {/* ===================================================================== */}
      <form onSubmit={handleSavePersistedAiSettings} className="space-y-6">
        {/* 1. SEPARATED TENANT LLM SETTINGS vs LANDLORD LLM SETTINGS */}
        <div className="grid lg:grid-cols-2 gap-5 text-xs">
          {/* PANEL 1: TENANT LLM SETTINGS */}
          <div className="bg-white rounded-3xl border-2 border-[#16845B]/30 p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#E2E7E4]">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] text-[10.5px] font-extrabold uppercase tracking-wider">
                  <Users className="w-3.5 h-3.5 text-[#16845B]" /> Tenant LLM Settings
                </span>
                <h3 className="text-base font-extrabold text-[#17211D]">
                  Tenant House-Hunting, Advisor &amp; Scraper LLM
                </h3>
                <p className="text-[11.5px] text-[#65716B] leading-relaxed">
                  Powers Tenant AI House-Hunting search, property comparisons, tenancy agreement
                  summaries, and live connector scraping (billed via Tenant AI Credits).
                </p>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#EAF6EE] text-[#123D32] font-bold">
                {activeProvider}:{activeModel}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Tenant LLM Provider
                </label>
                <select
                  value={activeProvider}
                  disabled={aiSettingsLoading}
                  onChange={(e) => {
                    const nextProv = e.target.value as 'OpenAI' | 'Ollama';
                    setActiveProvider(nextProv);
                    const list = nextProv === 'Ollama' ? ollamaCatalog : openAiCatalog;
                    setActiveModel(
                      nextProv === 'Ollama' ? list[0]?.modelName || 'qwen3:8b' : 'gpt-4o-mini'
                    );
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3] text-[#17211D] px-3 py-2.5 text-xs font-bold outline-none focus:border-[#16845B]"
                >
                  <option value="OpenAI">OpenAI Cloud (Tool-Calling &amp; JSON)</option>
                  <option value="Ollama">Ollama Local ($0 API Token Cost)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Tenant Model Identifier
                </label>
                <input
                  type="text"
                  required
                  value={activeModel}
                  onChange={(e) => setActiveModel(e.target.value)}
                  placeholder={activeProvider === 'Ollama' ? 'qwen3:8b' : 'gpt-4o-mini'}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-white text-[#17211D] px-3 py-2.5 text-xs font-mono font-bold outline-none focus:border-[#16845B]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Tenant Preset {activeProvider} Model
                </label>
                <select
                  value={
                    providerModelOptions.some((m) => m.modelName === activeModel)
                      ? activeModel
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      setActiveModel(e.target.value);
                    }
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3] text-[#17211D] px-3 py-2.5 text-xs font-bold outline-none focus:border-[#16845B]"
                >
                  {providerModelOptions.map((m: any) => (
                    <option key={m.modelName} value={m.modelName}>
                      {m.label} (In: ${Number(m.inputCostPer1mUsd || 0).toFixed(2)} / Out: $
                      {Number(m.outputCostPer1mUsd || 0).toFixed(2)} per 1M)
                    </option>
                  ))}
                  <option value="__custom__">
                    Custom Tenant Model Tag (type identifier above)…
                  </option>
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] px-3.5 py-2.5 text-[11px] text-[#4A5550] flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>Wholesale Provider Rate (Tenant LLM):</span>
              <strong className="text-[#123D32] font-mono">
                {activeProvider === 'Ollama'
                  ? '$0.00 ($0 Local Ollama)'
                  : `In ${formatPer1mUsd(tenantIn1mUsd)} / Out ${formatPer1mUsd(
                      tenantOut1mUsd
                    )} per 1M`}
              </strong>
            </div>
          </div>

          {/* PANEL 2: LANDLORD LLM SETTINGS */}
          <div className="bg-white rounded-3xl border-2 border-[#D9A441]/45 p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#E2E7E4]">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] text-[10.5px] font-extrabold uppercase tracking-wider">
                  <Building2 className="w-3.5 h-3.5 text-[#D9A441]" /> Landlord LLM Settings
                </span>
                <h3 className="text-base font-extrabold text-[#17211D]">
                  Landlord Portfolio Tool-Calling AI Assistant LLM
                </h3>
                <p className="text-[11.5px] text-[#65716B] leading-relaxed">
                  Powers Landlord portfolio queries, deterministic-first answers, occupancy &amp;
                  arrears analysis, and interactive charts (defaults to <strong>gpt-5-nano</strong>
                  ).
                </p>
              </div>
              <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#FEF3C7] text-[#92400E] font-bold">
                {landlordProvider}:{landlordModel}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Landlord LLM Provider
                </label>
                <select
                  value={landlordProvider}
                  disabled={aiSettingsLoading}
                  onChange={(e) => {
                    const nextProv = e.target.value as 'OpenAI' | 'Ollama';
                    setLandlordProvider(nextProv);
                    setLandlordModel(nextProv === 'Ollama' ? 'qwen3:8b' : 'gpt-5-nano');
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3] text-[#17211D] px-3 py-2.5 text-xs font-bold outline-none focus:border-[#16845B]"
                >
                  <option value="OpenAI">OpenAI Cloud (Default: gpt-5-nano)</option>
                  <option value="Ollama">Ollama Local ($0 API Token Cost)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Landlord Model Identifier
                </label>
                <input
                  type="text"
                  required
                  value={landlordModel}
                  onChange={(e) => setLandlordModel(e.target.value)}
                  placeholder={landlordProvider === 'Ollama' ? 'qwen3:8b' : 'gpt-5-nano'}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-white text-[#17211D] px-3 py-2.5 text-xs font-mono font-bold outline-none focus:border-[#16845B]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Landlord Preset {landlordProvider} Model
                </label>
                <select
                  value={
                    landlordModelOptions.some((m) => m.modelName === landlordModel)
                      ? landlordModel
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      setLandlordModel(e.target.value);
                    }
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3] text-[#17211D] px-3 py-2.5 text-xs font-bold outline-none focus:border-[#16845B]"
                >
                  {landlordModelOptions.map((m: any) => (
                    <option key={m.modelName} value={m.modelName}>
                      {m.label} (In: ${Number(m.inputCostPer1mUsd || 0).toFixed(2)} / Out: $
                      {Number(m.outputCostPer1mUsd || 0).toFixed(2)} per 1M)
                    </option>
                  ))}
                  <option value="__custom__">
                    Custom Landlord Model Tag (type identifier above)…
                  </option>
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] px-3.5 py-2.5 text-[11px] text-[#4A5550] flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>Wholesale Provider Rate (Landlord LLM):</span>
              <strong className="text-[#123D32] font-mono">
                {landlordProvider === 'Ollama'
                  ? '$0.00 ($0 Local Ollama)'
                  : `In ${formatPer1mUsd(
                      selectedLandlordCatalogEntry?.inputCostPer1mUsd ?? 0.05
                    )} / Out ${formatPer1mUsd(
                      selectedLandlordCatalogEntry?.outputCostPer1mUsd ?? 0.4
                    )} per 1M`}
              </strong>
            </div>
          </div>
        </div>

        {/* 2. TENANT AI CREDIT PRICING & DAILY OANDA USD → NGN RATE */}
        <div className="grid lg:grid-cols-2 gap-5 text-xs">
          {/* TENANT AI CREDIT PRICING CARD */}
          <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4 shadow-2xs">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] text-[10.5px] font-extrabold uppercase tracking-wider">
                <Coins className="w-3.5 h-3.5 text-[#16845B]" /> Tenant Pay-As-You-Go AI Pricing
              </span>
              <h3 className="text-base font-extrabold text-[#17211D]">
                Tenant AI Credit Rate &amp; Bundle Pricing (4:1 Token Weight)
              </h3>
              <p className="text-[11.5px] text-[#65716B] leading-relaxed">
                <strong>1 Credit</strong> equals <strong>1,000 input tokens</strong> or{' '}
                <strong>250 output tokens</strong> (1 output token = 4 input tokens). Every Tenant
                AI call deducts exact credits used and records net profit against provider token
                spend.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Charge per 1 Credit (₦ / 1,000 In or 250 Out Tokens)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step="0.5"
                  value={tenantPricePerCreditNgn}
                  onChange={(e) => setTenantPricePerCreditNgn(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-white text-[#17211D] px-3.5 py-2.5 text-sm font-extrabold tabular-nums outline-none focus:border-[#16845B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#4A5550] mb-1">
                  Minimum Credit Purchase Quantity
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1}
                  value={tenantMinCreditPurchase}
                  onChange={(e) => setTenantMinCreditPurchase(Number(e.target.value) || 1)}
                  className="w-full rounded-xl border border-[#D8DFDC] bg-white text-[#17211D] px-3.5 py-2.5 text-sm font-extrabold tabular-nums outline-none focus:border-[#16845B]"
                />
              </div>
            </div>

            {/* Unit Margin & Bundle Price Preview */}
            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 space-y-2.5 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-[#65716B]">
                  Wholesale Cost / Credit ({activeProvider} · {activeModel}):
                </span>
                <strong className="text-[#17211D] font-mono">
                  {formatNgnPrecise(worstCaseWholesalePerCreditNgn)}
                </strong>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-[#65716B]">Estimated Net Profit per Credit:</span>
                <strong
                  className={
                    estimatedNetProfitPerCreditNgn >= 0 ? 'text-[#16845B]' : 'text-[#C94B4B]'
                  }
                >
                  {estimatedNetProfitPerCreditNgn >= 0 ? '+' : ''}
                  {formatNgnPrecise(estimatedNetProfitPerCreditNgn)} / credit
                </strong>
              </div>
              <div className="pt-2 border-t border-[#E2E7E4] flex flex-wrap gap-1.5">
                {[25, 50, 100, 250, 500].map((pack) => (
                  <span
                    key={pack}
                    className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E7E4] text-[10.5px] font-bold text-[#123D32]"
                  >
                    {pack} cr = ₦{(pack * Number(tenantPricePerCreditNgn || 0)).toLocaleString()}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* DAILY OANDA USD → NGN EXCHANGE RATE & SAVE CARD */}
          <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 flex flex-col justify-between space-y-4 shadow-2xs">
            <div className="space-y-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] text-[10.5px] font-extrabold uppercase tracking-wider">
                  <Cpu className="w-3.5 h-3.5 text-[#16845B]" /> Daily Currency Conversion
                </span>
                <h3 className="text-base font-extrabold text-[#17211D]">
                  OANDA Daily USD → NGN Exchange Rate
                </h3>
                <p className="text-[11.5px] text-[#65716B] leading-relaxed">
                  Used to convert USD wholesale LLM token rates into Naira (₦) for accurate call
                  cost accounting and net profit calculation.
                </p>
              </div>

              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 flex flex-wrap items-center justify-between gap-3 tabular-nums">
                <div>
                  <div className="text-[10.5px] font-bold uppercase text-[#65716B]">
                    Current Persisted Rate ({exchangeRateSource || 'OANDA'})
                  </div>
                  <div className="text-2xl font-extrabold text-[#123D32] mt-0.5">
                    ₦
                    {Number(persistedFxRate || 1600).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    <span className="text-xs font-semibold text-[#65716B]">per $1.00 USD</span>
                  </div>
                  <div className="text-[11px] text-[#65716B] mt-1">
                    {oandaDailyBid && oandaDailyAsk ? (
                      <>
                        Bid ₦{oandaDailyBid.toFixed(2)} · Ask ₦{oandaDailyAsk.toFixed(2)}
                        {oandaRateDate ? ` · Effective ${oandaRateDate}` : ''}
                      </>
                    ) : (
                      'Synced from OANDA Currency Converter'
                    )}
                    {fxLastSyncedAt
                      ? ` · Updated ${new Date(fxLastSyncedAt).toLocaleTimeString('en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </div>
                </div>

                <ActionButton
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={syncingOanda}
                  loadingText="Syncing OANDA…"
                  onClick={handleSyncOandaRate}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Sync OANDA Rate
                </ActionButton>
              </div>

              <div className="text-[11px] text-[#65716B] flex items-center gap-1.5">
                <span>Live Reference:</span>
                <a
                  href="https://www.oanda.com/currency-converter/en/?from=USD&to=NGN&amount=1"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-[#16845B] hover:underline"
                >
                  OANDA Currency Converter (USD → NGN) <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E2E7E4] flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-[#65716B]">
                Saves Tenant LLM, Landlord LLM, and Tenant Credit Pricing immediately across all
                portals.
              </span>
              <ActionButton
                type="submit"
                variant="forest"
                size="sm"
                loading={savingAiSettings}
                loadingText="Saving AI Setup…"
                className="px-5 py-2.5"
              >
                <Save className="w-3.5 h-3.5 mr-1.5 inline" /> Save AI Settings &amp; Pricing
              </ActionButton>
            </div>
          </div>
        </div>
      </form>

      {/* ===================================================================== */}
      {/* 3. AI MODEL WHOLESALE TOKEN PRICING & MARGIN SCHEDULE                 */}
      {/* ===================================================================== */}
      <AdminDataTable
        title="AI Model Wholesale Token Pricing & Credit Margin Schedule"
        subtitle="Reference wholesale input/output pricing per 1M tokens (USD & NGN) and estimated net margin per 1 Tenant Credit across supported OpenAI and Ollama models."
        data={fullCatalog}
        rowKey={(m: any) => `${m.provider}:${m.modelName}`}
        defaultPageSize={10}
        exportFilename="ogalandlord-ai-model-pricing-catalog"
        searchPlaceholder="Search model identifier, provider, or description…"
        columns={[
          {
            key: 'modelName',
            header: 'Model Identifier',
            accessor: (m: any) => `${m.modelName} ${m.label || ''}`,
            render: (m: any) => (
              <div>
                <div className="font-mono font-bold text-xs text-[#123D32]">{m.modelName}</div>
                {m.label && <div className="text-[11px] text-[#65716B]">{m.label}</div>}
              </div>
            ),
          },
          {
            key: 'provider',
            header: 'Provider',
            accessor: (m: any) => m.provider,
            render: (m: any) => (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  m.provider === 'Ollama'
                    ? 'bg-amber-50 text-amber-900'
                    : 'bg-[#EAF6EE] text-[#123D32]'
                }`}
              >
                {m.provider}
              </span>
            ),
          },
          {
            key: 'roleAssignment',
            header: 'Active Role Assignment',
            accessor: (m: any) => {
              const isTen =
                m.provider === activeProvider &&
                String(m.modelName).toLowerCase() === activeModel.trim().toLowerCase();
              const isLl =
                m.provider === landlordProvider &&
                String(m.modelName).toLowerCase() === landlordModel.trim().toLowerCase();
              return `${isTen ? 'Tenant' : ''} ${isLl ? 'Landlord' : ''}`.trim() || 'Available';
            },
            render: (m: any) => {
              const isTen =
                m.provider === activeProvider &&
                String(m.modelName).toLowerCase() === activeModel.trim().toLowerCase();
              const isLl =
                m.provider === landlordProvider &&
                String(m.modelName).toLowerCase() === landlordModel.trim().toLowerCase();
              return (
                <div className="flex flex-wrap gap-1">
                  {isTen && (
                    <span className="px-2 py-0.5 rounded-md bg-[#16845B] text-white text-[10px] font-extrabold">
                      Tenant LLM
                    </span>
                  )}
                  {isLl && (
                    <span className="px-2 py-0.5 rounded-md bg-[#D9A441] text-[#17211D] text-[10px] font-extrabold">
                      Landlord LLM
                    </span>
                  )}
                  {!isTen && !isLl && (
                    <span className="text-[11px] text-[#65716B]">Available Preset</span>
                  )}
                </div>
              );
            },
          },
          {
            key: 'inputRate',
            header: 'Input Rate / 1M Tokens',
            headerClassName: 'text-right',
            cellClassName: 'text-right font-mono tabular-nums whitespace-nowrap',
            accessor: (m: any) => Number(m.inputCostPer1mUsd || 0),
            render: (m: any) => {
              const usd = Number(m.inputCostPer1mUsd || 0);
              const ngn = usd * persistedFxRate;
              return (
                <div>
                  <div className="font-bold text-[#17211D]">{formatPer1mUsd(usd)}</div>
                  <div className="text-[10px] text-[#65716B]">
                    {usd === 0
                      ? '$0 Local Rate'
                      : `₦${ngn.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`}
                  </div>
                </div>
              );
            },
          },
          {
            key: 'outputRate',
            header: 'Output Rate / 1M Tokens',
            headerClassName: 'text-right',
            cellClassName: 'text-right font-mono tabular-nums whitespace-nowrap',
            accessor: (m: any) => Number(m.outputCostPer1mUsd || 0),
            render: (m: any) => {
              const usd = Number(m.outputCostPer1mUsd || 0);
              const ngn = usd * persistedFxRate;
              return (
                <div>
                  <div className="font-bold text-[#17211D]">{formatPer1mUsd(usd)}</div>
                  <div className="text-[10px] text-[#65716B]">
                    {usd === 0
                      ? '$0 Local Rate'
                      : `₦${ngn.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`}
                  </div>
                </div>
              );
            },
          },
          {
            key: 'creditMargin',
            header: 'Wholesale / 1 Credit & Profit',
            headerClassName: 'text-right',
            cellClassName: 'text-right tabular-nums whitespace-nowrap',
            accessor: (m: any) => {
              const inNgn = (Number(m.inputCostPer1mUsd || 0) / 1000) * persistedFxRate;
              const outNgn = (Number(m.outputCostPer1mUsd || 0) / 4000) * persistedFxRate;
              return Number(tenantPricePerCreditNgn || 0) - Math.max(inNgn, outNgn);
            },
            render: (m: any) => {
              const inNgn = (Number(m.inputCostPer1mUsd || 0) / 1000) * persistedFxRate;
              const outNgn = (Number(m.outputCostPer1mUsd || 0) / 4000) * persistedFxRate;
              const wholesale = Math.max(inNgn, outNgn);
              const net = Number(tenantPricePerCreditNgn || 0) - wholesale;
              return (
                <div>
                  <div
                    className={`font-extrabold ${
                      net >= 0 ? 'text-[#16845B]' : 'text-[#C94B4B]'
                    }`}
                  >
                    {net >= 0 ? '+' : ''}
                    {formatNgnPrecise(net)} / cr
                  </div>
                  <div className="text-[10px] font-mono text-[#65716B]">
                    Cost: {formatNgnPrecise(wholesale)}
                  </div>
                </div>
              );
            },
          },
          {
            key: 'quickAssign',
            header: 'Quick Select',
            headerClassName: 'text-right',
            cellClassName: 'text-right whitespace-nowrap',
            accessor: (m: any) => m.modelName,
            render: (m: any) => (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveProvider(m.provider === 'Ollama' ? 'Ollama' : 'OpenAI');
                    setActiveModel(m.modelName);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] hover:border-[#16845B] hover:bg-[#EAF6EE] text-[10.5px] font-bold text-[#123D32] cursor-pointer"
                >
                  Set Tenant
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLandlordProvider(m.provider === 'Ollama' ? 'Ollama' : 'OpenAI');
                    setLandlordModel(m.modelName);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] hover:border-[#D9A441] hover:bg-[#FEF3C7] text-[10.5px] font-bold text-[#92400E] cursor-pointer"
                >
                  Set Landlord
                </button>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
};
