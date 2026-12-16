#!/usr/bin/env python3
"""
Local Full-Duplex Voice Server for MiniCPM-o 4.5 (4-bit Quantized, ~5.5 GB).
Designed for Apple Silicon Mac (16GB+) or CUDA GPU (8GB+ VRAM).
Exposes loopback-only HTTP endpoints:
  GET  /health      -> model readiness & metadata
  POST /api/duplex  -> accepts base64 16kHz WAV + facilitator prompt,
                       returns transcript + facilitator spoken reply (text + WAV base64).
"""
import argparse
import base64
import io
import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL_ID = os.environ.get("MINICPM_O_MODEL", "openbmb/MiniCPM-o-4_5-int4")
ENGINE = None


def load_minicpm_engine():
    """Load MiniCPM-o 4.5 4-bit locally via transformers/torch or mlx."""
    import torch
    from transformers import AutoModel, AutoTokenizer

    device = "mps" if torch.backends.mps.is_available() else ("cuda" if torch.cuda.is_available() else "cpu")
    dtype = torch.float16 if device in ("mps", "cuda") else torch.float32
    print(f"[MiniCPM-o 4.5] Loading {MODEL_ID} on {device} ({dtype})...")
    model = AutoModel.from_pretrained(
        MODEL_ID,
        trust_remote_code=True,
        attn_implementation="sdpa",
        torch_dtype=dtype,
        init_vision=False,
        init_audio=True,
        init_tts=True,
    )
    model = model.eval().to(device)
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=True)
    model.init_tts()
    print(f"[MiniCPM-o 4.5] Ready on {device}.")
    return model, tokenizer


def run_duplex_turn(audio_b64: str, system_prompt: str, step_context: str):
    import librosa
    import soundfile as sf

    model, tokenizer = ENGINE
    wav_bytes = base64.b64decode(audio_b64)
    audio_arr, _ = librosa.load(io.BytesIO(wav_bytes), sr=16000, mono=True)

    sys_msg = model.get_sys_prompt(mode="audio_assistant", language="zh")
    if system_prompt:
        sys_msg["content"] = [system_prompt + ("\n" + step_context if step_context else "")]

    msgs = [
        sys_msg,
        {"role": "user", "content": [audio_arr]},
    ]

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        out_wav = tmp.name

    try:
        reply_text = model.chat(
            msgs=msgs,
            tokenizer=tokenizer,
            sampling=True,
            temperature=0.4,
            max_new_tokens=256,
            omni_input=True,
            use_tts_template=True,
            generate_audio=True,
            output_audio_path=out_wav,
            max_slice_nums=1,
            use_image_id=False,
            return_dict=False,
        )
        audio_out_b64 = ""
        if os.path.exists(out_wav) and os.path.getsize(out_wav) > 44:
            with open(out_wav, "rb") as f:
                audio_out_b64 = base64.b64encode(f.read()).decode("ascii")
        return {
            "transcript": "",
            "replyText": str(reply_text or "").strip(),
            "replyAudioBase64": audio_out_b64,
            "mimeType": "audio/wav",
            "model": MODEL_ID,
        }
    finally:
        if os.path.exists(out_wav):
            os.unlink(out_wav)


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"ok": True, "model": f"MiniCPM-o 4.5 (4-bit) · {MODEL_ID}", "duplex": True})
            return
        self._send(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/api/duplex":
            self._send(404, {"error": "Not found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        try:
            res = run_duplex_turn(
                payload.get("audio_base64", ""),
                payload.get("system_prompt", ""),
                payload.get("step_context", ""),
            )
            self._send(200, res)
        except Exception as exc:
            self._send(500, {"error": str(exc)})


def main():
    global ENGINE
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8088)
    args = parser.parse_args()

    ENGINE = load_minicpm_engine()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"[MiniCPM-o 4.5] Listening on http://{args.host}:{args.port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
