"use client";

import { useState } from "react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";

export function SurveyShareCode({ link }: { link: string }) {
  const { t, locale } = useI18n();
  const [size, setSize] = useState(256);
  const en = locale === "en";
  return (
    <section aria-label={t("survey.workspace.shareQr")} className="flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-4">
      <select aria-label={en ? "QR code size" : "二维码尺寸"} value={size}
        onChange={event => setSize(Number(event.target.value))}
        className="h-9 max-w-full rounded-control border border-border bg-card px-2 text-13 focus-visible:ring-2 focus-visible:ring-ring">
        <option value={256}>{en ? "Standard · 256 px · Screen" : "普通 · 256 px · 屏幕分享"}</option>
        <option value={1024}>{en ? "HD · 1024 px · Print" : "高清 · 1024 px · 海报打印"}</option>
      </select>
      {/* A size or link change discards both the previous image and any pending generation. */}
      <QrGeneration key={link + ":" + size} link={link} size={size} />
    </section>
  );
}

function QrGeneration({ link, size }: { link: string; size: number }) {
  const { t } = useI18n();
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function generate() {
    setBusy(true);
    setFailed(false);
    setImage("");
    try {
      // Encode locally to avoid disclosing respondent links to third-party QR services.
      setImage(await QRCode.toDataURL(link, { errorCorrectionLevel: "M", margin: 4, width: size }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button type="button" variant="outline" disabled={!link || busy} onClick={generate}>
        {busy ? t("survey.workspace.generating") : t("survey.workspace.generateQr")}
      </Button>
      {failed && <p role="alert" className="w-full text-12 text-destructive">{t("survey.workspace.qrFailed")}</p>}
      {image && (
        <div className="flex w-full flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt={t("survey.workspace.qrAlt")} width={160} height={160} />
          <a href={image} download={size === 256 ? "survey-qr.png" : `survey-qr-${size}.png`}
            className="inline-flex min-h-11 items-center rounded-control px-2 text-13 underline focus-visible:ring-2 focus-visible:ring-ring">
            {t("survey.workspace.downloadQr")}
          </a>
        </div>
      )}
    </>
  );
}
