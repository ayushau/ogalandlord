import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Platform,
  Image,
  Linking,
  Modal,
  SafeAreaView,
  StatusBar,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, FLAT_GLOSS, formatShortDate } from '../theme/colors';
import { NIGERIA_STATES, formatStateLabel } from '../constants/nigeriaStates';

export interface MobileStagedAttachment {
  id: string;
  uri: string;
  fileName: string;
  contentType: string;
  sizeBytes?: number;
  isPdf: boolean;
  isImage: boolean;
}

export const BrandTopBar: React.FC<{
  userName?: string;
  roleLabel: 'Tenant' | 'Landlord';
  unreadNotificationsCount: number;
  onOpenNotifications: () => void;
  onLogout: () => void;
}> = ({
  userName,
  roleLabel,
  unreadNotificationsCount,
  onOpenNotifications,
  onLogout,
}) => {
  return (
    <View style={styles.topBar}>
      <View style={styles.brandRow}>
        <View style={styles.logoBadge}>
          <Text style={styles.logoBadgeText}>OL</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.brandText} numberOfLines={1}>
            Oga-Landlord®
          </Text>
          <Text style={styles.welcomeSub} numberOfLines={1}>
            {userName ? `Hi, ${userName} · ${roleLabel}` : `${roleLabel} Portal`}
          </Text>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <TouchableOpacity
          onPress={onOpenNotifications}
          style={styles.iconBtn}
          accessibilityLabel="Unread notifications"
          activeOpacity={0.8}
        >
          <Feather name="bell" size={17} color={COLORS.white} />
          {unreadNotificationsCount > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onLogout}
          style={styles.logoutBtn}
          accessibilityLabel="Sign out"
          activeOpacity={0.8}
        >
          <Text style={styles.logoutBtnText}>Exit</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

export const UnreadNotificationsModal: React.FC<{
  visible: boolean;
  notifications: any[];
  onClose: () => void;
  onSelectNotification: (n: any) => void;
  onMarkAllRead: () => void;
}> = ({ visible, notifications, onClose, onSelectNotification, onMarkAllRead }) => {
  if (!visible) return null;
  const unreadItems = (notifications || []).filter((n) => !n.isRead);

  return (
    <View style={{ gap: 12 }}>
      <View
        style={{
          padding: 12,
          gap: 8,
          ...FLAT_GLOSS.card,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <TouchableOpacity
            onPress={onClose}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              ...FLAT_GLOSS.secondaryButton,
            }}
          >
            <Feather name="arrow-left" size={14} color={COLORS.deepGreen} />
            <Text style={{ fontWeight: '700', fontSize: 13, color: COLORS.deepGreen }}>Back</Text>
          </TouchableOpacity>

          {unreadItems.length > 0 && (
            <TouchableOpacity onPress={onMarkAllRead} style={styles.markReadBtn}>
              <Text style={styles.markReadBtnText}>Mark all read</Text>
            </TouchableOpacity>
          )}
        </View>

        <View>
          <Text style={styles.modalTitle}>Unread Notifications</Text>
          <Text style={styles.modalSubtitle}>
            {unreadItems.length === 0
              ? 'You are all caught up'
              : `${unreadItems.length} unread alert${unreadItems.length === 1 ? '' : 's'}`}
          </Text>
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {unreadItems.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>No Unread Notifications</Text>
            <Text style={styles.emptyDesc}>
              Read notifications and opened chats are automatically cleared from this screen.
            </Text>
          </View>
        ) : (
          unreadItems.map((n) => (
            <TouchableOpacity
              key={n.id}
              onPress={() => onSelectNotification(n)}
              style={styles.notifCard}
              activeOpacity={0.85}
            >
              <View style={styles.notifDot} />
              <View style={{ flex: 1 }}>
                <Text style={styles.notifTitle}>{n.title || 'Platform Update'}</Text>
                <Text style={styles.notifBody}>
                  {String(n.body || n.message || '')
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/<[^>]+>/g, '')
                    .trim()}
                </Text>
                <Text style={styles.notifMeta}>{formatShortDate(n.createdAtUtc)}</Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>
    </View>
  );
};

export const StateSelectorDropdown: React.FC<{
  value: string;
  onChange: (nextState: string) => void;
  allowAllStates?: boolean;
  allStatesLabel?: string;
  compact?: boolean;
}> = ({
  value,
  onChange,
  allowAllStates = true,
  allStatesLabel = 'All States (Auto-Detect)',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);

  const displayLabel = value
    ? formatStateLabel(value)
    : allowAllStates
      ? allStatesLabel
      : 'Select State';

  return (
    <View style={{ gap: 6 }}>
      <TouchableOpacity
        onPress={() => setOpen((prev) => !prev)}
        style={[styles.stateSelectorBtn, compact && styles.stateSelectorCompact]}
        activeOpacity={0.8}
      >
        <Feather name="map-pin" size={13} color={COLORS.deepGreen} />
        <Text style={styles.stateSelectorText}>
          {displayLabel}
        </Text>
        <Feather name={open ? 'chevron-up' : 'chevron-down'} size={13} color={COLORS.slate} />
      </TouchableOpacity>

      {open ? (
        <View
          style={{
            padding: 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: COLORS.emerald,
            backgroundColor: COLORS.white,
          }}
        >
          <ScrollView nestedScrollEnabled style={{ maxHeight: 220 }} contentContainerStyle={{ gap: 5 }}>
            {allowAllStates && (
              <TouchableOpacity
                onPress={() => {
                  onChange('');
                  setOpen(false);
                }}
                style={[styles.stateOptionRow, value === '' && styles.stateOptionActive]}
              >
                <Text style={[styles.stateOptionText, value === '' && styles.stateOptionTextActive]}>
                  {allStatesLabel}
                </Text>
                {value === '' && <Feather name="check" size={14} color={COLORS.deepGreen} />}
              </TouchableOpacity>
            )}

            {NIGERIA_STATES.map((st) => {
              const active = value === st;
              return (
                <TouchableOpacity
                  key={st}
                  onPress={() => {
                    onChange(st);
                    setOpen(false);
                  }}
                  style={[styles.stateOptionRow, active && styles.stateOptionActive]}
                >
                  <Text style={[styles.stateOptionText, active && styles.stateOptionTextActive]}>
                    {formatStateLabel(st)}
                  </Text>
                  {active && <Feather name="check" size={14} color={COLORS.deepGreen} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
};

export const StagedAttachmentsStrip: React.FC<{
  items: MobileStagedAttachment[];
  onRemove: (id: string) => void;
}> = ({ items, onRemove }) => {
  if (!items || items.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.stagedTray}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 10, paddingVertical: 6 }}
    >
      {items.map((att) => (
        <View key={att.id} style={styles.stagedChip}>
          {att.isImage ? (
            <Image source={{ uri: att.uri }} style={styles.stagedThumb} />
          ) : (
            <View style={styles.pdfBadge}>
              <Text style={styles.pdfBadgeText}>PDF</Text>
            </View>
          )}
          <Text style={styles.stagedName} numberOfLines={1}>
            {att.fileName}
          </Text>
          <TouchableOpacity onPress={() => onRemove(att.id)} style={styles.removeChipBtn}>
            <Text style={styles.removeChipText}>✕</Text>
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
};

export const ChatAttachmentsList: React.FC<{
  attachments?: any[];
  isMine: boolean;
  onOpenAttachment: (att: any) => void;
}> = ({ attachments, isMine, onOpenAttachment }) => {
  const [previewImg, setPreviewImg] = useState<{ uri: string; name: string; att: any } | null>(
    null
  );

  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  return (
    <View style={{ gap: 6, marginTop: 4 }}>
      {attachments.map((att, idx) => {
        const mime = String(att.contentType || '').toLowerCase();
        const name = String(att.fileName || 'Attachment');
        const ext = name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 4) : 'FILE';
        const isPdf = mime.includes('pdf') || name.toLowerCase().endsWith('.pdf');
        const isImage =
          !isPdf &&
          (mime.startsWith('image/') ||
            Boolean(att.isImage) ||
            /\.(png|jpe?g|webp|gif|heic)$/i.test(name));
        const imgUrl = isImage ? String(att.viewUrl || att.fileUrl || '') : '';

        // WhatsApp-style full-bleed rounded photo card with tap-to-zoom lightbox
        if (isImage && imgUrl.startsWith('http')) {
          return (
            <TouchableOpacity
              key={att.id || att.objectKey || idx}
              onPress={() => setPreviewImg({ uri: imgUrl, name, att })}
              activeOpacity={0.9}
              style={{
                borderRadius: 10,
                overflow: 'hidden',
                backgroundColor: '#0B141A',
                width: 230,
                height: 190,
                position: 'relative',
              }}
            >
              <Image
                source={{ uri: imgUrl }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="cover"
              />
              <View
                style={{
                  position: 'absolute',
                  bottom: 6,
                  right: 6,
                  backgroundColor: 'rgba(11, 20, 26, 0.65)',
                  borderRadius: 999,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Feather name="maximize-2" size={11} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}>Tap to view</Text>
              </View>
            </TouchableOpacity>
          );
        }

        // WhatsApp-style document / PDF card inside bubble
        const badgeColor = isPdf
          ? '#E53935'
          : ext === 'DOC' || ext === 'DOCX'
            ? '#1E88E5'
            : ext === 'XLS' || ext === 'XLSX'
              ? '#2E7D32'
              : '#54656F';

        return (
          <TouchableOpacity
            key={att.id || att.objectKey || idx}
            onPress={() => onOpenAttachment(att)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              padding: 10,
              borderRadius: 10,
              backgroundColor: isMine ? '#C7F2BF' : '#F2F5F7',
              borderWidth: 1,
              borderColor: isMine ? '#B2E6A8' : '#E3E8EC',
              minWidth: 210,
            }}
            activeOpacity={0.85}
          >
            <View
              style={{
                width: 38,
                height: 44,
                borderRadius: 7,
                backgroundColor: badgeColor,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '900', letterSpacing: 0.4 }}>
                {isPdf ? 'PDF' : ext}
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{ fontSize: 13, fontWeight: '700', color: '#111B21' }}
                numberOfLines={1}
              >
                {name}
              </Text>
              <Text style={{ fontSize: 11, color: '#54656F', marginTop: 2 }} numberOfLines={1}>
                {isPdf ? 'PDF Document' : `${ext} File`} · Tap to open
              </Text>
            </View>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: isMine ? '#B2E6A8' : '#E3E8EC',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Feather name="download" size={15} color="#111B21" />
            </View>
          </TouchableOpacity>
        );
      })}

      {/* Full-Screen WhatsApp Image Viewer Lightbox */}
      <Modal
        visible={Boolean(previewImg)}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setPreviewImg(null)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 34) + 10 : 12,
              paddingBottom: 12,
              backgroundColor: 'rgba(11, 20, 26, 0.9)',
            }}
          >
            <TouchableOpacity
              onPress={() => setPreviewImg(null)}
              style={{ padding: 6 }}
              accessibilityLabel="Close image viewer"
            >
              <Feather name="arrow-left" size={22} color="#FFFFFF" />
            </TouchableOpacity>
            <Text
              style={{ flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginHorizontal: 10 }}
              numberOfLines={1}
            >
              {previewImg?.name || 'Photo'}
            </Text>
            <TouchableOpacity
              onPress={() => {
                const target = previewImg?.att;
                setPreviewImg(null);
                if (target) onOpenAttachment(target);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: '#00A884',
              }}
            >
              <Feather name="external-link" size={14} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Open</Text>
            </TouchableOpacity>
          </View>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            {previewImg?.uri ? (
              <Image
                source={{ uri: previewImg.uri }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="contain"
              />
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

export const TypingIndicatorRow: React.FC<{
  names?: string[];
  customLabel?: string;
}> = ({ names = [], customLabel }) => {
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  const hasRemote = Array.isArray(names) && names.length > 0;
  const visible = hasRemote || Boolean(customLabel);

  useEffect(() => {
    if (!visible) return;
    const makePulse = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 320,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: Platform.OS !== 'web',
          }),
          Animated.timing(anim, {
            toValue: 0.3,
            duration: 320,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: Platform.OS !== 'web',
          }),
        ])
      );

    const a1 = makePulse(dot1, 0);
    const a2 = makePulse(dot2, 140);
    const a3 = makePulse(dot3, 280);
    a1.start();
    a2.start();
    a3.start();

    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [visible, dot1, dot2, dot3]);

  if (!visible) return null;

  const label = hasRemote
    ? names.length === 1
      ? `${names[0]} is typing…`
      : names.length === 2
        ? `${names[0]} & ${names[1]} are typing…`
        : `${names.slice(0, 2).join(', ')} & others are typing…`
    : customLabel!;

  return (
    <View accessibilityLiveRegion="polite" style={styles.typingBar}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Animated.View style={[styles.typingDot, { opacity: dot1 }]} />
        <Animated.View style={[styles.typingDot, { opacity: dot2 }]} />
        <Animated.View style={[styles.typingDot, { opacity: dot3 }]} />
      </View>
      <Text style={styles.typingText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

export const openExternalUrlSafely = async (url?: string | null) => {
  if (!url) return;
  const trimmed = url.trim();
  const lower = trimmed.toLowerCase();
  const isAllowedScheme =
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:') ||
    (__DEV__ &&
      (lower.startsWith('http://localhost') ||
        lower.startsWith('http://127.0.0.1') ||
        lower.startsWith('http://10.0.2.2')));

  if (!isAllowedScheme) return;
  try {
    await Linking.openURL(trimmed);
  } catch {
    // ignore
  }
};

const styles = StyleSheet.create({
  topBar: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 14 : 10,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.deepGreen,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  logoBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoBadgeText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.5,
  },
  brandText: {
    color: COLORS.white,
    fontSize: 14.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  rolePill: {
    backgroundColor: 'rgba(217, 242, 228, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(217, 242, 228, 0.32)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
    flexShrink: 0,
  },
  rolePillText: {
    color: COLORS.lightMint,
    fontSize: 10,
    fontWeight: '700',
  },
  welcomeSub: {
    color: COLORS.lightMint,
    fontSize: 11.5,
    opacity: 0.9,
    marginTop: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  switchRoleBtn: {
    backgroundColor: COLORS.emerald,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  switchRoleBtnText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '700',
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellIconText: {
    fontSize: 16,
  },
  unreadBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.mutedGold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: COLORS.charcoal,
    fontSize: 10,
    fontWeight: '800',
  },
  logoutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  logoutBtnText: {
    color: COLORS.white,
    fontSize: 11.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 33, 29, 0.52)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  modalSubtitle: {
    fontSize: 12,
    color: COLORS.slate,
    marginTop: 2,
  },
  markReadBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    ...FLAT_GLOSS.pillActive,
  },
  markReadBtnText: {
    color: COLORS.forest,
    fontSize: 11.5,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  emptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  emptyDesc: {
    fontSize: 12,
    color: COLORS.slate,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  notifCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    ...FLAT_GLOSS.subCard,
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.lightMint,
  },
  notifDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.emerald,
    marginTop: 5,
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  notifBody: {
    fontSize: 12,
    color: COLORS.slate,
    marginTop: 2,
  },
  notifMeta: {
    fontSize: 10.5,
    color: COLORS.mutedText,
    marginTop: 4,
  },
  stateSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...FLAT_GLOSS.secondaryButton,
  },
  stateSelectorCompact: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
  },
  statePinIcon: {
    fontSize: 12,
  },
  stateSelectorText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.forest,
    flexShrink: 1,
  },
  stateChevron: {
    fontSize: 11,
    color: COLORS.slate,
  },
  stateOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.subtleSurface,
  },
  stateOptionActive: {
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: COLORS.emerald,
  },
  stateOptionText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.charcoal,
  },
  stateOptionTextActive: {
    fontWeight: '800',
    color: COLORS.forest,
  },
  checkMark: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.emerald,
  },
  stagedTray: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  stagedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.warmIvory,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 5,
    maxWidth: 195,
  },
  stagedThumb: {
    width: 28,
    height: 28,
    borderRadius: 6,
  },
  pdfBadge: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: COLORS.errorBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfBadgeText: {
    color: COLORS.error,
    fontSize: 9.5,
    fontWeight: '800',
  },
  stagedName: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.charcoal,
  },
  removeChipBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  removeChipText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.slate,
  },
  msgAttachmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 11,
    borderWidth: 1,
  },
  msgAttachmentMine: {
    backgroundColor: '#C8F4C0',
    borderColor: '#A9DF9F',
  },
  msgAttachmentTheirs: {
    backgroundColor: '#F5F6F6',
    borderColor: COLORS.border,
  },
  msgAttachmentImg: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  msgAttName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#111B21',
  },
  msgAttAction: {
    fontSize: 10.5,
    color: '#008069',
    marginTop: 1,
  },
  typingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginHorizontal: 12,
    marginVertical: 4,
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 16,
    borderTopLeftRadius: 3,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: 'rgba(11,20,26,0.08)',
  },
  typingDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: '#00A884',
  },
  typingText: {
    fontSize: 11.5,
    fontStyle: 'italic',
    fontWeight: '700',
    color: '#008069',
  },
});
