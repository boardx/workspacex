import { z } from "zod";
import { loadAidtConfirmedPrototypeText, loadAidtPrototypeSketchMaterials } from "@/features/aidt/lib/aidt-prototype-confirmed-text";
import { aidtPrototypeImageBrief } from "@/features/aidt/lib/aidt-prototype-image-brief";
import { aidtPrototypePreparationError } from "@/features/aidt/lib/aidt-prototype-handoff";

export const dynamic = "force-dynamic";
const port = z.coerce.number().int().min(1).max(65535).parse(process.env.AIDT_LOCAL_SD_PORT ?? 8090);
const engine = "http://127.0.0.1:" + port;
const payload = z.object({
  projectId: z.string().min(1).max(160), designId: z.string().min(1).max(160),
  basisRevision: z.number().int().positive().nullable(), questionConfirmation: z.string().max(4096).optional(),
  scene: z.string().min(1).max(80), style: z.string().min(1).max(80), revisionNote: z.string().max(650),
  size: z.enum(["auto", "768x512", "512x768", "768x768", "512x512"]),
  steps: z.number().int().min(1).max(12), guidance: z.number().min(0).max(8),
});
function local(request: Request) {
  const url = new URL(request.url);
  return process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}
export async function GET(request: Request) {
  if (!local(request)) return Response.json({ available: false });
  try {
    const response = await fetch(engine + "/health", { cache: "no-store", signal: AbortSignal.timeout(1200) });
    const status = await response.json();
    return Response.json({ available: response.ok && status.ok === true && !status.load_error });
  } catch { return Response.json({ available: false }); }
}
let generating = false;
export async function POST(request: Request) {
  if (!local(request) || request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return new Response(null, { status: 401 });
  const input = payload.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  if (generating) return new Response(null, { status: 429 });
  generating = true;
  try {
    const data = input.data;
    const scope = { projectId: data.projectId, designId: data.designId, sessionToken: token, signal: request.signal };
    let brief: string;
    if (data.basisRevision === null) {
      brief = await loadAidtPrototypeSketchMaterials(scope);
    } else {
      const source = await loadAidtConfirmedPrototypeText(scope);
      const confirmedBrief = aidtPrototypeImageBrief(source.guideMaterials);
      if (!confirmedBrief || data.basisRevision !== source.confirmation.stageRevision || source.draft.fields.verificationQuestionConfirmation !== data.questionConfirmation || aidtPrototypePreparationError(source.draft)) return new Response(null, { status: 409 });
      brief = [confirmedBrief, source.confirmation.text].join(", ");
    }
    const size = data.size === "auto" ? (data.scene.includes("Storyboard") ? "768x768" : "768x512") : data.size;
    const [width, height] = size.split("x").map(Number);
    const output = await fetch(engine + "/api/generate", {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(180000),
      body: JSON.stringify({ prompt: [data.scene, data.style, data.revisionNote, brief].filter(Boolean).join(", "),
        width, height, steps: data.steps, guidance_scale: data.guidance }),
    });
    if (!output.ok) return new Response(null, { status: 502 });
    const result = await output.json();
    if (result.mime_type !== "image/png" || typeof result.image_base64 !== "string") return new Response(null, { status: 502 });
    return new Response(Buffer.from(result.image_base64, "base64"), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  } catch { return new Response(null, { status: 503 }); }
  finally { generating = false; }
}
