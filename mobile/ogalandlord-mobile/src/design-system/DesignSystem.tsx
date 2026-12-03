import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import { COLORS, FLAT_GLOSS, formatNaira, useResponsiveLayout } from '../theme/colors';
import { useBrandTheme } from '../theme/BrandThemeProvider';
import {
  LANGUAGE_OPTIONS,
  SupportedLanguage,
  usePreferences,
} from '../i18n/translations';
import {
  isLiveSpeechRecognitionSupported,
  speakTextAloud,
  startSpeechRecognitionCapture,
  stopSpeakingAloud,
} from '../voice/voiceService';

type FeatherIconName = React.ComponentProps<typeof Feather>['name'];

/**
 * Maps any Feather icon name OR legacy emoji/glyph to a single consistent
 * Feather stroke icon so zero emojis appear in professional interface controls.
 */
const ICON_ALIAS_MAP: Record<string, FeatherIconName> = {
  '＋': 'plus',
  '+': 'plus',
  '🏠': 'home',
  '🏘️': 'home',
  '🏢': 'layers',
  '🏗️': 'plus-square',
  '👥': 'users',
  '👔': 'user-check',
  '📒': 'credit-card',
  '💰': 'credit-card',
  '💳': 'credit-card',
  '🧾': 'file-text',
  '📜': 'file-text',
  '📄': 'file',
  '📥': 'download',
  '📤': 'upload',
  '📎': 'paperclip',
  '📷': 'camera',
  '🖼️': 'image',
  '🧰': 'briefcase',
  '🔧': 'tool',
  '🛠️': 'tool',
  '⚙️': 'settings',
  '🎙️': 'mic',
  '🗣️': 'mic',
  '🔊': 'volume-2',
  '⏹': 'square',
  '🔔': 'bell',
  '📢': 'bell',
  '💬': 'message-square',
  '🤖': 'cpu',
  '✨': 'zap',
  '🔑': 'key',
  '🔒': 'lock',
  '🛡️': 'shield',
  '🤝': 'shield',
  '🌐': 'globe',
  '📍': 'map-pin',
  '🕒': 'clock',
  '⏳': 'clock',
  '⏰': 'clock',
  '📅': 'calendar',
  '📊': 'bar-chart-2',
  '🔍': 'search',
  '🚪': 'log-out',
  '☰': 'menu',
  '✕': 'x',
  '✓': 'check',
  '✅': 'check-circle',
  '⚠': 'alert-triangle',
  '⚠️': 'alert-triangle',
  '❗': 'alert-circle',
  '📡': 'wifi-off',
  '↻': 'refresh-cw',
  '→': 'arrow-right',
  '←': 'arrow-left',
  '▾': 'chevron-down',
  '›': 'chevron-right',
  '•': 'disc',
};

export const resolveFeatherIcon = (icon?: string): FeatherIconName | null => {
  if (!icon) return null;
  const trimmed = icon.trim();
  if (!trimmed) return null;
  if (ICON_ALIAS_MAP[trimmed]) return ICON_ALIAS_MAP[trimmed];
  if (/^[a-z0-9-]+$/i.test(trimmed)) {
    return trimmed as FeatherIconName;
  }
  return 'circle';
};

export const AppIcon: React.FC<{
  name?: string;
  size?: number;
  color?: string;
}> = ({ name, size = 16, color = COLORS.charcoal }) => {
  const resolved = resolveFeatherIcon(name);
  if (!resolved) return null;
  return <Feather name={resolved} size={size} color={color} />;
};

/**
 * Official Uniform Oga-Landlord Geometric Brand Mark
 * Mirrors frontend/shared-ui/BrandLogo.tsx across Web, Admin, and Mobile,
 * or renders the Admin-configured custom logo when enabled.
 */
export const OgaHouseLogo: React.FC<{
  size?: number;
  variant?: 'dark' | 'light';
}> = ({ size = 34, variant = 'dark' }) => {
  const { brand } = useBrandTheme();
  const isCustom = brand.logoMode === 'custom' && Boolean(brand.customLogoUrl);
  const roofPrimary = variant === 'dark' ? brand.mintAccentColor : brand.secondaryColor;
  const houseBase = variant === 'dark' ? '#FFFFFF' : brand.primaryColor;

  if (isCustom && brand.customLogoUrl) {
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${brand.brandName} logo`}
        style={[
          styles.logoContainer,
          {
            width: size,
            height: size,
            borderRadius: Math.max(6, Math.round(size * 0.18)),
            backgroundColor: variant === 'dark' ? 'rgba(255,255,255,0.10)' : 'transparent',
            borderColor: variant === 'dark' ? 'rgba(255,255,255,0.18)' : 'transparent',
            overflow: 'hidden',
          },
        ]}
      >
        <Image
          source={{ uri: brand.customLogoUrl }}
          style={{ width: size, height: size }}
          resizeMode="contain"
        />
      </View>
    );
  }

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${brand.brandName} logo`}
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
        <Path
          d="M5 19.5L20 6.5L35 19.5"
          stroke={roofPrimary}
          strokeWidth={4.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M27.5 8.5H33.5V14.5"
          stroke={roofPrimary}
          strokeWidth={3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M9.5 18.5V33.5H16.8V24.8C16.8 23.6954 17.6954 22.8 18.8 22.8H21.2C22.3046 22.8 23.2 23.6954 23.2 24.8V33.5H30.5V18.5"
          fill={houseBase}
        />
      </Svg>
    </View>
  );
};

export const PrimaryButton: React.FC<{
  label: string;
  icon?: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: any;
}> = ({ label, icon, onPress, loading, disabled, style }) => {
  const { fs } = usePreferences();
  const isDisabled = Boolean(disabled || loading);
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: Boolean(loading) }}
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.86}
      style={[
        styles.primaryBtn,
        isDisabled && { opacity: 0.52 },
        style,
      ]}
    >
      {Platform.OS !== 'web' ? (
        <View pointerEvents="none" style={styles.glossTopHighlight} />
      ) : null}
      {loading ? (
        <ActivityIndicator size="small" color={COLORS.white} />
      ) : (
        <View style={styles.btnInnerRow}>
          {icon ? <AppIcon name={icon} size={15} color={COLORS.white} /> : null}
          <Text style={[styles.primaryBtnText, { fontSize: fs(13) }]}>
            {label}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

export const SecondaryButton: React.FC<{
  label: string;
  icon?: string;
  onPress: () => void;
  disabled?: boolean;
  style?: any;
}> = ({ label, icon, onPress, disabled, style }) => {
  const { fs } = usePreferences();
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.86}
      style={[styles.secondaryBtn, disabled && { opacity: 0.5 }, style]}
    >
      <View style={styles.btnInnerRow}>
        {icon ? <AppIcon name={icon} size={15} color={COLORS.deepGreen} /> : null}
        <Text style={[styles.secondaryBtnText, { fontSize: fs(13) }]}>
          {label}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

export const TertiaryButton: React.FC<{
  label: string;
  icon?: string;
  onPress: () => void;
  disabled?: boolean;
  color?: string;
  style?: any;
}> = ({ label, icon, onPress, disabled, color = COLORS.deepGreen, style }) => {
  const { fs } = usePreferences();
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.75}
      style={[styles.tertiaryBtn, disabled && { opacity: 0.5 }, style]}
    >
      {icon ? <AppIcon name={icon} size={14} color={color} /> : null}
      <Text style={[styles.tertiaryBtnText, { fontSize: fs(12.5), color }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

export const DangerButton: React.FC<{
  label: string;
  icon?: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  solid?: boolean;
  style?: any;
}> = ({ label, icon, onPress, loading, disabled, solid = false, style }) => {
  const { fs } = usePreferences();
  const fg = solid ? COLORS.white : COLORS.error;
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={Boolean(disabled || loading)}
      activeOpacity={0.86}
      style={[
        styles.dangerBtn,
        solid && { backgroundColor: COLORS.error, borderColor: '#A93838' },
        (disabled || loading) && { opacity: 0.55 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <View style={styles.btnInnerRow}>
          {icon ? <AppIcon name={icon} size={14} color={fg} /> : null}
          <Text style={[styles.dangerBtnText, { fontSize: fs(12.5), color: fg }]}>
            {label}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const StatusBadge: React.FC<{
  label: string;
  tone?: StatusTone;
  icon?: string;
}> = ({ label, tone = 'neutral', icon }) => {
  const { fs } = usePreferences();
  const palette = {
    success: { bg: '#E9F6EE', border: '#B7E1C9', text: '#075B3D', icon: 'check' },
    warning: { bg: '#FBF8F0', border: '#E6D7B8', text: '#8C5E12', icon: 'clock' },
    danger: { bg: '#FDF2F2', border: '#EBC2C2', text: '#B83B3B', icon: 'alert-triangle' },
    info: { bg: '#EEF5FC', border: '#BDD6F0', text: '#1E568F', icon: 'info' },
    neutral: { bg: '#F3F6F4', border: '#D6DFDA', text: '#3B4842', icon: '' },
  }[tone];

  // Strip leading emoji/symbol if caller embedded it inside label text
  const cleanedLabel = label.replace(/^[\u2600-\u27BF\uD83C-\uDBFF\uDC00-\uDFFF✓⚠⏳⏰📄❗•]+\s*/, '');
  const resolvedIcon = icon || palette.icon;

  return (
    <View
      accessible
      accessibilityLabel={`Status: ${cleanedLabel}`}
      style={[
        styles.statusBadge,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      {resolvedIcon ? <AppIcon name={resolvedIcon} size={11} color={palette.text} /> : null}
      <Text style={[styles.statusBadgeText, { color: palette.text, fontSize: fs(10.5) }]}>
        {cleanedLabel}
      </Text>
    </View>
  );
};

/**
 * Structured multi-row wrapping segmented navigation / filter bar.
 * Guarantees zero clipped or hidden labels across 320px–1440px.
 */
export interface SegmentedTabItem<T extends string = string> {
  key: T;
  label: string;
  count?: number | string;
  tone?: 'default' | 'danger' | 'success';
}

export const SegmentedTabBar = <T extends string = string>({
  items,
  activeKey,
  onSelect,
  variant = 'container',
  columns,
}: {
  items: SegmentedTabItem<T>[];
  activeKey: T;
  onSelect: (key: T) => void;
  variant?: 'container' | 'chips';
  columns?: number;
}) => {
  const { fs } = usePreferences();
  const { isUltraNarrow } = useResponsiveLayout();

  if (variant === 'chips') {
    return (
      <View style={styles.filterWrapRow}>
        {items.map((item) => {
          const active = item.key === activeKey;
          const isDanger = item.tone === 'danger' && !active;
          return (
            <TouchableOpacity
              key={item.key}
              accessible
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(item.key)}
              activeOpacity={0.85}
              style={[
                styles.filterChipRect,
                active && styles.filterChipRectActive,
                isUltraNarrow && { flexGrow: 1 },
              ]}
            >
              <Text
                style={[
                  styles.filterChipRectText,
                  { fontSize: fs(12) },
                  isDanger && { color: COLORS.error },
                  active && { color: COLORS.white, fontWeight: '700' },
                ]}
              >
                {item.label}
                {item.count !== undefined ? ` (${item.count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  const gridCols = columns ?? (items.length === 4 ? 2 : undefined);

  if (gridCols && gridCols > 0) {
    const rows: SegmentedTabItem<T>[][] = [];
    for (let i = 0; i < items.length; i += gridCols) {
      rows.push(items.slice(i, i + gridCols));
    }
    return (
      <View style={[styles.segmentedOuter, { flexDirection: 'column', flexWrap: 'nowrap', gap: 6 }]}>
        {rows.map((row, rowIdx) => (
          <View key={rowIdx} style={{ flexDirection: 'row', gap: 6 }}>
            {row.map((item) => {
              const active = item.key === activeKey;
              const countColor = active
                ? COLORS.white
                : item.tone === 'danger'
                  ? COLORS.error
                  : COLORS.slate;
              return (
                <TouchableOpacity
                  key={item.key}
                  accessible
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => onSelect(item.key)}
                  activeOpacity={0.85}
                  style={[
                    styles.segmentedCell,
                    { flex: 1, flexGrow: 1, flexBasis: 0, backgroundColor: '#F6F8F7' },
                    active && styles.segmentedCellActive,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentedCellLabel,
                      { fontSize: fs(12) },
                      item.tone === 'danger' && !active && { color: COLORS.error },
                      active && { color: COLORS.white, fontWeight: '700' },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.count !== undefined ? (
                    <View
                      style={[
                        styles.segmentedCountBadge,
                        active ? styles.segmentedCountBadgeActive : null,
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: fs(10.5),
                          fontWeight: '700',
                          color: countColor,
                        }}
                      >
                        {item.count}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
            {row.length < gridCols
              ? Array.from({ length: gridCols - row.length }).map((_, padIdx) => (
                  <View key={`pad-${padIdx}`} style={{ flex: 1 }} />
                ))
              : null}
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.segmentedOuter}>
      {items.map((item) => {
        const active = item.key === activeKey;
        const countColor = active
          ? COLORS.white
          : item.tone === 'danger'
            ? COLORS.error
            : COLORS.slate;
        return (
          <TouchableOpacity
            key={item.key}
            accessible
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(item.key)}
            activeOpacity={0.85}
            style={[
              styles.segmentedCell,
              isUltraNarrow ? { minWidth: '47%' } : { minWidth: 96 },
              active && styles.segmentedCellActive,
            ]}
          >
            <Text
              style={[
                styles.segmentedCellLabel,
                { fontSize: fs(12) },
                item.tone === 'danger' && !active && { color: COLORS.error },
                active && { color: COLORS.white, fontWeight: '700' },
              ]}
            >
              {item.label}
            </Text>
            {item.count !== undefined ? (
              <View
                style={[
                  styles.segmentedCountBadge,
                  active ? styles.segmentedCountBadgeActive : null,
                ]}
              >
                <Text
                  style={{
                    fontSize: fs(10.5),
                    fontWeight: '700',
                    color: countColor,
                  }}
                >
                  {item.count}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

/**
 * Professional informational / compliance callout banner (Section 6C)
 */
export const ComplianceCalloutBanner: React.FC<{
  message: string;
  icon?: string;
}> = ({ message, icon = 'shield' }) => {
  const { fs } = usePreferences();
  return (
    <View style={styles.complianceBanner}>
      <View style={{ marginTop: 1 }}>
        <AppIcon name={icon} size={16} color="#9A6B16" />
      </View>
      <Text style={[styles.complianceBannerText, { fontSize: fs(12) }]}>
        {message}
      </Text>
    </View>
  );
};

/**
 * Full-width labelled rectangular search input with clear icon (Section 6G)
 */
export const SearchInputField: React.FC<{
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
}> = ({ label, value, onChangeText, placeholder = 'Search…' }) => {
  const { fs } = usePreferences();
  return (
    <View style={{ gap: 5 }}>
      {label ? (
        <Text style={[styles.searchFieldLabel, { fontSize: fs(12) }]}>{label}</Text>
      ) : null}
      <View style={styles.searchFieldBox}>
        <AppIcon name="search" size={16} color={COLORS.slate} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.mutedText}
          accessibilityLabel={label || placeholder}
          style={[styles.searchFieldInput, { fontSize: fs(13.5) }]}
        />
        {value.length > 0 ? (
          <TouchableOpacity
            accessible
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => onChangeText('')}
            style={styles.searchClearBtn}
          >
            <AppIcon name="x" size={14} color={COLORS.slate} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};

export const ActionTileCard: React.FC<{
  icon: string;
  title: string;
  subtitle?: string;
  badgeText?: string;
  iconBg?: string;
  onPress: () => void;
  fullWidth?: boolean;
}> = ({ icon, title, subtitle, badgeText, iconBg = COLORS.softMint, onPress, fullWidth }) => {
  const { fs } = usePreferences();
  const { isUltraNarrow } = useResponsiveLayout();
  const useSingleCol = Boolean(fullWidth || isUltraNarrow);

  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle || ''}`}
      onPress={onPress}
      activeOpacity={0.86}
      style={[
        styles.actionTile,
        useSingleCol ? { width: '100%' } : { width: '48.4%', flexGrow: 1 },
      ]}
    >
      <View style={styles.actionTileTopRow}>
        <View style={[styles.actionTileIconWrap, { backgroundColor: iconBg }]}>
          <AppIcon name={icon} size={18} color={COLORS.forest} />
        </View>
        {badgeText ? (
          <View style={styles.tileMiniBadge}>
            <Text style={[styles.tileMiniBadgeText, { fontSize: fs(10) }]}>
              {badgeText}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.actionTileTitle, { fontSize: fs(13.5) }]}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={[styles.actionTileSub, { fontSize: fs(11.5) }]}>
          {subtitle}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
};

export const ReadAloudButton: React.FC<{
  speechText: string;
  lightOnDark?: boolean;
}> = ({ speechText, lightOnDark = false }) => {
  const { fs, t } = usePreferences();
  const [speaking, setSpeaking] = useState(false);
  const speakingRef = useRef(false);
  speakingRef.current = speaking;

  useEffect(() => {
    return () => {
      if (speakingRef.current) stopSpeakingAloud();
    };
  }, []);

  const handlePress = async () => {
    if (speaking) {
      await stopSpeakingAloud();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    const ok = await speakTextAloud(speechText, () => setSpeaking(false));
    if (!ok) setSpeaking(false);
  };

  const fg = lightOnDark ? COLORS.white : COLORS.deepGreen;

  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={speaking ? 'Stop reading aloud' : 'Read information aloud'}
      onPress={handlePress}
      activeOpacity={0.82}
      style={[
        styles.readAloudBtn,
        lightOnDark ? styles.readAloudLight : styles.readAloudSurface,
      ]}
    >
      <AppIcon name={speaking ? 'square' : 'volume-2'} size={13} color={fg} />
      <Text style={[styles.readAloudText, { fontSize: fs(11), color: fg }]}>
        {speaking ? t('stopListening') : t('listenAloud')}
      </Text>
    </TouchableOpacity>
  );
};

export const VoiceMicBanner: React.FC<{
  title: string;
  subtitle: string;
  onPress: () => void;
}> = ({ title, subtitle, onPress }) => {
  const { fs } = usePreferences();
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={onPress}
      activeOpacity={0.86}
      style={styles.voiceBanner}
    >
      <View style={styles.voiceMicBox}>
        <AppIcon name="mic" size={18} color={COLORS.white} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.voiceBannerTitle, { fontSize: fs(13) }]}>
          {title}
        </Text>
        <Text style={[styles.voiceBannerSub, { fontSize: fs(11.5) }]}>
          {subtitle}
        </Text>
      </View>
      <AppIcon name="chevron-right" size={16} color={COLORS.deepGreen} />
    </TouchableOpacity>
  );
};

export const MobileSubScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack: () => void;
  rightElement?: React.ReactNode;
}> = ({ title, subtitle, backLabel = 'Back', onBack, rightElement }) => {
  const { fs } = usePreferences();
  return (
    <View
      style={{
        padding: 12,
        gap: 8,
        ...FLAT_GLOSS.card,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <SecondaryButton icon="arrow-left" label={backLabel} onPress={onBack} />
        {rightElement}
      </View>
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: fs(17), fontWeight: '800', color: COLORS.forest }}>{title}</Text>
        {subtitle ? (
          <Text style={{ fontSize: fs(12), color: COLORS.slate, lineHeight: 18 }}>{subtitle}</Text>
        ) : null}
      </View>
    </View>
  );
};

export const VoiceAssistantModal: React.FC<{
  visible: boolean;
  roleLabel: 'Landlord' | 'Tenant';
  suggestedPrompts: string[];
  onClose: () => void;
  onSubmitUtterance: (utterance: string) => void;
}> = ({ visible, roleLabel, suggestedPrompts, onClose, onSubmitUtterance }) => {
  const { fs } = usePreferences();
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [micPermStatus, setMicPermStatus] = useState<'unknown' | 'granted' | 'denied' | 'blocked'>('unknown');
  const [sessionRef, setSessionRef] = useState<{ stop: () => void } | null>(null);
  const inputRef = useRef<TextInput | null>(null);

  // Animated 5-bar speaking equalizer + pulsing halo ring
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const barAnims = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.7),
    new Animated.Value(1.0),
    new Animated.Value(0.6),
    new Animated.Value(0.4),
  ]).current;

  useEffect(() => {
    if (!visible) {
      if (sessionRef) sessionRef.stop();
      setListening(false);
      return;
    }
    // Check current Android microphone permission status when modal opens
    if (Platform.OS === 'android') {
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
        .then((has) => setMicPermStatus(has ? 'granted' : 'denied'))
        .catch(() => {});
    } else {
      setMicPermStatus('granted');
    }
  }, [visible, sessionRef]);

  useEffect(() => {
    if (!listening) {
      pulseAnim.setValue(1);
      barAnims.forEach((b, i) => b.setValue([0.35, 0.7, 1.0, 0.6, 0.4][i]));
      return;
    }

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.22,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    const barLoops = barAnims.map((anim, idx) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(idx * 90),
          Animated.timing(anim, {
            toValue: 1,
            duration: 280 + idx * 45,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0.25,
            duration: 280 + idx * 45,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      )
    );

    pulseLoop.start();
    barLoops.forEach((l) => l.start());
    return () => {
      pulseLoop.stop();
      barLoops.forEach((l) => l.stop());
    };
  }, [listening, pulseAnim, barAnims]);

  const requestAndroidMicPermission = async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;
    try {
      const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      if (already) {
        setMicPermStatus('granted');
        return true;
      }
      const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
        title: 'Microphone Permission',
        message: 'Oga-Landlord needs microphone access so you can speak your property or tenant requests.',
        buttonPositive: 'Allow',
        buttonNegative: 'Deny',
      });
      if (res === PermissionsAndroid.RESULTS.GRANTED) {
        setMicPermStatus('granted');
        setVoiceNote(null);
        return true;
      }
      if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        setMicPermStatus('blocked');
        setVoiceNote('Microphone permission was permanently denied. Tap "Open Settings" below to enable Microphone for OgaLandLord.');
        return false;
      }
      setMicPermStatus('denied');
      setVoiceNote('Microphone permission is required to speak. Tap "Allow Microphone" below to grant access.');
      return false;
    } catch {
      return false;
    }
  };

  const handleToggleMic = async () => {
    if (listening) {
      if (sessionRef) sessionRef.stop();
      setListening(false);
      return;
    }
    setVoiceNote(null);

    const granted = await requestAndroidMicPermission();
    if (!granted) return;

    if (isLiveSpeechRecognitionSupported()) {
      const session = startSpeechRecognitionCapture({
        onTranscript: (txt) => setTranscript(txt),
        onError: (msg) => {
          setListening(false);
          setVoiceNote(msg);
        },
        onEnd: () => setListening(false),
      });
      if (session) {
        setSessionRef(session);
        setListening(true);
      }
      return;
    }

    // Native Android/iOS: activate animated listening UI & focus keyboard dictation input
    setListening(true);
    setVoiceNote('Microphone active — tap the microphone icon on your keyboard to dictate, or tap any spoken request below.');
    setTimeout(() => inputRef.current?.focus(), 120);
  };

  const submitNow = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    if (sessionRef) sessionRef.stop();
    setListening(false);
    setTranscript('');
    onClose();
    onSubmitUtterance(trimmed);
  };

  if (!visible) return null;

  return (
    <View style={{ gap: 12 }}>
      <MobileSubScreenHeader
        title={`Voice Helper (${roleLabel})`}
        subtitle="Speak your request or tap a common action below"
        onBack={onClose}
      />
      <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
        {/* Interactive Speaking Circle & Animated Equalizer Waveform */}
        <View
          style={{
            alignItems: 'center',
            paddingVertical: 14,
            paddingHorizontal: 12,
            borderRadius: 14,
            backgroundColor: listening ? '#EAF7F0' : '#F6F9F7',
            borderWidth: 1,
            borderColor: listening ? '#9BDCC0' : '#E0EAE4',
            gap: 10,
          }}
        >
          <TouchableOpacity
            onPress={handleToggleMic}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={listening ? 'Stop listening' : 'Tap microphone to speak'}
            style={{ alignItems: 'center', justifyContent: 'center', width: 88, height: 88 }}
          >
            <Animated.View
              style={{
                position: 'absolute',
                width: 82,
                height: 82,
                borderRadius: 41,
                backgroundColor: listening ? 'rgba(22, 132, 91, 0.22)' : 'rgba(18, 61, 50, 0.08)',
                transform: [{ scale: pulseAnim }],
              }}
            />
            <View
              style={{
                width: 62,
                height: 62,
                borderRadius: 31,
                backgroundColor: listening ? COLORS.emerald : COLORS.forest,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AppIcon name={listening ? 'square' : 'mic'} size={26} color={COLORS.white} />
            </View>
          </TouchableOpacity>

          {/* Animated Speaking Equalizer Bars */}
          {listening ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 28 }}>
              {barAnims.map((bar, idx) => (
                <Animated.View
                  key={idx}
                  style={{
                    width: 5,
                    height: 26,
                    borderRadius: 3,
                    backgroundColor: COLORS.emerald,
                    transform: [{ scaleY: bar }],
                  }}
                />
              ))}
            </View>
          ) : null}

          <Text style={{ fontSize: fs(13), fontWeight: '800', color: COLORS.forest, textAlign: 'center' }}>
            {listening ? 'Listening… Tap to Stop' : 'Tap Microphone to Speak'}
          </Text>
          <Text style={{ fontSize: fs(11.5), color: COLORS.mutedText, textAlign: 'center' }}>
            {micPermStatus === 'denied' || micPermStatus === 'blocked'
              ? 'Microphone access is currently turned off for OgaLandLord.'
              : 'Oga-Landlord only listens when you tap the microphone.'}
          </Text>

          {micPermStatus === 'denied' || micPermStatus === 'blocked' ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <TouchableOpacity
                onPress={requestAndroidMicPermission}
                style={{
                  backgroundColor: COLORS.emerald,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: fs(12), fontWeight: '800' }}>
                  Allow Microphone
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => Linking.openSettings().catch(() => {})}
                style={{
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: '#CDD6D1',
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: COLORS.forest, fontSize: fs(12), fontWeight: '700' }}>
                  Open Settings
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {voiceNote ? (
          <View style={styles.warningNote}>
            <Text style={[styles.warningNoteText, { fontSize: fs(12) }]}>{voiceNote}</Text>
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <TextInput
            ref={inputRef}
            value={transcript}
            onChangeText={setTranscript}
            returnKeyType="send"
            onSubmitEditing={() => {
              if (transcript.trim()) submitNow(transcript);
            }}
            onKeyPress={(e: any) => {
              if (
                Platform.OS === 'web' &&
                e.nativeEvent?.key === 'Enter' &&
                !e.nativeEvent?.shiftKey &&
                transcript.trim()
              ) {
                e.preventDefault?.();
                submitNow(transcript);
              }
            }}
            placeholder="Speak with keyboard mic or type your request…"
            placeholderTextColor={COLORS.mutedText}
            style={[styles.inputBox, { fontSize: fs(13.5) }]}
          />
          {transcript.trim().length > 0 ? (
            <PrimaryButton
              icon="arrow-right"
              label="Run This Request"
              onPress={() => submitNow(transcript)}
            />
          ) : null}
        </View>

        <Text style={[styles.sectionMicroTitle, { fontSize: fs(11), marginTop: 4 }]}>
          COMMON REQUESTS
        </Text>
        <View style={{ gap: 6 }}>
          {suggestedPrompts.map((p, idx) => (
            <TouchableOpacity
              key={idx}
              onPress={() => submitNow(p)}
              style={styles.promptOptionRow}
              activeOpacity={0.82}
            >
              <Text style={[styles.promptOptionText, { fontSize: fs(13) }]}>"{p}"</Text>
              <AppIcon name="arrow-right" size={15} color={COLORS.emerald} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>
  );
};

export const LanguageAndAccessibilityModal: React.FC<{
  visible: boolean;
  onClose: () => void;
}> = ({ visible, onClose }) => {
  const { language, setLanguage, textScale, setTextScale, fs } = usePreferences();

  if (!visible) return null;

  return (
    <View style={{ gap: 12 }}>
      <MobileSubScreenHeader
        title="Language & Reading Size"
        subtitle="Choose your preferred language and comfortable text size"
        onBack={onClose}
      />
      <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
        <Text style={[styles.sectionMicroTitle, { fontSize: fs(11) }]}>TEXT READING SIZE</Text>
        <View style={styles.twoColRow}>
          <TouchableOpacity
            onPress={() => setTextScale('standard')}
            style={[
              styles.choicePillCard,
              textScale === 'standard' && styles.choicePillCardActive,
            ]}
          >
            <Text style={[styles.choicePillTitle, { fontSize: fs(13) }]}>Standard (1.0×)</Text>
            <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>Default text size</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setTextScale('large')}
            style={[
              styles.choicePillCard,
              textScale === 'large' && styles.choicePillCardActive,
            ]}
          >
            <Text style={[styles.choicePillTitle, { fontSize: fs(14) }]}>Large Text (1.15×)</Text>
            <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>Larger reading size</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionMicroTitle, { fontSize: fs(11), marginTop: 4 }]}>
          PREFERRED LANGUAGE
        </Text>
        <View style={{ gap: 6 }}>
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = language === opt.code;
            return (
              <TouchableOpacity
                key={opt.code}
                onPress={() => setLanguage(opt.code as SupportedLanguage)}
                style={[styles.promptOptionRow, active && styles.choicePillCardActive]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.choicePillTitle, { fontSize: fs(13.5) }]}>{opt.label}</Text>
                  <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>{opt.nativeLabel}</Text>
                </View>
                {active ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <AppIcon name="check" size={15} color={COLORS.deepGreen} />
                    <Text style={{ fontWeight: '700', color: COLORS.deepGreen, fontSize: fs(12) }}>
                      Selected
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <PrimaryButton label="Save & Return" onPress={onClose} style={{ marginTop: 4 }} />
      </View>
    </View>
  );
};

export const FormField: React.FC<{
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'numeric' | 'phone-pad';
  secureTextEntry?: boolean;
  multiline?: boolean;
  helperText?: string;
  errorText?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  rightElement?: React.ReactNode;
}> = ({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  secureTextEntry,
  multiline,
  helperText,
  errorText,
  autoCapitalize = 'sentences',
  rightElement,
}) => {
  const { fs } = usePreferences();
  const [focused, setFocused] = useState(false);

  return (
    <View style={{ gap: 5 }}>
      <Text style={[styles.fieldLabel, { fontSize: fs(12.5) }]}>{label}</Text>
      <View
        style={[
          styles.fieldInputWrap,
          focused && { borderColor: COLORS.emerald, borderWidth: 1.5 },
          Boolean(errorText) && { borderColor: COLORS.error },
          multiline && { minHeight: 86, alignItems: 'flex-start' },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={COLORS.mutedText}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          multiline={multiline}
          autoCapitalize={autoCapitalize}
          accessibilityLabel={label}
          style={[
            styles.fieldInput,
            { fontSize: fs(14) },
            multiline && { minHeight: 72, textAlignVertical: 'top' },
          ]}
        />
        {rightElement}
      </View>
      {errorText ? (
        <Text style={[styles.fieldHelper, { fontSize: fs(11.5), color: COLORS.error }]}>
          {errorText}
        </Text>
      ) : helperText ? (
        <Text style={[styles.fieldHelper, { fontSize: fs(11.5) }]}>{helperText}</Text>
      ) : null}
    </View>
  );
};

export interface PickerOption {
  value: string;
  label: string;
  subtitle?: string;
}

export const PickerModalField: React.FC<{
  label: string;
  value: string;
  options: PickerOption[];
  placeholder?: string;
  searchable?: boolean;
  onSelect: (nextValue: string) => void;
}> = ({ label, value, options, placeholder = 'Select an option…', searchable = false, onSelect }) => {
  const { fs } = usePreferences();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedObj = options.find((o) => o.value === value);
  const filtered =
    searchable && search.trim()
      ? options.filter(
          (o) =>
            o.label.toLowerCase().includes(search.trim().toLowerCase()) ||
            (o.subtitle || '').toLowerCase().includes(search.trim().toLowerCase())
        )
      : options;

  return (
    <View style={{ gap: 5 }}>
      <Text style={[styles.fieldLabel, { fontSize: fs(12.5) }]}>{label}</Text>
      <TouchableOpacity
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selectedObj ? selectedObj.label : placeholder}`}
        onPress={() => {
          setSearch('');
          setOpen((prev) => !prev);
        }}
        activeOpacity={0.85}
        style={[
          styles.pickerTrigger,
          open && { borderColor: COLORS.emerald, borderWidth: 1.5 },
        ]}
      >
        <Text
          style={[
            styles.pickerTriggerText,
            { fontSize: fs(13.5) },
            !selectedObj && { color: COLORS.mutedText, fontWeight: '500' },
          ]}
        >
          {selectedObj ? selectedObj.label : placeholder}
        </Text>
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.slate} />
      </TouchableOpacity>

      {open ? (
        <View
          style={{
            padding: 10,
            gap: 8,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: COLORS.emerald,
            backgroundColor: COLORS.white,
          }}
        >
          {searchable ? (
            <SearchInputField
              value={search}
              onChangeText={setSearch}
              placeholder="Filter options…"
            />
          ) : null}

          <ScrollView nestedScrollEnabled style={{ maxHeight: 240 }} contentContainerStyle={{ gap: 5 }}>
            {filtered.length === 0 ? (
              <Text style={{ textAlign: 'center', padding: 12, color: COLORS.slate, fontSize: fs(12.5) }}>
                No matching options found.
              </Text>
            ) : (
              filtered.map((opt) => {
                const active = opt.value === value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => {
                      onSelect(opt.value);
                      setOpen(false);
                    }}
                    style={[styles.promptOptionRow, active && styles.choicePillCardActive]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.choicePillTitle, { fontSize: fs(13) }]}>{opt.label}</Text>
                      {opt.subtitle ? (
                        <Text style={[styles.choicePillSub, { fontSize: fs(11) }]}>
                          {opt.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    {active ? <AppIcon name="check" size={15} color={COLORS.emerald} /> : null}
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
};

export const StepProgressHeader: React.FC<{
  currentStep: number;
  totalSteps: number;
  stepTitle?: string;
}> = ({ currentStep, totalSteps, stepTitle }) => {
  const { fs } = usePreferences();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {Array.from({ length: totalSteps }).map((_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 5,
              borderRadius: 3,
              backgroundColor: i < currentStep ? COLORS.emerald : '#D7E2DC',
            }}
          />
        ))}
        <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.deepGreen, marginLeft: 4 }}>
          Step {currentStep} of {totalSteps}
        </Text>
      </View>
      {stepTitle ? (
        <Text style={{ fontSize: fs(15), fontWeight: '700', color: COLORS.charcoal }}>
          {stepTitle}
        </Text>
      ) : null}
    </View>
  );
};

export const EmptyStateCard: React.FC<{
  icon: string;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, message, actionLabel, onAction }) => {
  const { fs } = usePreferences();
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIconBox}>
        <AppIcon name={icon} size={22} color={COLORS.deepGreen} />
      </View>
      <Text style={[styles.emptyCardTitle, { fontSize: fs(15) }]}>{title}</Text>
      <Text style={[styles.emptyCardMsg, { fontSize: fs(12.5) }]}>{message}</Text>
      {actionLabel && onAction ? (
        <PrimaryButton label={actionLabel} onPress={onAction} style={{ marginTop: 8, width: '100%' }} />
      ) : null}
    </View>
  );
};

export const OfflineOrErrorBanner: React.FC<{
  message: string;
  isCachedFallback?: boolean;
  onRetry?: () => void;
}> = ({ message, isCachedFallback, onRetry }) => {
  const { fs } = usePreferences();
  const fg = isCachedFallback ? '#784F00' : '#9F2D2D';
  return (
    <View
      style={[
        styles.netBanner,
        isCachedFallback ? styles.netBannerWarn : styles.netBannerErr,
      ]}
    >
      <View style={{ marginTop: 2 }}>
        <AppIcon
          name={isCachedFallback ? 'wifi-off' : 'alert-triangle'}
          size={16}
          color={fg}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: fs(12.5), fontWeight: '700', color: fg }}>
          {isCachedFallback ? 'Offline / Cached View' : 'Connection Notice'}
        </Text>
        <Text style={{ fontSize: fs(12), color: fg, marginTop: 2 }}>
          {message}
        </Text>
      </View>
      {onRetry ? (
        <TouchableOpacity onPress={onRetry} style={styles.retryBtn}>
          <AppIcon name="refresh-cw" size={13} color={COLORS.forest} />
          <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.forest }}>
            Retry
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

export const ConfirmActionModal: React.FC<{
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ visible, title, message, confirmLabel, destructive, loading, onConfirm, onCancel }) => {
  const { fs } = usePreferences();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={[styles.sheetBackdrop, { justifyContent: 'center', padding: 18 }]}>
        <View style={[styles.sheetCard, { borderRadius: 10 }]}>
          <Text style={[styles.sheetTitle, { fontSize: fs(16.5) }]}>{title}</Text>
          <Text style={[styles.sheetSubtitle, { fontSize: fs(13), marginTop: 8, lineHeight: 20 }]}>
            {message}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 }}>
            <SecondaryButton label="Cancel" onPress={onCancel} style={{ flex: 1, minWidth: 110 }} />
            {destructive ? (
              <DangerButton
                solid
                label={confirmLabel}
                loading={loading}
                onPress={onConfirm}
                style={{ flex: 1, minWidth: 120 }}
              />
            ) : (
              <PrimaryButton
                label={confirmLabel}
                loading={loading}
                onPress={onConfirm}
                style={{ flex: 1, minWidth: 120 }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

export const ImageLightboxModal: React.FC<{
  visible: boolean;
  images: Array<{ url: string; caption?: string | null }>;
  initialIndex?: number;
  onClose: () => void;
}> = ({ visible, images, initialIndex = 0, onClose }) => {
  const { fs } = usePreferences();
  const [idx, setIdx] = useState(initialIndex);

  useEffect(() => {
    setIdx(Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1)));
  }, [initialIndex, images.length, visible]);

  if (!visible || images.length === 0) return null;
  const cur = images[idx] || images[0];

  return (
    <View style={{ gap: 12 }}>
      <MobileSubScreenHeader
        title={`Photo Viewer (${idx + 1} of ${images.length})`}
        subtitle={cur.caption || 'Inspection & listing photo'}
        onBack={onClose}
      />
      <View
        style={{
          backgroundColor: '#0E241E',
          borderRadius: 8,
          padding: 12,
          gap: 12,
          alignItems: 'center',
        }}
      >
        <Image source={{ uri: cur.url }} style={styles.lightboxImg} resizeMode="contain" />
        {cur.caption ? (
          <Text style={[styles.lightboxCaption, { fontSize: fs(13) }]}>{cur.caption}</Text>
        ) : null}

        {images.length > 1 ? (
          <View style={styles.lightboxNavRow}>
            <TouchableOpacity
              onPress={() => setIdx((p) => (p - 1 + images.length) % images.length)}
              style={styles.lightboxArrowBtn}
            >
              <AppIcon name="arrow-left" size={15} color={COLORS.white} />
              <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: fs(13) }}>Previous</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setIdx((p) => (p + 1) % images.length)}
              style={styles.lightboxArrowBtn}
            >
              <Text style={{ color: COLORS.white, fontWeight: '700', fontSize: fs(13) }}>Next</Text>
              <AppIcon name="arrow-right" size={15} color={COLORS.white} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const CHART_COLORS = ['#16845B', '#123D32', '#D9A441', '#2B6CB0', '#0D9488', '#C94B4B'];

export const AiInlineChartCard: React.FC<{ chart: any }> = ({ chart }) => {
  const { fs } = usePreferences();
  const rawSeries: Array<{ label: string; value: number }> = Array.isArray(chart?.data)
    ? chart.data.map((d: any) => ({
        label: String(d.label || d.name || d.category || 'Item'),
        value: Number(d.value ?? d.amount ?? d.count ?? 0),
      }))
    : Array.isArray(chart?.labels) && Array.isArray(chart?.values)
      ? chart.labels.map((l: any, i: number) => ({
          label: String(l),
          value: Number(chart.values[i] ?? 0),
        }))
      : [];

  if (rawSeries.length === 0) return null;
  const total = rawSeries.reduce((acc, s) => acc + Math.max(0, s.value), 0) || 1;
  const maxVal = Math.max(...rawSeries.map((s) => Math.max(0, s.value)), 1);
  const isDonut =
    String(chart?.type || chart?.chartType || '').toLowerCase().includes('donut') ||
    String(chart?.type || '').toLowerCase().includes('pie');
  const isCurrency = Boolean(
    chart?.isCurrency ||
      String(chart?.unit || '').includes('₦') ||
      String(chart?.title || '').toLowerCase().includes('rent')
  );

  const fmtVal = (v: number) => (isCurrency || v >= 50000 ? formatNaira(v) : v.toLocaleString());

  return (
    <View style={styles.chartCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <AppIcon name="bar-chart-2" size={15} color={COLORS.forest} />
        <Text style={[styles.chartTitle, { fontSize: fs(13) }]}>
          {chart?.title || (isDonut ? 'Portfolio Breakdown' : 'Comparison Chart')}
        </Text>
      </View>

      {isDonut ? (
        <View style={{ gap: 10, marginTop: 8 }}>
          <View style={styles.segmentedBarTrack}>
            {rawSeries.map((s, i) => {
              const pct = Math.max(4, (Math.max(0, s.value) / total) * 100);
              return (
                <View
                  key={i}
                  style={{
                    flex: pct,
                    height: 12,
                    backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
                  }}
                />
              );
            })}
          </View>
          <View style={{ gap: 6 }}>
            {rawSeries.map((s, i) => {
              const pct = Math.round((Math.max(0, s.value) / total) * 100);
              return (
                <View key={i} style={styles.chartLegendRow}>
                  <View
                    style={[
                      styles.chartDot,
                      { backgroundColor: CHART_COLORS[i % CHART_COLORS.length] },
                    ]}
                  />
                  <Text style={[styles.chartLegendLabel, { fontSize: fs(12) }]}>{s.label}</Text>
                  <Text style={[styles.chartLegendValue, { fontSize: fs(12) }]}>
                    {fmtVal(s.value)} ({pct}%)
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : (
        <View style={{ gap: 8, marginTop: 8 }}>
          {rawSeries.map((s, i) => {
            const widthPct = Math.max(5, Math.round((Math.max(0, s.value) / maxVal) * 100));
            return (
              <View key={i} style={{ gap: 3 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={{ fontSize: fs(12), fontWeight: '600', color: COLORS.charcoal, flex: 1 }}>
                    {s.label}
                  </Text>
                  <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.forest }}>
                    {fmtVal(s.value)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={{
                      width: `${widthPct}%`,
                      height: 8,
                      borderRadius: 3,
                      backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  logoContainer: {
    backgroundColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  glossTopHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  primaryBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...FLAT_GLOSS.primaryButton,
  },
  primaryBtnText: {
    color: COLORS.white,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  secondaryBtn: {
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.secondaryButton,
  },
  secondaryBtnText: {
    color: COLORS.deepGreen,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  tertiaryBtn: {
    minHeight: 34,
    paddingHorizontal: 6,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  tertiaryBtnText: {
    fontWeight: '700',
    flexShrink: 1,
  },
  dangerBtn: {
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.dangerButton,
  },
  dangerBtnText: {
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  btnInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statusBadgeText: {
    fontWeight: '700',
    letterSpacing: 0.15,
    flexShrink: 1,
  },
  segmentedOuter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 4,
  },
  segmentedCell: {
    flexGrow: 1,
    minHeight: 36,
    borderRadius: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  segmentedCellActive: {
    backgroundColor: COLORS.forest,
  },
  segmentedCellLabel: {
    color: COLORS.charcoal,
    fontWeight: '600',
    flexShrink: 1,
  },
  segmentedCountBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: '#EEF2EF',
  },
  segmentedCountBadgeActive: {
    backgroundColor: COLORS.emerald,
  },
  filterWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterChipRect: {
    minHeight: 36,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 6,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#D4DDD8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipRectActive: {
    backgroundColor: COLORS.deepGreen,
    borderColor: '#054830',
  },
  filterChipRectText: {
    color: COLORS.charcoal,
    fontWeight: '600',
  },
  complianceBanner: {
    backgroundColor: COLORS.warmSand,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E6D7B8',
    borderLeftWidth: 3,
    borderLeftColor: COLORS.mutedGold,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  complianceBannerText: {
    flex: 1,
    color: '#4E3B14',
    fontWeight: '600',
    lineHeight: 18,
  },
  searchFieldLabel: {
    fontWeight: '600',
    color: '#394640',
  },
  searchFieldBox: {
    minHeight: 42,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    ...FLAT_GLOSS.input,
  },
  searchFieldInput: {
    flex: 1,
    minWidth: 0,
    color: COLORS.charcoal,
    paddingVertical: 8,
  },
  searchClearBtn: {
    padding: 4,
  },
  actionTile: {
    minHeight: 92,
    padding: 12,
    justifyContent: 'space-between',
    gap: 6,
    ...FLAT_GLOSS.card,
  },
  actionTileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  actionTileIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(18,61,50,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileMiniBadge: {
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: '#B7E1C9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    flexShrink: 1,
  },
  tileMiniBadgeText: {
    color: COLORS.deepGreen,
    fontWeight: '700',
  },
  actionTileTitle: {
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  actionTileSub: {
    color: COLORS.slate,
    lineHeight: 16,
  },
  readAloudBtn: {
    minHeight: 32,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexShrink: 0,
  },
  readAloudLight: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  readAloudSurface: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#C5D2CC',
  },
  readAloudText: {
    fontWeight: '700',
  },
  voiceBanner: {
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    ...FLAT_GLOSS.card,
    backgroundColor: COLORS.softMint,
    borderColor: '#BBE3CC',
  },
  voiceMicBox: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.primaryButton,
  },
  voiceBannerTitle: {
    fontWeight: '700',
    color: COLORS.deepGreen,
  },
  voiceBannerSub: {
    color: COLORS.forest,
    marginTop: 2,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 40, 33, 0.56)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 30 : 20,
    maxHeight: '90%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  sheetTitle: {
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  sheetSubtitle: {
    color: COLORS.slate,
    marginTop: 2,
  },
  closeIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 6,
    backgroundColor: COLORS.warmIvory,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePermissionBox: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 6,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  voicePermissionText: {
    color: COLORS.charcoal,
    lineHeight: 18,
  },
  warningNote: {
    backgroundColor: COLORS.warningBg,
    borderRadius: 6,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E6D7B8',
  },
  warningNoteText: {
    color: '#784F00',
    fontWeight: '600',
  },
  inputBox: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.charcoal,
    ...FLAT_GLOSS.input,
  },
  sectionMicroTitle: {
    fontWeight: '700',
    color: COLORS.slate,
    letterSpacing: 0.5,
  },
  promptOptionRow: {
    minHeight: 46,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  promptOptionText: {
    flex: 1,
    fontWeight: '600',
    color: COLORS.forest,
  },
  twoColRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  choicePillCard: {
    flex: 1,
    minWidth: 130,
    minHeight: 54,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
  },
  choicePillCardActive: {
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.emerald,
  },
  choicePillTitle: {
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  choicePillSub: {
    color: COLORS.slate,
    marginTop: 2,
  },
  fieldLabel: {
    fontWeight: '600',
    color: COLORS.charcoal,
  },
  fieldInputWrap: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    ...FLAT_GLOSS.input,
  },
  fieldInput: {
    flex: 1,
    minWidth: 0,
    color: COLORS.charcoal,
    paddingVertical: 9,
  },
  fieldHelper: {
    color: COLORS.slate,
  },
  pickerTrigger: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    ...FLAT_GLOSS.input,
  },
  pickerTriggerText: {
    flex: 1,
    fontWeight: '600',
    color: COLORS.charcoal,
  },
  emptyCard: {
    padding: 20,
    alignItems: 'center',
    gap: 6,
    ...FLAT_GLOSS.card,
  },
  emptyIconBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: '#BBE3CC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyCardTitle: {
    fontWeight: '700',
    color: COLORS.charcoal,
    textAlign: 'center',
  },
  emptyCardMsg: {
    color: COLORS.slate,
    textAlign: 'center',
    lineHeight: 18,
  },
  netBanner: {
    borderRadius: 6,
    padding: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  netBannerWarn: {
    backgroundColor: COLORS.warningBg,
    borderColor: '#E6D7B8',
  },
  netBannerErr: {
    backgroundColor: COLORS.errorBg,
    borderColor: '#EBC2C2',
  },
  retryBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(12, 20, 17, 0.94)',
    justifyContent: 'space-between',
    padding: 18,
    paddingTop: Platform.OS === 'ios' ? 48 : 24,
  },
  lightboxTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lightboxCloseBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  lightboxCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  lightboxImg: {
    width: '100%',
    height: '78%',
    borderRadius: 8,
  },
  lightboxCaption: {
    color: COLORS.white,
    fontWeight: '600',
    textAlign: 'center',
  },
  lightboxNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
  },
  lightboxArrowBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  chartCard: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginTop: 8,
  },
  chartTitle: {
    fontWeight: '700',
    color: COLORS.forest,
  },
  segmentedBarTrack: {
    height: 12,
    borderRadius: 4,
    overflow: 'hidden',
    flexDirection: 'row',
    backgroundColor: '#DCE4E0',
  },
  chartLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chartDot: {
    width: 9,
    height: 9,
    borderRadius: 2,
  },
  chartLegendLabel: {
    flex: 1,
    color: COLORS.charcoal,
    fontWeight: '600',
  },
  chartLegendValue: {
    color: COLORS.forest,
    fontWeight: '700',
  },
  barTrack: {
    height: 8,
    borderRadius: 3,
    backgroundColor: '#DCE4E0',
    overflow: 'hidden',
  },
});
