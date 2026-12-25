import { HumanizeIntensity, HumanizeTone } from "./humanizer";

export interface HistoryEntry {
  id: string;
  timestamp: number;
  inputPreview: string;
  inputText: string;
  outputText: string;
  mode: "clean" | "humanize" | "translate" | "humanizeAndTranslate";
  aiBefore: number;
  aiAfter: number | null;
}

export interface StylePreset {
  id: string;
  name: string;
  tone: HumanizeTone;
  intensity: HumanizeIntensity;
  protectedTerms: string[];
}

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const HISTORY_KEY = "pluma_history_v1";
const PRESETS_KEY = "pluma_style_presets_v1";
const MAX_HISTORY_ITEMS = 15;

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== "undefined") return window.localStorage;
  return null;
}

export function loadHistory(storage?: StorageLike): HistoryEntry[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addHistoryEntry(
  entry: HistoryEntry,
  storage?: StorageLike
): HistoryEntry[] {
  const store = resolveStorage(storage);
  const current = loadHistory(store ?? undefined);
  const next = [entry, ...current.filter((item) => item.id !== entry.id)].slice(
    0,
    MAX_HISTORY_ITEMS
  );
  if (store) {
    try {
      store.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function clearHistory(storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(HISTORY_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadPresets(storage?: StorageLike): StylePreset[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePreset(
  preset: StylePreset,
  storage?: StorageLike
): StylePreset[] {
  const store = resolveStorage(storage);
  const current = loadPresets(store ?? undefined);
  const next = [preset, ...current.filter((p) => p.id !== preset.id)];
  if (store) {
    try {
      store.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function deletePreset(
  id: string,
  storage?: StorageLike
): StylePreset[] {
  const store = resolveStorage(storage);
  const next = loadPresets(store ?? undefined).filter((p) => p.id !== id);
  if (store) {
    try {
      store.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
