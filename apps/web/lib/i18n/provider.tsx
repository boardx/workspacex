"use client";
import * as React from "react";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from "./locale";
import { translate, type MessageKey, type MessageParams } from "./messages";

const CHANNEL = "workspacex-locale";
export const SHELL_LANG_STORAGE_KEY = "wsx_shell_lang";
export const AIDT_LOCALE_MESSAGE_TYPE = "wsx:aidt-locale";

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, params?: MessageParams) => string;
  hasProvider?: boolean;
};

function toShortLang(locale: Locale): "en" | "zh" {
  return locale === "en" ? "en" : "zh";
}

function broadcastLocaleToChildFrames(locale: Locale): void {
  if (typeof document === "undefined") return;
  try {
    const payload = {
      type: AIDT_LOCALE_MESSAGE_TYPE,
      locale,
      lang: toShortLang(locale),
    };
    const frames = document.querySelectorAll("iframe");
    frames.forEach((frame) => {
      try {
        frame.contentWindow?.postMessage(payload, "*");
      } catch {
        /* Ignore detached or inaccessible child frame errors. */
      }
    });
  } catch {
    /* Ignore DOM query errors in non-browser test runners. */
  }
}

// Standalone legacy components render the product default; the application always installs the provider.
const I18nContext = React.createContext<I18nValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key, params) => translate(DEFAULT_LOCALE, key, params),
  hasProvider: false,
});

export function I18nProvider({
  children,
  initialLocale,
}: {
  children: React.ReactNode;
  initialLocale: Locale;
}) {
  const [locale, updateLocale] = React.useState(initialLocale);
  const localeRef = React.useRef<Locale>(locale);
  localeRef.current = locale;
  const channel = React.useRef<BroadcastChannel | null>(null);

  React.useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      const current = new BroadcastChannel(CHANNEL);
      channel.current = current;
      current.onmessage = (event: MessageEvent<unknown>) => {
        if (isLocale(event.data)) updateLocale(event.data);
      };
      return () => {
        channel.current = null;
        current.close();
      };
    } catch {
      /* Language switching also works without cross-tab messaging. */
    }
  }, []);

  React.useEffect(() => {
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(SHELL_LANG_STORAGE_KEY, toShortLang(locale));
    } catch {
      /* Restricted storage mode; keep switching functional in memory. */
    }
    broadcastLocaleToChildFrames(locale);
  }, [locale]);

  const setLocale = React.useCallback((next: Locale) => {
    if (!isLocale(next)) return;
    localeRef.current = next;
    updateLocale(next);
    try {
      document.cookie = `${LOCALE_COOKIE}=${next}; Path=/; SameSite=Lax; Max-Age=31536000${location.protocol === "https:" ? "; Secure" : ""}`;
    } catch {
      /* Memory-only in restricted browsers. */
    }
    try {
      window.localStorage.setItem(SHELL_LANG_STORAGE_KEY, toShortLang(next));
    } catch {
      /* Restricted storage mode. */
    }
    try {
      channel.current?.postMessage(next);
    } catch {
      /* A closed/blocked channel must not prevent switching. */
    }
    broadcastLocaleToChildFrames(next);
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const onMessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      const record = data as { type?: unknown; lang?: unknown; locale?: unknown };
      if (record.type !== AIDT_LOCALE_MESSAGE_TYPE) return;
      let next: Locale | null = null;
      if (typeof record.lang === "string") {
        next = record.lang === "en" ? "en" : "zh-CN";
      } else if (isLocale(record.locale)) {
        next = record.locale;
      }
      if (next && next !== localeRef.current) {
        setLocale(next);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [setLocale]);

  const value = React.useMemo(
    () => ({
      locale,
      setLocale,
      t: (key: MessageKey, params?: MessageParams) => translate(locale, key, params),
      hasProvider: true,
    }),
    [locale, setLocale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return React.useContext(I18nContext);
}
