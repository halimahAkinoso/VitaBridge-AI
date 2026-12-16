import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Save-and-resume storage for unfinished screening forms.
 *
 * Drafts contain health answers, so they are kept in the platform keystore
 * (SecureStore) on iOS/Android and in tab-scoped sessionStorage on the web.
 * Keys include the user id, and every draft is removed on sign-out.
 */

const INDEX_KEY = 'vitabridge_draft_index';

type Stored<T> = { savedAt: string; value: T };

async function rawGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function rawSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function rawDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

async function readIndex(): Promise<string[]> {
  try {
    return JSON.parse((await rawGet(INDEX_KEY)) ?? '[]');
  } catch {
    return [];
  }
}

/** SecureStore keys allow only [A-Za-z0-9._-]. */
export function draftKey(userId: number | string, form: string): string {
  return `vb_draft.${userId}.${form}`.replace(/[^A-Za-z0-9._-]/g, '_');
}

export async function loadDraft<T>(key: string): Promise<Stored<T> | null> {
  try {
    const raw = await rawGet(key);
    return raw ? (JSON.parse(raw) as Stored<T>) : null;
  } catch {
    return null;
  }
}

export async function saveDraft<T>(key: string, value: T): Promise<void> {
  const stored: Stored<T> = { savedAt: new Date().toISOString(), value };
  await rawSet(key, JSON.stringify(stored));
  const index = await readIndex();
  if (!index.includes(key)) await rawSet(INDEX_KEY, JSON.stringify([...index, key]));
}

export async function deleteDraft(key: string): Promise<void> {
  await rawDelete(key);
  const index = await readIndex();
  await rawSet(INDEX_KEY, JSON.stringify(index.filter((item) => item !== key)));
}

/** Called on sign-out so no answers remain on a shared device. */
export async function clearAllDrafts(): Promise<void> {
  const index = await readIndex();
  await Promise.all(index.map((key) => rawDelete(key).catch(() => undefined)));
  await rawDelete(INDEX_KEY).catch(() => undefined);
}

/**
 * Hook: loads an existing draft once, then autosaves (debounced) whenever
 * `value` changes. `discard()` deletes it after a successful submission.
 */
export function useDraft<T>(key: string | null, value: T, enabled = true) {
  const [restored, setRestored] = useState<Stored<T> | null>(null);
  const [ready, setReady] = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipFirst = useRef(true);

  useEffect(() => {
    let active = true;
    if (!key) return;
    loadDraft<T>(key).then((draft) => {
      if (!active) return;
      setRestored(draft);
      setLastSaved(draft?.savedAt ?? null);
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [key]);

  useEffect(() => {
    if (!key || !ready || !enabled) return;
    if (skipFirst.current) {
      skipFirst.current = false;
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      saveDraft(key, value)
        .then(() => setLastSaved(new Date().toISOString()))
        .catch(() => undefined);
    }, 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [key, ready, enabled, value]);

  const discard = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    if (key) await deleteDraft(key).catch(() => undefined);
    setRestored(null);
    setLastSaved(null);
  }, [key]);

  return { ready, restored, lastSaved, discard };
}
