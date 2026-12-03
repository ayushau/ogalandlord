import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, FLAT_GLOSS, formatChatTime } from '../../theme/colors';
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
  MobileSubScreenHeader,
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
  directChatRequest?: { tenancyId: string; title?: string; stamp: number } | null;
  onUnreadCleared?: () => void;
  onCloseToDashboard?: () => void;
}> = ({
  role,
  currentUserId,
  currentUserName,
  organisationId,
  properties = [],
  activeTenancy,
  initialConversationId,
  directChatRequest,
  onUnreadCleared,
  onCloseToDashboard,
}) => {
  const { fs } = usePreferences();
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'groups' | 'neighbours'>('all');
  const [chatSearch, setChatSearch] = useState('');
  const [newLauncherOpen, setNewLauncherOpen] = useState(false);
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
  const sendGuardRef = useRef(false);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: false }), 60);
    });
    return () => {
      showSub.remove();
    };
  }, []);

  // Android hardware back button: close active thread -> chat list -> dashboard
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selectedConv) {
        setSelectedConv(null);
        return true;
      }
      if (onCloseToDashboard) {
        onCloseToDashboard();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [selectedConv, onCloseToDashboard]);

  const getConvDisplayTitle = (c: any): string => {
    if (!c) return 'Chat';
    const isRoom = c.conversationType === 'GroupChatroom' || c.conversationType === 3;
    const isPeer = c.conversationType === 'PeerTenantChat' || c.conversationType === 2;
    if (role === 'tenant' && !isRoom && !isPeer) {
      return 'My Landlord';
    }
    return String(c.participantSummary || c.subject || 'Chat');
  };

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

  const convCacheKey = `ogl_chat_convs_v1:${role}:${organisationId || 'default'}`;
  const msgCacheKey = (convId: string) => `ogl_chat_msgs_v1:${convId}`;
  const tenancyConvMapKey = (tenancyId: string) => `ogl_tenancy_conv_v1:${role}:${tenancyId}`;

  // Instant 0ms open when landlord taps "Message Tenant"
  useEffect(() => {
    if (!directChatRequest?.tenancyId) return;
    let cancelled = false;
    (async () => {
      const { tenancyId, title } = directChatRequest;
      // 1. Open chat window immediately using cached conversationId if present
      let cachedConvId: string | null = null;
      try {
        cachedConvId = await AsyncStorage.getItem(tenancyConvMapKey(tenancyId));
      } catch {}

      if (cachedConvId && !cancelled) {
        openConversation({
          id: cachedConvId,
          subject: title || 'Direct Chat',
          participantSummary: title || 'Direct Chat',
          conversationType: 'PrivateLandlordTenant',
        });
      } else if (!cancelled) {
        setSelectedConv({
          id: '',
          subject: title || 'Direct Chat',
          participantSummary: title || 'Direct Chat',
          conversationType: 'PrivateLandlordTenant',
        });
        setMessages([]);
        setLoadingMsgs(true);
      }

      // 2. Resolve or create conversation on server in the background
      try {
        const conv =
          role === 'tenant'
            ? await mobileApiFetch<any>('/tenant-portal/message-landlord', {
                method: 'POST',
                body: { tenancyId },
              })
            : await mobileApiFetch<any>('/landlord/message-tenant', {
                method: 'POST',
                organisationId,
                body: { tenancyId },
              });
        if (!cancelled && conv?.id) {
          AsyncStorage.setItem(tenancyConvMapKey(tenancyId), conv.id).catch(() => {});
          if (conv.id !== cachedConvId) {
            await openConversation(conv);
          }
          loadConversations().catch(() => {});
        }
      } catch (err: any) {
        if (!cancelled) {
          setLoadingMsgs(false);
          setAttError(err?.message || 'Unable to connect to tenant chat right now.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [directChatRequest?.stamp]);

  const handleClearCurrentChat = () => {
    const convId = selectedConv?.id;
    if (!convId) return;
    Alert.alert(
      'Clear Chat History',
      'Clear all displayed and cached messages for this conversation on your device?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear Chat',
          style: 'destructive',
          onPress: () => {
            setMessages([]);
            AsyncStorage.removeItem(msgCacheKey(convId)).catch(() => {});
          },
        },
      ]
    );
  };

  const loadConversations = async () => {
    // Hydrate cached conversations immediately for instant UI rendering
    try {
      const cachedRaw = await AsyncStorage.getItem(convCacheKey);
      if (cachedRaw) {
        const cachedArr = JSON.parse(cachedRaw);
        if (Array.isArray(cachedArr) && cachedArr.length > 0) {
          setConversations((prev) => (prev.length === 0 ? cachedArr : prev));
          if (initialConversationId && !selectedConvIdRef.current) {
            const cachedFound = cachedArr.find((c: any) => c.id === initialConversationId);
            if (cachedFound) openConversation(cachedFound);
          }
        }
      }
    } catch {}

    setLoadingConvs((prev) => (conversations.length === 0 ? true : prev));
    try {
      const list = await mobileApiFetch<any[]>('/conversations', { organisationId });
      const arr = Array.isArray(list) ? list : [];
      setConversations(arr);
      AsyncStorage.setItem(convCacheKey, JSON.stringify(arr)).catch(() => {});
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
          .withUrl(getHubUrl(), {
            accessTokenFactory: async () => (await getSecureItem(ACCESS_TOKEN_KEY)) || token,
          })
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
    setAttError(null);
    setIsLocalTyping(false);

    // 1. Hydrate cached messages immediately (0ms open!) — most recent visible right away
    let hadCache = false;
    try {
      const cachedRaw = await AsyncStorage.getItem(msgCacheKey(conv.id));
      if (cachedRaw) {
        const cachedMsgs = JSON.parse(cachedRaw);
        if (Array.isArray(cachedMsgs)) {
          setMessages(cachedMsgs);
          hadCache = cachedMsgs.length > 0;
          setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: false }), 40);
        }
      } else {
        setMessages([]);
      }
    } catch {
      setMessages([]);
    }

    setLoadingMsgs(!hadCache);

    // 2. Join SignalR & refresh latest history in the background
    try {
      hubRef.current?.invoke('JoinConversation', conv.id).catch(() => {});
      const list = await mobileApiFetch<any[]>(`/conversations/${conv.id}/messages`, {
        organisationId,
      });
      const fresh = Array.isArray(list) ? list : [];
      if (selectedConvIdRef.current === conv.id) {
        setMessages((prev) => {
          // Preserve any still-in-flight optimistic messages not yet confirmed
          const pendingLocal = prev.filter((m) => m.deliveryStatus === 'sending');
          const merged = [...fresh];
          for (const opt of pendingLocal) {
            if (!merged.some((x) => x.id === opt.id)) merged.push(opt);
          }
          return merged;
        });
        setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: false }), 60);
      }
      AsyncStorage.setItem(msgCacheKey(conv.id), JSON.stringify(fresh.slice(-80))).catch(() => {});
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

    // Optimistically render the message immediately with single tick (✓) so UI never waits
    const optimisticId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg = {
      id: optimisticId,
      conversationId: convId,
      senderUserId: currentUserId,
      senderName: currentUserName,
      body: bodyText,
      attachments: [],
      createdAtUtc: new Date().toISOString(),
      deliveryStatus: 'sending' as const,
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: true }), 40);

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
        setMessages((prev) => {
          const withoutOpt = prev.filter((m) => m.id !== optimisticId && m.id !== created.id);
          const next = [...withoutOpt, { ...created, deliveryStatus: 'delivered' }];
          AsyncStorage.setItem(msgCacheKey(convId), JSON.stringify(next.slice(-80))).catch(() => {});
          return next;
        });
        setTimeout(() => messagesScrollRef.current?.scrollToEnd({ animated: true }), 60);
      }
      // Refresh conversation list silently in background
      loadConversations().catch(() => {});
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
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
    const tenancyId = activeTenancy.id;
    const fallbackTitle = 'My Landlord';

    // Open chat window immediately (0ms!) using cached conversationId if available
    let cachedConvId: string | null = null;
    try {
      cachedConvId = await AsyncStorage.getItem(tenancyConvMapKey(tenancyId));
    } catch {}

    if (cachedConvId) {
      openConversation({
        id: cachedConvId,
        subject: fallbackTitle,
        participantSummary: fallbackTitle,
        conversationType: 'PrivateLandlordTenant',
      });
    } else {
      setSelectedConv({
        id: '',
        subject: fallbackTitle,
        participantSummary: fallbackTitle,
        conversationType: 'PrivateLandlordTenant',
      });
      setMessages([]);
      setLoadingMsgs(true);
    }

    try {
      const conv = await mobileApiFetch<any>('/tenant-portal/message-landlord', {
        method: 'POST',
        body: { tenancyId },
      });
      if (conv?.id) {
        AsyncStorage.setItem(tenancyConvMapKey(tenancyId), conv.id).catch(() => {});
        if (conv.id !== cachedConvId) {
          await openConversation(conv);
        }
        loadConversations().catch(() => {});
      }
    } catch (err: any) {
      setLoadingMsgs(false);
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

  const SENDER_PALETTE = [
    '#008069',
    '#1D4ED8',
    '#B45309',
    '#7C3AED',
    '#BE123C',
    '#0F766E',
    '#C2410C',
    '#4338CA',
  ];

  const getSenderColor = (seed?: string | null) => {
    const s = String(seed || 'Oga-Landlord');
    let hash = 0;
    for (let i = 0; i < s.length; i += 1) {
      hash = (hash * 31 + s.charCodeAt(i)) | 0;
    }
    return SENDER_PALETTE[Math.abs(hash) % SENDER_PALETTE.length];
  };

  const getInitials = (label?: string | null) => {
    const cleaned = String(label || 'Chat')
      .replace(/[^A-Za-z0-9\s]/g, ' ')
      .trim();
    if (!cleaned) return 'CH';
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  };

  const formatDateDivider = (iso?: string | null) => {
    if (!iso) return 'TODAY';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return 'TODAY';
    const now = new Date();
    if (
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate()
    ) {
      return 'TODAY';
    }
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (
      dt.getFullYear() === yest.getFullYear() &&
      dt.getMonth() === yest.getMonth() &&
      dt.getDate() === yest.getDate()
    ) {
      return 'YESTERDAY';
    }
    return dt
      .toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
      .toUpperCase();
  };

  // DETAIL VIEW: WHATSAPP-STYLE CONVERSATION / CHATROOM THREAD
  if (selectedConv) {
    const convKey = String(selectedConv.id || '').toLowerCase();
    const typingNames = Object.values(typingByConv[convKey] || {}).map((x) => x.name);
    const isGroupRoom =
      selectedConv.conversationType === 'GroupChatroom' ||
      selectedConv.conversationType === 3;
    const headerTitle = getConvDisplayTitle(selectedConv);
    const headerSubtitle =
      typingNames.length > 0
        ? typingNames.length === 1
          ? `${typingNames[0]} is typing…`
          : `${typingNames.slice(0, 2).join(', ')} are typing…`
        : isLocalTyping
          ? 'typing…'
          : isGroupRoom
            ? 'Community chatroom · Residents & Management'
            : selectedConv.conversationType === 'PeerTenantChat'
              ? 'Verified neighbour · online'
              : 'Direct chat · online';

    return (
      <View style={{ flex: 1, backgroundColor: '#075E54' }}>
        <StatusBar barStyle="light-content" backgroundColor="#075E54" />
        <SafeAreaView style={{ flex: 1, backgroundColor: '#075E54' }}>
          <KeyboardAvoidingView
            style={{
              flex: 1,
              backgroundColor: '#EFEAE2',
            }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            {/* WhatsApp Full-Screen Top App Bar */}
            <View
              style={[
                styles.waThreadTopBar,
                {
                  backgroundColor: '#075E54',
                  paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 34) + 10 : 8,
                  paddingBottom: 10,
                },
              ]}
            >
              <TouchableOpacity
                onPress={() => setSelectedConv(null)}
                style={styles.waBackBtn}
                accessibilityLabel="Back to conversation list"
              >
                <Text style={styles.waBackIcon}>←</Text>
              </TouchableOpacity>

              <View
                style={[
                  styles.waHeaderAvatar,
                  { backgroundColor: isGroupRoom ? '#128C7E' : getSenderColor(selectedConv.id) },
                ]}
              >
                <Text style={styles.waHeaderAvatarText}>
                  {isGroupRoom ? '👥' : getInitials(headerTitle)}
                </Text>
              </View>

              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.waHeaderTitle, { fontSize: fs(15.5) }]} numberOfLines={1}>
                  {headerTitle}
                </Text>
                <Text
                  style={[
                    styles.waHeaderSubtitle,
                    (typingNames.length > 0 || isLocalTyping) && styles.waHeaderSubtitleTyping,
                  ]}
                  numberOfLines={1}
                >
                  {headerSubtitle}
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleClearCurrentChat}
                style={styles.waHeaderIconBtn}
                accessibilityLabel="Clear chat history"
              >
                <Text style={{ fontSize: 15 }}>🗑</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setSelectedConv(null);
                  setPrefOpen(true);
                }}
                style={styles.waHeaderIconBtn}
                accessibilityLabel="Chat notification alerts"
              >
                <Text style={{ fontSize: 16 }}>🔔</Text>
              </TouchableOpacity>

              {onCloseToDashboard ? (
                <TouchableOpacity
                  onPress={() => {
                    setSelectedConv(null);
                    onCloseToDashboard();
                  }}
                  style={[
                    styles.waHeaderIconBtn,
                    { backgroundColor: 'rgba(255,255,255,0.16)', marginLeft: 2 },
                  ]}
                  accessibilityLabel="Close chat and return to dashboard"
                >
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#FFFFFF' }}>✕</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {attError ? (
              <View style={styles.errBar}>
                <Text style={{ fontSize: fs(12), fontWeight: '700', color: '#9F2D2D' }}>
                  ⚠ {attError}
                </Text>
              </View>
            ) : null}

            {/* Warm Sand WhatsApp Chat Wallpaper Stream */}
            <ScrollView
              ref={messagesScrollRef}
              style={{ flex: 1, backgroundColor: '#EFEAE2' }}
              contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 12, flexGrow: 1 }}
              keyboardShouldPersistTaps="always"
              onContentSizeChange={() =>
                messagesScrollRef.current?.scrollToEnd({ animated: false })
              }
            >
              {/* WhatsApp-Style Encryption / Privacy Pill */}
              <View style={styles.waSecurityNoticeWrap}>
                <View style={styles.waSecurityNoticePill}>
                  <Text style={styles.waSecurityNoticeText}>
                    🔒 Messages &amp; PDF/image files (up to 15 MB) are private to authorised Oga-Landlord participants.
                  </Text>
                </View>
              </View>

              {loadingMsgs ? (
                <ActivityIndicator size="large" color="#00A884" style={{ marginVertical: 24 }} />
              ) : messages.length === 0 ? (
                <View style={styles.waSecurityNoticeWrap}>
                  <View style={styles.waDateChip}>
                    <Text style={styles.waDateChipText}>
                      No messages yet — say hello below!
                    </Text>
                  </View>
                </View>
              ) : (
                messages.map((m, idx) => {
                  const isMine = m.senderUserId === currentUserId;
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  const dateChip = formatDateDivider(m.createdAtUtc);
                  const prevDateChip = prev ? formatDateDivider(prev.createdAtUtc) : null;
                  const showDateChip = dateChip !== prevDateChip;
                  const isFirstInBurst =
                    showDateChip || !prev || prev.senderUserId !== m.senderUserId;
                  const senderColor = getSenderColor(m.senderUserId || m.senderName);

                  return (
                    <React.Fragment key={m.id || idx}>
                      {showDateChip ? (
                        <View style={styles.waDateChipRow}>
                          <View style={styles.waDateChip}>
                            <Text style={styles.waDateChipText}>{dateChip}</Text>
                          </View>
                        </View>
                      ) : null}

                      <View
                        style={[
                          styles.waMsgRow,
                          isMine ? styles.waMsgRowMine : styles.waMsgRowTheirs,
                          { marginTop: isFirstInBurst ? 8 : 2 },
                        ]}
                      >
                        {/* Mini Avatar in Group Chatrooms */}
                        {!isMine && isGroupRoom ? (
                          <View style={{ width: 26, marginRight: 5 }}>
                            {isFirstInBurst ? (
                              <View
                                style={[styles.waGroupSenderMiniAvatar, { backgroundColor: senderColor }]}
                              >
                                <Text style={styles.waGroupSenderMiniAvatarText}>
                                  {getInitials(m.senderName)}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}

                        <View
                          style={[
                            styles.waBubble,
                            isMine ? styles.waBubbleMine : styles.waBubbleTheirs,
                            isFirstInBurst &&
                              (isMine ? styles.waBubbleMineTail : styles.waBubbleTheirsTail),
                          ]}
                        >
                          {!isMine && isGroupRoom && isFirstInBurst && m.senderName ? (
                            <Text style={[styles.waSenderLabel, { color: senderColor }]}>
                              {m.senderName}
                            </Text>
                          ) : null}

                          <ChatAttachmentsList
                            attachments={m.attachments}
                            isMine={isMine}
                            onOpenAttachment={handleOpenSignedAttachment}
                          />

                          {m.body ? (
                            <Text
                              style={{
                                fontSize: fs(14.5),
                                lineHeight: 20,
                                color: '#111B21',
                                marginTop: Array.isArray(m.attachments) && m.attachments.length > 0 ? 6 : 0,
                              }}
                            >
                              {m.body}
                            </Text>
                          ) : null}

                          <View style={styles.waMetaRow}>
                            <Text style={styles.waTimeText}>{formatChatTime(m.createdAtUtc)}</Text>
                            {isMine ? (
                              <Text
                                style={[
                                  styles.waDoubleTicks,
                                  m.deliveryStatus === 'sending' && { color: '#8696A0' },
                                ]}
                              >
                                {m.deliveryStatus === 'sending' ? '✓' : '✓✓'}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    </React.Fragment>
                  );
                })
              )}
            </ScrollView>

            <View style={{ backgroundColor: '#EFEAE2' }}>
              <TypingIndicatorRow
                names={typingNames}
                customLabel={
                  typingNames.length === 0 && isLocalTyping
                    ? 'Typing…'
                    : undefined
                }
              />
            </View>

            <StagedAttachmentsStrip
              items={stagedAttachments}
              onRemove={(id) => setStagedAttachments((p) => p.filter((x) => x.id !== id))}
            />

            {/* WhatsApp Floating Pill Composer Bar */}
            <View style={[styles.waComposerTray, { paddingBottom: Platform.OS === 'ios' ? 10 : 8 }]}>
              <View style={styles.waInputPill}>
                <TouchableOpacity
                  onPress={() => handlePickAttachment('pdf')}
                  style={styles.waInlineIconBtn}
                  accessibilityLabel="Attach PDF or document"
                >
                  <Text style={{ fontSize: 18 }}>📎</Text>
                </TouchableOpacity>

                <TextInput
                  value={draftBody}
                  onChangeText={emitTypingIndicator}
                  multiline
                  blurOnSubmit={false}
                  placeholder="Message"
                  placeholderTextColor="#667781"
                  style={[styles.waPillInput, { fontSize: fs(14.5), maxHeight: 96 }]}
                />

                <Pressable
                  onPress={() => handlePickAttachment('image')}
                  hitSlop={8}
                  style={styles.waInlineIconBtn}
                  accessibilityLabel="Attach image"
                >
                  <Text style={{ fontSize: 18 }}>📷</Text>
                </Pressable>
              </View>

              <TouchableOpacity
                onPress={() => {
                  if (sending || sendGuardRef.current) return;
                  if (!draftBodyRef.current.trim() && stagedAttachments.length === 0) return;
                  sendGuardRef.current = true;
                  void Promise.resolve(handleSendMessage()).finally(() => {
                    sendGuardRef.current = false;
                  });
                }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                activeOpacity={0.75}
                disabled={sending || (!draftBody.trim() && stagedAttachments.length === 0)}
                style={[
                  styles.waCircleSendBtn,
                  (sending || (!draftBody.trim() && stagedAttachments.length === 0)) && {
                    backgroundColor: '#94B8AE',
                  },
                ]}
                accessibilityLabel="Send message"
              >
                <Text style={styles.waCircleSendIcon}>{sending ? '…' : '➤'}</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </View>
    );
  }

  // MASTER VIEW: WHATSAPP-STYLE CHATS & COMMUNITY ROOMS LIST
  const filteredConvs = conversations.filter((c) => {
    const isRoom = c.conversationType === 'GroupChatroom' || c.conversationType === 3;
    if (filterMode === 'unread' && !c.hasUnread) return false;
    if (filterMode === 'groups' && !isRoom) return false;
    if (chatSearch.trim()) {
      const q = chatSearch.trim().toLowerCase();
      const tStr = getConvDisplayTitle(c).toLowerCase();
      const pStr = String(c.lastMessagePreview || '').toLowerCase();
      if (!tStr.includes(q) && !pStr.includes(q)) return false;
    }
    return true;
  });

  if (prefOpen) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Notification Preferences"
          subtitle="Configure in-app, email, and mobile push notification alerts"
          backLabel="Back to Chats"
          onBack={() => setPrefOpen(false)}
        />
        <View style={{ padding: 14, gap: 10, ...FLAT_GLOSS.card }}>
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
            style={{ marginTop: 8 }}
          />
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#075E54' }}>
      <StatusBar barStyle="light-content" backgroundColor="#075E54" />
      <View style={[styles.waMasterShell, { flex: 1, borderRadius: 0 }]}>
        {/* WhatsApp Dark Forest-Teal Master Header */}
        <View
          style={[
            styles.waMasterHeader,
            { paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 34) + 10 : 12 },
          ]}
        >
        <View style={styles.headerBetween}>
          <Text style={[styles.waMasterTitle, { fontSize: fs(20) }]}>Chats</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              onPress={() => setNewLauncherOpen((v) => !v)}
              style={styles.waMasterActionPill}
              accessibilityLabel="Start new chat or open room"
            >
              <Text style={styles.waMasterActionPillText}>
                {newLauncherOpen ? '✕ Close' : '＋ New / Rooms'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setPrefOpen(true)}
              style={styles.waHeaderIconBtn}
              accessibilityLabel="Notification preferences"
            >
              <Text style={{ fontSize: 16 }}>🔔</Text>
            </TouchableOpacity>
            {onCloseToDashboard ? (
              <TouchableOpacity
                onPress={onCloseToDashboard}
                style={[styles.waHeaderIconBtn, { backgroundColor: 'rgba(255,255,255,0.16)' }]}
                accessibilityLabel="Close chats and return to dashboard"
              >
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#FFFFFF' }}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* WhatsApp Rounded Search Pill */}
        <View style={styles.waSearchBar}>
          <Text style={{ fontSize: 13 }}>🔍</Text>
          <TextInput
            value={chatSearch}
            onChangeText={setChatSearch}
            placeholder="Search chats or community rooms…"
            placeholderTextColor="#667781"
            style={[styles.waSearchInput, { fontSize: fs(13) }]}
          />
          {chatSearch ? (
            <TouchableOpacity onPress={() => setChatSearch('')}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#54656F' }}>✕</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Collapsible Quick Room & Direct Chat Launcher */}
      {newLauncherOpen || conversations.length === 0 ? (
        <View style={styles.waLauncherTray}>
          {role === 'landlord' ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.microLabel}>OPEN COMMUNITY CHATROOM</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <PrimaryButton
                  label="🏘️ All-Portfolio Room"
                  onPress={() => {
                    setNewLauncherOpen(false);
                    handleJoinCommunityRoom('Portfolio');
                  }}
                  style={{ flex: 1 }}
                />
                {properties.length > 0 ? (
                  <SecondaryButton
                    label="🏢 Building Room"
                    onPress={() => {
                      const pid = roomPropId || properties[0]?.id;
                      setNewLauncherOpen(false);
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
            <View style={{ gap: 8 }}>
              <Text style={styles.microLabel}>START CHAT FOR {activeTenancy.unitNumber}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <PrimaryButton
                  label="🏢 Message Landlord"
                  onPress={() => {
                    setNewLauncherOpen(false);
                    handleStartDirectLandlordChat();
                  }}
                  style={{ flex: 1 }}
                />
                <SecondaryButton
                  label="🏘️ Building Room"
                  onPress={() => {
                    setNewLauncherOpen(false);
                    handleJoinCommunityRoom('Property');
                  }}
                  style={{ flex: 1 }}
                />
              </View>
              <SecondaryButton
                label="🌐 All-Properties Community Room"
                onPress={() => {
                  setNewLauncherOpen(false);
                  handleJoinCommunityRoom('Portfolio');
                }}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* WhatsApp Filter Chips (All · Unread · Groups · Neighbours) */}
      <View style={styles.waFilterStrip}>
        {(
          [
            ['all', `All (${conversations.length})`],
            ['unread', `Unread (${conversations.filter((c) => c.hasUnread).length})`],
            [
              'groups',
              `Rooms (${
                conversations.filter(
                  (c) => c.conversationType === 'GroupChatroom' || c.conversationType === 3
                ).length
              })`,
            ],
            ...(role === 'tenant' && activeTenancy
              ? [['neighbours', `Neighbours (${fellowTenants.length})`]]
              : []),
          ] as Array<[any, string]>
        ).map(([modeKey, lbl]) => {
          const active = filterMode === modeKey;
          return (
            <TouchableOpacity
              key={modeKey}
              onPress={() => setFilterMode(modeKey)}
              style={[styles.waFilterChip, active && styles.waFilterChipActive]}
            >
              <Text style={[styles.waFilterChipText, active && styles.waFilterChipTextActive]}>
                {lbl}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Conversation / Neighbour Rows */}
      <ScrollView
        style={{ flex: 1, backgroundColor: COLORS.white }}
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="always"
      >
        {filterMode === 'neighbours' ? (
          fellowTenants.length === 0 ? (
            <View style={{ padding: 16 }}>
              <EmptyStateCard
                icon="👋"
                title="No Other Active Neighbours Yet"
                message="Fellow tenants with activated portals under your landlord appear here."
              />
            </View>
          ) : (
            fellowTenants.map((peer) => (
              <TouchableOpacity
                key={peer.userId}
                onPress={() => handleStartPeerChat(peer.userId)}
                activeOpacity={0.85}
                style={styles.waConvRow}
              >
                <View
                  style={[
                    styles.waConvAvatar,
                    { backgroundColor: getSenderColor(peer.userId) },
                  ]}
                >
                  <Text style={styles.waConvAvatarText}>{getInitials(peer.fullName)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.headerBetween}>
                    <Text
                      style={{ fontSize: fs(15), fontWeight: '700', color: '#111B21' }}
                      numberOfLines={1}
                    >
                      {peer.fullName}
                    </Text>
                    <Text style={styles.waBadgeMini}>
                      {peer.isSameBuilding ? 'Same Building' : 'Neighbour'}
                    </Text>
                  </View>
                  <Text style={{ fontSize: fs(12.5), color: '#667781' }} numberOfLines={1}>
                    {peer.propertyName} · {peer.unitNumber} — Tap to chat
                  </Text>
                </View>
              </TouchableOpacity>
            ))
          )
        ) : loadingConvs ? (
          <ActivityIndicator size="large" color="#00A884" style={{ marginVertical: 28 }} />
        ) : filteredConvs.length === 0 ? (
          <View style={{ padding: 16 }}>
            <EmptyStateCard
              icon="💬"
              title={filterMode === 'unread' ? 'No Unread Chats' : 'No Chats Yet'}
              message="Tap ＋ New / Rooms above to message residents or join your building chatroom."
            />
          </View>
        ) : (
          filteredConvs.map((c) => {
            const isRoom = c.conversationType === 'GroupChatroom' || c.conversationType === 3;
            const cTitle = getConvDisplayTitle(c);
            const cTyping = Object.values(
              typingByConv[String(c.id || '').toLowerCase()] || {}
            ).map((x) => x.name);

            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => openConversation(c)}
                activeOpacity={0.85}
                style={styles.waConvRow}
              >
                <View
                  style={[
                    styles.waConvAvatar,
                    { backgroundColor: isRoom ? '#123D32' : getSenderColor(c.id) },
                  ]}
                >
                  <Text style={styles.waConvAvatarText}>
                    {isRoom ? '👥' : getInitials(cTitle)}
                  </Text>
                  {!isRoom ? <View style={styles.waOnlineDot} /> : null}
                </View>

                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.headerBetween}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Text
                        style={{
                          flexShrink: 1,
                          fontSize: fs(15),
                          fontWeight: c.hasUnread ? '800' : '700',
                          color: '#111B21',
                        }}
                        numberOfLines={1}
                      >
                        {cTitle}
                      </Text>
                      {isRoom ? <Text style={styles.waBadgeMini}>Room</Text> : null}
                    </View>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: c.hasUnread ? '800' : '500',
                        color: c.hasUnread ? '#00A884' : '#667781',
                      }}
                    >
                      {formatChatTime(c.lastMessageAtUtc)}
                    </Text>
                  </View>

                  <View style={[styles.headerBetween, { marginTop: 2 }]}>
                    {cTyping.length > 0 ? (
                      <Text
                        style={{
                          flex: 1,
                          fontSize: fs(12.5),
                          fontWeight: '700',
                          fontStyle: 'italic',
                          color: '#00A884',
                        }}
                        numberOfLines={1}
                      >
                        {isRoom ? `${cTyping[0]} is typing…` : 'typing…'}
                      </Text>
                    ) : (
                      <Text
                        style={{
                          flex: 1,
                          fontSize: fs(12.5),
                          fontWeight: c.hasUnread ? '700' : '400',
                          color: c.hasUnread ? '#111B21' : '#667781',
                        }}
                        numberOfLines={1}
                      >
                        {!c.hasUnread ? '✓✓ ' : ''}
                        {c.lastMessagePreview || 'Tap to start chatting'}
                      </Text>
                    )}

                    {c.hasUnread ? (
                      <View style={styles.waUnreadBadge}>
                        <Text style={styles.waUnreadBadgeText}>●</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
    </SafeAreaView>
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
    color: '#008069',
    letterSpacing: 0.5,
  },
  waMasterShell: {
    ...FLAT_GLOSS.card,
    overflow: 'hidden',
  },
  waMasterHeader: {
    ...FLAT_GLOSS.darkHero,
    borderRadius: 0,
    borderWidth: 0,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
  },
  waMasterTitle: {
    color: COLORS.white,
    fontWeight: '800',
  },
  waMasterActionPill: {
    ...FLAT_GLOSS.primaryButton,
    backgroundColor: '#00A884',
    borderColor: '#008F6F',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  waMasterActionPillText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
  },
  waSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0F2F5',
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 38,
  },
  waSearchInput: {
    flex: 1,
    minWidth: 0,
    color: '#111B21',
    paddingVertical: 6,
  },
  waLauncherTray: {
    backgroundColor: '#F8FAF9',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E9EDEF',
  },
  waFilterStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F2F5',
  },
  waFilterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    ...FLAT_GLOSS.pill,
  },
  waFilterChipActive: {
    ...FLAT_GLOSS.pillActive,
  },
  waFilterChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#54656F',
  },
  waFilterChipTextActive: {
    color: '#008069',
    fontWeight: '800',
  },
  waConvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F2F5',
    backgroundColor: COLORS.white,
  },
  waConvAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  waConvAvatarText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
  },
  waOnlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#00A884',
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  waBadgeMini: {
    backgroundColor: '#E7FCE3',
    color: '#008069',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  waUnreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  waUnreadBadgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '900',
  },
  waDetailContainer: {
    backgroundColor: '#EFEAE2',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#D1D7DB',
    overflow: 'hidden',
    minHeight: 540,
  },
  waThreadTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: '#123D32',
  },
  waBackBtn: {
    width: 36,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waBackIcon: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '800',
  },
  waHeaderAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waHeaderAvatarText: {
    color: COLORS.white,
    fontSize: 13.5,
    fontWeight: '800',
  },
  waHeaderTitle: {
    color: COLORS.white,
    fontWeight: '800',
  },
  waHeaderSubtitle: {
    color: '#D9FDD3',
    fontSize: 11.5,
    opacity: 0.92,
  },
  waHeaderSubtitleTyping: {
    color: '#6EE7B7',
    fontWeight: '700',
    fontStyle: 'italic',
    opacity: 1,
  },
  waHeaderIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errBar: {
    backgroundColor: COLORS.errorBg,
    padding: 10,
  },
  waMessagesCanvas: {
    maxHeight: 385,
    backgroundColor: '#EFEAE2',
  },
  waSecurityNoticeWrap: {
    alignItems: 'center',
    marginBottom: 10,
  },
  waSecurityNoticePill: {
    backgroundColor: '#FFF5C4',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    maxWidth: '94%',
  },
  waSecurityNoticeText: {
    fontSize: 11,
    color: '#54656F',
    textAlign: 'center',
    lineHeight: 15,
  },
  waDateChipRow: {
    alignItems: 'center',
    marginVertical: 8,
  },
  waDateChip: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 9,
  },
  waDateChipText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#54656F',
    letterSpacing: 0.3,
  },
  waMsgRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  waMsgRowMine: {
    justifyContent: 'flex-end',
  },
  waMsgRowTheirs: {
    justifyContent: 'flex-start',
  },
  waGroupSenderMiniAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  waGroupSenderMiniAvatarText: {
    color: COLORS.white,
    fontSize: 9.5,
    fontWeight: '800',
  },
  waBubble: {
    maxWidth: '83%',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 5,
    borderWidth: 1,
    borderColor: 'rgba(18, 61, 50, 0.12)',
    elevation: 0,
    shadowOpacity: 0,
  },
  waBubbleMine: {
    backgroundColor: '#D9FDD3',
    borderColor: '#A7E8B5',
  },
  waBubbleMineTail: {
    borderTopRightRadius: 2,
  },
  waBubbleTheirs: {
    backgroundColor: COLORS.white,
  },
  waBubbleTheirsTail: {
    borderTopLeftRadius: 2,
  },
  waSenderLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    marginBottom: 2,
  },
  waMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 2,
  },
  waTimeText: {
    fontSize: 10,
    color: '#667781',
  },
  waDoubleTicks: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#0284C7',
    letterSpacing: -1.2,
  },
  waComposerTray: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    backgroundColor: '#EFEAE2',
  },
  waInputPill: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    ...FLAT_GLOSS.input,
    borderRadius: 24,
  },
  waInlineIconBtn: {
    width: 36,
    height: 38,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waPillInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    color: '#111B21',
    paddingHorizontal: 6,
  },
  waCircleSendBtn: {
    width: 46,
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.primaryButton,
    borderRadius: 23,
    backgroundColor: '#00A884',
    borderColor: '#008F6F',
  },
  waCircleSendIcon: {
    color: COLORS.white,
    fontSize: 17,
    fontWeight: '900',
    marginLeft: 2,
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
