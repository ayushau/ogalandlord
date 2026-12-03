import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, FLAT_GLOSS, formatNaira } from '../../theme/colors';
import { NIGERIA_STATES } from '../../constants/nigeriaStates';
import { mobileApiFetch } from '../../lib/api';
import { MobileMarkdownStream } from '../../components/MobileMarkdownStream';
import {
  StateSelectorDropdown,
  openExternalUrlSafely,
} from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  AiInlineChartCard,
  AppIcon,
  EmptyStateCard,
  FormField,
  ImageLightboxModal,
  PickerModalField,
  PrimaryButton,
  ReadAloudButton,
  SecondaryButton,
  StatusBadge,
} from '../../design-system/DesignSystem';

interface AiPendingTenantMessage {
  approvalId: string;
  organisationId: string;
  tenantId: string;
  tenantUserId?: string | null;
  tenantName: string;
  tenantEmail: string;
  tenantPhone?: string | null;
  propertyName?: string | null;
  apartment?: string | null;
  channels: string[];
  subject: string;
  body: string;
  status: string;
  createdAtUtc?: string;
}

interface AiTurn {
  id: string;
  question: string;
  reply: string;
  followUpPrompts?: string[];
  recommendedAds?: any[];
  charts?: any[];
  pendingApprovals?: AiPendingTenantMessage[];
  askedAt: string;
}

interface AiThread {
  id: string;
  title: string;
  turns: AiTurn[];
  updatedAt: string;
}

/**
 * 1. LANDLORD CONVERSATIONAL PORTFOLIO AI ASSISTANT (BR-LLD-009)
 * Multi-thread per organisation · Brief/Simple vs Detailed · Include Charts (Donut/Bar) · Anonymised Peer Benchmarking
 */
export const LandlordAiWorkspaceView: React.FC<{
  organisationId: string | null;
  initialPrompt?: { text: string; stamp: number } | null;
}> = ({ organisationId, initialPrompt }) => {
  const { fs } = usePreferences();
  const [threads, setThreads] = useState<AiThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [threadModalOpen, setThreadModalOpen] = useState(false);
  const [responseStyle, setResponseStyle] = useState<'simple' | 'analysis'>('simple');
  const [includeCharts, setIncludeCharts] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [latestTurnId, setLatestTurnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [userTyping, setUserTyping] = useState(false);
  const [approvalStates, setApprovalStates] = useState<
    Record<
      string,
      {
        subject: string;
        body: string;
        channels: string[];
        status: string;
        submitting?: boolean;
        error?: string | null;
        results?: { channel: string; delivered: boolean; detail: string }[];
      }
    >
  >({});
  const promptRef = useRef('');
  const askLockRef = useRef(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  promptRef.current = prompt;

  const getApprovalState = (draft: AiPendingTenantMessage) =>
    approvalStates[draft.approvalId] || {
      subject: draft.subject,
      body: draft.body,
      channels: Array.isArray(draft.channels) && draft.channels.length > 0 ? draft.channels : ['Email', 'DirectChat', 'Notification'],
      status: draft.status || 'PendingApproval',
      submitting: false,
      error: null,
      results: [],
    };

  const patchApprovalState = (
    draft: AiPendingTenantMessage,
    patch: Partial<{
      subject: string;
      body: string;
      channels: string[];
      status: string;
      submitting: boolean;
      error: string | null;
      results: { channel: string; delivered: boolean; detail: string }[];
    }>
  ) => {
    setApprovalStates((prev) => ({
      ...prev,
      [draft.approvalId]: {
        ...(prev[draft.approvalId] || {
          subject: draft.subject,
          body: draft.body,
          channels: draft.channels || ['Email', 'DirectChat', 'Notification'],
          status: draft.status || 'PendingApproval',
        }),
        ...patch,
      },
    }));
  };

  const approveTenantMessage = async (draft: AiPendingTenantMessage) => {
    const st = getApprovalState(draft);
    if (!st.channels.length) {
      patchApprovalState(draft, { error: 'Select at least one channel.' });
      return;
    }
    if (!st.body.trim()) {
      patchApprovalState(draft, { error: 'Message body cannot be empty.' });
      return;
    }
    patchApprovalState(draft, { submitting: true, error: null });
    try {
      const res = await mobileApiFetch<any>(`/ai/approvals/${draft.approvalId}/approve`, {
        method: 'POST',
        body: {
          subject: st.subject.trim(),
          body: st.body.trim(),
          channels: st.channels,
          organisationId: draft.organisationId,
          tenantId: draft.tenantId,
        },
      });
      patchApprovalState(draft, {
        submitting: false,
        status: res?.status || 'ApprovedAndSent',
        results: Array.isArray(res?.results) ? res.results : [],
        error: null,
      });
    } catch (err: any) {
      patchApprovalState(draft, {
        submitting: false,
        error: err?.message || 'Failed to send approved message.',
      });
    }
  };

  const rejectTenantMessage = async (draft: AiPendingTenantMessage) => {
    patchApprovalState(draft, { submitting: true, error: null });
    try {
      await mobileApiFetch<any>(`/ai/approvals/${draft.approvalId}/reject`, {
        method: 'POST',
        body: {
          organisationId: draft.organisationId,
          tenantId: draft.tenantId,
        },
      });
      patchApprovalState(draft, {
        submitting: false,
        status: 'Rejected',
        error: null,
      });
    } catch (err: any) {
      patchApprovalState(draft, {
        submitting: false,
        error: err?.message || 'Failed to cancel draft.',
      });
    }
  };

  const storageKey = `ogl_ll_ai_threads_v2:${organisationId || 'default'}`;

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        if (raw) {
          const parsed: AiThread[] = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setThreads(parsed);
            setActiveThreadId(parsed[0].id);
            return;
          }
        }
      } catch {}
      const fresh: AiThread = {
        id: `ll-th-${Date.now()}`,
        title: 'Portfolio Insights',
        turns: [],
        updatedAt: new Date().toISOString(),
      };
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
    })();
  }, [storageKey]);

  useEffect(() => {
    if (initialPrompt && initialPrompt.stamp > 0 && initialPrompt.text.trim()) {
      askPortfolioAi(initialPrompt.text.trim());
    }
  }, [initialPrompt?.stamp]);

  const persistThreads = async (next: AiThread[]) => {
    setThreads(next);
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify(next.slice(0, 15)));
    } catch {}
  };

  const createNewThread = async () => {
    const tNew: AiThread = {
      id: `ll-th-${Date.now()}`,
      title: `Conversation ${threads.length + 1}`,
      turns: [],
      updatedAt: new Date().toISOString(),
    };
    await persistThreads([tNew, ...threads]);
    setActiveThreadId(tNew.id);
    setThreadModalOpen(false);
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  const askPortfolioAi = async (overrideMsg?: string) => {
    const q = (overrideMsg ?? promptRef.current).trim();
    if (!q || !organisationId || !activeThread || askLockRef.current) return;
    askLockRef.current = true;
    promptRef.current = '';
    setPrompt('');
    setUserTyping(false);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    setError(null);
    setLoading(true);
    try {
      const history = activeThread.turns.slice(-6).flatMap((turn) => [
        { role: 'user', content: turn.question },
        { role: 'assistant', content: turn.reply },
      ]);

      const res = await mobileApiFetch<any>('/ai/chat', {
        method: 'POST',
        organisationId,
        body: {
          assistantDomain: 'Landlord',
          message: q,
          organisationId,
          history,
          responseStyle,
          includeCharts,
        },
      });

      const turnId = `turn-${Date.now()}`;
      const newTurn: AiTurn = {
        id: turnId,
        question: q,
        reply: res?.replyMarkdown || 'No response available.',
        followUpPrompts: Array.isArray(res?.followUpPrompts) ? res.followUpPrompts : [],
        charts: Array.isArray(res?.charts) ? res.charts : [],
        recommendedAds: Array.isArray(res?.recommendedAds) ? res.recommendedAds : [],
        pendingApprovals: Array.isArray(res?.pendingApprovals) ? res.pendingApprovals : [],
        askedAt: new Date().toISOString(),
      };
      setLatestTurnId(turnId);

      const updatedThread: AiThread = {
        ...activeThread,
        title: activeThread.turns.length === 0 ? q.slice(0, 38) : activeThread.title,
        turns: [...activeThread.turns, newTurn],
        updatedAt: new Date().toISOString(),
      };
      await persistThreads([
        updatedThread,
        ...threads.filter((x) => x.id !== activeThread.id),
      ]);
    } catch (err: any) {
      setError(err.message || 'Unable to reach your portfolio assistant right now.');
    } finally {
      askLockRef.current = false;
      setLoading(false);
    }
  };

  if (threadModalOpen) {
    return (
      <View style={{ gap: 12 }}>
        <View style={styles.headerBetween}>
          <SecondaryButton
            icon="arrow-left"
            label="Back"
            onPress={() => setThreadModalOpen(false)}
          />
          <PrimaryButton
            icon="plus"
            label="New Thread"
            onPress={() => {
              createNewThread();
              setThreadModalOpen(false);
            }}
          />
        </View>
        <View style={styles.aiReplyCard}>
          <View style={styles.headerBetween}>
            <Text style={[styles.heading, { fontSize: fs(17) }]}>Conversation Threads</Text>
            <TouchableOpacity
              onPress={() => {
                Alert.alert(
                  'Clear AI History',
                  'Delete all saved Landlord AI conversation threads on this device?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear All',
                      style: 'destructive',
                      onPress: async () => {
                        const fresh: AiThread = {
                          id: `ll-th-${Date.now()}`,
                          title: 'New Conversation',
                          turns: [],
                          updatedAt: new Date().toISOString(),
                        };
                        await AsyncStorage.removeItem(storageKey).catch(() => {});
                        await persistThreads([fresh]);
                        setActiveThreadId(fresh.id);
                        setThreadModalOpen(false);
                      },
                    },
                  ]
                );
              }}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
                backgroundColor: '#FEF2F2',
                borderWidth: 1,
                borderColor: '#FECACA',
              }}
            >
              <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: '#B42318' }}>
                🗑 Clear History
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
            Select an existing AI thread or start a new portfolio conversation.
          </Text>
          <View style={{ gap: 8, marginTop: 8 }}>
            {threads.map((th) => (
              <TouchableOpacity
                key={th.id}
                onPress={() => {
                  setActiveThreadId(th.id);
                  setThreadModalOpen(false);
                }}
                style={[
                  styles.compCard,
                  th.id === activeThreadId && { borderColor: COLORS.emerald, borderWidth: 1.5 },
                ]}
              >
                <Text style={{ fontWeight: '800', fontSize: fs(14), color: COLORS.charcoal }}>
                  {th.title}
                </Text>
                <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                  {th.turns.length} message{th.turns.length === 1 ? '' : 's'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {/* Header & Thread Switcher */}
      <View style={styles.headerBetween}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppIcon name="cpu" size={18} color={COLORS.forest} />
            <Text style={[styles.heading, { fontSize: fs(18) }]}>Landlord AI Assistant</Text>
          </View>
          <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
            Portfolio analytics, tenant bills, repairs &amp; peer benchmarks
          </Text>
        </View>
        <SecondaryButton
          icon="layers"
          label={`Threads (${threads.length})`}
          onPress={() => setThreadModalOpen(true)}
        />
      </View>

      {/* Response Style (Brief/Simple vs Detailed) + Include Charts Toggle */}
      <View style={styles.controlsCard}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <TouchableOpacity
            onPress={() => setResponseStyle('simple')}
            style={[
              styles.styleChip,
              responseStyle === 'simple' && styles.styleChipActive,
            ]}
          >
            <Text style={styles.styleChipText}>Brief / Simple</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setResponseStyle('analysis')}
            style={[
              styles.styleChip,
              responseStyle === 'analysis' && styles.styleChipActive,
            ]}
          >
            <Text style={styles.styleChipText}>Detailed Analysis</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.headerBetween}>
          <Text style={{ flex: 1, fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
            Include Inline Donut &amp; Bar Charts
          </Text>
          <Switch
            value={includeCharts}
            onValueChange={setIncludeCharts}
            trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
          />
        </View>
      </View>

      {/* Quick Portfolio, Tenant Bills, Repairs & Benchmark Prompts */}
      <View style={{ gap: 6, width: '100%' }}>
        {[
          'How much bills have my tenants paid in the last 6 months?',
          'Analyse my repairs and total repair costs',
          'Which apartments are vacant?',
          'Who owes rent?',
          'Compare my occupancy, rent & service charges with peer landlords',
        ].map((q) => (
          <TouchableOpacity
            key={q}
            onPress={() => askPortfolioAi(q)}
            style={styles.promptPill}
          >
            <Text style={{ flex: 1, flexShrink: 1, fontSize: fs(12), fontWeight: '600', color: COLORS.forest }}>
              {q}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {error ? (
        <View style={styles.errCard}>
          <Text style={{ color: '#9F2D2D', fontWeight: '700', fontSize: fs(12.5) }}>
            {error}
          </Text>
        </View>
      ) : null}

      {/* Conversation Turns */}
      {(activeThread?.turns || []).map((turn) => (
        <View key={turn.id} style={{ gap: 8, width: '100%' }}>
          <View style={styles.userPromptBubble}>
            <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: fs(13.5) }}>
              {turn.question}
            </Text>
          </View>

          <View style={styles.aiReplyCard}>
            <View style={styles.headerBetween}>
              <StatusBadge label="Portfolio Intelligence" tone="success" icon="cpu" />
              <ReadAloudButton speechText={turn.reply} />
            </View>
            {(() => {
              const rawReply = turn.reply || '';
              const nextStepsMatch = rawReply.match(
                /(^|\n)(###\s*(?:Next\s+Steps|Key\s+Takeaways\s*&\s*Next\s+Steps)\b[\s\S]*)$/i
              );
              const hasCharts = (turn.charts || []).length > 0;
              const mainBody =
                hasCharts && nextStepsMatch
                  ? rawReply.slice(0, nextStepsMatch.index).trim()
                  : rawReply;
              const nextStepsBody =
                hasCharts && nextStepsMatch ? nextStepsMatch[2].trim() : '';

              return (
                <>
                  <MobileMarkdownStream content={mainBody} animate={false} />

                  {/* Inline Donut / Bar Charts — placed right after Direct Answer & Analysis */}
                  {(turn.charts || []).map((ch, i) => (
                    <AiInlineChartCard key={i} chart={ch} />
                  ))}

                  {/* Next Steps — rendered after Charts and right above tied Follow-Up Questions */}
                  {nextStepsBody ? (
                    <MobileMarkdownStream content={nextStepsBody} animate={false} />
                  ) : null}
                </>
              );
            })()}

            {/* Public Market Comparable Links if returned */}
            {(turn.recommendedAds || []).length > 0 ? (
              <View style={{ gap: 8, marginTop: 8 }}>
                <Text style={styles.microLabel}>PUBLIC MARKET COMPARABLES</Text>
                {(turn.recommendedAds || []).slice(0, 4).map((ad: any) => (
                  <TouchableOpacity
                    key={ad.id}
                    onPress={() => openExternalUrlSafely(ad.evidenceUrl)}
                    style={styles.compCard}
                  >
                    <Text style={{ fontWeight: '800', fontSize: fs(13), color: COLORS.forest }}>
                      {ad.title}
                    </Text>
                    <Text style={{ fontSize: fs(12), color: COLORS.charcoal }}>
                      {formatNaira(ad.askingRent)} · {ad.location} · {ad.sourceName}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {/* Human-in-the-Loop Tenant Outreach Approval Cards */}
            {(turn.pendingApprovals || []).length > 0 ? (
              <View style={{ gap: 10, marginTop: 8 }}>
                {(turn.pendingApprovals || []).map((draft) => {
                  const st = getApprovalState(draft);
                  const isPending = st.status === 'PendingApproval';
                  const isApproved = st.status === 'ApprovedAndSent';
                  const isRejected = st.status === 'Rejected';
                  const channelOptions = [
                    { key: 'Email', label: 'Email' },
                    { key: 'DirectChat', label: 'Direct Chat' },
                    { key: 'Notification', label: 'Notification' },
                  ];
                  return (
                    <View
                      key={draft.approvalId}
                      style={{
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: isApproved ? '#A7DFC0' : isRejected ? '#D8DFDB' : '#F0D38A',
                        backgroundColor: isApproved ? '#EEF8F2' : isRejected ? '#F6F7F6' : '#FFFDF5',
                        padding: 12,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.forest, flex: 1 }}>
                          TENANT OUTREACH APPROVAL REQUIRED
                        </Text>
                        <View
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 999,
                            backgroundColor: isApproved ? COLORS.deepGreen : isRejected ? '#65716B' : '#F59E0B',
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: fs(10), fontWeight: '800' }}>
                            {isApproved ? 'Approved & Sent' : isRejected ? 'Cancelled' : 'Awaiting Approval'}
                          </Text>
                        </View>
                      </View>

                      <Text style={{ fontSize: fs(12), color: COLORS.charcoal }}>
                        To: <Text style={{ fontWeight: '800' }}>{draft.tenantName}</Text>
                        {draft.tenantEmail ? ` (${draft.tenantEmail})` : ''}
                        {draft.propertyName
                          ? ` • ${draft.propertyName}${draft.apartment ? ` — ${draft.apartment}` : ''}`
                          : ''}
                      </Text>

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {channelOptions.map((opt) => {
                          const active = st.channels.includes(opt.key);
                          return (
                            <TouchableOpacity
                              key={opt.key}
                              disabled={!isPending || st.submitting}
                              onPress={() => {
                                const next = active
                                  ? st.channels.filter((c) => c !== opt.key)
                                  : [...st.channels, opt.key];
                                patchApprovalState(draft, { channels: next, error: null });
                              }}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 6,
                                borderWidth: 1,
                                borderColor: active ? COLORS.forest : '#CDD6D1',
                                backgroundColor: active ? COLORS.forest : '#FFFFFF',
                                opacity: !isPending || st.submitting ? 0.65 : 1,
                              }}
                            >
                              <Text style={{ fontSize: fs(11), fontWeight: '700', color: active ? '#FFFFFF' : COLORS.charcoal }}>
                                {active ? '✓ ' : '+ '}
                                {opt.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      <View style={{ gap: 4 }}>
                        <Text style={{ fontSize: fs(10.5), fontWeight: '800', color: '#5B6862' }}>SUBJECT</Text>
                        <TextInput
                          editable={isPending && !st.submitting}
                          value={st.subject}
                          onChangeText={(txt) => patchApprovalState(draft, { subject: txt })}
                          style={{
                            borderWidth: 1,
                            borderColor: '#CDD6D1',
                            borderRadius: 6,
                            backgroundColor: isPending ? '#FFFFFF' : '#F3F5F4',
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            fontSize: fs(12),
                            color: '#102820',
                          }}
                        />
                      </View>

                      <View style={{ gap: 4 }}>
                        <Text style={{ fontSize: fs(10.5), fontWeight: '800', color: '#5B6862' }}>MESSAGE BODY</Text>
                        <TextInput
                          editable={isPending && !st.submitting}
                          multiline
                          numberOfLines={4}
                          value={st.body}
                          onChangeText={(txt) => patchApprovalState(draft, { body: txt })}
                          style={{
                            borderWidth: 1,
                            borderColor: '#CDD6D1',
                            borderRadius: 6,
                            backgroundColor: isPending ? '#FFFFFF' : '#F3F5F4',
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            fontSize: fs(12),
                            color: '#102820',
                            minHeight: 84,
                            textAlignVertical: 'top',
                          }}
                        />
                      </View>

                      {st.error ? (
                        <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: '#B42318' }}>{st.error}</Text>
                      ) : null}

                      {isPending ? (
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                          <TouchableOpacity
                            disabled={st.submitting}
                            onPress={() => approveTenantMessage(draft)}
                            style={{
                              flex: 1,
                              backgroundColor: COLORS.deepGreen,
                              paddingVertical: 10,
                              borderRadius: 7,
                              alignItems: 'center',
                              opacity: st.submitting ? 0.6 : 1,
                            }}
                          >
                            <Text style={{ color: '#FFFFFF', fontSize: fs(12), fontWeight: '800' }}>
                              {st.submitting ? 'Sending...' : 'Approve & Send'}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={st.submitting}
                            onPress={() => rejectTenantMessage(draft)}
                            style={{
                              paddingHorizontal: 14,
                              paddingVertical: 10,
                              borderRadius: 7,
                              borderWidth: 1,
                              borderColor: '#CDD6D1',
                              backgroundColor: '#FFFFFF',
                              alignItems: 'center',
                              opacity: st.submitting ? 0.6 : 1,
                            }}
                          >
                            <Text style={{ color: '#4C5A54', fontSize: fs(12), fontWeight: '700' }}>Reject</Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}

                      {isApproved && Array.isArray(st.results) && st.results.length > 0 ? (
                        <View style={{ gap: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#C9E7D6' }}>
                          {st.results.map((r, rIdx) => (
                            <Text
                              key={`${r.channel}-${rIdx}`}
                              style={{
                                fontSize: fs(11.5),
                                color: r.delivered ? '#075B3D' : '#B45309',
                                fontWeight: '600',
                              }}
                            >
                              {r.delivered ? '✓' : '⚠'} {r.channel}: {r.detail}
                            </Text>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Follow-Up Prompts — Full-Width Wrapping Cards (Never Clipped) */}
            {(turn.followUpPrompts || []).length > 0 ? (
              <View style={{ gap: 6, marginTop: 6, width: '100%', alignSelf: 'stretch' }}>
                {(turn.followUpPrompts || []).map((rawFp, idx) => {
                  const fp = String(rawFp || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
                  return (
                    <TouchableOpacity
                      key={idx}
                      onPress={() => askPortfolioAi(fp)}
                      style={styles.followUpChip}
                    >
                      <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.deepGreen }}>
                        ↳
                      </Text>
                      <Text
                        style={{
                          flex: 1,
                          flexShrink: 1,
                          fontSize: fs(11.5),
                          lineHeight: fs(16.5),
                          fontWeight: '700',
                          color: COLORS.deepGreen,
                        }}
                      >
                        {fp}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </View>
        </View>
      ))}

      {loading ? (
        <View style={styles.aiReplyCard}>
          <ActivityIndicator size="small" color={COLORS.emerald} />
          <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
            Reviewing your authorised portfolio records…
          </Text>
        </View>
      ) : null}

      {/* Composer */}
      <View style={styles.composerRow}>
        <TextInput
          value={prompt}
          onChangeText={(txt) => {
            promptRef.current = txt;
            setPrompt(txt);
          }}
          returnKeyType="send"
          blurOnSubmit={false}
          onSubmitEditing={() => {
            void askPortfolioAi();
          }}
          onKeyPress={(e: any) => {
            if (
              Platform.OS === 'web' &&
              e.nativeEvent?.key === 'Enter' &&
              !e.nativeEvent?.shiftKey
            ) {
              e.preventDefault?.();
              void askPortfolioAi();
            }
          }}
          placeholder="Ask about bills paid, repair costs, arrears, or vacancies…"
          placeholderTextColor={COLORS.mutedText}
          style={[styles.composerInput, { fontSize: fs(13.5) }]}
        />
        <TouchableOpacity
          onPress={() => {
            void askPortfolioAi();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.75}
          disabled={loading || !prompt.trim()}
          style={[styles.askBtn, (!prompt.trim() || loading) && { opacity: 0.5 }]}
          accessibilityLabel="Send message to AI assistant"
        >
          <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(13.5) }}>Send</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

/**
 * 2. TENANT AI HOUSE-HUNTING ASSISTANT (BR-TNT-009)
 * Dual Nigerian State Selector (in Header AND Composer) · Multi-Thread · Matched Property Cards · Lightbox
 */
export const TenantAiHouseHuntingView: React.FC<{
  userId: string;
  initialSearchPrompt?: { text: string; stamp: number } | null;
  onOpenCredits: () => void;
}> = ({ userId, initialSearchPrompt, onOpenCredits }) => {
  const { fs } = usePreferences();
  const [selectedState, setSelectedState] = useState<string>('');
  const [threads, setThreads] = useState<AiThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [threadModalOpen, setThreadModalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [latestTurnId, setLatestTurnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [userTyping, setUserTyping] = useState(false);
  const queryRef = useRef('');
  const searchLockRef = useRef(false);
  const hhTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  queryRef.current = query;
  const [creditBalance, setCreditBalance] = useState<number | null>(null);
  const [lightboxImgs, setLightboxImgs] = useState<Array<{ url: string; caption?: string }>>([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const storageKey = `ogl_tn_ai_threads_v2:${userId}`;

  useEffect(() => {
    mobileApiFetch<any>('/ai-credits/my-wallet')
      .then((w) => setCreditBalance(Number(w?.balanceCredits ?? 0)))
      .catch(() => {});

    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        if (raw) {
          const parsed: AiThread[] = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setThreads(parsed);
            setActiveThreadId(parsed[0].id);
            return;
          }
        }
      } catch {}
      const fresh: AiThread = {
        id: `hh-th-${Date.now()}`,
        title: 'My Property Search',
        turns: [],
        updatedAt: new Date().toISOString(),
      };
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
    })();
  }, [storageKey]);

  useEffect(() => {
    if (initialSearchPrompt && initialSearchPrompt.stamp > 0 && initialSearchPrompt.text.trim()) {
      runSearch(initialSearchPrompt.text.trim());
    }
  }, [initialSearchPrompt?.stamp]);

  const saveThreads = async (next: AiThread[]) => {
    setThreads(next);
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify(next.slice(0, 15)));
    } catch {}
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  const runSearch = async (overrideText?: string) => {
    const q = (overrideText ?? queryRef.current).trim();
    if (!q || !activeThread || searchLockRef.current) return;
    searchLockRef.current = true;
    queryRef.current = '';
    setQuery('');
    setUserTyping(false);
    if (hhTypingTimerRef.current) clearTimeout(hhTypingTimerRef.current);
    setError(null);
    setSearching(true);
    try {
      const history = activeThread.turns.slice(-6).flatMap((turn) => [
        { role: 'user', content: turn.question },
        { role: 'assistant', content: turn.reply },
      ]);

      const res = await mobileApiFetch<any>('/ai/chat', {
        method: 'POST',
        body: {
          assistantDomain: 'HouseHunting',
          message: q,
          state: selectedState || 'ALL',
          history,
        },
      });

      const turnId = `hh-turn-${Date.now()}`;
      const newTurn: AiTurn = {
        id: turnId,
        question: q,
        reply: res?.replyMarkdown || 'Search complete.',
        followUpPrompts: Array.isArray(res?.followUpPrompts) ? res.followUpPrompts : [],
        recommendedAds: Array.isArray(res?.recommendedAds) ? res.recommendedAds : [],
        askedAt: new Date().toISOString(),
      };
      setLatestTurnId(turnId);

      const updated: AiThread = {
        ...activeThread,
        title: activeThread.turns.length === 0 ? q.slice(0, 38) : activeThread.title,
        turns: [...activeThread.turns, newTurn],
        updatedAt: new Date().toISOString(),
      };
      await saveThreads([updated, ...threads.filter((x) => x.id !== activeThread.id)]);

      if (res?.remainingCredits != null) {
        setCreditBalance(Number(res.remainingCredits));
      } else {
        mobileApiFetch<any>('/ai-credits/my-wallet')
          .then((w) => setCreditBalance(Number(w?.balanceCredits ?? 0)))
          .catch(() => {});
      }
    } catch (err: any) {
      setError(err.message || 'Unable to complete property search.');
    } finally {
      searchLockRef.current = false;
      setSearching(false);
    }
  };

  if (lightboxOpen) {
    return (
      <ImageLightboxModal
        visible
        images={lightboxImgs}
        onClose={() => setLightboxOpen(false)}
      />
    );
  }

  if (threadModalOpen) {
    return (
      <View style={{ gap: 12 }}>
        <View style={styles.headerBetween}>
          <SecondaryButton
            icon="arrow-left"
            label="Back"
            onPress={() => setThreadModalOpen(false)}
          />
          <PrimaryButton
            icon="plus"
            label="New Search"
            onPress={async () => {
              const tNew: AiThread = {
                id: `hh-th-${Date.now()}`,
                title: `Search ${threads.length + 1}`,
                turns: [],
                updatedAt: new Date().toISOString(),
              };
              await saveThreads([tNew, ...threads]);
              setActiveThreadId(tNew.id);
              setThreadModalOpen(false);
            }}
          />
        </View>
        <View style={styles.aiReplyCard}>
          <View style={styles.headerBetween}>
            <Text style={[styles.heading, { fontSize: fs(17) }]}>Saved Search Threads</Text>
            <TouchableOpacity
              onPress={() => {
                Alert.alert(
                  'Clear AI Search History',
                  'Delete all saved AI house-hunting threads on this device?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear All',
                      style: 'destructive',
                      onPress: async () => {
                        const fresh: AiThread = {
                          id: `hh-th-${Date.now()}`,
                          title: 'House Search 1',
                          turns: [],
                          updatedAt: new Date().toISOString(),
                        };
                        await AsyncStorage.removeItem(storageKey).catch(() => {});
                        await saveThreads([fresh]);
                        setActiveThreadId(fresh.id);
                        setThreadModalOpen(false);
                      },
                    },
                  ]
                );
              }}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
                backgroundColor: '#FEF2F2',
                borderWidth: 1,
                borderColor: '#FECACA',
              }}
            >
              <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: '#B42318' }}>
                🗑 Clear History
              </Text>
            </TouchableOpacity>
          </View>
          <View style={{ gap: 8, marginTop: 8 }}>
            {threads.map((th) => (
              <TouchableOpacity
                key={th.id}
                onPress={() => {
                  setActiveThreadId(th.id);
                  setThreadModalOpen(false);
                }}
                style={[
                  styles.compCard,
                  th.id === activeThreadId && { borderColor: COLORS.emerald, borderWidth: 1.5 },
                ]}
              >
                <Text style={{ fontWeight: '800', fontSize: fs(14), color: COLORS.charcoal }}>
                  {th.title}
                </Text>
                <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                  {th.turns.length} search turn{th.turns.length === 1 ? '' : 's'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      {/* AI HEADER WITH NIGERIAN STATE SELECTOR (#1 of 2 Required Placements — BR-TNT-009) */}
      <View style={styles.aiHeaderCard}>
        <View style={styles.headerBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { fontSize: fs(18), color: COLORS.white }]}>
              🤖 AI House Hunting
            </Text>
            <Text style={{ fontSize: fs(11.5), color: COLORS.lightMint }}>
              Strict State lock · Verified rentals &amp; partner listings
            </Text>
          </View>
          <TouchableOpacity onPress={onOpenCredits} style={styles.creditBadgeBtn}>
            <Text style={{ fontWeight: '800', color: COLORS.deepGreen, fontSize: fs(11.5) }}>
              🪙 {creditBalance != null ? `${creditBalance.toFixed(1)} cr` : 'Credits'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.headerBetween}>
          <StateSelectorDropdown
            value={selectedState}
            onChange={setSelectedState}
            allowAllStates
            allStatesLabel="All States (Auto-Detect)"
          />
          <TouchableOpacity
            onPress={() => setThreadModalOpen(true)}
            style={styles.threadPillLight}
          >
            <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(12) }}>
              🗂️ Searches ({threads.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Starter Natural-Language Examples */}
      {(activeThread?.turns || []).length === 0 ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.microLabel}>TAP AN EXAMPLE OR TYPE BELOW</Text>
          {[
            'Find a two-bedroom apartment in Ikeja under ₦3 million annually.',
            'Show me three-bedroom houses around Lekki Phase 1.',
            'I need a self-contained apartment close to a major road in Abuja.',
          ].map((ex) => (
            <TouchableOpacity key={ex} onPress={() => runSearch(ex)} style={styles.compCard}>
              <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.forest }}>
                🔎 "{ex}"
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {error ? (
        <View style={styles.errCard}>
          <Text style={{ color: '#9F2D2D', fontWeight: '700', fontSize: fs(12.5) }}>
            ⚠ {error}
          </Text>
          {error.toLowerCase().includes('credit') ? (
            <PrimaryButton
              label="Top Up AI Credits"
              onPress={onOpenCredits}
              style={{ marginTop: 8 }}
            />
          ) : null}
        </View>
      ) : null}

      {/* Conversation & Matched Property Cards */}
      {(activeThread?.turns || []).map((turn) => (
        <View key={turn.id} style={{ gap: 10 }}>
          <View style={styles.userPromptBubble}>
            <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: fs(13.5) }}>
              {turn.question}
            </Text>
          </View>

          <View style={styles.aiReplyCard}>
            <MobileMarkdownStream
              content={turn.reply}
              animate={false}
            />

            {/* Matched Property Cards with Gallery Lightbox, Match %, Rent, Beds/Baths, Facilities & Source Link */}
            {(turn.recommendedAds || []).map((ad: any) => {
              const imgs: string[] =
                Array.isArray(ad.mediaUrls) && ad.mediaUrls.length > 0
                  ? ad.mediaUrls
                  : ad.coverImageUrl
                    ? [ad.coverImageUrl]
                    : [];
              return (
                <View key={ad.id} style={styles.matchCard}>
                  {imgs.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => {
                        setLightboxImgs(imgs.map((u) => ({ url: u, caption: ad.title })));
                        setLightboxOpen(true);
                      }}
                    >
                      <Image
                        source={{ uri: imgs[0] }}
                        style={styles.matchImg}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.headerBetween}>
                    <StatusBadge
                      label={`${ad.matchScorePercent || 92}% Match`}
                      tone="success"
                      icon="★"
                    />
                    {ad.priceClassification ? (
                      <StatusBadge label={ad.priceClassification} tone="info" icon="⚖️" />
                    ) : null}
                  </View>

                  <Text style={{ fontSize: fs(15), fontWeight: '800', color: COLORS.charcoal }}>
                    {ad.title}
                  </Text>
                  <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                    📍 {ad.location}
                  </Text>
                  <Text style={{ fontSize: fs(17), fontWeight: '900', color: COLORS.forest }}>
                    {formatNaira(ad.askingRent)} / yr
                  </Text>
                  <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.charcoal }}>
                    🛏️ {ad.bedrooms} Bed · 🚿 {ad.bathrooms} Bath
                    {ad.floorAreaSqm ? ` · ${ad.floorAreaSqm} sqm` : ''}
                  </Text>

                  {Array.isArray(ad.facilities) && ad.facilities.length > 0 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                      {ad.facilities.slice(0, 5).map((f: string, idx: number) => (
                        <Text key={idx} style={styles.facilityChip}>
                          • {f}
                        </Text>
                      ))}
                    </View>
                  ) : null}

                  {ad.evidenceUrl ? (
                    <SecondaryButton
                      label={`🔗 View Verified Source (${ad.sourceName || 'Listing'})`}
                      onPress={() => openExternalUrlSafely(ad.evidenceUrl)}
                    />
                  ) : null}
                </View>
              );
            })}

            {(turn.followUpPrompts || []).length > 0 ? (
              <View style={{ gap: 6, width: '100%', alignSelf: 'stretch' }}>
                {(turn.followUpPrompts || []).map((fp, i) => (
                  <TouchableOpacity
                    key={i}
                    onPress={() => runSearch(fp)}
                    style={styles.followUpChip}
                  >
                    <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.deepGreen }}>
                      ↳
                    </Text>
                    <Text
                      style={{
                        flex: 1,
                        flexShrink: 1,
                        fontSize: fs(11.5),
                        lineHeight: fs(16.5),
                        fontWeight: '700',
                        color: COLORS.deepGreen,
                      }}
                    >
                      {fp}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>
        </View>
      ))}

      {searching ? (
        <View style={styles.aiReplyCard}>
          <ActivityIndicator size="small" color={COLORS.emerald} />
          <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
            Searching verified homes{selectedState ? ` in ${selectedState}` : ''} and checking local rents…
          </Text>
        </View>
      ) : null}

      {/* SEARCH COMPOSER WITH NIGERIAN STATE SELECTOR (#2 of 2 Required Placements — BR-TNT-009) */}
      <View style={styles.composerCard}>
        <View style={styles.headerBetween}>
          <Text style={styles.microLabel}>STATE FILTER LOCK</Text>
          <StateSelectorDropdown
            value={selectedState}
            onChange={setSelectedState}
            allowAllStates
            allStatesLabel="All States (Auto-Detect)"
            compact
          />
        </View>
        <View style={styles.composerRow}>
          <TextInput
            value={query}
            onChangeText={(txt) => {
              queryRef.current = txt;
              setQuery(txt);
            }}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={() => {
              void runSearch();
            }}
            onKeyPress={(e: any) => {
              if (
                Platform.OS === 'web' &&
                e.nativeEvent?.key === 'Enter' &&
                !e.nativeEvent?.shiftKey
              ) {
                e.preventDefault?.();
                void runSearch();
              }
            }}
            placeholder="Describe bedrooms, house type, estate & max rent…"
            placeholderTextColor={COLORS.mutedText}
            style={[styles.composerInput, { fontSize: fs(14) }]}
          />
          <TouchableOpacity
            onPress={() => {
              void runSearch();
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.75}
            disabled={searching || !query.trim()}
            style={[styles.askBtn, (!query.trim() || searching) && { opacity: 0.5 }]}
            accessibilityLabel="Send house hunting query"
          >
            <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(13.5) }}>
              Send
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

/**
 * 3. VERIFIED RENTAL DIRECTORY & STANDALONE FAIR-RENT CHECKER (BR-TNT-010)
 */
export const TenantDirectoryAndFairRentView: React.FC<{
  initialMode?: 'directory' | 'fair_rent';
}> = ({ initialMode = 'directory' }) => {
  const { fs } = usePreferences();
  const [mode, setMode] = useState<'directory' | 'fair_rent'>(initialMode);

  // Directory Filters (Keyword, State, Min Bedrooms, Max Annual Rent)
  const [keyword, setKeyword] = useState('');
  const [dirState, setDirState] = useState('');
  const [minBeds, setMinBeds] = useState('');
  const [maxRent, setMaxRent] = useState('');
  const [listings, setListings] = useState<any[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [lightboxImgs, setLightboxImgs] = useState<Array<{ url: string; caption?: string }>>([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Fair-Rent Checker Inputs & Output
  const [frState, setFrState] = useState('Lagos');
  const [frLga, setFrLga] = useState('Eti-Osa');
  const [frLgaOptions, setFrLgaOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [frNeighbourhood, setFrNeighbourhood] = useState('Lekki Phase 1');
  const [frBedrooms, setFrBedrooms] = useState('2');
  const [frQuotedRent, setFrQuotedRent] = useState('3500000');
  const [evaluating, setEvaluating] = useState(false);
  const [valuationResult, setValuationResult] = useState<any | null>(null);
  const [frError, setFrError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const loadListings = async () => {
    setLoadingDir(true);
    try {
      const params = new URLSearchParams();
      if (keyword.trim()) params.set('query', keyword.trim());
      if (dirState.trim()) params.set('state', dirState.trim());
      if (minBeds.trim()) params.set('minBedrooms', minBeds.trim());
      if (maxRent.trim()) params.set('maxRent', maxRent.trim());
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await mobileApiFetch<any>(`/listings${qs}`, { skipAuth: true });
      setListings(Array.isArray(res?.items) ? res.items : []);
    } finally {
      setLoadingDir(false);
    }
  };

  const loadFairRentLgas = async (stName: string) => {
    try {
      const data = await mobileApiFetch<any>(
        `/lookups/states/${encodeURIComponent(stName)}/lgas`,
        { skipAuth: true }
      );
      const list = Array.isArray(data?.lgas) ? data.lgas : [];
      setFrLgaOptions(list.map((l: any) => ({ value: l.name, label: l.name })));
      if (list.length > 0 && !list.some((l: any) => l.name === frLga)) {
        setFrLga(list[0].name);
      }
    } catch {}
  };

  useEffect(() => {
    loadListings();
    loadFairRentLgas('Lagos');
  }, []);

  const handleEvaluateFairRent = async () => {
    if (!frState || !frNeighbourhood.trim() || !(Number(frQuotedRent) > 0)) {
      setFrError('Please enter State, City/LGA, Neighbourhood, and Quoted Annual Rent.');
      return;
    }
    setFrError(null);
    setEvaluating(true);
    try {
      const res = await mobileApiFetch<any>('/valuations/evaluate', {
        method: 'POST',
        skipAuth: true,
        body: {
          state: frState,
          cityOrLga: frLga.trim() || frState,
          neighbourhood: frNeighbourhood.trim(),
          propertyType: 'FlatApartment',
          condition: 'Good',
          furnishing: 'SemiFurnished',
          bedrooms: Number(frBedrooms) || 2,
          bathrooms: Number(frBedrooms) || 2,
          askingRent: Number(frQuotedRent),
          rentFrequency: 'Annual',
        },
      });
      setValuationResult(res);
    } catch (err: any) {
      setFrError(err.message || 'Could not evaluate rent right now.');
    } finally {
      setEvaluating(false);
    }
  };

  const formatClassificationDisplay = (cls?: string) => {
    if (cls === 'Moderate') return 'Fair / Moderate';
    if (cls === 'VeryHigh') return 'Very High';
    if (cls === 'InsufficientData') return 'Insufficient Data';
    return cls || 'Insufficient Data';
  };

  if (lightboxOpen) {
    return (
      <ImageLightboxModal
        visible
        images={lightboxImgs}
        onClose={() => setLightboxOpen(false)}
      />
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity
          onPress={() => setMode('directory')}
          style={[styles.styleChip, mode === 'directory' && styles.styleChipActive]}
        >
          <Text style={styles.styleChipText}>🏘️ Verified Rentals</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setMode('fair_rent')}
          style={[styles.styleChip, mode === 'fair_rent' && styles.styleChipActive]}
        >
          <Text style={styles.styleChipText}>⚖️ Fair-Rent Checker</Text>
        </TouchableOpacity>
      </View>

      {mode === 'directory' ? (
        <>
          <View style={styles.controlsCard}>
            <FormField
              label="Keyword / Estate / Area"
              value={keyword}
              onChangeText={setKeyword}
              placeholder="e.g. Orchid, Ikeja, Maitama…"
            />
            <View style={styles.headerBetween}>
              <StateSelectorDropdown
                value={dirState}
                onChange={setDirState}
                allowAllStates
                allStatesLabel="All States"
              />
              <View style={{ flex: 1 }}>
                <FormField
                  label="Min Beds"
                  value={minBeds}
                  onChangeText={setMinBeds}
                  keyboardType="numeric"
                  placeholder="2"
                />
              </View>
            </View>
            <FormField
              label="Maximum Annual Rent (₦)"
              value={maxRent}
              onChangeText={setMaxRent}
              keyboardType="numeric"
              placeholder="e.g. 5000000"
            />
            <PrimaryButton icon="🔎" label="Filter Rentals" onPress={loadListings} />
          </View>

          {loadingDir ? (
            <ActivityIndicator size="large" color={COLORS.emerald} />
          ) : listings.length === 0 ? (
            <EmptyStateCard
              icon="🏘️"
              title="No Matching Verified Rentals"
              message="Try clearing a filter or use AI House Hunting to search wider partner portals."
            />
          ) : (
            listings.map((item) => {
              const imgs: string[] = Array.isArray(item.images) ? item.images : item.coverImage ? [item.coverImage] : [];
              return (
                <View key={item.id} style={styles.matchCard}>
                  {imgs.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => {
                        setLightboxImgs(imgs.map((u) => ({ url: u, caption: item.title })));
                        setLightboxOpen(true);
                      }}
                    >
                      <Image source={{ uri: imgs[0] }} style={styles.matchImg} resizeMode="cover" />
                    </TouchableOpacity>
                  ) : null}
                  <View style={styles.headerBetween}>
                    <StatusBadge
                      label={item.isVerifiedSource ? 'Verified Landlord' : 'Listed Property'}
                      tone="success"
                    />
                    {item.valuation?.classification ? (
                      <StatusBadge
                        label={formatClassificationDisplay(item.valuation.classification)}
                        tone="info"
                        icon="⚖️"
                      />
                    ) : null}
                  </View>
                  <Text style={{ fontSize: fs(15.5), fontWeight: '800', color: COLORS.charcoal }}>
                    {item.title}
                  </Text>
                  <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                    📍 {item.neighbourhood}, {item.cityOrLga}, {item.state}
                  </Text>
                  <Text style={{ fontSize: fs(18), fontWeight: '900', color: COLORS.forest }}>
                    {formatNaira(item.askingRent)} / {item.rentFrequency}
                  </Text>
                  <Text style={{ fontSize: fs(12), color: COLORS.charcoal }}>
                    🛏️ {item.bedrooms} Bed · 🚿 {item.bathrooms} Bath · 🚽 {item.toilets} Toilet
                  </Text>
                </View>
              );
            })
          )}
        </>
      ) : (
        /* STANDALONE FAIR-RENT CHECKER (BR-TNT-010) */
        <View style={{ gap: 12 }}>
          <View style={styles.controlsCard}>
            <Text style={[styles.heading, { fontSize: fs(17) }]}>
              ⚖️ Check If a Quoted Rent Is Fair
            </Text>
            <PickerModalField
              label="Nigerian State"
              value={frState}
              options={NIGERIA_STATES.map((s) => ({ value: s, label: s }))}
              searchable
              onSelect={(st) => {
                setFrState(st);
                loadFairRentLgas(st);
              }}
            />

            {frLgaOptions.length > 0 ? (
              <PickerModalField
                label="City / Local Government Area (LGA)"
                value={frLga}
                options={frLgaOptions}
                searchable
                onSelect={setFrLga}
              />
            ) : (
              <FormField label="City / LGA" value={frLga} onChangeText={setFrLga} />
            )}

            <FormField
              label="Neighbourhood / Estate"
              value={frNeighbourhood}
              onChangeText={setFrNeighbourhood}
              placeholder="e.g. Lekki Phase 1 or Ikeja GRA"
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <FormField
                  label="Bedroom Count"
                  value={frBedrooms}
                  onChangeText={setFrBedrooms}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1.5 }}>
                <FormField
                  label="Quoted Annual Rent (₦)"
                  value={frQuotedRent}
                  onChangeText={setFrQuotedRent}
                  keyboardType="numeric"
                />
              </View>
            </View>

            {frError ? (
              <Text style={{ color: COLORS.error, fontWeight: '700', fontSize: fs(12.5) }}>
                ⚠ {frError}
              </Text>
            ) : null}

            <PrimaryButton
              label="Check Rent Fairness →"
              loading={evaluating}
              onPress={handleEvaluateFairRent}
            />
          </View>

          {valuationResult ? (
            <View style={styles.aiReplyCard}>
              <View style={styles.headerBetween}>
                <StatusBadge
                  label={formatClassificationDisplay(valuationResult.classification)}
                  tone={
                    valuationResult.classification === 'Low' ||
                    valuationResult.classification === 'Moderate'
                      ? 'success'
                      : valuationResult.classification === 'InsufficientData'
                        ? 'neutral'
                        : 'warning'
                  }
                  icon="⚖️"
                />
                <ReadAloudButton
                  speechText={`Classification: ${formatClassificationDisplay(valuationResult.classification)}. ${valuationResult.groundedExplanation || ''}`}
                />
              </View>

              {valuationResult.classification === 'InsufficientData' ? (
                <Text style={{ fontSize: fs(13.5), color: COLORS.charcoal, lineHeight: 20 }}>
                  We currently have insufficient verified comparable samples in this exact micro-area to quote a reliable benchmark without guessing.
                </Text>
              ) : (
                <View style={styles.compCard}>
                  <Text style={styles.microLabel}>LOCAL BENCHMARK SUMMARY</Text>
                  <Text style={{ fontSize: fs(16), fontWeight: '900', color: COLORS.forest }}>
                    Local Median Rent: {formatNaira(valuationResult.benchmarkMedianRent)} / yr
                  </Text>
                  <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
                    Fair Rent Range: {formatNaira(valuationResult.estimatedRangeLow)} –{' '}
                    {formatNaira(valuationResult.estimatedRangeHigh)}
                  </Text>
                </View>
              )}

              {/* Explicit Distinction Between Asking-Rent vs Verified Completed Rentals */}
              <View style={styles.basisNotice}>
                <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.deepGreen }}>
                  📌 Evidence Basis:{' '}
                  {valuationResult.priceBasis === 'VerifiedTransactionRent'
                    ? 'Verified Completed Tenancy Transactions'
                    : valuationResult.priceBasis === 'MixedMarketEvidence'
                      ? 'Combined Verified Completed Tenancies + Advertised Asking Rents'
                      : 'Advertised Asking-Rent Benchmarks (Final agreed rents may negotiate lower)'}
                </Text>
                <Text style={{ fontSize: fs(11.5), color: COLORS.slate, marginTop: 2 }}>
                  Sample size: {valuationResult.comparableSampleCount ?? 0} comparable properties
                </Text>
              </View>

              {valuationResult.groundedExplanation ? (
                <Text style={{ fontSize: fs(13.5), color: COLORS.charcoal, lineHeight: 20 }}>
                  {valuationResult.groundedExplanation}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  headerBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heading: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  microLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    letterSpacing: 0.4,
  },
  controlsCard: {
    padding: 14,
    gap: 10,
    ...FLAT_GLOSS.card,
  },
  styleChip: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.subCard,
    borderRadius: 12,
  },
  styleChipActive: {
    ...FLAT_GLOSS.pillActive,
    borderRadius: 12,
  },
  styleChipText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.forest,
  },
  promptPill: {
    width: '100%',
    maxWidth: '100%',
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    ...FLAT_GLOSS.pill,
  },
  errCard: {
    backgroundColor: COLORS.errorBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.error,
    padding: 12,
  },
  userPromptBubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...FLAT_GLOSS.darkHero,
    borderRadius: 16,
  },
  aiReplyCard: {
    padding: 14,
    gap: 8,
    ...FLAT_GLOSS.card,
  },
  compCard: {
    padding: 12,
    gap: 3,
    ...FLAT_GLOSS.subCard,
  },
  followUpChip: {
    width: '100%',
    maxWidth: '100%',
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    ...FLAT_GLOSS.pillActive,
    borderRadius: 6,
  },
  composerCard: {
    padding: 12,
    gap: 8,
    ...FLAT_GLOSS.card,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    paddingHorizontal: 13,
    color: COLORS.charcoal,
    ...FLAT_GLOSS.input,
  },
  askBtn: {
    minHeight: 46,
    flexShrink: 0,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.primaryButton,
  },
  aiHeaderCard: {
    padding: 15,
    gap: 10,
    ...FLAT_GLOSS.darkHero,
  },
  creditBadgeBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    justifyContent: 'center',
    ...FLAT_GLOSS.pillActive,
    borderRadius: 10,
  },
  threadPillLight: {
    minHeight: 38,
    paddingHorizontal: 12,
    justifyContent: 'center',
    ...FLAT_GLOSS.darkHeaderPill,
    borderRadius: 10,
  },
  matchCard: {
    padding: 13,
    gap: 7,
    marginTop: 4,
    ...FLAT_GLOSS.subCard,
  },
  matchImg: {
    width: '100%',
    height: 165,
    borderRadius: 12,
  },
  facilityChip: {
    fontSize: 11.5,
    color: COLORS.deepGreen,
    fontWeight: '700',
    backgroundColor: COLORS.softMint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  basisNotice: {
    backgroundColor: COLORS.softMint,
    borderRadius: 14,
    padding: 11,
    borderWidth: 1,
    borderColor: COLORS.lightMint,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 61, 50, 0.54)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
});
