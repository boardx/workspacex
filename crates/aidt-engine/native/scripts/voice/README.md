# MiniCPM-o 4.5 (4-bit 量化版) 本地全双工语音服务

本目录提供 **MiniCPM-o 4.5 (4-bit 量化版，约 5.5 GB)** 的本地全双工语音引导服务，适用于 **Apple Silicon Mac (16GB+ 统一内存)** 或 **8GB+ 显存显卡**。所有音频采集、理解与语音回复均在本机 `127.0.0.1:8088` 回环完成，不上传云端。

## 1. 安装本地 Python 环境与依赖

```sh
python3 -m venv .venv-voice
source .venv-voice/bin/activate
pip install torch transformers accelerate librosa soundfile
```

## 2. 准备 4-bit 量化权重（约 5.5 GB）

默认使用 `openbmb/MiniCPM-o-4_5-int4`，也可通过环境变量指向本地已下载的权重目录：

```sh
export MINICPM_O_MODEL=/path/to/MiniCPM-o-4_5-int4
```

## 3. 启动本地全双工语音服务

```sh
python3 voice/minicpm_o_server.py --host 127.0.0.1 --port 8088
```

启动后，在 AIDT 工作坊页面右上角「模型与语音设置」点击「检查语音引擎」，即可自动切换至 **MiniCPM-o 4.5 (4-bit) 全双工实时语音引导**。

> 未部署 5.5GB 权重时，AIDT 会自动无缝降级至「本机语音兜底模式」（浏览器实时语音识别 + 本机 Ollama Qwen3.5 + macOS 本机离线中文播报），同样支持免手动操作与说话打断。
