import React, { useEffect, useRef } from 'react';
import { Animated, Easing, ImageBackground, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../theme/colors';
import { useBrandTheme } from '../theme/BrandThemeProvider';
import { OgaHouseLogo } from '../design-system/DesignSystem';

// Lightweight 28 KB progressive 9:16 blurred estate backdrop for instant launch
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SPLASH_BG_LITE = require('../../assets/splash-bg-lite.jpg');

interface MobileSplashScreenProps {
  /** True once session bootstrap has finished and the splash may fade out */
  ready: boolean;
  /** Called after the fade-out animation finishes */
  onFinished: () => void;
  /** Minimum display time so the launch animation completes smoothly */
  minDisplayMs?: number;
}

/**
 * Lightweight animated launch splash screen using the Oga-Landlord app logo
 * over a 28 KB soft-focus estate backdrop and brand Forest Green gradient.
 */
export const MobileSplashScreen: React.FC<MobileSplashScreenProps> = ({
  ready,
  onFinished,
  minDisplayMs = 1750,
}) => {
  const { brand } = useBrandTheme();
  const screenOpacity = useRef(new Animated.Value(1)).current;
  const bgScale = useRef(new Animated.Value(1)).current;
  const logoScale = useRef(new Animated.Value(0.72)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.85)).current;
  const ringOpacity = useRef(new Animated.Value(0.6)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslateY = useRef(new Animated.Value(14)).current;
  const barProgress = useRef(new Animated.Value(0)).current;

  const minElapsedRef = useRef(false);
  const readyRef = useRef(ready);
  const finishedRef = useRef(false);
  readyRef.current = ready;

  const tryFadeOut = () => {
    if (finishedRef.current || !minElapsedRef.current || !readyRef.current) return;
    finishedRef.current = true;
    Animated.timing(screenOpacity, {
      toValue: 0,
      duration: 360,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(() => onFinished());
  };

  useEffect(() => {
    // 1. Subtle slow Ken Burns zoom on the 28 KB backdrop
    Animated.timing(bgScale, {
      toValue: 1.07,
      duration: minDisplayMs + 400,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    // 2. App logo spring entrance + staggered brand text rise
    Animated.sequence([
      Animated.parallel([
        Animated.spring(logoScale, {
          toValue: 1,
          friction: 6,
          tension: 65,
          useNativeDriver: true,
        }),
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 420,
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 380,
          useNativeDriver: true,
        }),
        Animated.timing(textTranslateY, {
          toValue: 0,
          duration: 380,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();

    // 3. Soft pulsing mint halo ring behind the logo
    const pulse = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(ringScale, {
            toValue: 1.38,
            duration: 1100,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(ringScale, {
            toValue: 0.85,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(ringOpacity, {
            toValue: 0,
            duration: 1100,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(ringOpacity, {
            toValue: 0.55,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      ])
    );
    pulse.start();

    // 4. Smooth loading progress bar fill
    Animated.timing(barProgress, {
      toValue: 1,
      duration: minDisplayMs - 150,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start();

    const timer = setTimeout(() => {
      minElapsedRef.current = true;
      tryFadeOut();
    }, minDisplayMs);

    return () => {
      clearTimeout(timer);
      pulse.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minDisplayMs]);

  useEffect(() => {
    if (ready) {
      tryFadeOut();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const progressWidth = barProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['12%', '100%'],
  });

  const hexToRgba = (hex: string, alpha: number) => {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return `rgba(18, 61, 50, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  return (
    <Animated.View
      style={[
        styles.overlay,
        { backgroundColor: brand.primaryColor, opacity: screenOpacity },
      ]}
      pointerEvents="auto"
    >
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: bgScale }] }]}>
        <ImageBackground
          source={SPLASH_BG_LITE}
          resizeMode="cover"
          style={styles.backdrop}
          accessible={false}
        />
      </Animated.View>

      {/* Active Brand Primary gradient veil */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          hexToRgba(brand.primaryColor, 0.82),
          hexToRgba(brand.primaryColor, 0.74),
          hexToRgba(brand.deepAccentColor, 0.92),
          brand.primaryColor,
        ]}
        locations={[0, 0.38, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Centered animated app logo & brand lockup */}
      <View style={styles.centerContent}>
        <View style={styles.logoStage}>
          <Animated.View
            style={[
              styles.pulseRing,
              {
                borderColor: brand.mintAccentColor,
                opacity: ringOpacity,
                transform: [{ scale: ringScale }],
              },
            ]}
          />
          <Animated.View
            style={[
              styles.logoBadge,
              { opacity: logoOpacity, transform: [{ scale: logoScale }] },
            ]}
          >
            <OgaHouseLogo size={68} />
          </Animated.View>
        </View>

        <Animated.View
          style={{
            alignItems: 'center',
            gap: 6,
            opacity: textOpacity,
            transform: [{ translateY: textTranslateY }],
          }}
        >
          <Text style={styles.brandTitle}>{brand.brandName}®</Text>
          <Text style={[styles.brandTagline, { color: brand.lightMintColor }]}>
            Smarter Property Decisions.
          </Text>
        </Animated.View>
      </View>

      {/* Sleek bottom progress bar */}
      <View style={styles.footerWrap}>
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              { backgroundColor: brand.mintAccentColor, width: progressWidth },
            ]}
          />
        </View>
        <Text style={styles.footerCaption}>
          {brand.tagline.toUpperCase()}
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    backgroundColor: COLORS.forest,
    overflow: 'hidden',
  },
  backdrop: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  centerContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 20,
  },
  logoStage: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: 2,
    borderColor: COLORS.mintAccent,
    backgroundColor: 'rgba(110, 231, 183, 0.10)',
  },
  logoBadge: {
    width: 96,
    height: 96,
    borderRadius: 24,
    backgroundColor: 'rgba(18, 61, 50, 0.92)',
    borderWidth: 1.5,
    borderColor: 'rgba(110, 231, 183, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 18,
    elevation: 10,
  },
  brandTitle: {
    color: COLORS.white,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  brandTagline: {
    color: COLORS.lightMint,
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  footerWrap: {
    paddingBottom: 42,
    paddingHorizontal: 48,
    alignItems: 'center',
    gap: 12,
  },
  progressTrack: {
    width: 148,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: COLORS.mintAccent,
  },
  footerCaption: {
    color: 'rgba(217, 242, 228, 0.65)',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
});
