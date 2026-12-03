import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';

/**
 * Registers this device with the Expo Push Service and returns its ExpoPushToken, or null when
 * push is unavailable (simulator, web, permission denied, or no EAS project id configured).
 * The backend sends privacy-safe previews to this token via Expo → FCM (Android) / APNs (iOS).
 */
export async function registerForPushNotificationsAsync(): Promise<string | null> {
  try {
    if (Platform.OS === 'web' || !Device.isDevice) return null;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Oga-Landlord alerts',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#16845B',
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') return null;

    const projectId =
      (Constants.expoConfig?.extra as any)?.eas?.projectId ??
      (Constants as any)?.easConfig?.projectId ??
      process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    if (!projectId) {
      console.warn('[push] No EAS projectId configured; skipping push registration.');
      return null;
    }

    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    return token.data || null;
  } catch (err) {
    console.warn('[push] Registration failed', err);
    return null;
  }
}

/** Show notifications while the app is in the foreground. */
export function configureForegroundNotificationHandling() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
