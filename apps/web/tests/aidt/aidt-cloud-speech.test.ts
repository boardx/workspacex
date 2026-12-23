import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/aidt-cloud/[[...path]]/route";

const sample = readFileSync(new URL("../../e2e/fixtures/aidt-v2/synthetic-prototype-test.wav", import.meta.url));
const localRuntime = process.env.AIDT_STT_RUNTIME;

function post(action: string, audioBase64: string, headers = {}) {
  const path = ["voice", action];
  return POST(new NextRequest("https://app.workspacex.cn/_aidt/api/" + path.join("/"), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ audioBase64, lang: "en" }),
  }), { params: { path } });
}

afterEach(() => vi.unstubAllEnvs());

describe("AIDT Web speech recognition", () => {
  it.each(["stt", "transcribe"])("never reports a successful %s when the server has no recognizer", async (action) => {
    vi.stubEnv("AIDT_STT_RUNTIME", "");
    const response = await post(action, sample.toString("base64"));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, code: "STT_UNAVAILABLE" });
    const status = await GET(new NextRequest("https://app.workspacex.cn/_aidt/api/voice/status"), {
      params: { path: ["voice", "status"] },
    });
    expect(await status.json()).toMatchObject({ sttReady: false });
  });

  it("rejects cross-site and oversized requests before decoding", async () => {
    expect((await post("stt", "a", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post("stt", "a", { "content-length": "90000000" })).status).toBe(413);
  });

  it("rejects empty, malformed, non-PCM and truncated recordings", async () => {
    const stereo = Buffer.from(sample);
    stereo.writeUInt16LE(2, 22);
    for (const audio of ["", "%%%%", stereo.toString("base64"), sample.subarray(0, -2).toString("base64")]) {
      const response = await post("stt", audio);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ ok: false, code: "STT_INVALID_AUDIO" });
    }
  });

  it("rejects an unsupported duplex turn instead of saving a blank note", async () => {
    const path = ["workshops", "missing-id", "steps", "1", "voice-duplex"];
    const response = await POST(new NextRequest("https://app.workspacex.cn/_aidt/api/" + path.join("/"), {
      method: "POST", body: JSON.stringify({ audioBase64: sample.toString("base64") }),
    }), { params: { path } });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, code: "STT_UNAVAILABLE" });
  });

  it.runIf(localRuntime)("joins long recordings and distinguishes silence from speech", async () => {
    const start = sample.indexOf("data") + 8;
    const pcm = sample.subarray(start);
    const repeated = Buffer.concat([sample.subarray(0, start), pcm, pcm, pcm, pcm]);
    repeated.writeUInt32LE(repeated.length - 8, 4);
    repeated.writeUInt32LE(repeated.length - start, start - 4);
    const response = await post("stt", repeated.toString("base64"));
    expect(response.status).toBe(200);
    expect((await response.json()).text.match(/synthetic prototype test/gi)).toHaveLength(4);
    const silent = Buffer.from(sample).fill(0, start);
    const silence = await post("stt", silent.toString("base64"));
    expect(silence.status).toBe(422);
    expect(await silence.json()).toMatchObject({ ok: false, code: "STT_NO_SPEECH" });
  }, 60_000);

  // Run with the same AIDT_STT_RUNTIME used by aidt-engine for end-to-end CLI coverage.
  it.runIf(localRuntime)("recognizes the browser upload and raw push-to-talk payload with SenseVoice", async () => {
    for (const [action, prefix] of [["stt", "data:audio/wav;base64,"], ["transcribe", ""]] as const) {
      const response = await post(action, prefix + sample.toString("base64"));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, text: expect.stringMatching(/synthetic prototype test/i) });
    }
  }, 60_000);
});
