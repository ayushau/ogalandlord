import React from 'react';
import { ImageBackground, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../theme/colors';

// Shared real-estate banner used by the public landing screen and the
// landlord / tenant portal home heroes so all three share one visual identity.
// eslint-disable-next-line @typescript-eslint/no-var-requires
export const ESTATE_HERO_IMAGE = require('../../assets/landing-estate-hero.jpg');

type Props = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

/**
 * Rounded hero card with the estate photograph and a brand forest gradient
 * that deepens beneath the text, keeping figures legible on any device width.
 */
export function EstateHeroCard({ children, style }: Props) {
  return (
    <ImageBackground
      source={ESTATE_HERO_IMAGE}
      resizeMode="cover"
      style={[styles.card, style]}
      imageStyle={styles.image}
      accessible={false}
    >
      <LinearGradient
        pointerEvents="none"
        colors={[
          'rgba(18,61,50,0.35)',
          'rgba(18,61,50,0.70)',
          'rgba(18,61,50,0.92)',
          COLORS.forest,
        ]}
        locations={[0, 0.3, 0.62, 1]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(18,61,50,0.55)', 'rgba(18,61,50,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.gloss} pointerEvents="none" />
      {children}
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.forest,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#0D2E25',
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    borderRadius: 8,
  },
  gloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
});
