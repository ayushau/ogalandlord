import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const CHUNK_HEADER_PREFIX = '__ogl_chunks__:';
const MAX_SECURE_STORE_CHUNK_BYTES = 1800;

/**
 * Cross-platform secure credential storage:
 * - Native iOS / Android: ALWAYS uses Keychain / EncryptedSharedPreferences via `expo-secure-store`
 *   (transparently chunking payloads > 1800 chars so large JWTs never fail or fall back to plaintext AsyncStorage).
 * - Expo Web preview (`Platform.OS === 'web'`): uses `AsyncStorage` (browser storage).
 */
export async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return await AsyncStorage.getItem(key);
    } catch {
      return null;
    }
  }

  try {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;
    if (!raw.startsWith(CHUNK_HEADER_PREFIX)) {
      return raw;
    }

    const chunkCount = Number.parseInt(raw.slice(CHUNK_HEADER_PREFIX.length), 10);
    if (!Number.isFinite(chunkCount) || chunkCount <= 0 || chunkCount > 32) {
      return null;
    }

    const parts: string[] = [];
    for (let i = 0; i < chunkCount; i++) {
      const part = await SecureStore.getItemAsync(`${key}__chunk_${i}`);
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join('');
  } catch {
    return null;
  }
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(key, value);
    return;
  }

  await clearSecureChunksOnly(key);

  if (value.length <= MAX_SECURE_STORE_CHUNK_BYTES) {
    await SecureStore.setItemAsync(key, value);
    return;
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += MAX_SECURE_STORE_CHUNK_BYTES) {
    chunks.push(value.slice(offset, offset + MAX_SECURE_STORE_CHUNK_BYTES));
  }

  for (let i = 0; i < chunks.length; i++) {
    await SecureStore.setItemAsync(`${key}__chunk_${i}`, chunks[i]);
  }
  await SecureStore.setItemAsync(key, `${CHUNK_HEADER_PREFIX}${chunks.length}`);
}

async function clearSecureChunksOnly(key: string): Promise<void> {
  try {
    const existing = await SecureStore.getItemAsync(key);
    if (existing && existing.startsWith(CHUNK_HEADER_PREFIX)) {
      const count = Number.parseInt(existing.slice(CHUNK_HEADER_PREFIX.length), 10);
      if (Number.isFinite(count) && count > 0 && count <= 32) {
        await Promise.all(
          Array.from({ length: count }, (_, idx) =>
            SecureStore.deleteItemAsync(`${key}__chunk_${idx}`).catch(() => {})
          )
        );
      }
    }
  } catch {
    // ignore
  }
}

export async function removeSecureItem(key: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await clearSecureChunksOnly(key);
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // ignore
    }
  }
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
}
