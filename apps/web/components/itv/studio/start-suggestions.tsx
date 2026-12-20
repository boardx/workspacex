"use client";

import * as React from "react";
import { ArrowRight, LoaderCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { suggestInterviewNames } from "./name-api";

// The name is only a label. Nothing is sent to the model until the user opens this panel.
export function NameSuggestions({
  topic,
  projectId,
  guest,
  choose,
}: {
  topic: string;
  projectId: string | null;
  guest: boolean;
  choose: (name: string) => void;
}) {
  const { t, locale } = useI18n();
  const [result, setResult] = React.useState<string[] | "error" | null>(null);
  const [retry, setRetry] = React.useState(0);
  const menu = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (guest) return;
    const request = new AbortController();
    setResult(null);
    const timer = window.setTimeout(() => {
      request.abort();
      setResult("error");
    }, 30_000);
    // Strict Mode replays mount effects. Let the first cleanup cancel before sending a paid request.
    void Promise.resolve()
      .then(() => {
        if (request.signal.aborted) return;
        return suggestInterviewNames(topic, projectId, request.signal, locale);
      })
      .then((names) => {
        if (names && !request.signal.aborted) setResult(names);
      })
      .catch(() => {
        if (!request.signal.aborted) setResult("error");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [topic, projectId, guest, locale, retry]);
  React.useEffect(() => {
    if (result) menu.current?.querySelector("button")?.focus();
  }, [result]);

  return (
    <div
      className="popup name-options"
      id="name-options"
      ref={menu}
      role="group"
      aria-label={t("itv.start.choices")}
      aria-live="polite"
      onKeyDown={moveChoice}
    >
      {guest ? (
        <p>{t("itv.start.signIn")}</p>
      ) : result === null ? (
        <p role="status">
          <LoaderCircle className="motion-safe:animate-spin" />
          {t("itv.start.wait")}
        </p>
      ) : result === "error" ? (
        <>
          <p role="alert">{t("itv.start.aiFailed")}</p>
          <Button
            type="button"
            variant="ghost"
            data-testid="retry-name"
            onClick={() => setRetry((n) => n + 1)}
          >
            {t("itv.start.retry")}
            <RotateCcw />
          </Button>
        </>
      ) : (
        <>
          <div className="name-menu-head">
            <strong>{t("itv.start.choices")}</strong>
          </div>
          {result.map((option, index) => (
            <Button
              key={option}
              type="button"
              variant="ghost"
              data-testid={"name-option-" + index}
              onClick={() => choose(option)}
            >
              <span>{option}</span>
              <ArrowRight />
            </Button>
          ))}
        </>
      )}
    </div>
  );
}

export function moveChoice(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
  if (!buttons.length) return;
  event.preventDefault();
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  buttons[(index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length]?.focus();
}
