"use client";
import * as React from "react";
import { AidtImageAttachmentPreview, type AidtImageAttachmentState } from "../components/aidt-image-attachment-picker";
import { AidtResearchMaterialPreview } from "../components/aidt-research-material";
import type { AidtImageAttachmentReference } from "./aidt-image-attachments";
import type { AidtResearchMaterialReference } from "./aidt-research-material-reference";

export function OutputImage({ projectId, reference, attachment, alt }: {
  projectId: string; alt: string; reference?: AidtResearchMaterialReference; attachment?: AidtImageAttachmentReference;
}) {
  const [image, setImage] = React.useState<AidtImageAttachmentState>({ src: null, failed: false });
  return <div data-aidt-media-state={image.failed ? "error" : image.src ? "ready" : "loading"}>
    {reference ? <AidtResearchMaterialPreview projectId={projectId} reference={reference} alt={alt} onImageState={setImage} />
      : attachment && <AidtImageAttachmentPreview projectId={projectId} reference={attachment} alt={alt} onState={setImage} />}
  </div>;
}

export function OutputNotes({ title, rows, children }: { title: string; rows: [string, string | undefined][]; children?: React.ReactNode }) {
  const present = rows.filter(([, value]) => value?.trim());
  if (!present.length && !children) return null;
  return <details className="text-13"><summary className="cursor-pointer">{title}</summary>
    {present.map(([label, value]) => <div className="mt-2" key={label}><span className="font-medium">{label}</span>
      <p className="whitespace-pre-wrap break-words">{value}</p></div>)}{children}
  </details>;
}
