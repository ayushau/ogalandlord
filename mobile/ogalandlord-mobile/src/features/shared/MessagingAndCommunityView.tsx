import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as signalR from '@microsoft/signalr';
import { COLORS, formatChatTime } from '../../theme/colors';
import {
  ACCESS_TOKEN_KEY,
  getHubUrl,
  mobileApiFetch,
  resolveBackendUrl,
  uploadMobileChatAttachments,
  validateMobileChatAttachment,
} from '../../lib/api';
import { getSecureItem } from '../../lib/storage';
import {
  ChatAttachmentsList,
  MobileStagedAttachment,
  StagedAttachmentsStrip,
  TypingIndicatorRow,
  openExternalUrlSafely,
} from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  EmptyStateCard,
  PickerModalField,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from '../../design-system/DesignSystem';

export const MessagingAndCommunityView: React.FC<{
  role: 'landlord' | 'tenant';
  currentUserId: string;
  currentUserName: string;
  organisationId?: string | null;
  properties?: any[];
  activeTenancy?: any | null;
  initialConversationId?: string | null;
  onUnreadCleared?: () => void;
}> = ({
  role,
  currentUserId,
  currentUserName,
  organisationId,
  properties = [],
  activeTenancy,
  initialConversationId,
  onUnreadCleared,
}) => {
  const { fs } = usePreferences();
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'neighbours'>('all');
  const [conversations, setConversations] = useState<any[]>([]);
  const [fellowTenants, setFellowTenants] = useState<any[]>([]);
  const [selectedConv, setSelectedConv] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draftBody, setDraftBody] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<MobileStagedAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [attError, setAttError] = useState<string | null>(null);
  const [typingByConv, setTypingByConv] = useState<
    Record<string, Record<string, { name: string; expiresAt: number }>>
  >({});
  const [isLocalTyping, setIsLocalTyping] = useState(false);

  // Notification Preferences Modal (BR-SHD-008: In-App, Email, Push)
  const [prefOpen, setPrefOpen] = useState(false);
  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Landlord Community Room Property Selector
  const [roomPropId, setRoomPropId] = useState<string>('');

  const hubRef = useRef<signalR.HubConnection | null>(null);
  const selectedConvIdRef = useRef<string | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);
  const remoteTypingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localTypingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftBodyRef = useRef<string>('');
  const sendingLockRef = useRef<boolean>(false);
  const messagesScrollRef = useRef<ScrollView | null>(null);

  selectedConvIdRef.current = selectedConv?.id || null;
  draftBodyRef.current = draftBody;

  const loadConversations = async () => {
    setLoadingConvs(true);
    try {
      const list = await mobileApiFetch<any[]>('/conversations', { organisationId });
      const arr = Array.isArray(list) ? list : [];
      setConversations(arr);
      if (initialConversationId && !selectedConvIdRef.current) {
        const found = arr.find((c) => c.id === initialConversationId);
        if (found) openConversation(found);
      }
    } finally {
      setLoadingConvs(false);
    }
  };

  const loadFellowTenants = async () => {
    if (role !== 'tenant' || !activeTenancy?.id) return;
    try {
      const peers = await mobileApiFetch<any[]>(
        `/tenant-portal/fellow-tenants?tenancyId=${encodeURIComponent(activeTenancy.id)}`
      );
      setFellowTenants(Array.isArray(peers) ? peers : []);
    } catch {
      setFellowTenants([]);
    }
  };

  const loadNotificationPrefs = async () => {
    try {
      const pref = await mobileApiFetch<any>('/notifications/preferences');
      if (pref) {
        setInAppEnabled(pref.inAppEnabled !== false);
        setEmailEnabled(pref.emailEnabled !== false);
        setPushEnabled(pref.pushEnabled !== false);
      }
    } catch {}
  };

  useEffect(() => {
    loadConversations();
    loadNotificationPrefs();
    if (role === 'tenant' && activeTenancy?.id) {
      loadFellowTenants();
    }
  }, [organisationId, activeTenancy?.id, initialConversationId]);

  // Expire stale typing indicators after 4.5 seconds (BR-SHD-006)
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingByConv((prev) => {
        let changed = false;
        const next: Record<string, Record<string, { name: string; expiresAt: number }>> = {};
        for (const [cid, convMap] of Object.entries(prev)) {
          const kept: Record<string, { name: string; expiresAt: number }> = {};
          for (const [uid, entry] of Object.entries(convMap)) {
            if (entry.expiresAt > now) kept[uid] = entry;
            else changed = true;
          }
          if (Object.keys(kept).length > 0) next[cid] = kept;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => {
      clearInterval(timer);
      if (remoteTypingStopTimerRef.current) clearTimeout(remoteTypingStopTimerRef.current);
      if (localTypingStopTimerRef.current) clearTimeout(localTypingStopTimerRef.current);
    };
  }, []);

  // Connect SignalR `/hubs/communications` with graceful REST fallback
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const token = await getSecureItem(ACCESS_TOKEN_KEY);
        if (!token || !mounted) return;
        const conn = new signalR.HubConnectionBuilder()
          .withUrl(getHubUrl(), { accessTokenFactory: () => token })
          .withAutomaticReconnect()
          .configureLogging(signalR.LogLevel.None)
          .build();

        const onIncomingMessage = (payload: any) => {
          if (!mounted || !payload) return;
          const incomingConvId = String(payload.conversationId || '').toLowerCase();
          const activeConvId = String(selectedConvIdRef.current || '').toLowerCase();
          if (incomingConvId && incomingConvId === activeConvId) {
            setMessages((prev) =>
              prev.some((m) => m.id === payload.id) ? prev : [...prev, payload]
            );
            setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: true }), 80);
          }
          if (incomingConvId && payload.senderUserId) {
            setTypingByConv((prev) => {
              const existing = prev[incomingConvId];
              if (!existing || !existing[payload.senderUserId]) return prev;
              const copy = { ...existing };
              delete copy[payload.senderUserId];
              return { ...prev, [incomingConvId]: copy };
            });
          }
          loadConversations();
        };

        conn.on('ReceiveConversationMessage', onIncomingMessage);
        conn.on('ReceiveMessage', onIncomingMessage);

        conn.on('UserTyping', (payload: any) => {
          if (!mounted || !payload) return;
          const convId = String(payload.conversationId || '').toLowerCase();
          const senderId = String(payload.senderUserId || payload.userId || '');
          if (!convId || !senderId || senderId.toLowerCase() === currentUserId.toLowerCase()) {
            return;
          }
          setTypingByConv((prev) => {
            const convMap = { ...(prev[convId] || {}) };
            if (!payload.isTyping) {
              delete convMap[senderId];
            } else {
              convMap[senderId] = {
                name: payload.senderName || 'Participant',
                expiresAt: Date.now() + 4500,
              };
            }
            return { ...prev, [convId]: convMap };
          });
        });

        conn.onreconnected(() => {
          if (selectedConvIdRef.current) {
            conn.invoke('JoinConversation', selectedConvIdRef.current).catch(() => {});
          }
        });

        await conn.start();
        if (!mounted) {
          conn.stop().catch(() => {});
          return;
        }
        hubRef.current = conn;
        if (selectedConvIdRef.current) {
          conn.invoke('JoinConversation', selectedConvIdRef.current).catch(() => {});
        }
      } catch {
        // Graceful fallback to REST polling when on restricted mobile carrier networks
      }
    })();

    return () => {
      mounted = false;
      hubRef.current?.stop().catch(() => {});
      hubRef.current = null;
    };
  }, [currentUserId]);

  const sendRemoteTypingSignal = (convId: string, isTyping: boolean) => {
    if (!convId) return;
    const now = Date.now();
    if (isTyping && now - lastTypingSentAtRef.current < 1600) return;
    if (isTyping) lastTypingSentAtRef.current = now;

    const senderLabel = currentUserName?.trim() || (role === 'landlord' ? 'Landlord' : 'Tenant');
    if (hubRef.current?.state === signalR.HubConnectionState.Connected) {
      hubRef.current.invoke('SendTyping', convId, senderLabel, isTyping).catch(() => {});
    } else {
      mobileApiFetch(`/conversations/${convId}/typing`, {
        method: 'POST',
        organisationId,
        body: { isTyping, senderName: senderLabel },
      }).catch(() => {});
    }
  };

  const openConversation = async (conv: any) => {
    setSelectedConv(conv);
    setLoadingMsgs(true);
    setAttError(null);
    setIsLocalTyping(false);
    try {
      try {
        await hubRef.current?.invoke('JoinConversation', conv.id);
      } catch {}
      const list = await mobileApiFetch<any[]>(`/conversations/${conv.id}/messages`, {
        organisationId,
      });
      setMessages(Array.isArray(list) ? list : []);
      setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: false }), 90);
      // Mark conversation unread false locally & sync parent unread bell immediately
      setConversations((prev) =>
        prev.map((c) => (c.id === conv.id ? { ...c, hasUnread: false } : c))
      );
      onUnreadCleared?.();
    } finally {
      setLoadingMsgs(false);
    }
  };

  const emitTypingIndicator = (text: string) => {
    draftBodyRef.current = text;
    setDraftBody(text);
    const convId = selectedConv?.id;

    if (localTypingStopTimerRef.current) {
      clearTimeout(localTypingStopTimerRef.current);
    }
    if (remoteTypingStopTimerRef.current) {
      clearTimeout(remoteTypingStopTimerRef.current);
    }

    if (!text.trim()) {
      setIsLocalTyping(false);
      if (convId) sendRemoteTypingSignal(convId, false);
      return;
    }

    setIsLocalTyping(true);
    localTypingStopTimerRef.current = setTimeout(() => {
      setIsLocalTyping(false);
    }, 2800);

    if (!convId) return;
    sendRemoteTypingSignal(convId, true);
    remoteTypingStopTimerRef.current = setTimeout(() => {
      sendRemoteTypingSignal(convId, false);
    }, 3200);
  };

  const handlePickAttachment = async (kind: 'image' | 'pdf') => {
    setAttError(null);
    try {
      if (kind === 'image') {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.8,
        });
        if (res.canceled || !res.assets?.length) return;
        const a = res.assets[0];
        const check = validateMobileChatAttachment({
          uri: a.uri,
          name: a.fileName || `image-${Date.now()}.jpg`,
          mimeType: a.mimeType || 'image/jpeg',
          size: a.fileSize,
        });
        if (check.error) setAttError(check.error);
        else if (check.staged) setStagedAttachments((p) => [...p, check.staged!]);
      } else {
        const doc = await DocumentPicker.getDocumentAsync({
          type: ['application/pdf', 'image/*'],
          copyToCacheDirectory: true,
        });
        if (doc.canceled || !doc.assets?.length) return;
        const a = doc.assets[0];
        const check = validateMobileChatAttachment({
          uri: a.uri,
          name: a.name,
          mimeType: a.mimeType,
          size: a.size,
        });
        if (check.error) setAttError(check.error);
        else if (check.staged) setStagedAttachments((p) => [...p, check.staged!]);
      }
    } catch {
      setAttError('Unable to attach file.');
    }
  };

  const handleSendMessage = async () => {
    const convId = selectedConv?.id;
    const bodyText = draftBodyRef.current.trim();
    if (!convId || sendingLockRef.current) return;
    if (!bodyText && stagedAttachments.length === 0) return;

    sendingLockRef.current = true;
    setSending(true);
    setAttError(null);
    setIsLocalTyping(false);
    if (localTypingStopTimerRef.current) clearTimeout(localTypingStopTimerRef.current);
    if (remoteTypingStopTimerRef.current) clearTimeout(remoteTypingStopTimerRef.current);
    sendRemoteTypingSignal(convId, false);

    const filesToSend = [...stagedAttachments];
    draftBodyRef.current = '';
    setDraftBody('');
    setStagedAttachments([]);

    try {
      const uploaded =
        filesToSend.length > 0
          ? await uploadMobileChatAttachments(convId, filesToSend)
          : [];
      const created = await mobileApiFetch<any>(
        `/conversations/${convId}/messages`,
        {
          method: 'POST',
          organisationId,
          body: {
            body: bodyText,
            attachments: uploaded,
          },
        }
      );
      if (created?.id) {
        setMessages((prev) =>
          prev.some((m) => m.id === created.id) ? prev : [...prev, created]
        );
        setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: true }), 80);
      }
      await loadConversations();
    } catch (err: any) {
      draftBodyRef.current = bodyText;
      setDraftBody(bodyText);
      setStagedAttachments(filesToSend);
      setAttError(err.message || 'Could not send message.');
    } finally {
      sendingLockRef.current = false;
      setSending(false);
    }
  };

  const handleOpenSignedAttachment = async (att: any) => {
    if (!selectedConv?.id) return;
    try {
      if (att.id) {
        const signed = await mobileApiFetch<any>(
          `/conversations/${selectedConv.id}/attachments/${att.id}/url`,
          { organisationId }
        );
        const u = resolveBackendUrl(signed?.url);
        if (u) {
          await openExternalUrlSafely(u);
          return;
        }
      }
      const fallback = resolveBackendUrl(att.viewUrl || att.fileUrl);
      if (fallback) await openExternalUrlSafely(fallback);
    } catch {}
  };

  const handleJoinCommunityRoom = async (scope: 'Portfolio' | 'Property', propId?: string) => {
    try {
      const room =
        role === 'landlord'
          ? await mobileApiFetch<any>('/landlord/join-community-chatroom', {
              method: 'POST',
              organisationId,
              body: { propertyId: scope === 'Property' && propId ? propId : null },
            })
          : await mobileApiFetch<any>('/tenant-portal/join-property-chatroom', {
              method: 'POST',
              body: { tenancyId: activeTenancy?.id, scope },
            });
      await loadConversations();
      if (room?.id) await openConversation(room);
    } catch (err: any) {
      setAttError(err.message || 'Unable to open community room.');
    }
  };

  const handleStartDirectLandlordChat = async () => {
    if (!activeTenancy?.id) return;
    try {
      const conv = await mobileApiFetch<any>('/tenant-portal/message-landlord', {
        method: 'POST',
        body: { tenancyId: activeTenancy.id },
      });
      await loadConversations();
      if (conv?.id) await openConversation(conv);
    } catch (err: any) {
      setAttError(err.message || 'Unable to open landlord chat.');
    }
  };

  const handleStartPeerChat = async (peerUserId: string) => {
    if (!activeTenancy?.id) return;
    try {
      const conv = await mobileApiFetch<any>('/tenant-portal/message-peer-tenant', {
        method: 'POST',
        body: { tenancyId: activeTenancy.id, targetTenantUserId: peerUserId },
      });
      setFilterMode('all');
      await loadConversations();
      if (conv?.id) await openConversation(conv);
    } catch (err: any) {
      setAttError(err.message || 'Unable to start neighbour chat.');
    }
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    try {
      await mobileApiFetch('/notifications/preferences', {
        method: 'PUT',
        body: {
          inAppEnabled,
          emailEnabled,
          pushEnabled,
          smsEnabled: false,
          whatsappEnabled: false,
        },
      });
      setPrefOpen(false);
    } finally {
      setSavingPrefs(false);
    }
  };

  const describeConversationBadge = (convType: string) => {
    if (convType === 'PrivateLandlordTenant') {
      return { label: role === 'tenant' ? 'Management' : 'Direct Tenant', tone: 'success' as const, icon: '🏢' };
    }
    if (convType === 'GroupChatroom') {
      return { label: 'Community Room', tone: 'info' as const, icon: '🏘️' };
    }
    if (convType === 'PeerTenantChat') {
      return { label: 'Neighbour', tone: 'warning' as const, icon: '👋' };
    }
    return { label: 'Enquiry', tone: 'neutral' as const, icon: '💬' };
  };

  // DETAIL VIEW: FULL-HEIGHT CONVERSATION THREAD (Master → Detail Pattern)
  if (selectedConv) {
    const convKey = String(selectedConv.id || '').toLowerCase();
    const typingNames = Object.values(typingByConv[convKey] || {}).map((x) => x.name);
    const badge = describeConversationBadge(selectedConv.conversationType);

    return (
      <View style={styles.detailContainer}>
        <View style={styles.threadHeader}>
          <TouchableOpacity
            onPress={() => setSelectedConv(null)}
            style={styles.backBtn}
            accessibilityLabel="Back to conversation list"
          >
            <Text style={{ fontWeight: '800', color: COLORS.forest, fontSize: fs(13) }}>
              ← Back
            </Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', fontSize: fs(14.5), color: COLORS.charcoal }} numberOfLines={1}>
              {selectedConv.participantSummary || selectedConv.subject}
            </Text>
            {typingNames.length > 0 ? (
              <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.emerald, fontStyle: 'italic' }}>
                {typingNames.length === 1
                  ? `${typingNames[0]} is typing…`
                  : `${typingNames.slice(0, 2).join(' & ')} are typing…`}
              </Text>
            ) : (
              <StatusBadge label={badge.label} tone={badge.tone} icon={badge.icon} />
            )}
          </View>
        </View>

        {attError ? (
          <View style={styles.errBar}>
            <Text style={{ fontSize: fs(12), fontWeight: '700', color: '#9F2D2D' }}>
              ⚠ {attError}
            </Text>
          </View>
        ) : null}

        <ScrollView
          ref={messagesScrollRef}
          style={styles.messagesScroll}
          contentContainerStyle={{ gap: 10, padding: 12 }}
        >
          {loadingMsgs ? (
            <ActivityIndicator size="large" color={COLORS.emerald} />
          ) : messages.length === 0 ? (
            <Text style={{ textAlign: 'center', color: COLORS.slate, padding: 20, fontSize: fs(13) }}>
              Say hello! PDF documents and images up to 15 MB are supported.
            </Text>
          ) : (
            messages.map((m) => {
              const isMine = m.senderUserId === currentUserId;
              return (
                <View
                  key={m.id}
                  style={[
                    styles.bubble,
                    isMine ? styles.bubbleMine : styles.bubbleTheirs,
                  ]}
                >
                  {!isMine ? (
                    <Text style={styles.senderLabel}>{m.senderName}</Text>
                  ) : null}
                  {m.body ? (
                    <Text
                      style={{
                        fontSize: fs(14),
                        lineHeight: 20,
                        color: isMine ? COLORS.white : COLORS.charcoal,
                      }}
                    >
                      {m.body}
                    </Text>
                  ) : null}
                  <ChatAttachmentsList
                    attachments={m.attachments}
                    isMine={isMine}
                    onOpenAttachment={handleOpenSignedAttachment}
                  />
                  <Text
                    style={{
                      fontSize: 10.5,
                      marginTop: 4,
                      alignSelf: 'flex-end',
                      color: isMine ? COLORS.lightMint : COLORS.mutedText,
                    }}
                  >
                    {formatChatTime(m.createdAtUtc)}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        <TypingIndicatorRow
          names={typingNames}
          customLabel={
            typingNames.length === 0 && isLocalTyping
              ? 'Typing… · Press Enter to send'
              : undefined
          }
        />
        <StagedAttachmentsStrip
          items={stagedAttachments}
          onRemove={(id) => setStagedAttachments((p) => p.filter((x) => x.id !== id))}
        />

        {/* Composer Bar (PDF & Standard Images ≤ 15 MB Only) */}
        <View style={styles.composerBar}>
          <TouchableOpacity
            onPress={() => handlePickAttachment('image')}
            style={styles.attachBtn}
            accessibilityLabel="Attach image"
          >
            <Text style={{ fontSize: 18 }}>🖼️</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => handlePickAttachment('pdf')}
            style={styles.attachBtn}
            accessibilityLabel="Attach PDF document"
          >
            <Text style={{ fontSize: 18 }}>📎</Text>
          </TouchableOpacity>
          <TextInput
            value={draftBody}
            onChangeText={emitTypingIndicator}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={() => {
              void handleSendMessage();
            }}
            onKeyPress={(e: any) => {
              if (
                Platform.OS === 'web' &&
                e.nativeEvent?.key === 'Enter' &&
                !e.nativeEvent?.shiftKey
              ) {
                e.preventDefault?.();
                void handleSendMessage();
              }
            }}
            placeholder="Write a message…"
            placeholderTextColor={COLORS.mutedText}
            style={[styles.composerInput, { fontSize: fs(14) }]}
          />
          <TouchableOpacity
            onPress={handleSendMessage}
            disabled={sending || (!draftBody.trim() && stagedAttachments.length === 0)}
            style={[
              styles.sendBtn,
              (sending || (!draftBody.trim() && stagedAttachments.length === 0)) && {
                opacity: 0.55,
              },
            ]}
            accessibilityLabel="Send message"
          >
            <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(13.5) }}>
              {sending ? '…' : 'Send'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // MASTER VIEW: CONVERSATION LIST & COMMUNITY DIRECTORY
  const filteredConvs =
    filterMode === 'unread' ? conversations.filter((c) => c.hasUnread) : conversations;

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.headerBetween}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.heading, { fontSize: fs(19) }]}>💬 Messages &amp; Community</Text>
          <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
            PDF &amp; images up to 15 MB · Unanswered chats alert via email after 30 mins
          </Text>
        </View>
        <SecondaryButton label="🔔 Alerts" onPress={() => setPrefOpen(true)} />
      </View>

      {/* Role-Aware Quick Room Launchers */}
      {role === 'landlord' ? (
        <View style={styles.roomCard}>
          <Text style={styles.microLabel}>COMMUNITY ROOMS</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PrimaryButton
              label="🏘️ All-Portfolio Room"
              onPress={() => handleJoinCommunityRoom('Portfolio')}
              style={{ flex: 1 }}
            />
            {properties.length > 0 ? (
              <SecondaryButton
                label="🏢 Building Room"
                onPress={() => {
                  const pid = roomPropId || properties[0]?.id;
                  if (pid) handleJoinCommunityRoom('Property', pid);
                }}
                style={{ flex: 1 }}
              />
            ) : null}
          </View>
          {properties.length > 1 ? (
            <PickerModalField
              label="Building Room Target"
              value={roomPropId || properties[0]?.id}
              options={properties.map((p) => ({ value: p.id, label: p.name }))}
              onSelect={setRoomPropId}
            />
          ) : null}
        </View>
      ) : activeTenancy ? (
        <View style={styles.roomCard}>
          <Text style={styles.microLabel}>QUICK CHATS FOR {activeTenancy.unitNumber}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <PrimaryButton
              label="🏢 Message Landlord"
              onPress={handleStartDirectLandlordChat}
              style={{ flex: 1 }}
            />
            <SecondaryButton
              label="🏘️ Building Room"
              onPress={() => handleJoinCommunityRoom('Property')}
              style={{ flex: 1 }}
            />
          </View>
          <SecondaryButton
            label="🌐 All-Properties Community Room"
            onPress={() => handleJoinCommunityRoom('Portfolio')}
          />
        </View>
      ) : null}

      {/* Filter Tabs */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity
          onPress={() => setFilterMode('all')}
          style={[styles.filterBtn, filterMode === 'all' && styles.filterBtnActive]}
        >
          <Text style={styles.filterBtnText}>All ({conversations.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setFilterMode('unread')}
          style={[styles.filterBtn, filterMode === 'unread' && styles.filterBtnActive]}
        >
          <Text style={styles.filterBtnText}>
            Unread ({conversations.filter((c) => c.hasUnread).length})
          </Text>
        </TouchableOpacity>
        {role === 'tenant' && activeTenancy ? (
          <TouchableOpacity
            onPress={() => setFilterMode('neighbours')}
            style={[styles.filterBtn, filterMode === 'neighbours' && styles.filterBtnActive]}
          >
            <Text style={styles.filterBtnText}>Neighbours ({fellowTenants.length})</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {filterMode === 'neighbours' ? (
        fellowTenants.length === 0 ? (
          <EmptyStateCard
            icon="👋"
            title="No Other Active Neighbours Yet"
            message="Fellow tenants with activated portals under your landlord appear here."
          />
        ) : (
          fellowTenants.map((peer) => (
            <View key={peer.userId} style={styles.convCard}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: fs(15), fontWeight: '800', color: COLORS.charcoal }}>
                    👋 {peer.fullName}
                  </Text>
                  <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                    {peer.propertyName} — {peer.unitNumber}
                  </Text>
                </View>
                <StatusBadge
                  label={peer.isSameBuilding ? 'Same Building' : 'Neighbour'}
                  tone="warning"
                  icon="🏠"
                />
              </View>
              <SecondaryButton
                label="💬 Start Peer Chat"
                onPress={() => handleStartPeerChat(peer.userId)}
              />
            </View>
          ))
        )
      ) : loadingConvs ? (
        <ActivityIndicator size="large" color={COLORS.emerald} />
      ) : filteredConvs.length === 0 ? (
        <EmptyStateCard
          icon="💬"
          title={filterMode === 'unread' ? 'No Unread Messages' : 'No Conversations Yet'}
          message="Start a direct chat or join your building's community room above."
        />
      ) : (
        filteredConvs.map((c) => {
          const badge = describeConversationBadge(c.conversationType);
          const cTyping = Object.values(typingByConv[String(c.id || '').toLowerCase()] || {}).map(
            (x) => x.name
          );
          return (
            <TouchableOpacity
              key={c.id}
              onPress={() => openConversation(c)}
              activeOpacity={0.86}
              style={[
                styles.convCard,
                c.hasUnread && { borderColor: COLORS.emerald, backgroundColor: '#F3FCF7' },
              ]}
            >
              <View style={styles.headerBetween}>
                <Text
                  style={{ flex: 1, fontSize: fs(15), fontWeight: '800', color: COLORS.charcoal }}
                  numberOfLines={1}
                >
                  {c.participantSummary || c.subject}
                </Text>
                <StatusBadge label={badge.label} tone={badge.tone} icon={badge.icon} />
              </View>
              {cTyping.length > 0 ? (
                <Text
                  style={{ fontSize: fs(12.5), fontWeight: '700', fontStyle: 'italic', color: COLORS.emerald }}
                  numberOfLines={1}
                >
                  ✍️ {cTyping[0]} is typing…
                </Text>
              ) : (
                <Text style={{ fontSize: fs(12.5), color: COLORS.slate }} numberOfLines={2}>
                  {c.lastMessagePreview || 'Tap to open conversation'}
                </Text>
              )}
              <View style={styles.headerBetween}>
                <Text style={{ fontSize: 11, color: COLORS.mutedText }}>
                  {formatChatTime(c.lastMessageAtUtc)}
                </Text>
                {c.hasUnread ? (
                  <StatusBadge label="Unread" tone="warning" icon="●" />
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })
      )}

      {/* Notification Preferences Modal */}
      <Modal
        visible={prefOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPrefOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={[styles.heading, { fontSize: fs(17), marginBottom: 12 }]}>
              🔔 Notification Preferences
            </Text>
            {[
              ['In-App Bell Alerts', inAppEnabled, setInAppEnabled],
              ['Email Alerts (30-min unanswered chat rule)', emailEnabled, setEmailEnabled],
              ['Mobile Push Notifications', pushEnabled, setPushEnabled],
            ].map(([lbl, val, setter]: any) => (
              <View key={lbl} style={styles.prefRow}>
                <Text style={{ flex: 1, fontSize: fs(13.5), fontWeight: '700', color: COLORS.charcoal }}>
                  {lbl}
                </Text>
                <Switch
                  value={val}
                  onValueChange={setter}
                  trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
                />
              </View>
            ))}
            <PrimaryButton
              label="Save Preferences"
              loading={savingPrefs}
              onPress={handleSavePrefs}
              style={{ marginTop: 12 }}
            />
          </View>
        </View>
      </Modal>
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
  roomCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 13,
    gap: 8,
  },
  filterBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    backgroundColor: COLORS.lightMint,
    borderColor: COLORS.emerald,
  },
  filterBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.forest,
  },
  convCard: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 14,
    gap: 6,
  },
  detailContainer: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    overflow: 'hidden',
    minHeight: 520,
  },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.warmIvory,
  },
  backBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  errBar: {
    backgroundColor: COLORS.errorBg,
    padding: 10,
  },
  messagesScroll: {
    maxHeight: 370,
    backgroundColor: COLORS.warmIvory,
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 16,
    padding: 11,
  },
  bubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: COLORS.forest,
  },
  bubbleTheirs: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  senderLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.emerald,
    marginBottom: 2,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  attachBtn: {
    width: 40,
    height: 44,
    flexShrink: 0,
    borderRadius: 12,
    backgroundColor: COLORS.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: COLORS.charcoal,
  },
  sendBtn: {
    minHeight: 44,
    flexShrink: 0,
    paddingHorizontal: 13,
    borderRadius: 12,
    backgroundColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 61, 50, 0.52)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
  prefRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
