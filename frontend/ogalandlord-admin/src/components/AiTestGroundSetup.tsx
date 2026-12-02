import React, { useEffect, useRef, useState } from 'react';
import { resolveRuntimeApiBase } from '@shared-ui/runtimeConfig';
import {
  AlertTriangle,
  ArrowUp,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Filter,
  Images,
  Loader2,
  MapPin,
  Maximize2,
  PanelLeft,
  Plus,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { ImageSlideLightbox } from '@shared-ui/ImageSlideLightbox';
import { ChatGptMarkdownStream } from '@shared-ui/ChatGptMarkdownStream';
import { useWarningConfirm } from '@shared-ui/WarningConfirmDialog';
import { formatNaira } from '@shared-ui/tokens';
import { Select2Single } from './AdminDataTable';

interface AiTestGroundSetupProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  states: any[];
  onBanner: (msg: string) => void;
}

interface ProgressStepItem {
  key: string;
  stage: string;
  status: 'running' | 'done' | 'warning';
  title: string;
  detail: string;
  connectorCode?: string;
  searchUrl?: string;
  rawScanned?: number;
  matchedCount?: number;
  rejectedCount?: number;
  payload?: any;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  selectedState?: string;
  selectedModel?: string;
  createdAt: string;
  streaming?: boolean;
  steps?: ProgressStepItem[];
  stepsExpanded?: boolean;
  parsedIntent?: any;
  matches?: any[];
  connectorBreakdown?: any[];
  telemetry?: any;
  error?: string;
}

interface AdminAiThread {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessageItem[];
}

const SAMPLE_PROMPTS = [
  {
    tag: 'Estate Strict Match',
    prompt: 'what 4 bedroom duplexes are available in royal pine estates, orchid. lekki',
  },
  {
    tag: 'Follow-Up Budget Filter',
    prompt: 'only show the ones under 10 million naira',
  },
  {
    tag: 'Lekki Phase 1 Flats',
    prompt: 'what 3 bedroom flats are available in Lekki Phase 1 under 8 million?',
  },
  {
    tag: 'Terrace + BQ Check',
    prompt: '4 bedroom terrace duplex with BQ in Ikate, Lekki',
  },
];

function formatSimpleMarkdown(md: string): React.ReactNode {
  if (!md) return null;
  const lines = md.split('\n');

  const renderInline = (text: string) => {
    const tokenRegex =
      /(\*\*\[[^\]]+\]\(https?:\/\/[^)]+\)\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    const parts = text.split(tokenRegex);
    return parts.map((p, i) => {
      const boldLink = p.match(/^\*\*\[([^\]]+)\]\((https?:\/\/[^)]+)\)\*\*$/);
      if (boldLink) {
        return (
          <a
            key={i}
            href={boldLink[2]}
            target="_blank"
            rel="noreferrer"
            className="font-extrabold text-[#16845B] hover:underline"
          >
            {boldLink[1]}
          </a>
        );
      }
      const plainLink = p.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (plainLink) {
        return (
          <a
            key={i}
            href={plainLink[2]}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-[#16845B] hover:underline"
          >
            {plainLink[1]}
          </a>
        );
      }
      if (p.startsWith('**') && p.endsWith('**')) {
        return (
          <strong key={i} className="font-extrabold text-[#123D32]">
            {p.slice(2, -2)}
          </strong>
        );
      }
      if (p.startsWith('*') && p.endsWith('*')) {
        return (
          <em key={i} className="italic text-[#4A5550]">
            {p.slice(1, -1)}
          </em>
        );
      }
      return <React.Fragment key={i}>{p}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-1.5 text-xs sm:text-sm leading-relaxed text-[#17211D]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
        if (headingMatch) {
          return (
            <div key={idx} className="font-extrabold text-[#123D32] text-xs sm:text-sm pt-1">
              {renderInline(headingMatch[2])}
            </div>
          );
        }

        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] mt-1.5 shrink-0" />
              <span>{renderInline(line.slice(2))}</span>
            </div>
          );
        }

        const numberedMatch = line.match(/^(\d+)\.\s+(.+)$/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="font-extrabold text-[#123D32] shrink-0">{numberedMatch[1]}.</span>
              <span>{renderInline(numberedMatch[2])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

const ADMIN_THREADS_STORAGE_KEY = 'ogl_superadmin_testground_threads_v2';

export const AiTestGroundSetup: React.FC<AiTestGroundSetupProps> = ({
  adminFetch,
  states,
  onBanner,
}) => {
  const [models, setModels] = useState<any[]>([
    {
      id: 'openai:gpt-4o-mini',
      label: 'OpenAI · gpt-4o-mini',
      provider: 'OpenAI',
      inputCostPer1mUsd: 0.15,
      outputCostPer1mUsd: 0.6,
    },
    {
      id: 'openai:gpt-5-nano',
      label: 'OpenAI · gpt-5-nano',
      provider: 'OpenAI',
      inputCostPer1mUsd: 0.05,
      outputCostPer1mUsd: 0.4,
    },
    {
      id: 'openai:gpt-4o',
      label: 'OpenAI · gpt-4o',
      provider: 'OpenAI',
      inputCostPer1mUsd: 2.5,
      outputCostPer1mUsd: 10.0,
    },
    {
      id: 'ollama:qwen3:8b',
      label: 'Ollama Local · qwen3:8b ($0)',
      provider: 'Ollama (Local)',
      inputCostPer1mUsd: 0,
      outputCostPer1mUsd: 0,
    },
  ]);
  const [activeConnectors, setActiveConnectors] = useState<any[]>([]);

  const [selectedState, setSelectedState] = useState<string>('Lagos');
  const [selectedLlm, setSelectedLlm] = useState<string>('openai:gpt-4o-mini');
  const [maxPerPortal, setMaxPerPortal] = useState<number>(8);
  const [persistToPool, setPersistToPool] = useState<boolean>(false);
  const [queryInput, setQueryInput] = useState<string>('');
  const [running, setRunning] = useState<boolean>(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [selectedPhotoByAd, setSelectedPhotoByAd] = useState<Record<string, number>>({});
  const [persistedFxRate, setPersistedFxRate] = useState<number>(1600);
  const [lightboxState, setLightboxState] = useState<{
    open: boolean;
    images: string[];
    initialIndex: number;
    title: string;
    subtitle: string;
    sourceUrl?: string;
  }>({
    open: false,
    images: [],
    initialIndex: 0,
    title: '',
    subtitle: '',
  });

  const [threads, setThreads] = useState<AdminAiThread[]>(() => {
    try {
      const raw = localStorage.getItem(ADMIN_THREADS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore
    }
    return [
      {
        id: `adm-thread-${Date.now()}`,
        title: 'New test session',
        updatedAt: 'Just now',
        messages: [],
      },
    ];
  });
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [wordStreamingMsgId, setWordStreamingMsgId] = useState<string | null>(null);
  const { requestWarningConfirm, warningDialogNode } = useWarningConfirm();

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        ADMIN_THREADS_STORAGE_KEY,
        JSON.stringify(
          threads.slice(0, 20).map((t) => ({
            ...t,
            messages: t.messages.map((m) => ({ ...m, streaming: false })),
          }))
        )
      );
    } catch {
      // ignore
    }
  }, [threads]);

  useEffect(() => {
    adminFetch<any>('/admin/ai-test-ground/config')
      .then((cfg) => {
        if (Array.isArray(cfg?.models) && cfg.models.length > 0) setModels(cfg.models);
        if (Array.isArray(cfg?.activeConnectors)) setActiveConnectors(cfg.activeConnectors);
        if (cfg?.activeSelectionKey) setSelectedLlm(cfg.activeSelectionKey);
        if (cfg?.usdToNgnExchangeRate) setPersistedFxRate(Number(cfg.usdToNgnExchangeRate));
      })
      .catch(() => {});
  }, []);

  const currentThread = threads.find((t) => t.id === activeThreadId) || threads[0] || null;
  const messages: ChatMessageItem[] = currentThread?.messages || [];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, running]);

  const handleNewThread = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setRunning(false);
    if (currentThread && currentThread.messages.length === 0) {
      setActiveThreadId(currentThread.id);
      return;
    }
    const fresh: AdminAiThread = {
      id: `adm-thread-${Date.now()}`,
      title: 'New test session',
      updatedAt: 'Just now',
      messages: [],
    };
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
  };

  const handleDeleteThread = (threadId: string, threadTitle?: string) => {
    requestWarningConfirm({
      title: 'Delete Test Session',
      itemLabel: threadTitle || 'AI Test Session',
      description: 'Are you sure you want to delete this AI Test Ground session?',
      warningNote:
        'All conversation turns, verification pipeline logs, and matched listing snapshots in this session will be permanently removed.',
      confirmText: 'Delete Session',
      onConfirm: () => {
        setThreads((prev) => {
          const rem = prev.filter((t) => t.id !== threadId);
          if (rem.length === 0) {
            const fresh: AdminAiThread = {
              id: `adm-thread-${Date.now()}`,
              title: 'New test session',
              updatedAt: 'Just now',
              messages: [],
            };
            setActiveThreadId(fresh.id);
            return [fresh];
          }
          if (activeThreadId === threadId) setActiveThreadId(rem[0].id);
          return rem;
        });
      },
    });
  };

  const toggleStepsExpanded = (msgId: string) => {
    const tid = currentThread?.id;
    if (!tid) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === tid
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === msgId ? { ...m, stepsExpanded: !(m.stepsExpanded ?? true) } : m
              ),
            }
          : t
      )
    );
  };

  const submitQuery = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? queryInput).trim();
    if (!q || running) return;

    const targetThreadId = currentThread?.id || `adm-thread-${Date.now()}`;
    const historyPayload = messages
      .filter((m) => !m.error && m.content)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsgId = `usr-${Date.now()}`;
    const botMsgId = `bot-${Date.now() + 1}`;

    const userTurn: ChatMessageItem = {
      id: userMsgId,
      role: 'user',
      content: q,
      selectedState: selectedState || 'Auto-Detect',
      selectedModel: selectedLlm,
      createdAt: nowTime,
    };

    const initialBotTurn: ChatMessageItem = {
      id: botMsgId,
      role: 'assistant',
      content: '',
      selectedModel: selectedLlm,
      createdAt: nowTime,
      streaming: true,
      stepsExpanded: true,
      steps: [
        {
          key: 'init',
          stage: 'intent',
          status: 'running',
          title: `Initialising AI Test Ground (${selectedLlm})…`,
          detail: 'Connecting to live search & verification pipeline…',
        },
      ],
    };

    setThreads((prev) => {
      const exists = prev.some((t) => t.id === targetThreadId);
      if (!exists) {
        return [
          {
            id: targetThreadId,
            title: q.length > 42 ? `${q.slice(0, 42)}…` : q,
            updatedAt: nowTime,
            messages: [userTurn, initialBotTurn],
          },
          ...prev,
        ];
      }
      return prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              title:
                t.messages.length === 0 ? (q.length > 42 ? `${q.slice(0, 42)}…` : q) : t.title,
              updatedAt: nowTime,
              messages: [...t.messages, userTurn, initialBotTurn],
            }
          : t
      );
    });

    if (!overrideQuery) setQueryInput('');
    setRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const reqBody = {
      query: q,
      state: selectedState || null,
      llmModel: selectedLlm,
      maxResultsPerConnector: maxPerPortal,
      persistMatchesToPool: persistToPool,
      history: historyPayload,
    };

    const updateBotMessage = (updater: (m: ChatMessageItem) => ChatMessageItem) => {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? { ...t, messages: t.messages.map((m) => (m.id === botMsgId ? updater(m) : m)) }
            : t
        )
      );
    };

    const upsertStep = (ev: any) => {
      const stepKey = ev.connectorCode ? `${ev.stage}:${ev.connectorCode}` : ev.stage;
      updateBotMessage((m) => {
        const existing = (m.steps || []).filter((s) => s.key !== 'init');
        const idx = existing.findIndex((s) => s.key === stepKey);
        const nextStep: ProgressStepItem = {
          key: stepKey,
          stage: ev.stage,
          status: ev.status || 'running',
          title: ev.title || ev.stage,
          detail: ev.detail || '',
          connectorCode: ev.connectorCode,
          searchUrl: ev.searchUrl,
          rawScanned: ev.rawScanned,
          matchedCount: ev.matchedCount,
          rejectedCount: ev.rejectedCount,
          payload: ev.payload,
        };
        const updatedSteps =
          idx >= 0 ? existing.map((s, i) => (i === idx ? nextStep : s)) : [...existing, nextStep];
        return {
          ...m,
          steps: updatedSteps,
          parsedIntent: ev.stage === 'intent' && ev.payload ? ev.payload : m.parsedIntent,
        };
      });
    };

    const applyFinalResult = (res: any) => {
      updateBotMessage((m) => ({
        ...m,
        streaming: false,
        content: res.replyMarkdown || 'Search complete.',
        parsedIntent: res.parsedIntent || m.parsedIntent,
        matches: res.matches || [],
        connectorBreakdown: res.connectorBreakdown || [],
        telemetry: res.telemetry || null,
      }));
      setWordStreamingMsgId(botMsgId);
    };

    try {
      const token =
        sessionStorage.getItem('ogl_admin_token') ||
        localStorage.getItem('ogl_admin_token') ||
        '';
      const apiBase = resolveRuntimeApiBase(import.meta.env.VITE_API_BASE_URL, 'http://localhost:5088/api/v1');

      const resp = await fetch(`${apiBase}/admin/ai-test-ground/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        const fallback = await adminFetch<any>('/admin/ai-test-ground/chat', {
          method: 'POST',
          body: JSON.stringify(reqBody),
        });
        (fallback?.steps || []).forEach((s: any) => upsertStep(s));
        applyFinalResult(fallback?.result || fallback);
      } else {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const chunk of parts) {
            const dataLine = chunk.split('\n').find((l) => l.trim().startsWith('data:'));
            if (!dataLine) continue;
            const rawJson = dataLine.replace(/^data:\s*/, '').trim();
            if (!rawJson) continue;

            const parsed = JSON.parse(rawJson);
            if (parsed.type === 'progress') {
              upsertStep(parsed.data);
            } else if (parsed.type === 'complete') {
              applyFinalResult(parsed.data);
            } else if (parsed.type === 'error') {
              throw new Error(parsed.data?.message || 'AI Test Ground stream error.');
            }
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      const errMsg = err?.message || 'Failed to complete AI Test Ground query.';
      onBanner(errMsg);
      updateBotMessage((m) => ({
        ...m,
        streaming: false,
        error: errMsg,
        content: `Unable to complete search: ${errMsg}`,
      }));
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  return (
    <div
      className={`bg-white rounded-3xl border border-[#E2E7E4] shadow-xs overflow-hidden flex min-h-[620px] tabular-nums transition-all duration-200 ${
        sidebarOpen ? 'h-[calc(100vh-165px)]' : 'h-[calc(100vh-135px)]'
      }`}
    >
      {/* Left ChatGPT-Style Saved Test Sessions Sidebar */}
      {sidebarOpen && (
        <div className="w-64 bg-[#F7F9F7] border-r border-[#E2E7E4] flex flex-col shrink-0">
          <div className="p-3.5 border-b border-[#E2E7E4] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleNewThread}
              className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Chat
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Collapse test history & maximize view"
              className="p-2 rounded-xl hover:bg-[#E2E7E4]/60 text-[#4A5550] cursor-pointer"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3.5 pt-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#65716B]">
            Test Sessions ({threads.length})
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3 space-y-1">
            {threads.map((t) => {
              const selected = t.id === currentThread?.id;
              return (
                <div
                  key={t.id}
                  onClick={() => setActiveThreadId(t.id)}
                  className={`group flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-xs cursor-pointer ${
                    selected
                      ? 'bg-[#E9F6EE] text-[#123D32] font-bold'
                      : 'text-[#4A5550] hover:bg-[#EEF2EF]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{t.title}</div>
                    <div className="text-[10px] text-[#65716B] font-normal">
                      {Math.floor(t.messages.length / 2)} turns · {t.updatedAt}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteThread(t.id, t.title);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-50 text-[#65716B] hover:text-[#C94B4B] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="p-3 border-t border-[#E2E7E4] bg-white text-[10.5px] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#65716B]">Active Portals</span>
              <strong className="text-[#123D32]">{activeConnectors.length || 6} Ready</strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#65716B]">OANDA FX</span>
              <strong className="text-[#16845B]">
                ₦{persistedFxRate.toLocaleString(undefined, { maximumFractionDigits: 2 })}/$1
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* Right ChatGPT-Style Super Admin Console */}
      <div className="flex-1 min-w-0 flex flex-col bg-white">
        {/* Compact Top Model, State & Scraper Controls Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#F0F3F1] grid sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end text-xs">
          <div className="lg:col-span-3 flex items-center gap-1.5">
            {!sidebarOpen && (
              <div className="inline-flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  title="Open test session history"
                  className="p-2 rounded-xl hover:bg-[#F0F3F1] text-[#4A5550] hover:text-[#123D32] cursor-pointer transition-colors"
                >
                  <PanelLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNewThread}
                  title="New test chat"
                  className="p-2 rounded-xl hover:bg-[#F0F3F1] text-[#4A5550] hover:text-[#123D32] cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
            <div className="flex-1 min-w-0">
              <Select2Single
                label="Target State"
                placeholder="Auto-Detect State"
                value={selectedState}
                onChange={(val) => setSelectedState(val)}
                options={states.map((s: any) => ({
                  value: s.name,
                  label: s.name === 'FCT' ? 'FCT — Abuja' : s.name,
                }))}
              />
            </div>
          </div>

          <div className="lg:col-span-5">
            <Select2Single
              label="LLM Engine"
              allowClear={false}
              value={selectedLlm}
              onChange={(val) => setSelectedLlm(val || 'openai:gpt-4o-mini')}
              options={models.map((m: any) => ({
                value: m.id,
                label: m.label,
              }))}
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#65716B] mb-1">
              Max / Portal
            </label>
            <select
              value={maxPerPortal}
              onChange={(e) => setMaxPerPortal(Number(e.target.value))}
              className="w-full rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] px-2.5 py-2 text-xs font-bold text-[#123D32]"
            >
              {[4, 6, 8, 12, 16].map((n) => (
                <option key={n} value={n}>
                  Up to {n}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] w-full font-semibold text-[#123D32] cursor-pointer">
              <input
                type="checkbox"
                checked={persistToPool}
                onChange={(e) => setPersistToPool(e.target.checked)}
                className="accent-[#16845B]"
              />
              <span className="truncate">Save to Pool</span>
            </label>
          </div>
        </div>

        {/* Scrollable Centered ChatGPT Stream */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
          <div
            className={`mx-auto w-full space-y-6 transition-all duration-300 ${
              sidebarOpen ? 'max-w-3xl' : 'max-w-4xl'
            }`}
          >
            {messages.length === 0 && !running && (
              <div className="py-10 text-center space-y-6">
                <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 max-w-xl mx-auto">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#17211D]">
                    Super Admin AI Search &amp; Match Test Ground
                  </h2>
                  <p className="text-xs sm:text-sm text-[#65716B]">
                    Test natural-language house-hunting queries across live Data Connectors, inspect
                    SSE scraping &amp; strict verification steps, and chain multi-turn follow-up
                    filters.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-left max-w-2xl mx-auto">
                  {SAMPLE_PROMPTS.map((sp) => (
                    <button
                      key={sp.prompt}
                      type="button"
                      disabled={running}
                      onClick={() => submitQuery(sp.prompt)}
                      className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] hover:bg-[#FAFBF9] text-left space-y-1 cursor-pointer transition-all"
                    >
                      <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                        {sp.tag}
                      </div>
                      <div className="text-xs font-semibold text-[#17211D]">{sp.prompt}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-3xl bg-[#F0F3F1] text-[#17211D] px-5 py-3 space-y-1">
                      <div className="text-[10px] font-semibold text-[#65716B]">
                        {msg.selectedState} · {msg.selectedModel} · {msg.createdAt}
                      </div>
                      <div className="text-xs sm:text-sm font-medium">{msg.content}</div>
                    </div>
                  </div>
                );
              }

              const steps = msg.steps || [];
              const matches = msg.matches || [];
              const intent = msg.parsedIntent;
              const tel = msg.telemetry;
              const stepsOpen = msg.stepsExpanded ?? true;

              return (
                <div key={msg.id} className="flex items-start gap-3.5">
                  <div className="w-8 h-8 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>

                  <div className="flex-1 min-w-0 space-y-3.5">
                    {steps.length > 0 && (
                      <div className="rounded-2xl bg-[#FAFBF9] border border-[#E2E7E4] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleStepsExpanded(msg.id)}
                          className="w-full px-4 py-2.5 bg-[#F6F7F3] flex items-center justify-between gap-2 text-xs font-bold text-[#123D32] cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            {msg.streaming ? (
                              <Loader2 className="w-3.5 h-3.5 text-[#16845B] animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#16845B]" />
                            )}
                            <span>
                              {msg.streaming
                                ? 'Live AI Search & Portal Verification in Progress…'
                                : `Verification Pipeline (${steps.length} stages)`}
                            </span>
                          </span>
                          {stepsOpen ? (
                            <ChevronUp className="w-4 h-4 text-[#65716B]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#65716B]" />
                          )}
                        </button>

                        {stepsOpen && (
                          <div className="p-3.5 space-y-2 divide-y divide-[#F0F3F1] text-xs">
                            {steps.map((st) => (
                              <div
                                key={st.key}
                                className="pt-2 first:pt-0 flex items-start gap-2.5"
                              >
                                <div className="mt-0.5 shrink-0">
                                  {st.status === 'running' ? (
                                    <Loader2 className="w-3.5 h-3.5 text-[#16845B] animate-spin" />
                                  ) : st.status === 'warning' ? (
                                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#16845B]" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-[#17211D]">{st.title}</span>
                                    {typeof st.rawScanned === 'number' && (
                                      <span className="px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] text-[10px] font-extrabold">
                                        {st.rawScanned} Scanned → {st.matchedCount ?? 0} Matched
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#65716B]">{st.detail}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {intent && (
                      <div className="rounded-2xl bg-[#EAF6EE]/65 border border-[#16845B]/25 px-3.5 py-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 font-extrabold text-[#123D32]">
                          <Filter className="w-3 h-3 text-[#16845B]" /> Filters:
                        </span>
                        {intent.exactBedrooms && (
                          <span className="px-2 py-0.5 rounded-md bg-white border border-[#D8DFDC] font-bold">
                            {intent.exactBedrooms} Bed
                          </span>
                        )}
                        {intent.propertyCategory && (
                          <span className="px-2 py-0.5 rounded-md bg-white border border-[#D8DFDC] font-bold">
                            {intent.propertyCategory}
                          </span>
                        )}
                        {intent.estateName && (
                          <span className="px-2 py-0.5 rounded-md bg-[#123D32] text-white font-bold">
                            {intent.estateName}
                          </span>
                        )}
                        {intent.cityOrArea && (
                          <span className="px-2 py-0.5 rounded-md bg-white border border-[#D8DFDC] font-bold">
                            {intent.cityOrArea}
                          </span>
                        )}
                        {intent.maxBudgetNgn && (
                          <span className="px-2 py-0.5 rounded-md bg-white border border-[#D8DFDC] font-bold text-[#16845B]">
                            Max {formatNaira(intent.maxBudgetNgn)}
                          </span>
                        )}
                      </div>
                    )}

                    {msg.content && (
                      <div
                        className={
                          msg.error
                            ? 'rounded-2xl bg-red-50 border border-red-200 p-4 text-red-900'
                            : ''
                        }
                      >
                        <ChatGptMarkdownStream
                          content={msg.content}
                          animate={!msg.error && wordStreamingMsgId === msg.id}
                          onProgress={() =>
                            chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
                          }
                          onComplete={() => {
                            setWordStreamingMsgId((curr) => (curr === msg.id ? null : curr));
                          }}
                        />
                      </div>
                    )}

                    {wordStreamingMsgId !== msg.id && matches.length > 0 && (
                      <div className="space-y-2.5 pt-1">
                        <div className="text-xs font-extrabold text-[#123D32] flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#16845B]" />
                          {matches.length} Verified Matches
                        </div>

                        <div className="grid md:grid-cols-2 gap-4">
                          {matches.map((ad: any) => {
                            const key = ad.evidenceUrl || ad.externalRecordId;
                            const mediaUrls: string[] =
                              Array.isArray(ad.mediaUrls) && ad.mediaUrls.length > 0
                                ? ad.mediaUrls
                                : ad.coverImageUrl
                                ? [ad.coverImageUrl]
                                : [];
                            const photoIdx = selectedPhotoByAd[key] ?? 0;
                            const photoUrl = mediaUrls[photoIdx] || ad.coverImageUrl;
                            const score =
                              ad.matchScorePercent ?? ad.aiMatchReadinessPercent ?? 92;

                            return (
                              <div
                                key={key}
                                className="bg-white rounded-2xl border border-[#E2E7E4] hover:border-[#16845B]/60 overflow-hidden shadow-2xs flex flex-col text-xs"
                              >
                                {photoUrl && (
                                  <div className="relative h-44 w-full bg-[#123D32]/10 overflow-hidden group">
                                    <img
                                      src={photoUrl}
                                      alt={ad.title}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      onClick={() =>
                                        setLightboxState({
                                          open: true,
                                          images: mediaUrls,
                                          initialIndex: photoIdx,
                                          title: ad.title,
                                          subtitle: `${
                                            ad.askingRent > 0
                                              ? `${formatNaira(ad.askingRent)}/yr`
                                              : 'Price on Advert'
                                          } · ${ad.neighbourhood}, ${ad.state}`,
                                          sourceUrl: ad.evidenceUrl,
                                        })
                                      }
                                      className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform duration-300"
                                    />
                                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightboxState({
                                            open: true,
                                            images: mediaUrls,
                                            initialIndex: photoIdx,
                                            title: ad.title,
                                            subtitle: `${ad.neighbourhood}, ${ad.state}`,
                                            sourceUrl: ad.evidenceUrl,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#123D32]/90 text-white text-[10px] font-bold cursor-pointer"
                                      >
                                        <Images className="w-3 h-3" /> {mediaUrls.length} Photos
                                      </button>
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#16845B] text-white text-[10.5px] font-extrabold">
                                        <Target className="w-3 h-3" /> {score}% Match
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLightboxState({
                                          open: true,
                                          images: mediaUrls,
                                          initialIndex: photoIdx,
                                          title: ad.title,
                                          subtitle: `${ad.neighbourhood}, ${ad.state}`,
                                          sourceUrl: ad.evidenceUrl,
                                        })
                                      }
                                      className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/65 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      <Maximize2 className="w-3 h-3" /> Full Slide
                                    </button>
                                    {mediaUrls.length > 1 && (
                                      <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 bg-black/55 rounded-lg p-1">
                                        {mediaUrls.slice(0, 4).map((_, idx) => (
                                          <button
                                            key={idx}
                                            type="button"
                                            onClick={() =>
                                              setSelectedPhotoByAd((prev) => ({
                                                ...prev,
                                                [key]: idx,
                                              }))
                                            }
                                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                              photoIdx === idx
                                                ? 'bg-[#16845B] text-white'
                                                : 'text-white/80'
                                            }`}
                                          >
                                            #{idx + 1}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                                  <div className="space-y-1.5">
                                    <a
                                      href={ad.evidenceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="font-bold text-sm text-[#17211D] hover:text-[#16845B] line-clamp-2"
                                    >
                                      {ad.title}
                                    </a>
                                    <div className="flex items-center justify-between py-1.5 px-3 rounded-xl bg-[#F6F7F3] border border-[#E2E7E4]">
                                      <strong className="text-sm text-[#123D32]">
                                        {ad.askingRent > 0
                                          ? formatNaira(ad.askingRent)
                                          : 'Price on Advert'}
                                      </strong>
                                      <span className="text-[11px] font-bold text-[#16845B]">
                                        {ad.bedrooms} Bed · {ad.propertyType}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[#4A5550] flex items-center gap-1">
                                      <MapPin className="w-3 h-3 text-[#16845B] shrink-0" />
                                      <span className="truncate">
                                        {ad.neighbourhood}, {ad.cityOrLga}, {ad.state}
                                      </span>
                                    </div>
                                    {ad.aiSummary && (
                                      <p className="text-[11px] text-[#2F3A35] bg-[#FAFBF9] border border-[#E2E7E4] rounded-xl p-2.5 line-clamp-3">
                                        {ad.aiSummary}
                                      </p>
                                    )}
                                  </div>

                                  <div className="pt-2 border-t border-[#E2E7E4] flex items-center justify-between">
                                    <span className="font-mono text-[10px] text-[#65716B]">
                                      {ad.sourceName}
                                    </span>
                                    <a
                                      href={ad.evidenceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#123D32] hover:bg-[#16845B] text-white text-[10.5px] font-bold"
                                    >
                                      View Ad <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {tel && (
                      <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#4A5550] font-mono">
                        <span className="inline-flex items-center gap-1 font-bold text-[#123D32]">
                          <Cpu className="w-3 h-3 text-[#16845B]" /> {tel.modelUsed}
                        </span>
                        <span>
                          {(tel.totalTokens ?? 0).toLocaleString()} tok ·{' '}
                          {Number(tel.estimatedCostNgn || 0) === 0
                            ? '₦0.00'
                            : `₦${Number(tel.estimatedCostNgn || 0).toFixed(4)}`}{' '}
                          · {(tel.elapsedMs ?? 0).toLocaleString()}ms
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>
        </div>

        {/* ChatGPT-Style Centered Rounded Bottom Composer */}
        <div className="px-4 sm:px-6 pb-3.5 pt-2 bg-white">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuery();
            }}
            className={`mx-auto w-full rounded-3xl border border-[#D8DFDC] focus-within:border-[#16845B] bg-[#FAFBF9] shadow-xs p-3 flex items-end gap-2 transition-all duration-300 ${
              sidebarOpen ? 'max-w-3xl' : 'max-w-4xl'
            }`}
          >
            <textarea
              rows={2}
              value={queryInput}
              disabled={running}
              onChange={(e) => setQueryInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitQuery();
                }
              }}
              placeholder="Message Super Admin AI Test Ground (remembers multi-turn context — e.g. 'only show the ones under ₦9.5m')…"
              className="flex-1 resize-none bg-transparent outline-none px-2 py-1 text-xs sm:text-sm"
            />
            <button
              type="submit"
              disabled={running || !queryInput.trim()}
              className="w-9 h-9 rounded-full bg-[#123D32] hover:bg-[#16845B] disabled:bg-[#D8DFDC] text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      <ImageSlideLightbox
        open={lightboxState.open}
        images={lightboxState.images}
        initialIndex={lightboxState.initialIndex}
        title={lightboxState.title}
        subtitle={lightboxState.subtitle}
        sourceUrl={lightboxState.sourceUrl}
        onClose={() => setLightboxState((prev) => ({ ...prev, open: false }))}
      />
      {warningDialogNode}
    </div>
  );
};
