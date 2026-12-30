import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
/** The sign-in token: the phone's keychain, or this browser's storage. */
export const secret = Platform.OS === 'web'
  ? { get: async (k: string) => localStorage.getItem(k), set: async (k: string, v: string) => localStorage.setItem(k, v), remove: async (k: string) => localStorage.removeItem(k) }
  : { get: SecureStore.getItemAsync, set: (k: string, v: string) => SecureStore.setItemAsync(k, v), remove: SecureStore.deleteItemAsync };
export const box = {
  async get<T>(k: string): Promise<T | null> { try { const v = await AsyncStorage.getItem(k); return v ? JSON.parse(v) as T : null; } catch { return null; } },
  set: (k: string, v: unknown) => AsyncStorage.setItem(k, JSON.stringify(v)).catch(() => {}),
  clear: async () => { const keys = await AsyncStorage.getAllKeys(); await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith('lifeora:'))); },
};
