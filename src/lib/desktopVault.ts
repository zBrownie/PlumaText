import { invoke } from "@tauri-apps/api/core";
import { LLMProvider } from "./humanizer";
import { isTauriRuntime } from "./runtime";

export type VaultProvider = Exclude<LLMProvider, "local" | "ollama">;

export async function saveDesktopApiKey(
  provider: VaultProvider,
  apiKey: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  const trimmed = apiKey.trim();
  if (!trimmed) {
    await deleteDesktopApiKey(provider);
    return;
  }
  await invoke("save_api_key", { provider, apiKey: trimmed });
}

export async function loadDesktopApiKey(
  provider: VaultProvider
): Promise<string> {
  if (!isTauriRuntime()) return "";
  const value = await invoke<string | null>("load_api_key", { provider });
  return value ?? "";
}

export async function deleteDesktopApiKey(
  provider: VaultProvider
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_api_key", { provider });
}

export async function sanitizeClipboardDesktop(
  text: string
): Promise<{ cleanedText: string; count: number }> {
  if (!isTauriRuntime()) {
    return { cleanedText: text, count: 0 };
  }
  const [cleanedText, count] = await invoke<[string, number]>(
    "sanitize_clipboard_text",
    { text }
  );
  return { cleanedText, count };
}
