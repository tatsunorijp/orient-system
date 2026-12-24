export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";
const storageKey = "manager.theme";

function readPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* Private browsing may block storage. */
  }
  return "system";
}

export function createThemeController() {
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  const listeners = new Set<() => void>();
  function resolve(preference: ThemePreference): Theme {
    return preference === "system"
      ? media?.matches
        ? "dark"
        : "light"
      : preference;
  }
  let preference = readPreference();
  let snapshot = { preference, theme: resolve(preference) };
  function apply() {
    const theme = resolve(preference);
    document.documentElement.dataset.theme = theme;
    if (snapshot.theme === theme && snapshot.preference === preference) return;
    snapshot = { theme, preference };
    listeners.forEach((listener) => listener());
  }
  function setPreference(value: ThemePreference) {
    preference = value;
    try {
      if (value === "system") localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, value);
    } catch {
      /* Keep the session preference in memory. */
    }
    apply();
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  function systemChanged() {
    if (preference === "system") apply();
  }
  function start() {
    apply();
    media?.addEventListener?.("change", systemChanged);
    return () => media?.removeEventListener?.("change", systemChanged);
  }
  const getSnapshot = () => snapshot;
  return { start, setPreference, subscribe, getSnapshot };
}
