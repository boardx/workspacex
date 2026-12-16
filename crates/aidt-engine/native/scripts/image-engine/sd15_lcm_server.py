#!/usr/bin/env python3
"""Local loopback SD 1.5 + LCM accelerated image generation HTTP server.

Supports two loading modes via environment variables:
1. Default distilled SD 1.5 LCM checkpoint:
     SD15_LCM_MODEL (default: "SimianLuo/LCM_Dreamshaper_v7")
2. Base SD 1.5 + LCM-LoRA + LCMScheduler:
     SD15_BASE_MODEL (e.g. "runwayml/stable-diffusion-v1-5" or local path)
     SD15_LCM_LORA   (e.g. "latent-consistency/lcm-lora-sdv1-5" or local path)

Optional environment variables:
  SD15_LOCAL_FILES_ONLY=1   Force purely offline loading from local cache/path.
  SD15_DEVICE=mps|cuda|cpu  Override automatic device detection.
"""

from __future__ import annotations

import argparse
import base64
import inspect
import io
import json
import os
import signal
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8090
DEFAULT_LCM_MODEL = "SimianLuo/LCM_Dreamshaper_v7"
DEFAULT_STEPS = 6
MIN_STEPS = 4
MAX_STEPS = 12
DEFAULT_WIDTH = 768
DEFAULT_HEIGHT = 512
DEFAULT_GUIDANCE_SCALE = 1.5


def detect_device() -> str:
    override = os.environ.get("SD15_DEVICE", "").strip().lower()
    if override in ("mps", "cuda", "cpu"):
        return override
    try:
        import torch

        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "mps"
        if torch.cuda.is_available():
            return "cuda"
    except Exception:
        pass
    return "cpu"


def resolve_model_config() -> dict[str, str]:
    base_model = os.environ.get("SD15_BASE_MODEL", "").strip()
    lcm_lora = os.environ.get("SD15_LCM_LORA", "").strip()
    if base_model and lcm_lora:
        return {
            "mode": "lora",
            "base_model": base_model,
            "lcm_lora": lcm_lora,
            "model_id": f"{base_model} + {lcm_lora}",
        }
    lcm_model = os.environ.get("SD15_LCM_MODEL", "").strip() or DEFAULT_LCM_MODEL
    return {
        "mode": "distilled",
        "lcm_model": lcm_model,
        "model_id": lcm_model,
    }


def _round_dim(value: Any, default: int, min_val: int = 256, max_val: int = 1024) -> int:
    try:
        v = int(value)
    except (TypeError, ValueError):
        v = default
    v = max(min_val, min(max_val, v))
    return (v // 8) * 8


def _clamp_steps(value: Any) -> int:
    try:
        v = int(value)
    except (TypeError, ValueError):
        v = DEFAULT_STEPS
    return max(MIN_STEPS, min(MAX_STEPS, v))


def _parse_guidance(value: Any) -> float:
    try:
        v = float(value)
    except (TypeError, ValueError):
        v = DEFAULT_GUIDANCE_SCALE
    return max(0.0, min(8.0, v))


class SD15LCMRuntime:
    """Thread-safe lazy/preloaded SD 1.5 + LCM inference engine."""

    def __init__(self) -> None:
        self.config = resolve_model_config()
        self.device = detect_device()
        self.model_label = f"SD 1.5 + LCM ({self.config['model_id']})"
        self._pipe: Any = None
        self._img2img_pipe: Any = None
        self._load_error: str | None = None
        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self._supports_negative_prompt = False

    @property
    def is_loaded(self) -> bool:
        return self._pipe is not None

    def ensure_loaded(self) -> Any:
        if self._pipe is not None:
            return self._pipe

        with self._load_lock:
            if self._pipe is not None:
                return self._pipe

            import torch
            from diffusers import DiffusionPipeline, LCMScheduler, StableDiffusionPipeline

            # Apple Silicon MPS frequently produces NaN / all-black images in float16
            # for SD 1.5 + LCM UNet/VAE; use float32 on MPS for crisp, reliable output.
            dtype = torch.float16 if self.device == "cuda" else torch.float32
            local_only = os.environ.get("SD15_LOCAL_FILES_ONLY", "").strip() in (
                "1",
                "true",
                "yes",
            )
            load_kwargs: dict[str, Any] = {
                "torch_dtype": dtype,
                "safety_checker": None,
                "requires_safety_checker": False,
            }
            if local_only:
                load_kwargs["local_files_only"] = True

            t0 = time.perf_counter()
            if self.config["mode"] == "lora":
                base_model = self.config["base_model"]
                lcm_lora = self.config["lcm_lora"]
                print(
                    f"[sd15-lcm] Loading base SD 1.5 ({base_model}) + LCM-LoRA ({lcm_lora}) "
                    f"on {self.device} ({dtype})...",
                    file=sys.stderr,
                    flush=True,
                )
                pipe = StableDiffusionPipeline.from_pretrained(base_model, **load_kwargs)
                pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
                lora_kwargs: dict[str, Any] = {}
                if local_only:
                    lora_kwargs["local_files_only"] = True
                pipe.load_lora_weights(lcm_lora, **lora_kwargs)
                if hasattr(pipe, "fuse_lora"):
                    try:
                        pipe.fuse_lora()
                    except Exception as exc:
                        print(
                            f"[sd15-lcm] fuse_lora skipped: {exc}",
                            file=sys.stderr,
                            flush=True,
                        )
            else:
                lcm_model = self.config["lcm_model"]
                print(
                    f"[sd15-lcm] Loading distilled SD 1.5 LCM ({lcm_model}) "
                    f"on {self.device} ({dtype})...",
                    file=sys.stderr,
                    flush=True,
                )
                pipe = DiffusionPipeline.from_pretrained(lcm_model, **load_kwargs)
                if not isinstance(pipe.scheduler, LCMScheduler):
                    try:
                        pipe.scheduler = LCMScheduler.from_config(pipe.scheduler.config)
                    except Exception:
                        pass

            pipe = pipe.to(self.device)
            if self.device == "cuda" and hasattr(pipe, "upcast_vae"):
                try:
                    pipe.upcast_vae()
                except Exception:
                    pass
            if hasattr(pipe, "enable_attention_slicing"):
                pipe.enable_attention_slicing()
            if hasattr(pipe, "enable_vae_slicing"):
                try:
                    pipe.enable_vae_slicing()
                except Exception:
                    pass

            sig = inspect.signature(pipe.__call__)
            self._supports_negative_prompt = "negative_prompt" in sig.parameters
            self._pipe = pipe
            self._load_error = None
            elapsed = (time.perf_counter() - t0) * 1000
            print(
                f"[sd15-lcm] Pipeline ready in {elapsed:.0f} ms on {self.device}",
                file=sys.stderr,
                flush=True,
            )
            return self._pipe

    def preload_async(self) -> None:
        def _worker() -> None:
            try:
                self.ensure_loaded()
            except Exception as exc:
                self._load_error = str(exc)
                print(f"[sd15-lcm] Preload error: {exc}", file=sys.stderr, flush=True)

        t = threading.Thread(target=_worker, name="sd15-lcm-preload", daemon=True)
        t.start()

    def generate(
        self,
        prompt: str,
        negative_prompt: str = "",
        width: int = DEFAULT_WIDTH,
        height: int = DEFAULT_HEIGHT,
        steps: int = DEFAULT_STEPS,
        guidance_scale: float = DEFAULT_GUIDANCE_SCALE,
        seed: int | None = None,
        init_image_base64: str | None = None,
        strength: float = 0.72,
    ) -> dict[str, Any]:
        import torch
        from PIL import Image

        pipe = self.ensure_loaded()
        w = _round_dim(width, DEFAULT_WIDTH)
        h = _round_dim(height, DEFAULT_HEIGHT)
        num_steps = _clamp_steps(steps)
        cfg = _parse_guidance(guidance_scale)

        generator = None
        if seed is not None:
            try:
                seed_int = int(seed)
                try:
                    generator = torch.Generator(device=self.device).manual_seed(seed_int)
                except Exception:
                    generator = torch.Generator(device="cpu").manual_seed(seed_int)
            except (TypeError, ValueError):
                generator = None

        init_img = None
        use_img2img = False
        eff_strength = max(0.35, min(0.92, float(strength or 0.72)))
        if init_image_base64:
            try:
                raw_b64 = init_image_base64.split(",", 1)[-1].strip()
                if raw_b64:
                    init_img = Image.open(io.BytesIO(base64.b64decode(raw_b64))).convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
                    if self._img2img_pipe is None:
                        from diffusers import AutoPipelineForImage2Image
                        self._img2img_pipe = AutoPipelineForImage2Image.from_pipe(pipe)
                    use_img2img = self._img2img_pipe is not None
            except Exception as exc:
                print(f"[sd15-lcm] img2img init skipped (falling back to txt2img): {exc}", file=sys.stderr, flush=True)
                use_img2img = False

        if use_img2img and init_img is not None:
            active_pipe = self._img2img_pipe
            # Keep LCM img2img fast (~4 denoising steps at strength ~0.72)
            eff_steps = max(num_steps, 6)
            call_kwargs: dict[str, Any] = {
                "prompt": prompt,
                "image": init_img,
                "strength": eff_strength,
                "num_inference_steps": eff_steps,
                "guidance_scale": cfg,
                "output_type": "pil",
            }
        else:
            active_pipe = pipe
            call_kwargs = {
                "prompt": prompt,
                "width": w,
                "height": h,
                "num_inference_steps": num_steps,
                "guidance_scale": cfg,
                "output_type": "pil",
            }
        if generator is not None:
            call_kwargs["generator"] = generator
        if negative_prompt and self._supports_negative_prompt:
            call_kwargs["negative_prompt"] = negative_prompt

        def _is_all_black(pil_img: Any) -> bool:
            try:
                extrema = pil_img.convert("RGB").getextrema()
                return all(hi == 0 for (_, hi) in extrema)
            except Exception:
                return False

        with self._infer_lock:
            t0 = time.perf_counter()
            try:
                with torch.inference_mode():
                    result = active_pipe(**call_kwargs)
                image = result.images[0]
                if _is_all_black(image):
                    print(
                        f"[sd15-lcm] Detected all-black output on {self.device}; retrying in float32...",
                        file=sys.stderr,
                        flush=True,
                    )
                    active_pipe = active_pipe.to(dtype=torch.float32)
                    with torch.inference_mode():
                        result = active_pipe(**call_kwargs)
                    image = result.images[0]
            finally:
                if self.device == "mps" and hasattr(torch, "mps") and hasattr(torch.mps, "empty_cache"):
                    try:
                        torch.mps.empty_cache()
                    except Exception:
                        pass
                elif self.device == "cuda" and torch.cuda.is_available():
                    try:
                        torch.cuda.empty_cache()
                    except Exception:
                        pass

            elapsed_ms = int((time.perf_counter() - t0) * 1000)

        is_black = _is_all_black(image)
        buf = io.BytesIO()
        image.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return {
            "image_base64": b64,
            "mime_type": "image/png",
            "elapsed_ms": elapsed_ms,
            "steps": num_steps,
            "model": self.model_label,
            "device": self.device,
            "is_black": is_black,
        }


def make_handler(runtime: SD15LCMRuntime) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            sys.stderr.write(f"[sd15-lcm] {self.address_string()} - {format % args}\n")

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            path = self.path.split("?", 1)[0]
            if path == "/health":
                payload: dict[str, Any] = {
                    "ok": True,
                    "model": runtime.model_label,
                    "device": runtime.device,
                    "steps_default": DEFAULT_STEPS,
                    "loaded": runtime.is_loaded,
                }
                if runtime._load_error:
                    payload["load_error"] = runtime._load_error
                self._send_json(200, payload)
                return

            self._send_json(404, {"ok": False, "error": f"Not found: {path}"})

        def do_POST(self) -> None:
            path = self.path.split("?", 1)[0]
            if path != "/api/generate":
                self._send_json(404, {"ok": False, "error": f"Not found: {path}"})
                return

            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
                return

            if content_length <= 0 or content_length > 12 * 1024 * 1024:
                self._send_json(400, {"ok": False, "error": "Request body missing or too large"})
                return

            raw = self.rfile.read(content_length)
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": f"Invalid JSON: {exc}"})
                return

            if not isinstance(data, dict):
                self._send_json(400, {"ok": False, "error": "JSON body must be an object"})
                return

            prompt = str(data.get("prompt", "")).strip()
            if not prompt:
                self._send_json(400, {"ok": False, "error": "Field 'prompt' is required"})
                return

            negative_prompt = str(data.get("negative_prompt", "") or "").strip()
            width = data.get("width", DEFAULT_WIDTH)
            height = data.get("height", DEFAULT_HEIGHT)
            steps = data.get("steps", DEFAULT_STEPS)
            guidance_scale = data.get("guidance_scale", DEFAULT_GUIDANCE_SCALE)
            seed = data.get("seed")
            init_image_base64 = data.get("init_image_base64")
            strength = data.get("strength", 0.72)

            try:
                result = runtime.generate(
                    prompt=prompt,
                    negative_prompt=negative_prompt,
                    width=width,
                    height=height,
                    steps=steps,
                    guidance_scale=guidance_scale,
                    seed=seed,
                    init_image_base64=init_image_base64 if isinstance(init_image_base64, str) else None,
                    strength=float(strength) if strength is not None else 0.72,
                )
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": f"Generation failed: {exc}"})

    return Handler


def main() -> int:
    parser = argparse.ArgumentParser(description="Local SD 1.5 + LCM image generation server")
    parser.add_argument("--host", default=DEFAULT_HOST, help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Bind port (default: 8090)")
    parser.add_argument(
        "--lazy",
        action="store_true",
        help="Delay model loading until the first /api/generate request",
    )
    args = parser.parse_args()

    runtime = SD15LCMRuntime()
    if not args.lazy:
        runtime.preload_async()

    server = ThreadingHTTPServer((args.host, args.port), make_handler(runtime))

    def _shutdown(signum: int, _frame: Any) -> None:
        print(f"[sd15-lcm] Received signal {signum}, shutting down...", file=sys.stderr, flush=True)
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    print(
        f"[sd15-lcm] Listening on http://{args.host}:{args.port} | "
        f"model={runtime.model_label} | device={runtime.device}",
        file=sys.stderr,
        flush=True,
    )
    try:
        server.serve_forever()
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
