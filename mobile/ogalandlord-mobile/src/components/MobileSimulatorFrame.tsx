import React, { useState } from 'react';
import {
  Platform,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { COLORS } from '../theme/colors';

type DevicePreset = 'ios' | 'android';

/**
 * Interactive iOS (iPhone 16 Pro) & Android (Pixel 9) Device Simulator Frame.
 * Active automatically when previewing the Expo React Native app on a desktop viewport,
 * while passing children through untouched on native iOS/Android devices.
 */
export const MobileSimulatorFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { width, height } = useWindowDimensions();
  const [device, setDevice] = useState<DevicePreset>('ios');

  // On real iOS / Android devices (or narrow mobile viewports), render full-screen natively
  if (Platform.OS !== 'web' || width < 500) {
    return <>{children}</>;
  }

  const isIos = device === 'ios';
  const frameWidth = isIos ? 393 : 404;
  const targetHeight = Math.min(Math.max(height - 96, 660), isIos ? 844 : 860);

  return (
    <View style={styles.stage}>
      {/* Top Simulator Toolbar */}
      <View style={styles.toolbar}>
        <View style={styles.toolbarBrand}>
          <View style={styles.liveDot} />
          <Text style={styles.toolbarTitle}>OgaLandLord® Mobile App Simulator</Text>
        </View>

        <View style={styles.deviceToggleGroup}>
          <TouchableOpacity
            onPress={() => setDevice('ios')}
            style={[styles.deviceToggleBtn, isIos && styles.deviceToggleBtnActive]}
          >
            <Text style={[styles.deviceToggleText, isIos && styles.deviceToggleTextActive]}>
              🍎 iPhone 16 Pro (iOS)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setDevice('android')}
            style={[styles.deviceToggleBtn, !isIos && styles.deviceToggleBtnActive]}
          >
            <Text style={[styles.deviceToggleText, !isIos && styles.deviceToggleTextActive]}>
              🤖 Pixel 9 (Android)
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Hardware Phone Bezel */}
      <View
        style={[
          styles.phoneChassis,
          {
            width: frameWidth + 24,
            height: targetHeight,
            borderRadius: isIos ? 50 : 38,
          },
        ]}
      >
        <View
          style={[
            styles.phoneScreen,
            {
              borderRadius: isIos ? 40 : 28,
            },
          ]}
        >
          {/* Simulated Hardware Status Bar & Notch / Camera Punch-Hole */}
          <View style={styles.simStatusBar}>
            <Text style={styles.simTimeText}>9:41</Text>
            {isIos ? (
              <View style={styles.dynamicIsland} />
            ) : (
              <View style={styles.androidCameraHole} />
            )}
            <Text style={styles.simStatusIcons}>5G · 100%</Text>
          </View>

          {/* Live React Native Application */}
          <View style={styles.appViewport}>{children}</View>

          {/* Simulated OS Bottom Home Indicator / Gesture Pill */}
          <View style={styles.homeBarArea}>
            <View
              style={[
                styles.homeIndicator,
                !isIos && { width: 96, height: 4, opacity: 0.55 },
              ]}
            />
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    backgroundColor: '#0D261F',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 12,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: COLORS.forest,
    borderWidth: 1,
    borderColor: 'rgba(217, 242, 228, 0.2)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    maxWidth: 760,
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
    backgroundColor: '#34D399',
  },
  toolbarTitle: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
  },
  deviceToggleGroup: {
    flexDirection: 'row',
    backgroundColor: 'rgba(0,0,0,0.24)',
    padding: 3,
    borderRadius: 999,
    gap: 4,
  },
  deviceToggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  deviceToggleBtnActive: {
    backgroundColor: COLORS.emerald,
  },
  deviceToggleText: {
    color: COLORS.lightMint,
    fontSize: 11.5,
    fontWeight: '700',
  },
  deviceToggleTextActive: {
    color: COLORS.white,
    fontWeight: '800',
  },
  phoneChassis: {
    backgroundColor: '#1E2724',
    padding: 12,
    borderWidth: 2,
    borderColor: '#3A4B44',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 14 },
    elevation: 16,
  },
  phoneScreen: {
    flex: 1,
    backgroundColor: COLORS.forest,
    overflow: 'hidden',
  },
  simStatusBar: {
    height: 32,
    backgroundColor: COLORS.forest,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  simTimeText: {
    color: COLORS.white,
    fontSize: 11.5,
    fontWeight: '800',
  },
  dynamicIsland: {
    width: 96,
    height: 20,
    borderRadius: 12,
    backgroundColor: '#07110E',
  },
  androidCameraHole: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#07110E',
  },
  simStatusIcons: {
    color: COLORS.lightMint,
    fontSize: 10.5,
    fontWeight: '700',
  },
  appViewport: {
    flex: 1,
    backgroundColor: COLORS.warmIvory,
    overflow: 'hidden',
  },
  homeBarArea: {
    height: 18,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeIndicator: {
    width: 124,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: COLORS.charcoal,
    opacity: 0.75,
  },
});
