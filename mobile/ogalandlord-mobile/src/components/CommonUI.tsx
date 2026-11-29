import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  StyleSheet,
  Platform,
  Image,
  Linking,
} from 'react-native';
import { COLORS, formatShortDate } from '../theme/colors';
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
            OgaLandLord®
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
          <Text style={styles.bellIconText}>🔔</Text>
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
  // Strictly show ONLY unread notifications under notification icon
  const unreadItems = (notifications || []).filter((n) => !n.isRead);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Unread Notifications</Text>
              <Text style={styles.modalSubtitle}>
                {unreadItems.length === 0
                  ? 'You are all caught up'
                  : `${unreadItems.length} unread alert${unreadItems.length === 1 ? '' : 's'}`}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {unreadItems.length > 0 && (
                <TouchableOpacity onPress={onMarkAllRead} style={styles.markReadBtn}>
                  <Text style={styles.markReadBtnText}>Mark all read</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10, paddingVertical: 8 }}>
            {unreadItems.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No Unread Notifications</Text>
                <Text style={styles.emptyDesc}>
                  Read notifications and opened chats are automatically cleared from this tray.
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
                    <Text style={styles.notifBody} numberOfLines={3}>
                      {n.body || n.message || ''}
                    </Text>
                    <Text style={styles.notifMeta}>{formatShortDate(n.createdAtUtc)}</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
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
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        style={[styles.stateSelectorBtn, compact && styles.stateSelectorCompact]}
        activeOpacity={0.8}
      >
        <Text style={styles.statePinIcon}>📍</Text>
        <Text style={styles.stateSelectorText} numberOfLines={1}>
          {displayLabel}
        </Text>
        <Text style={styles.stateChevron}>▾</Text>
      </TouchableOpacity>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Select Nigerian State</Text>
                <Text style={styles.modalSubtitle}>
                  Lock property search &amp; results strictly to your chosen state
                </Text>
              </View>
              <TouchableOpacity onPress={() => setOpen(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 6, paddingVertical: 6 }}>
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
                  {value === '' && <Text style={styles.checkMark}>✓</Text>}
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
                    {active && <Text style={styles.checkMark}>✓</Text>}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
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
  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  return (
    <View style={{ gap: 6, marginTop: 6 }}>
      {attachments.map((att, idx) => {
        const mime = String(att.contentType || '').toLowerCase();
        const name = String(att.fileName || 'Attachment');
        const isPdf = mime.includes('pdf') || name.toLowerCase().endsWith('.pdf');
        const directImg = !isPdf && (att.viewUrl || att.fileUrl);

        return (
          <TouchableOpacity
            key={att.id || att.objectKey || idx}
            onPress={() => onOpenAttachment(att)}
            style={[
              styles.msgAttachmentCard,
              isMine ? styles.msgAttachmentMine : styles.msgAttachmentTheirs,
            ]}
            activeOpacity={0.85}
          >
            {directImg && String(directImg).startsWith('http') ? (
              <Image source={{ uri: directImg }} style={styles.msgAttachmentImg} resizeMode="cover" />
            ) : (
              <View style={[styles.pdfBadge, { width: 34, height: 34 }]}>
                <Text style={styles.pdfBadgeText}>{isPdf ? 'PDF' : 'IMG'}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.msgAttName} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.msgAttAction}>
                Tap to view {isPdf ? 'PDF document' : 'image'}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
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
  try {
    await Linking.openURL(url);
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
    backgroundColor: COLORS.softMint,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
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
    borderRadius: 14,
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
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
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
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
    maxWidth: 170,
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
