import React, { useEffect, useState } from 'react';
import {
  Platform,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';

type DevicePreset = 'ios' | 'android' | 'responsive';

/**
 * Interactive Mobile & Responsive Viewport Simulator Frame.
 * - Automatically renders full-screen natively on real iOS/Android devices, on mobile/tablet widths (< 900px),
 *   or when `?responsive=1` is passed in the URL so every viewport (320px–1440px) can be tested directly.
 * - On wide desktop monitors, provides one-click switching between iPhone, Android, and Full Responsive mode.
 */
export const MobileSimulatorFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { width, height } = useWindowDimensions();
  const initialResponsive =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('responsive') === '1';

  const [device, setDevice] = useState<DevicePreset>(initialResponsive ? 'responsive' : 'ios');

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const id = 'ogl-exec-gloss-scrollbars';
      if (!document.getElementById(id)) {
        const styleEl = document.createElement('style');
        styleEl.id = id;
        styleEl.textContent = `
          * { box-sizing: border-box; }
          ::-webkit-scrollbar { width: 5px; height: 5px; }
          ::-webkit-scrollbar-track { background: transparent; }
          ::-webkit-scrollbar-thumb { background: rgba(18, 61, 50, 0.22); border-radius: 3px; }
          ::-webkit-scrollbar-thumb:hover { background: rgba(18, 61, 50, 0.4); }
        `;
        document.head.appendChild(styleEl);
      }
    }
  }, []);

  if (Platform.OS !== 'web' || width < 820 || device === 'responsive') {
    return <View style={{ flex: 1, width: '100%', backgroundColor: COLORS.warmIvory }}>{children}</View>;
  }

  const isIos = device === 'ios';
  const frameWidth = isIos ? 393 : 404;
  const targetHeight = Math.min(Math.max(height - 88, 660), isIos ? 844 : 860);

  return (
    <View style={styles.stage}>
      <View style={styles.toolbar}>
        <View style={styles.toolbarBrand}>
          <View style={styles.liveDot} />
          <Text style={styles.toolbarTitle}>Oga-Landlord® Mobile Preview</Text>
        </View>

        <View style={styles.deviceToggleGroup}>
          <TouchableOpacity
            onPress={() => setDevice('ios')}
            style={[styles.deviceToggleBtn, isIos && styles.deviceToggleBtnActive]}
          >
            <Feather
              name="smartphone"
              size={13}
              color={isIos ? COLORS.white : COLORS.lightMint}
            />
            <Text style={[styles.deviceToggleText, isIos && styles.deviceToggleTextActive]}>
              iOS (393px)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setDevice('android')}
            style={[styles.deviceToggleBtn, device === 'android' && styles.deviceToggleBtnActive]}
          >
            <Feather
              name="smartphone"
              size={13}
              color={device === 'android' ? COLORS.white : COLORS.lightMint}
            />
            <Text style={[styles.deviceToggleText, device === 'android' && styles.deviceToggleTextActive]}>
              Android (404px)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setDevice('responsive')}
            style={styles.deviceToggleBtn}
          >
            <Feather name="maximize-2" size={13} color={COLORS.lightMint} />
            <Text style={styles.deviceToggleText}>Full Viewport</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View
        style={[
          styles.phoneChassis,
          {
            width: frameWidth + 20,
            height: targetHeight,
            borderRadius: isIos ? 44 : 34,
          },
        ]}
      >
        <View
          style={[
            styles.phoneScreen,
            {
              borderRadius: isIos ? 36 : 26,
            },
          ]}
        >
          <View style={styles.simStatusBar}>
            <Text style={styles.simTimeText}>9:41</Text>
            {isIos ? <View style={styles.dynamicIsland} /> : <View style={styles.androidCameraHole} />}
            <Text style={styles.simStatusIcons}>5G · 100%</Text>
          </View>

          <View style={styles.appViewport}>{children}</View>

          <View style={styles.homeBarArea}>
            <View style={[styles.homeIndicator, !isIos && { width: 96, height: 4, opacity: 0.55 }]} />
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    backgroundColor: '#0D241D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 10,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.forest,
    borderWidth: 1,
    borderColor: 'rgba(217, 242, 228, 0.2)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    maxWidth: 780,
    width: '100%',
  },
  toolbarBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.emerald,
  },
  toolbarTitle: {
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: '700',
  },
  deviceToggleGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  deviceToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  deviceToggleBtnActive: {
    backgroundColor: COLORS.emerald,
    borderColor: COLORS.emerald,
  },
  deviceToggleText: {
    color: COLORS.lightMint,
    fontSize: 11.5,
    fontWeight: '600',
  },
  deviceToggleTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
  phoneChassis: {
    backgroundColor: '#162822',
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(217, 242, 228, 0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.38,
    shadowRadius: 24,
    elevation: 12,
  },
  phoneScreen: {
    flex: 1,
    backgroundColor: COLORS.warmIvory,
    overflow: 'hidden',
  },
  simStatusBar: {
    height: 32,
    backgroundColor: '#0E3128',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
  },
  simTimeText: {
    color: COLORS.lightMint,
    fontSize: 11.5,
    fontWeight: '700',
  },
  dynamicIsland: {
    width: 84,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#050B09',
  },
  androidCameraHole: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#050B09',
  },
  simStatusIcons: {
    color: COLORS.lightMint,
    fontSize: 10.5,
    fontWeight: '600',
  },
  appViewport: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  homeBarArea: {
    height: 18,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeIndicator: {
    width: 118,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#17211D',
    opacity: 0.25,
  },
});
