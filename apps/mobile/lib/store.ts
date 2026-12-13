import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { parseTokens, type TokenStore } from "./api";

const KEY = "dhagabook.session";

/** Keychain / Keystore on phones (SecureStore), localStorage on web. Failures never block sign-in: the session just won't persist. */
export function persistentStore(): TokenStore {
  const web = Platform.OS === "web";
  return {
    async load() {
      try { return parseTokens(web ? globalThis.localStorage?.getItem(KEY) : await SecureStore.getItemAsync(KEY)); } catch { return null; }
    },
    async save(t) {
      try {
        if (web) { if (t) globalThis.localStorage?.setItem(KEY, JSON.stringify(t)); else globalThis.localStorage?.removeItem(KEY); }
        else if (t) await SecureStore.setItemAsync(KEY, JSON.stringify(t)); else await SecureStore.deleteItemAsync(KEY);
      } catch { /* keep going in memory */ }
    },
  };
}
