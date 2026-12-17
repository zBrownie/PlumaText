/**
 * Returns true when running inside the Tauri v2 desktop webview.
 */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
