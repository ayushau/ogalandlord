import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, formatNaira } from '../theme/colors';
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

/**
 * Official OgaLandLord House-Mark Logo (pure React Native primitives for 60fps rendering on all devices)
 */
export const OgaHouseLogo: React.FC<{ size?: number }> = ({ size = 40 }) => {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="OgaLandLord logo"
      style={[
        styles.logoContainer,
        { width: size, height: size, borderRadius: Math.round(size * 0.3) },
      ]}
    >
      <View style={styles.logoRoof} />
      <View style={styles.logoBody}>
        <View style={styles.logoDoor} />
      </View>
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
      activeOpacity={0.85}
      style={[
        styles.primaryBtn,
        isDisabled && { opacity: 0.55 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={COLORS.white} />
      ) : (
        <View style={styles.btnInnerRow}>
          {icon ? <Text style={{ fontSize: fs(15) }}>{icon}</Text> : null}
          <Text
            style={[styles.primaryBtnText, { fontSize: fs(13.5), flexShrink: 1 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={1.1}
          >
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
      activeOpacity={0.85}
      style={[styles.secondaryBtn, disabled && { opacity: 0.5 }, style]}
    >
      <View style={styles.btnInnerRow}>
        {icon ? <Text style={{ fontSize: fs(14.5) }}>{icon}</Text> : null}
        <Text
          style={[styles.secondaryBtnText, { fontSize: fs(13), flexShrink: 1 }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          maxFontSizeMultiplier={1.1}
        >
          {label}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

export const DangerButton: React.FC<{
  label: string;
  icon?: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  style?: any;
}> = ({ label, icon, onPress, loading, disabled, style }) => {
  const { fs } = usePreferences();
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={Boolean(disabled || loading)}
      activeOpacity={0.85}
      style={[styles.dangerBtn, (disabled || loading) && { opacity: 0.55 }, style]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={COLORS.error} />
      ) : (
        <View style={styles.btnInnerRow}>
          {icon ? <Text style={{ fontSize: fs(14) }}>{icon}</Text> : null}
          <Text
            style={[styles.dangerBtnText, { fontSize: fs(12.5), flexShrink: 1 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={1.1}
          >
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
    success: { bg: COLORS.successBg, border: COLORS.emerald, text: COLORS.deepGreen, defaultIcon: '✓' },
    warning: { bg: COLORS.warningBg, border: COLORS.mutedGold, text: '#855800', defaultIcon: '⏳' },
    danger: { bg: COLORS.errorBg, border: COLORS.error, text: '#9F2D2D', defaultIcon: '⚠' },
    info: { bg: COLORS.infoBg, border: COLORS.info, text: '#1C538E', defaultIcon: '🔧' },
    neutral: { bg: COLORS.warmIvory, border: COLORS.border, text: COLORS.slate, defaultIcon: '•' },
  }[tone];

  return (
    <View
      accessible
      accessibilityLabel={`Status: ${label}`}
      style={[
        styles.statusBadge,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <Text
        style={[styles.statusBadgeText, { color: palette.text, fontSize: fs(10) }]}
        numberOfLines={1}
        ellipsizeMode="tail"
        maxFontSizeMultiplier={1.08}
      >
        {icon ?? palette.defaultIcon} {label}
      </Text>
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
  return (
    <TouchableOpacity
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle || ''}`}
      onPress={onPress}
      activeOpacity={0.86}
      style={[
        styles.actionTile,
        fullWidth ? { width: '100%' } : { width: '48.2%' },
      ]}
    >
      <View style={styles.actionTileTopRow}>
        <View style={[styles.actionTileIconWrap, { backgroundColor: iconBg }]}>
          <Text style={{ fontSize: 22 }}>{icon}</Text>
        </View>
        {badgeText ? (
          <View style={styles.tileMiniPill}>
            <Text style={[styles.tileMiniPillText, { fontSize: fs(9.5) }]} numberOfLines={1}>
              {badgeText}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.actionTileTitle, { fontSize: fs(13) }]} numberOfLines={2}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={[styles.actionTileSub, { fontSize: fs(11) }]} numberOfLines={2}>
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

  useEffect(() => {
    return () => {
      if (speaking) stopSpeakingAloud();
    };
  }, [speaking]);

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
      <Text
        style={[
          styles.readAloudText,
          { fontSize: fs(10.5), color: lightOnDark ? COLORS.white : COLORS.deepGreen },
        ]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.08}
      >
        {speaking ? `⏹ ${t('stopListening')}` : `🔊 ${t('listenAloud')}`}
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
      <View style={styles.voiceMicCircle}>
        <Text style={{ fontSize: 20 }}>🎙️</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={[styles.voiceBannerTitle, { fontSize: fs(13) }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
        >
          {title}
        </Text>
        <Text style={[styles.voiceBannerSub, { fontSize: fs(11.5) }]} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      <Text style={{ fontSize: fs(16), fontWeight: '800', color: COLORS.deepGreen }}>›</Text>
    </TouchableOpacity>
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
  const [sessionRef, setSessionRef] = useState<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (!visible && sessionRef) {
      sessionRef.stop();
      setListening(false);
    }
  }, [visible, sessionRef]);

  const handleToggleMic = () => {
    if (listening && sessionRef) {
      sessionRef.stop();
      setListening(false);
      return;
    }
    setVoiceNote(null);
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
  };

  const submitNow = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    setTranscript('');
    onClose();
    onSubmitUtterance(trimmed);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <View style={styles.sheetCard}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sheetTitle, { fontSize: fs(17) }]}>
                🎙️ Voice Helper ({roleLabel})
              </Text>
              <Text style={[styles.sheetSubtitle, { fontSize: fs(12) }]}>
                Optional voice guidance — speak or tap a common request
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeIconBtn} accessibilityLabel="Close voice helper">
              <Text style={styles.closeIconText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Microphone Trigger & Permission Explanation */}
          <View style={styles.voicePermissionBox}>
            <Text style={[styles.voicePermissionText, { fontSize: fs(12) }]}>
              🔒 <Text style={{ fontWeight: '800' }}>Microphone Privacy:</Text> OgaLandLord only listens when you tap Start Speaking. If speech recognition is unavailable or offline, you can type or tap any button below.
            </Text>
            {isLiveSpeechRecognitionSupported() ? (
              <PrimaryButton
                icon={listening ? '⏹' : '🎙️'}
                label={listening ? 'Listening… Tap to Stop' : 'Start Speaking Now'}
                onPress={handleToggleMic}
                style={{ marginTop: 10 }}
              />
            ) : null}
          </View>

          {voiceNote ? (
            <View style={styles.warningNote}>
              <Text style={[styles.warningNoteText, { fontSize: fs(12) }]}>{voiceNote}</Text>
            </View>
          ) : null}

          {/* Spoken or Typed Request Box */}
          <View style={{ gap: 8, marginTop: 8 }}>
            <TextInput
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
              placeholder="Or type / dictate your request here in plain English…"
              placeholderTextColor={COLORS.mutedText}
              style={[styles.inputBox, { fontSize: fs(14) }]}
            />
            {transcript.trim().length > 0 ? (
              <PrimaryButton
                label="Run This Request →"
                onPress={() => submitNow(transcript)}
              />
            ) : null}
          </View>

          <Text style={[styles.sectionMicroTitle, { fontSize: fs(11.5), marginTop: 12 }]}>
            ONE-TAP COMMON REQUESTS
          </Text>
          <ScrollView style={{ maxHeight: 230 }} contentContainerStyle={{ gap: 8, paddingVertical: 6 }}>
            {suggestedPrompts.map((p, idx) => (
              <TouchableOpacity
                key={idx}
                onPress={() => submitNow(p)}
                style={styles.promptOptionRow}
                activeOpacity={0.82}
              >
                <Text style={[styles.promptOptionText, { fontSize: fs(13.5) }]}>🗣️ "{p}"</Text>
                <Text style={{ color: COLORS.emerald, fontWeight: '800', fontSize: fs(15) }}>→</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

export const LanguageAndAccessibilityModal: React.FC<{
  visible: boolean;
  onClose: () => void;
}> = ({ visible, onClose }) => {
  const { language, setLanguage, textScale, setTextScale, fs } = usePreferences();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <View style={styles.sheetCard}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sheetTitle, { fontSize: fs(17) }]}>
                🌐 Language &amp; Reading Size
              </Text>
              <Text style={[styles.sheetSubtitle, { fontSize: fs(12) }]}>
                Choose your preferred language and comfortable text size
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeIconBtn}>
              <Text style={styles.closeIconText}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.sectionMicroTitle, { fontSize: fs(11.5) }]}>TEXT READING SIZE</Text>
          <View style={styles.twoColRow}>
            <TouchableOpacity
              onPress={() => setTextScale('standard')}
              style={[
                styles.choicePillCard,
                textScale === 'standard' && styles.choicePillCardActive,
              ]}
            >
              <Text style={[styles.choicePillTitle, { fontSize: fs(13.5) }]}>Standard (1.0×)</Text>
              <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>Normal phone text</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setTextScale('large')}
              style={[
                styles.choicePillCard,
                textScale === 'large' && styles.choicePillCardActive,
              ]}
            >
              <Text style={[styles.choicePillTitle, { fontSize: fs(14.5) }]}>Large Text (1.15×)</Text>
              <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>Easier to read</Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.sectionMicroTitle, { fontSize: fs(11.5), marginTop: 14 }]}>
            PREFERRED NIGERIAN LANGUAGE
          </Text>
          <View style={{ gap: 8, marginTop: 6 }}>
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = language === opt.code;
              return (
                <TouchableOpacity
                  key={opt.code}
                  onPress={() => setLanguage(opt.code as SupportedLanguage)}
                  style={[styles.promptOptionRow, active && styles.choicePillCardActive]}
                >
                  <View>
                    <Text style={[styles.choicePillTitle, { fontSize: fs(14) }]}>{opt.label}</Text>
                    <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>{opt.nativeLabel}</Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: COLORS.emerald, fontSize: fs(15) }}>
                    {active ? '✓ Selected' : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <PrimaryButton label="Done" onPress={onClose} style={{ marginTop: 14 }} />
        </View>
      </View>
    </Modal>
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
  autoCapitalize = 'sentences',
  rightElement,
}) => {
  const { fs } = usePreferences();
  return (
    <View style={{ gap: 5 }}>
      <Text style={[styles.fieldLabel, { fontSize: fs(13) }]}>{label}</Text>
      <View style={[styles.fieldInputWrap, multiline && { minHeight: 88, alignItems: 'flex-start' }]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.mutedText}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          multiline={multiline}
          autoCapitalize={autoCapitalize}
          accessibilityLabel={label}
          style={[
            styles.fieldInput,
            { fontSize: fs(15) },
            multiline && { minHeight: 74, textAlignVertical: 'top' },
          ]}
        />
        {rightElement}
      </View>
      {helperText ? (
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
}> = ({ label, value, options, placeholder = 'Tap to choose…', searchable = false, onSelect }) => {
  const { fs } = usePreferences();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedObj = options.find((o) => o.value === value);
  const filtered = searchable && search.trim()
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(search.trim().toLowerCase()) ||
          (o.subtitle || '').toLowerCase().includes(search.trim().toLowerCase())
      )
    : options;

  return (
    <View style={{ gap: 5 }}>
      <Text style={[styles.fieldLabel, { fontSize: fs(13) }]}>{label}</Text>
      <TouchableOpacity
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selectedObj ? selectedObj.label : placeholder}`}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
        activeOpacity={0.84}
        style={styles.pickerTrigger}
      >
        <Text
          style={[
            styles.pickerTriggerText,
            { fontSize: fs(14.5) },
            !selectedObj && { color: COLORS.mutedText },
          ]}
          numberOfLines={1}
        >
          {selectedObj ? selectedObj.label : placeholder}
        </Text>
        <Text style={{ fontSize: fs(13), color: COLORS.deepGreen, fontWeight: '800' }}>▾</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { fontSize: fs(16.5) }]}>{label}</Text>
              <TouchableOpacity onPress={() => setOpen(false)} style={styles.closeIconBtn}>
                <Text style={styles.closeIconText}>✕</Text>
              </TouchableOpacity>
            </View>

            {searchable ? (
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Type to filter quickly…"
                placeholderTextColor={COLORS.mutedText}
                style={[styles.inputBox, { fontSize: fs(14), marginBottom: 8 }]}
              />
            ) : null}

            <ScrollView style={{ maxHeight: 400 }} contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
              {filtered.length === 0 ? (
                <Text style={{ textAlign: 'center', padding: 18, color: COLORS.slate, fontSize: fs(13) }}>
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
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.choicePillTitle, { fontSize: fs(14) }]}>{opt.label}</Text>
                        {opt.subtitle ? (
                          <Text style={[styles.choicePillSub, { fontSize: fs(11.5) }]}>
                            {opt.subtitle}
                          </Text>
                        ) : null}
                      </View>
                      {active ? (
                        <Text style={{ fontWeight: '800', color: COLORS.emerald, fontSize: fs(15) }}>
                          ✓
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
              height: 7,
              borderRadius: 999,
              backgroundColor: i < currentStep ? COLORS.emerald : '#D7E2DC',
            }}
          />
        ))}
        <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.deepGreen, marginLeft: 4 }}>
          Step {currentStep} of {totalSteps}
        </Text>
      </View>
      {stepTitle ? (
        <Text style={{ fontSize: fs(15), fontWeight: '800', color: COLORS.charcoal }}>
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
      <View style={styles.emptyIconCircle}>
        <Text style={{ fontSize: 28 }}>{icon}</Text>
      </View>
      <Text style={[styles.emptyCardTitle, { fontSize: fs(16) }]}>{title}</Text>
      <Text style={[styles.emptyCardMsg, { fontSize: fs(13) }]}>{message}</Text>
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
  return (
    <View
      style={[
        styles.netBanner,
        isCachedFallback ? styles.netBannerWarn : styles.netBannerErr,
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontSize: fs(12.5),
            fontWeight: '800',
            color: isCachedFallback ? '#784F00' : '#9F2D2D',
          }}
        >
          {isCachedFallback ? '📡 Slow / Offline Connection' : '⚠ Connection Notice'}
        </Text>
        <Text
          style={{
            fontSize: fs(12),
            color: isCachedFallback ? '#784F00' : '#9F2D2D',
            marginTop: 2,
          }}
        >
          {message}
        </Text>
      </View>
      {onRetry ? (
        <TouchableOpacity onPress={onRetry} style={styles.retryPill}>
          <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.forest }}>
            ↻ Retry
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
      <View style={[styles.sheetBackdrop, { justifyContent: 'center', padding: 20 }]}>
        <View style={[styles.sheetCard, { borderRadius: 24 }]}>
          <Text style={[styles.sheetTitle, { fontSize: fs(17) }]}>{title}</Text>
          <Text style={[styles.sheetSubtitle, { fontSize: fs(13.5), marginTop: 8, lineHeight: 20 }]}>
            {message}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
            <SecondaryButton label="Cancel" onPress={onCancel} style={{ flex: 1 }} />
            {destructive ? (
              <DangerButton
                label={confirmLabel}
                loading={loading}
                onPress={onConfirm}
                style={{ flex: 1 }}
              />
            ) : (
              <PrimaryButton
                label={confirmLabel}
                loading={loading}
                onPress={onConfirm}
                style={{ flex: 1 }}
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
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.lightboxBackdrop}>
        <View style={styles.lightboxTop}>
          <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(14) }}>
            Photo {idx + 1} of {images.length}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.lightboxCloseBtn}>
            <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: 15 }}>✕ Close</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.lightboxCenter}>
          <Image source={{ uri: cur.url }} style={styles.lightboxImg} resizeMode="contain" />
          {cur.caption ? (
            <Text style={[styles.lightboxCaption, { fontSize: fs(13.5) }]}>{cur.caption}</Text>
          ) : null}
        </View>

        {images.length > 1 ? (
          <View style={styles.lightboxNavRow}>
            <TouchableOpacity
              onPress={() => setIdx((p) => (p - 1 + images.length) % images.length)}
              style={styles.lightboxArrowBtn}
            >
              <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(14) }}>← Previous</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setIdx((p) => (p + 1) % images.length)}
              style={styles.lightboxArrowBtn}
            >
              <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(14) }}>Next →</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </Modal>
  );
};

/**
 * Clean Inline Charts for Landlord AI Assistant (`IncludeCharts` toggle — Donut/Proportional Ring & Bar Chart)
 */
const CHART_COLORS = ['#16845B', '#123D32', '#D9A441', '#3977B8', '#0D9488', '#C94B4B'];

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
  const isDonut = String(chart?.type || chart?.chartType || '').toLowerCase().includes('donut') ||
    String(chart?.type || '').toLowerCase().includes('pie');
  const isCurrency = Boolean(chart?.isCurrency || String(chart?.unit || '').includes('₦') || String(chart?.title || '').toLowerCase().includes('rent'));

  const fmtVal = (v: number) => (isCurrency || v >= 50000 ? formatNaira(v) : v.toLocaleString());

  return (
    <View style={styles.chartCard}>
      <Text style={[styles.chartTitle, { fontSize: fs(13.5) }]}>
        📊 {chart?.title || (isDonut ? 'Portfolio Breakdown' : 'Comparison Chart')}
      </Text>

      {isDonut ? (
        <View style={{ gap: 10, marginTop: 8 }}>
          {/* Segmented Proportional Bar + Donut Legend */}
          <View style={styles.segmentedBarTrack}>
            {rawSeries.map((s, i) => {
              const pct = Math.max(4, (Math.max(0, s.value) / total) * 100);
              return (
                <View
                  key={i}
                  style={{
                    flex: pct,
                    height: 16,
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
                  <Text style={[styles.chartLegendLabel, { fontSize: fs(12) }]} numberOfLines={1}>
                    {s.label}
                  </Text>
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
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: fs(12), fontWeight: '600', color: COLORS.charcoal }}>
                    {s.label}
                  </Text>
                  <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.forest }}>
                    {fmtVal(s.value)}
                  </Text>
                </View>
                <View style={styles.barTrack}>
                  <View
                    style={{
                      width: `${widthPct}%`,
                      height: 10,
                      borderRadius: 999,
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
    backgroundColor: COLORS.deepGreen,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(217,242,228,0.28)',
  },
  logoRoof: {
    width: 0,
    height: 0,
    borderLeftWidth: 11,
    borderRightWidth: 11,
    borderBottomWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: COLORS.mintAccent,
    marginBottom: -1,
  },
  logoBody: {
    width: 15,
    height: 11,
    backgroundColor: COLORS.white,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  logoDoor: {
    width: 5,
    height: 7,
    backgroundColor: COLORS.mutedGold,
    borderTopLeftRadius: 1.5,
    borderTopRightRadius: 1.5,
  },
  primaryBtn: {
    minHeight: 48,
    backgroundColor: COLORS.emerald,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: COLORS.white,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 46,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: COLORS.forest,
    fontWeight: '800',
  },
  dangerBtn: {
    minHeight: 46,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1.5,
    borderColor: COLORS.error,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: {
    color: COLORS.error,
    fontWeight: '800',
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
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexShrink: 1,
  },
  statusBadgeText: {
    fontWeight: '800',
  },
  actionTile: {
    minHeight: 96,
    backgroundColor: COLORS.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 13,
    justifyContent: 'space-between',
    gap: 6,
  },
  actionTileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionTileIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileMiniPill: {
    backgroundColor: COLORS.softMint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tileMiniPillText: {
    color: COLORS.deepGreen,
    fontWeight: '800',
  },
  actionTileTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  actionTileSub: {
    color: COLORS.slate,
    lineHeight: 16,
  },
  readAloudBtn: {
    minHeight: 36,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  readAloudLight: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  readAloudSurface: {
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: COLORS.lightMint,
  },
  readAloudText: {
    fontWeight: '800',
  },
  voiceBanner: {
    minHeight: 62,
    backgroundColor: COLORS.lightMint,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  voiceMicCircle: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceBannerTitle: {
    fontWeight: '800',
    color: COLORS.deepGreen,
  },
  voiceBannerSub: {
    color: COLORS.forest,
    marginTop: 2,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 61, 50, 0.52)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 32 : 22,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  sheetTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  sheetSubtitle: {
    color: COLORS.slate,
    marginTop: 2,
  },
  closeIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIconText: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  voicePermissionBox: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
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
    borderRadius: 12,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.mutedGold,
  },
  warningNoteText: {
    color: '#784F00',
    fontWeight: '600',
  },
  inputBox: {
    minHeight: 50,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: COLORS.charcoal,
  },
  sectionMicroTitle: {
    fontWeight: '800',
    color: COLORS.slate,
    letterSpacing: 0.5,
  },
  promptOptionRow: {
    minHeight: 50,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  promptOptionText: {
    flex: 1,
    fontWeight: '700',
    color: COLORS.forest,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  choicePillCard: {
    flex: 1,
    minHeight: 58,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 12,
  },
  choicePillCardActive: {
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.emerald,
    borderWidth: 1.5,
  },
  choicePillTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  choicePillSub: {
    color: COLORS.slate,
    marginTop: 2,
  },
  fieldLabel: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  fieldInputWrap: {
    minHeight: 50,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fieldInput: {
    flex: 1,
    color: COLORS.charcoal,
    paddingVertical: 11,
  },
  fieldHelper: {
    color: COLORS.slate,
  },
  pickerTrigger: {
    minHeight: 50,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.inputBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pickerTriggerText: {
    flex: 1,
    fontWeight: '600',
    color: COLORS.charcoal,
  },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 22,
    alignItems: 'center',
    gap: 6,
  },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: COLORS.softMint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyCardTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
    textAlign: 'center',
  },
  emptyCardMsg: {
    color: COLORS.slate,
    textAlign: 'center',
    lineHeight: 19,
  },
  netBanner: {
    borderRadius: 16,
    padding: 13,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  netBannerWarn: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.mutedGold,
  },
  netBannerErr: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.error,
  },
  retryPill: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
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
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center',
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
    borderRadius: 14,
  },
  lightboxCaption: {
    color: COLORS.white,
    fontWeight: '700',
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
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chartCard: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginTop: 8,
  },
  chartTitle: {
    fontWeight: '800',
    color: COLORS.forest,
  },
  segmentedBarTrack: {
    height: 16,
    borderRadius: 999,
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
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  chartLegendLabel: {
    flex: 1,
    color: COLORS.charcoal,
    fontWeight: '600',
  },
  chartLegendValue: {
    color: COLORS.forest,
    fontWeight: '800',
  },
  barTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: '#DCE4E0',
    overflow: 'hidden',
  },
});
