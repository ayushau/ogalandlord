import React, { useEffect, useState } from 'react';
import {
  Bot,
  Cpu,
  Database,
  Edit3,
  ExternalLink,
  Globe,
  History,
  PauseCircle,
  PlayCircle,
  Plug,
  Plus,
  Power,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { ModalErrorAlert, formatErrorMessage } from '@shared-ui/StatusBanner';
import { AdminDataTable, Select2Single } from './AdminDataTable';

interface DataConnectorsSetupProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  states: any[];
  onBanner: (msg: string) => void;
  onOpenAiTestGround?: () => void;
}

const CONNECTOR_TYPES = [
  { value: 'ApprovedPortalApi', label: 'Approved Portal API / Web Scraper' },
  { value: 'PartnerApi', label: 'Partner Rental Portal' },
  { value: 'LicensedFeed', label: 'Licensed Rental Syndication Feed' },
  { value: 'AgencyJsonFeed', label: 'Agency JSON Feed' },
  { value: 'AgencyXmlFeed', label: 'Agency XML / RSS Feed' },
  { value: 'AgencyCsvFeed', label: 'Agency CSV Batch Feed' },
];

const EXTRACTION_MODES = [
  { value: 'ApprovedPortalFeed', label: 'Live AI Web Search & HTML/JSON-LD Scraper' },
  { value: 'PartnerJsonApi', label: 'Partner JSON REST API + AI Normaliser' },
  { value: 'PublicRssXmlFeed', label: 'Public RSS / XML + AI Extractor' },
  { value: 'StructuredCatalogSync', label: 'Next.js / Structured DOM AI Scraper' },
];

export const DataConnectorsSetup: React.FC<DataConnectorsSetupProps> = ({
  adminFetch,
  onBanner,
  onOpenAiTestGround,
}) => {
  const [activeTab, setActiveTab] = useState<'connectors' | 'history'>('connectors');
  const [loading, setLoading] = useState(true);

  const [connectorData, setConnectorData] = useState<any>({
    summary: null,
    availableOllamaModels: [],
    connectors: [],
    snapshots: [],
  });

  // Add / Edit Data Connector Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [editingConnector, setEditingConnector] = useState<any | null>(null);
  const [form, setForm] = useState({
    name: '',
    code: '',
    connectorType: 'ApprovedPortalApi',
    endpointOrFeedPath: '',
    permissionStatus: 'ApprovedAuthorised',
    licenseReference: '',
    attributionRequirement: '',
    retentionDaysLimit: 90,
    rateLimitRequestsPerMinute: 60,
    isRealtimeVerified: false,
    extractionMode: 'ApprovedPortalFeed',
    syncIntervalMinutes: 360,
    maxRecordsPerSync: 40,
    targetStatesCsv: 'All 36 States + FCT',
    extractionEnabled: true,
    isEnabled: true,
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const connRes = await adminFetch<any>('/admin/connectors');
      setConnectorData({
        summary: connRes?.summary || null,
        availableOllamaModels: connRes?.availableOllamaModels || [],
        connectors: connRes?.connectors || [],
        snapshots: connRes?.snapshots || [],
      });
    } catch (err: any) {
      onBanner(err.message || 'Unable to load AI House-Hunting Data Connectors.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openCreateModal = () => {
    setModalError(null);
    setEditingConnector(null);
    setForm({
      name: '',
      code: '',
      connectorType: 'ApprovedPortalApi',
      endpointOrFeedPath: 'https://',
      permissionStatus: 'ApprovedAuthorised',
      licenseReference: `AI-HH-SYND-${new Date().getFullYear()}`,
      attributionRequirement: '',
      retentionDaysLimit: 90,
      rateLimitRequestsPerMinute: 60,
      isRealtimeVerified: true,
      extractionMode: 'ApprovedPortalFeed',
      syncIntervalMinutes: 360,
      maxRecordsPerSync: 40,
      targetStatesCsv: 'All 36 States + FCT',
      extractionEnabled: true,
      isEnabled: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (c: any) => {
    setModalError(null);
    setEditingConnector(c);
    setForm({
      name: c.source?.name || '',
      code: c.source?.code || '',
      connectorType: c.source?.connectorType || 'ApprovedPortalApi',
      endpointOrFeedPath: c.endpointOrFeedPath || '',
      permissionStatus: c.source?.permissionStatus || 'ApprovedAuthorised',
      licenseReference: c.source?.licenseReference || '',
      attributionRequirement: c.source?.attributionRequirement || '',
      retentionDaysLimit: c.source?.retentionDaysLimit ?? 90,
      rateLimitRequestsPerMinute: c.source?.rateLimitRequestsPerMinute ?? 60,
      isRealtimeVerified: Boolean(c.source?.isRealtimeVerified),
      extractionMode: c.extractionMode || 'ApprovedPortalFeed',
      syncIntervalMinutes: c.syncIntervalMinutes ?? 360,
      maxRecordsPerSync: c.maxRecordsPerSync ?? 40,
      targetStatesCsv: c.targetStatesCsv || 'All 36 States + FCT',
      extractionEnabled: c.extractionEnabled !== false,
      isEnabled: !c.isDisabled,
    });
    setModalOpen(true);
  };

  const handleSaveConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const payload = {
        ...form,
        attributionRequirement: form.attributionRequirement || form.name,
      };

      if (editingConnector) {
        await adminFetch(`/admin/connectors/${editingConnector.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onBanner(`Updated AI house-hunting connector "${form.name}".`);
      } else {
        await adminFetch('/admin/connectors', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onBanner(`Created AI house-hunting connector "${form.name}".`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: any) {
      setModalError(
        formatErrorMessage(err, 'Unable to save AI data connector configuration.')
      );
    }
  };

  const handleToggleExtraction = async (c: any) => {
    try {
      const nextState = !c.extractionEnabled;
      await adminFetch(`/admin/connectors/${c.id}/extraction`, {
        method: 'PATCH',
        body: JSON.stringify({ extractionEnabled: nextState }),
      });
      onBanner(
        nextState
          ? `Background AI web scraping ENABLED for "${c.source?.name}".`
          : `Background AI web scraping DISABLED for "${c.source?.name}".`
      );
      await loadAll();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to toggle data connector extraction state.'));
    }
  };

  const handleToggleConnector = async (c: any) => {
    try {
      const nextDisabled = !c.isDisabled;
      await adminFetch(`/admin/connectors/${c.id}/toggle?disabled=${nextDisabled}`, {
        method: 'POST',
      });
      onBanner(
        nextDisabled
          ? `Connector "${c.source?.name}" disabled (excluded from background AI House-Hunting).`
          : `Connector "${c.source?.name}" enabled for background AI House-Hunting.`
      );
      await loadAll();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to toggle data connector status.'));
    }
  };

  const summary = connectorData.summary;

  return (
    <div className="space-y-6 tabular-nums">
      {/* Scope Guard Banner: Data Connectors Governance */}
      <div className="rounded-2xl bg-[#123D32] text-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="space-y-1 max-w-3xl">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#16845B] text-[10.5px] font-extrabold uppercase tracking-wider">
            <Bot className="w-3.5 h-3.5" /> Authorised AI Data Connectors · Governance &amp; Schedule
          </div>
          <h2 className="text-base sm:text-lg font-extrabold">
            Background AI House-Hunting Data Connectors Configuration
          </h2>
          <p className="text-xs text-emerald-100/85 leading-relaxed">
            Manage authorised rental portals, background sync intervals, retention limits, and
            extraction switches. To interactively test natural-language search queries, select an
            LLM, monitor real-time scraping progress, and inspect match scores, open the{' '}
            <strong>AI Test Ground</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenAiTestGround && (
            <ActionButton variant="mint" size="sm" onClick={onOpenAiTestGround}>
              <Sparkles className="w-3.5 h-3.5" /> Open AI Test Ground
            </ActionButton>
          )}
          <ActionButton variant="outline" size="sm" loadingText="Refreshing…" onClick={loadAll}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </ActionButton>
          <ActionButton variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-3.5 h-3.5" /> New Data Connector
          </ActionButton>
        </div>
      </div>

      {/* Top Executive KPI Cards */}
      {summary && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
            <div className="text-xs text-[#65716B] flex items-center justify-between">
              <span>Configured AI Connectors</span>
              <Plug className="w-4 h-4 text-[#16845B]" />
            </div>
            <div className="text-2xl font-extrabold text-[#17211D]">{summary.totalConnectors}</div>
            <div className="text-[11px] text-[#65716B]">
              {summary.activeConnectors} Enabled ·{' '}
              {summary.totalConnectors - summary.activeConnectors} Disabled
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
            <div className="text-xs text-[#65716B] flex items-center justify-between">
              <span>Live Scraping Enabled</span>
              <Globe className="w-4 h-4 text-[#16845B]" />
            </div>
            <div className="text-2xl font-extrabold text-[#16845B]">
              {summary.extractionEnabledCount}
            </div>
            <div className="text-[11px] text-[#65716B]">
              {summary.extractionPausedCount} connector(s) with scraping paused/off
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
            <div className="text-xs text-[#65716B] flex items-center justify-between">
              <span>AI Engines Detected</span>
              <Cpu className="w-4 h-4 text-[#16845B]" />
            </div>
            <div className="text-lg font-extrabold text-[#123D32]">
              OpenAI{' '}
              {(connectorData.availableOllamaModels || []).length > 0 && '+ Ollama'}
            </div>
            <div className="text-[11px] text-[#65716B] truncate">
              {(connectorData.availableOllamaModels || []).length > 0
                ? `Local Ollama: ${connectorData.availableOllamaModels.join(', ')}`
                : 'OpenAI gpt-4o-mini / gpt-5-nano Ready'}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
            <div className="text-xs text-[#65716B]">Verified Indexed AI Pool</div>
            <div className="text-2xl font-extrabold text-[#17211D]">
              {summary.activePublicRentalsAvailable}
            </div>
            <div className="text-[11px] text-[#65716B]">
              Real scraped adverts indexed for background AI matching
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="inline-flex flex-wrap rounded-xl bg-white p-1.5 border border-[#E2E7E4]">
        <button
          onClick={() => setActiveTab('connectors')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
            activeTab === 'connectors'
              ? 'bg-[#123D32] text-white shadow-xs'
              : 'text-[#4A5550] hover:text-[#17211D]'
          }`}
        >
          <Database className="w-3.5 h-3.5" /> Connector Setup (
          {(connectorData.connectors || []).length})
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
            activeTab === 'history'
              ? 'bg-[#123D32] text-white shadow-xs'
              : 'text-[#4A5550] hover:text-[#17211D]'
          }`}
        >
          <History className="w-3.5 h-3.5" /> Background Sync Logs (
          {(connectorData.snapshots || []).length})
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: DATA CONNECTORS SETUP & EXTRACTION TOGGLES                     */}
      {/* ===================================================================== */}
      {activeTab === 'connectors' && (
        <AdminDataTable
          title="AI House-Hunting Data Connectors Setup"
          subtitle="Configure rental portals and enable or pause background AI data extraction."
          loading={loading}
          data={connectorData.connectors || []}
          rowKey={(c: any) => c.id}
          defaultPageSize={10}
          exportFilename="ogalandlord-ai-data-connectors"
          searchPlaceholder="Search connector name, code, portal URL, target states, or license…"
          select2Filters={[
            {
              key: 'connectorType',
              label: 'Connector Type',
              placeholder: 'All Connector Types',
              getValue: (c: any) => c.source?.connectorType || 'Unknown',
            },
            {
              key: 'extractionState',
              label: 'Data Extraction',
              placeholder: 'All Extraction States',
              getValue: (c: any) =>
                c.isInternalFirstParty
                  ? 'First-Party Live'
                  : c.extractionEnabled && !c.isDisabled
                  ? 'Extraction Enabled'
                  : 'Extraction Disabled',
            },
            {
              key: 'connectorStatus',
              label: 'Connector Status',
              placeholder: 'All Connector Statuses',
              getValue: (c: any) => (c.isDisabled ? 'Disabled' : 'Enabled'),
            },
          ]}
          columns={[
            {
              key: 'name',
              header: 'Connector & Target Portal URL',
              accessor: (c: any) => c.source?.name || c.connectorImplementationKey,
              searchText: (c: any) =>
                `${c.source?.name || ''} ${c.source?.code || ''} ${c.endpointOrFeedPath || ''} ${
                  c.source?.licenseReference || ''
                }`,
              render: (c: any) => (
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-sm text-[#17211D]">{c.source?.name}</span>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#F6F7F3] border border-[#E2E7E4] text-[#123D32]">
                      {c.source?.code}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#16845B] font-mono flex items-center gap-1">
                    {c.endpointOrFeedPath?.startsWith('http') ? (
                      <a
                        href={c.endpointOrFeedPath}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:underline inline-flex items-center gap-1"
                      >
                        {c.endpointOrFeedPath} <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span>{c.endpointOrFeedPath}</span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-[#65716B]">
                    Indexed Pool: <strong>{c.activeRentalsCount || 0}</strong> · Retention:{' '}
                    {c.source?.retentionDaysLimit}d
                  </div>
                </div>
              ),
            },
            {
              key: 'schedule',
              header: 'Background AI Schedule & Scope',
              accessor: (c: any) => c.syncIntervalMinutes ?? 360,
              searchText: (c: any) => `${c.extractionMode} ${c.targetStatesCsv}`,
              render: (c: any) => (
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#17211D]">{c.extractionMode}</div>
                  <div className="text-[11px] text-[#65716B]">
                    Every <strong>{c.syncIntervalMinutes}m</strong> · Max{' '}
                    <strong>{c.maxRecordsPerSync}</strong>/run
                  </div>
                  <div className="text-[10.5px] text-[#123D32] truncate max-w-[220px]">
                    States: {c.targetStatesCsv}
                  </div>
                </div>
              ),
            },
            {
              key: 'extraction',
              header: 'Data Extraction',
              accessor: (c: any) =>
                c.isInternalFirstParty
                  ? 'First-Party'
                  : c.extractionEnabled
                  ? 'Enabled'
                  : 'Disabled',
              render: (c: any) =>
                c.isInternalFirstParty ? (
                  <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 text-[11px] font-bold">
                    Direct Landlord Live
                  </span>
                ) : (
                  <ActionButton
                    variant={c.extractionEnabled && !c.isDisabled ? 'mint' : 'outline'}
                    size="xs"
                    loadingText="Updating…"
                    onClick={() => handleToggleExtraction(c)}
                  >
                    {c.extractionEnabled && !c.isDisabled ? (
                      <>
                        <PlayCircle className="w-3.5 h-3.5 text-[#16845B]" /> Extraction ON
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5 text-amber-600" /> Extraction OFF
                      </>
                    )}
                  </ActionButton>
                ),
            },
            {
              key: 'status',
              header: 'Connector Status',
              accessor: (c: any) => (c.isDisabled ? 'Disabled' : 'Enabled'),
              render: (c: any) => (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    c.isDisabled
                      ? 'bg-red-50 text-[#C94B4B]'
                      : 'bg-[#E9F6EE] text-[#16845B]'
                  }`}
                >
                  {c.isDisabled ? 'Disabled' : c.healthStatus || 'Healthy'}
                </span>
              ),
            },
            {
              key: 'actions',
              header: 'Actions',
              headerClassName: 'text-right',
              cellClassName: 'text-right',
              sortable: false,
              render: (c: any) => (
                <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(c)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-[11px] font-semibold cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3 text-[#123D32]" /> Setup
                  </button>

                  {!c.isInternalFirstParty && (
                    <ActionButton
                      variant={c.isDisabled ? 'primary' : 'danger'}
                      size="xs"
                      loadingText="…"
                      onClick={() => handleToggleConnector(c)}
                    >
                      <Power className="w-3 h-3" />
                      {c.isDisabled ? 'Enable' : 'Disable'}
                    </ActionButton>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* ===================================================================== */}
      {/* TAB 2: BACKGROUND DISCOVERY SYNC LOGS                                 */}
      {/* ===================================================================== */}
      {activeTab === 'history' && (
        <AdminDataTable
          title="Background AI Discovery Sync Snapshots"
          subtitle="Audit history of live web-scraped connector sync passes indexed for AI House-Hunting."
          loading={loading}
          data={connectorData.snapshots || []}
          rowKey={(s: any) => s.id}
          defaultPageSize={10}
          exportFilename="ogalandlord-ai-connector-sync-logs"
          searchPlaceholder="Search connector name or sync summary…"
          select2Filters={[
            {
              key: 'sourceName',
              label: 'Data Connector',
              placeholder: 'All Connectors',
              getValue: (s: any) => s.sourceName,
            },
          ]}
          columns={[
            {
              key: 'createdAtUtc',
              header: 'Synced At',
              accessor: (s: any) => s.createdAtUtc,
              render: (s: any) => (
                <span className="text-[#65716B]">
                  {new Date(s.createdAtUtc).toLocaleString()}
                </span>
              ),
            },
            {
              key: 'sourceName',
              header: 'Data Connector',
              accessor: (s: any) => s.sourceName,
              render: (s: any) => (
                <span className="font-bold text-[#123D32]">
                  {s.sourceName} ({s.sourceCode})
                </span>
              ),
            },
            {
              key: 'recordsRetrieved',
              header: 'Scraped',
              headerClassName: 'text-center',
              cellClassName: 'text-center font-semibold',
              accessor: (s: any) => s.recordsRetrieved,
              render: (s: any) => s.recordsRetrieved,
            },
            {
              key: 'recordsNormalised',
              header: 'Indexed for AI',
              headerClassName: 'text-center',
              cellClassName: 'text-center font-extrabold text-[#16845B]',
              accessor: (s: any) => s.recordsNormalised,
              render: (s: any) => s.recordsNormalised,
            },
            {
              key: 'duplicatesDetected',
              header: 'Duplicates Skipped',
              headerClassName: 'text-center',
              cellClassName: 'text-center text-[#65716B]',
              accessor: (s: any) => s.duplicatesDetected,
              render: (s: any) => s.duplicatesDetected,
            },
            {
              key: 'summary',
              header: 'Summary',
              accessor: (s: any) => s.summary,
              render: (s: any) => s.summary,
            },
          ]}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL: CREATE / CONFIGURE DATA CONNECTOR                              */}
      {/* ===================================================================== */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 shadow-2xl text-xs my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-[#17211D]">
                  {editingConnector
                    ? `Configure AI Data Connector — ${editingConnector.source?.name}`
                    : 'Register New Background AI House-Hunting Connector'}
                </h3>
                <p className="text-[11px] text-[#65716B]">
                  Configure target rental portal URL, background AI scrape schedule, target Nigerian
                  states, retention window, and extraction switches.
                </p>
              </div>
              <button
                onClick={() => {
                  setModalError(null);
                  setModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveConnector} className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Connector / Portal Name</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Castles Lifestyle Nigeria Lettings"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Unique Source Code</label>
                  <input
                    required
                    disabled={Boolean(editingConnector?.isInternalFirstParty)}
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="e.g. CASTLES-NG"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono uppercase disabled:bg-[#F6F7F3]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Target Rental Portal URL / Search Base URL
                </label>
                <input
                  required
                  value={form.endpointOrFeedPath}
                  onChange={(e) => setForm({ ...form, endpointOrFeedPath: e.target.value })}
                  placeholder="https://nigeriapropertycentre.com/for-rent"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <Select2Single
                  label="Connector Architecture Type"
                  allowClear={false}
                  value={form.connectorType}
                  onChange={(val) => setForm({ ...form, connectorType: val })}
                  options={CONNECTOR_TYPES}
                />
                <Select2Single
                  label="Background AI Extraction Method"
                  allowClear={false}
                  value={form.extractionMode}
                  onChange={(val) => setForm({ ...form, extractionMode: val })}
                  options={EXTRACTION_MODES}
                />
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Sync Interval (Mins)</label>
                  <input
                    type="number"
                    min={15}
                    value={form.syncIntervalMinutes}
                    onChange={(e) =>
                      setForm({ ...form, syncIntervalMinutes: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Max Ads / Sync</label>
                  <input
                    type="number"
                    min={5}
                    max={250}
                    value={form.maxRecordsPerSync}
                    onChange={(e) =>
                      setForm({ ...form, maxRecordsPerSync: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Retention (Days)</label>
                  <input
                    type="number"
                    min={7}
                    max={3650}
                    value={form.retentionDaysLimit}
                    onChange={(e) =>
                      setForm({ ...form, retentionDaysLimit: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Rate Limit / Min</label>
                  <input
                    type="number"
                    min={5}
                    max={1000}
                    value={form.rateLimitRequestsPerMinute}
                    onChange={(e) =>
                      setForm({ ...form, rateLimitRequestsPerMinute: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    Target Nigerian States (CSV or &ldquo;All 36 States + FCT&rdquo;)
                  </label>
                  <input
                    value={form.targetStatesCsv}
                    onChange={(e) => setForm({ ...form, targetStatesCsv: e.target.value })}
                    placeholder="Lagos, FCT, Rivers, Oyo, Ogun"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    License / Attribution Reference
                  </label>
                  <input
                    value={form.licenseReference}
                    onChange={(e) => setForm({ ...form, licenseReference: e.target.value })}
                    placeholder="AI-HH-SYND-2026"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              {!editingConnector?.isInternalFirstParty && (
                <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 flex flex-wrap items-center gap-6">
                  <label className="inline-flex items-center gap-2 font-bold text-[#123D32] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.extractionEnabled}
                      onChange={(e) =>
                        setForm({ ...form, extractionEnabled: e.target.checked })
                      }
                      className="accent-[#16845B]"
                    />
                    Enable Background AI Web Scraping
                  </label>

                  <label className="inline-flex items-center gap-2 font-bold text-[#17211D] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isEnabled}
                      onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })}
                      className="accent-[#16845B]"
                    />
                    Connector Active for AI House-Hunting
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E7E4]">
                <ActionButton variant="outline" onClick={() => setModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving Connector…">
                  {editingConnector ? 'Save Connector Setup' : 'Create Data Connector'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
