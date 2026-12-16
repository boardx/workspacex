# 本地 SD 1.5 + LCM 图像生成引擎

本目录提供 AIDT 本地工作坊的离线生图运行时，基于 **Stable Diffusion 1.5 + LCM（Latent Consistency Model）** 加速推理（4–8 步极速出图，默认 6 步），仅监听本机回环地址 `127.0.0.1`，不访问任何云端推理服务。

- 自动硬件选择顺序：`mps`（Apple Silicon Mac）→ `cuda`（NVIDIA GPU）→ `cpu`
- MPS / CUDA 下自动使用 `float16` 并开启 `enable_attention_slicing()` 降低显存/统一内存占用
- 关闭 `safety_checker` 额外开销以提升本地离线速度

---

## 1. 创建虚拟环境并安装依赖

在项目根目录下执行：

```bash
python3 -m venv image-engine/.venv
source image-engine/.venv/bin/activate
pip install --upgrade pip
```

### Apple Silicon Mac（M1 / M2 / M3 / M4，MPS 加速）

```bash
pip install torch diffusers transformers accelerate peft pillow
```

> 建议 Python 3.10–3.12。`torch` 在 Apple Silicon macOS 上原生自带 MPS 支持，无需额外 CUDA 配置。

### NVIDIA CUDA GPU（Linux / Windows）

先按本机 CUDA 版本安装带 GPU 支持的 PyTorch（以下以 CUDA 12.1 为例，也可按 [PyTorch 官网](https://pytorch.org/get-started/locally/) 选择对应版本），再安装其余依赖：

```bash
pip install torch --index-url https://download.pytorch.org/whl/cu121
pip install diffusers transformers accelerate peft pillow
```

> 若系统已配置好 CUDA 版 PyTorch，也可直接运行 `pip install torch diffusers transformers accelerate peft pillow`。

---

## 2. 配置模型权重（支持本地离线路径）

服务支持两种 SD 1.5 + LCM 加载方式，可通过环境变量自由切换：

### 方式 A（默认）：内置蒸馏 SD 1.5 LCM 模型

默认使用 `SimianLuo/LCM_Dreamshaper_v7`：

```bash
# 使用 Hugging Face 仓库 ID（首次运行会自动缓存到本地）
export SD15_LCM_MODEL="SimianLuo/LCM_Dreamshaper_v7"

# 或指向已下载到本机的模型目录
export SD15_LCM_MODEL="/path/to/local/LCM_Dreamshaper_v7"
```

### 方式 B：基础 SD 1.5 + LCM-LoRA + LCMScheduler

当同时设置 `SD15_BASE_MODEL` 和 `SD15_LCM_LORA` 时，会自动加载 SD 1.5 基础模型、注入并融合 LCM-LoRA 权重，并切换为 `LCMScheduler`：

```bash
# 仓库 ID 示例
export SD15_BASE_MODEL="runwayml/stable-diffusion-v1-5"
export SD15_LCM_LORA="latent-consistency/lcm-lora-sdv1-5"

# 或指向本机已下载的目录
export SD15_BASE_MODEL="/path/to/local/stable-diffusion-v1-5"
export SD15_LCM_LORA="/path/to/local/lcm-lora-sdv1-5"
```

### 纯离线模式（可选）

权重下载到本机目录或 Hugging Face 本地缓存后，可开启纯离线加载，避免启动时访问网络：

```bash
export SD15_LOCAL_FILES_ONLY=1
```

---

## 3. 启动本地生图服务

激活虚拟环境后运行：

```bash
python3 image-engine/sd15_lcm_server.py --host 127.0.0.1 --port 8090
```

> 若未激活虚拟环境，可直接运行：`image-engine/.venv/bin/python3 image-engine/sd15_lcm_server.py --host 127.0.0.1 --port 8090`。
> Node.js 后端调用 `startImageEngine(8090)` 时也会自动优先使用 `image-engine/.venv/bin/python3`（若存在），否则回退到系统 `python3`。

---

## 4. 本地 HTTP 接口说明

### `GET /health`

检查服务状态与设备信息：

```bash
curl http://127.0.0.1:8090/health
```

返回示例：

```json
{
  "ok": true,
  "model": "SD 1.5 + LCM (SimianLuo/LCM_Dreamshaper_v7)",
  "device": "mps",
  "steps_default": 6,
  "loaded": true
}
```

### `POST /api/generate`

生成 PNG 图像并返回 Base64：

```bash
curl -X POST http://127.0.0.1:8090/api/generate \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "clean modern UI dashboard wireframe mockup, flat vector design, minimal crisp layout",
    "negative_prompt": "blurry, lowres, watermark",
    "width": 768,
    "height": 512,
    "steps": 6,
    "guidance_scale": 1.5
  }'
```

参数说明：

- `prompt`（必填）：英文提示词
- `negative_prompt`（可选）：负向提示词
- `width` / `height`：默认 `768` × `512`（九宫格故事板推荐 `768` × `768`）
- `steps`：默认 `6`，自动限制在 `4..8` 之间
- `guidance_scale`：默认 `1.5`（LCM 推荐 `1.0–2.0`）
- `seed`（可选）：整数随机种子

返回格式：

```json
{
  "image_base64": "<base64-png>",
  "mime_type": "image/png",
  "elapsed_ms": 2350,
  "steps": 6,
  "model": "SD 1.5 + LCM (SimianLuo/LCM_Dreamshaper_v7)"
}
```
