export type LocalModelVisualKind =
  | "llm"
  | "embedding"
  | "stt"
  | "ocr"
  | "u2netp"
  | "flux2"
  | "tts"
  | "depth";

export interface VideoStoryboardScene {
  readonly index: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly tag: string;
  readonly headline: string;
  readonly subtitle: string;
  readonly metricBadge: string;
}

export interface LocalModelLabSpec {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly capability: string;
  readonly sizeLabel: string;
  readonly installTier: "default" | "recommended" | "optional";
  readonly installTierLabel: string;
  readonly placementNote: string;
  readonly runtimeEngine: string;
  readonly visualKind: LocalModelVisualKind;
  readonly accentFrom: string;
  readonly accentTo: string;
  readonly summary: string;
  readonly strengths: readonly string[];
  readonly useCases: readonly string[];
  readonly boundaries: readonly string[];
  readonly hardwareAdvice: string;
  readonly videoTitle: string;
  readonly videoDurationSec: number;
  readonly storyboard: readonly VideoStoryboardScene[];
  readonly samplePrompts: readonly { readonly label: string; readonly input: string }[];
}

export const LOCAL_MODEL_LAB_SPECS: readonly LocalModelLabSpec[] = [
  {
    id: "qwen3.5:4b",
    slug: "qwen3.5-4b",
    name: "Qwen3.5 4B Q4",
    capability: "中文对话、纪要与设计问题",
    sizeLabel: "3.39 GB",
    installTier: "default",
    installTierLabel: "基础包（提示安装）",
    placementNote: "基础包，沿用 Ollama 实测构建。兼容的视觉构建也可用于读图（安装包不内置，首次使用提示下载）",
    runtimeEngine: "Ollama 本地引擎 (Q4_K_M)",
    visualKind: "llm",
    accentFrom: "#f97316",
    accentTo: "#ec4899",
    summary:
      "WorkSpaceX 本地核心主力模型：兼顾中文语义理解、会议纪要提炼、设计评审问答与多模态读图，在 16GB 内存笔记本上实现低延迟流畅推理。",
    strengths: [
      "中文长文摘要与结构化会议纪要准确度高，支持直接输出行动项与负责人",
      "兼容视觉构建，可直接读懂白板截图、界面原型图与图表并提出设计建议",
      "100% 本机 Ollama 推理，断网可用、零 Token 费用、敏感内容零外发",
    ],
    useCases: [
      "会议结束后 3 秒提炼决策结论、待办清单与风险点",
      "上传产品原型图或白板照片，分析交互路径与信息层级",
      "免登录日常中文问答、改写文案与方案头脑风暴",
    ],
    boundaries: [
      "超复杂跨仓代码重构或深度科学推理建议切到云端旗舰模型（如 Claude 5.5 / GPT-6.3）",
      "需本机运行 Ollama（约占 4–5 GB 内存），首次下载 3.39 GB 支持断点续传",
    ],
    hardwareAdvice: "推荐 16 GB+ 内存（Apple Silicon / 独显均流畅）；安装包不内置，首次启动提示下载。",
    videoTitle: "16 秒看懂 Qwen3.5 4B Q4：离线中文对话、纪要与读图",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 核心定位",
        headline: "3.39 GB 本地主力大脑",
        subtitle: "基础包 · 沿用 Ollama 实测构建，100% 离线零 Token 消耗",
        metricBadge: "3.39 GB · Q4_K_M",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 会议纪要",
        headline: "杂乱讨论秒变结构化纪要",
        subtitle: "自动提取核心结论、行动项、截止时间与未决风险",
        metricBadge: "首字延迟 < 0.8s",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 设计读图",
        headline: "兼容视觉构建 · 看懂原型与白板",
        subtitle: "识别界面布局与便利贴关系，给出可落地的设计优化建议",
        metricBadge: "多模态读图",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "下方测试台直接输入体验",
        subtitle: "选择会议纪要或设计评审预设，实测本机真实响应速度",
        metricBadge: "零外发 · 断网可用",
      },
    ],
    samplePrompts: [
      {
        label: "提炼会议纪要",
        input:
          "请把下面讨论整理成结构化会议纪要（结论 / 行动项 / 风险）：今天确认 v0.3.23 客户端安装包不内置模型权重，改为首次启动提示下载基础包；产品团队周五前补齐 8 个模型的演示短视频，工程团队负责 OSS 全球加速防卡死。",
      },
      {
        label: "设计评审建议",
        input:
          "我们的本地模型管理页同时展示 8 个不同类别的模型，如何让新用户一眼分清哪些是基础包、哪些是按需下载，且不产生焦虑？给 3 条具体交互建议。",
      },
    ],
  },
  {
    id: "qwen3-embedding:0.6b",
    slug: "qwen3-embedding-0.6b",
    name: "Qwen3-Embedding 0.6B Q8",
    capability: "中英语义检索及引文定位",
    sizeLabel: "639.15 MB",
    installTier: "default",
    installTierLabel: "基础包（提示安装）",
    placementNote: "基础包，语义与关键词联合召回（安装包不内置，首次使用提示下载）",
    runtimeEngine: "Ollama Embedding (Q8_0)",
    visualKind: "embedding",
    accentFrom: "#3b82f6",
    accentTo: "#06b6d4",
    summary:
      "轻量级高维中英双语向量模型：把本地文档、白板便利贴与会议逐字稿映射为语义向量，与关键词 BM25 联合召回并精准定位原始引文段落。",
    strengths: [
      "仅 639.15 MB 即可实现高精度的中英跨语言语义召回（搜中文也能命中英文资料）",
      "与本地关键词索引融合排序，显著减少纯向量检索漏掉专有名词或型号编码的问题",
      "为 RAG 问答提供可回溯的原文引文位置与相似度分数",
    ],
    useCases: [
      "在数百份本地项目纪要和 PDF 中秒级定位某条历史设计决策的出处",
      "中英文混排的调研资料语义聚合与白板卡片查重",
      "本地知识库私有检索，资料无需上传云端向量库",
    ],
    boundaries: [
      "仅负责向量编码与相似度排序，不直接生成自然语言回答（需搭配 Qwen3.5 4B）",
      "超长单段文本建议按 300–500 字切片以获得最佳引文定位粒度",
    ],
    hardwareAdvice: "8 GB+ 内存即可秒级运行；与 Qwen3.5 4B 组成基础包，安装包不内置、首次提示下载。",
    videoTitle: "16 秒看懂 Qwen3-Embedding 0.6B：中英联合召回与引文定位",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 核心定位",
        headline: "639.15 MB 本地语义检索引擎",
        subtitle: "基础包 · 高精度 Q8 量化，中英双语统一向量空间",
        metricBadge: "639.15 MB · Q8",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 向量映射",
        headline: "文档与便利贴实时向量化",
        subtitle: "中英文同义表达在向量空间自动聚拢，跨语种无障碍检索",
        metricBadge: "中英跨语召回",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 联合排序",
        headline: "语义 + 关键词双路联合召回",
        subtitle: "既懂上下文意图，也精准命中版本号与人名专词",
        metricBadge: "RRF 混合重排",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 引文定位",
        headline: "直接高亮原文出处与匹配分",
        subtitle: "在下方测试台输入任意问题，实时观察相似度排序结果",
        metricBadge: "可溯源引文",
      },
    ],
    samplePrompts: [
      {
        label: "检索 OSS 加速方案",
        input: "如何解决跨洋上传安装包卡死问题？",
      },
      {
        label: "跨语种检索本地模型策略",
        input: "offline model installer size policy",
      },
    ],
  },
  {
    id: "qwen3-asr-0.6b-int8",
    slug: "qwen3-asr-0.6b-int8",
    name: "Qwen3-ASR 0.6B INT8",
    capability: "录后复转",
    sizeLabel: "878.70 MB",
    installTier: "recommended",
    installTierLabel: "中文增强",
    placementNote: "中文增强，sherpa-onnx 压缩包。复转结果与原音可对照",
    runtimeEngine: "sherpa-onnx 离线语音引擎 (INT8)",
    visualKind: "stt",
    accentFrom: "#10b981",
    accentTo: "#14b8a6",
    summary:
      "专为中文及中英混说优化的离线录后复转模型：基于 sherpa-onnx 纯 CPU 即可高速运行，输出带精确时间戳的逐字稿并支持逐句回放原音对照校对。",
    strengths: [
      "INT8 量化压缩包仅 878.70 MB，无需独立显卡即可离线高质量复转长录音",
      "中文断句、标点与中英混说专业词汇准确率显著高于通用轻量 ASR",
      "逐句保留时间戳，支持点击文字直接跳转回放原音核对",
    ],
    useCases: [
      "用户访谈、需求评审会录后高精度离线复转与逐句校对",
      "涉密会议断网环境本地转写，音频文件永不离开本机",
      "转写后一键送入 Qwen3.5 4B 生成结构化纪要与引文",
    ],
    boundaries: [
      "强背景噪音或多人同时抢话时建议配合指向性麦克风或降噪前处理",
      "首次使用需按需下载 878.70 MB sherpa-onnx 压缩包（支持断点续传）",
    ],
    hardwareAdvice: "纯 CPU 即可流畅复转（1 小时录音约数分钟完成），适合所有桌面设备。",
    videoTitle: "16 秒看懂 Qwen3-ASR 0.6B INT8：离线录后复转与原音对照",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 核心定位",
        headline: "878.70 MB 中文增强离线 ASR",
        subtitle: "基于 sherpa-onnx 纯 CPU 运行，录音全程留在本机",
        metricBadge: "878.70 MB · INT8",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 声学解码",
        headline: "中英混说与专业术语精准识别",
        subtitle: "自动完成 VAD 分段、标点恢复与句级时间戳对齐",
        metricBadge: "中英混说优化",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 原音对照",
        headline: "点句听原音 · 所见即所听",
        subtitle: "每句逐字稿绑定原音时间段，关键发言一键复核无误差",
        metricBadge: "句级时间轴对照",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "现场录音或上传音频实测复转",
        subtitle: "在下方测试台点击开始录音，立即查看本地复转结果",
        metricBadge: "100% 离线隐私",
      },
    ],
    samplePrompts: [
      {
        label: "朗读测试台词（中文+英文）",
        input: "今天我们评审 WorkspaceX 的本地模型架构，重点验证 Qwen3-ASR 录后复转与原音对照体验。",
      },
    ],
  },
  {
    id: "pp-ocrv5-mobile",
    slug: "pp-ocrv5-mobile",
    name: "PP-OCRv5 mobile",
    capability: "扫描件与便利贴入库",
    sizeLabel: "21.75 MB",
    installTier: "recommended",
    installTierLabel: "中文增强",
    placementNote: "中文增强，包含检测、识别及配置。保留页码和文字位置",
    runtimeEngine: "ONNX Runtime (检测 + 识别双模型)",
    visualKind: "ocr",
    accentFrom: "#f59e0b",
    accentTo: "#ea580c",
    summary:
      "超轻量 21.75 MB 中文增强 OCR 套件：集成文本检测框与字符识别模型，瞬间将纸质扫描件、白板便利贴照片转为可检索文本，完整保留页码与二维坐标位置。",
    strengths: [
      "体积极小（仅 21.75 MB），几秒即可下载完成，毫秒级完成单页识别",
      "同时输出文字内容、页码与精确边界框坐标（x, y, w, h），支持原图高亮定位",
      "针对中文印刷体、手写便利贴与倾斜拍摄场景有极佳鲁棒性",
    ],
    useCases: [
      "线下工作坊白板便利贴拍照，一键批量入库为数字化白板卡片",
      "PDF 扫描件与纸质合同本地 OCR，保留页码与文字位置供引文回溯",
      "截图文字提取与表格结构初筛",
    ],
    boundaries: [
      "极度潦草的连笔手写体或低分辨率模糊拍照准确率会下降",
      "复杂多栏公式排版建议与 Qwen3.5 4B 视觉能力互补使用",
    ],
    hardwareAdvice: "仅 21.75 MB，纯 CPU 毫秒级出结果，所有设备强烈建议下载。",
    videoTitle: "16 秒看懂 PP-OCRv5 mobile：21.75 MB 扫描件与便利贴入库",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 极致轻量",
        headline: "仅 21.75 MB · 完整检测+识别",
        subtitle: "中文增强套件，秒级下载、纯 CPU 毫秒级本地识别",
        metricBadge: "21.75 MB · ONNX",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 区域检测",
        headline: "精准框选每张便利贴与段落",
        subtitle: "自动校正倾斜角度，输出每一行文字的精确坐标框",
        metricBadge: "保留二维坐标",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 入库溯源",
        headline: "保留页码与文字位置一键入库",
        subtitle: "识别结果直接进入本地知识库与无限白板，随时反查原图",
        metricBadge: "页码 + 位置保留",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "上传扫描件或点样本体验框选",
        subtitle: "在下方测试台上传图片或使用内置便利贴样本实时测试",
        metricBadge: "离线零泄密",
      },
    ],
    samplePrompts: [
      {
        label: "使用内置白板便利贴样本",
        input: "sample:sticky-notes",
      },
      {
        label: "使用内置合同扫描页样本",
        input: "sample:contract-scan",
      },
    ],
  },
  {
    id: "u2netp",
    slug: "u2netp",
    name: "U²-NetP",
    capability: "一键去背景",
    sizeLabel: "4.57 MB",
    installTier: "recommended",
    installTierLabel: "图像增强",
    placementNote: "ONNX Runtime，保留原图和可撤销掩膜",
    runtimeEngine: "ONNX Runtime (轻量显著性分割)",
    visualKind: "u2netp",
    accentFrom: "#8b5cf6",
    accentTo: "#ec4899",
    summary:
      "仅 4.57 MB 的极速一键抠图模型：基于 ONNX Runtime 在本机瞬间分离主体与背景，始终保留原图并生成独立可撤销 Alpha 掩膜，白板拼贴与产品情绪板神器。",
    strengths: [
      "全场最小模型（仅 4.57 MB），下载不到 1 秒，单张抠图耗时 < 200 ms",
      "非破坏性编辑：始终保留原图图层，生成的 Alpha 掩膜随时可撤销或微调",
      "对商品静物、人像、手绘草图与 UI 素材均能快速输出干净透明背景",
    ],
    useCases: [
      "白板情绪板与竞品分析拼贴：拖入产品图一键透明去背",
      "PPT / 原型图素材快速抠图，无需打开 Photoshop 或上传第三方网站",
      "保留原图与掩膜层，随时一键恢复背景",
    ],
    boundaries: [
      "极细发丝或半透明玻璃折射边缘不如超大云端分割模型精细",
      "背景与前景颜色完全接近时建议配合人工微调掩膜",
    ],
    hardwareAdvice: "仅 4.57 MB，纯 CPU 瞬间出图，几乎零磁盘与内存负担。",
    videoTitle: "16 秒看懂 U²-NetP：4.57 MB 一键去背景与可撤销掩膜",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 闪电轻量",
        headline: "仅 4.57 MB · 毫秒级本机抠图",
        subtitle: "基于 ONNX Runtime，无需显卡、无需上传云端",
        metricBadge: "4.57 MB · <200ms",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 显著性分割",
        headline: "自动识别主体轮廓生成掩膜",
        subtitle: "精准分离人物、商品与手绘元素，边缘平滑自然",
        metricBadge: "独立 Alpha 掩膜",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 非破坏编辑",
        headline: "保留原图 · 掩膜随时一键撤销",
        subtitle: "输出透明 PNG 贴入白板，原图始终安全保留不丢失",
        metricBadge: "原图保留 + 可撤销",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "拖动对比滑杆实测去背效果",
        subtitle: "上传任意图片或点内置样本，现场体验抠图与一键撤销",
        metricBadge: "即下即用",
      },
    ],
    samplePrompts: [
      {
        label: "内置产品静物样本",
        input: "sample:product-mug",
      },
    ],
  },
  {
    id: "flux2-klein-4b",
    slug: "flux2-klein-4b",
    name: "FLUX.2 Klein 4B Q4",
    capability: "手绘分镜及参考图修改",
    sizeLabel: "5.21 GB",
    installTier: "optional",
    installTierLabel: "按设备选装",
    placementNote: "按设备选装，包含扩散模型、文本编码器和解码器",
    runtimeEngine: "FLUX.2 Klein 4B Q4_K_M + 文本编码器 + VAE",
    visualKind: "flux2",
    accentFrom: "#ec4899",
    accentTo: "#6366f1",
    summary:
      "Black Forest Labs 新一代轻量生图架构：4 步极速扩散生成手绘分镜与原型视觉，并支持基于参考图局部修改，全套包含扩散主模型、文本编码器与 VAE 解码器。",
    strengths: [
      "4 步极速出图，特别适合产品原型故事板、白底钢笔线稿与视觉分镜快速迭代",
      "支持参考图条件修改（保持角色/构图一致性），无需反复从零抽卡",
      "完全离线运行，未公开的新产品外观与概念图绝不外泄",
    ],
    useCases: [
      "需求故事板（Storyboard）4 步极速生成统一风格的简化钢笔画分镜",
      "基于现有参考图快速改材质、换场景、调构图",
      "白板视觉头脑风暴与高保真氛围图生成",
    ],
    boundaries: [
      "全套权重 5.21 GB，运行时需独占较多显存/统一内存（执行时自动让出 LLM 内存并在完成后释放）",
      "8 GB 轻薄本不建议安装，建议 16 GB+ Apple Silicon 或 8 GB+ 独显设备选装",
    ],
    hardwareAdvice: "按设备选装（推荐 16 GB+ Apple Silicon 或 8 GB+ NVIDIA 独显）；支持断点续传。",
    videoTitle: "16 秒看懂 FLUX.2 Klein 4B Q4：4 步手绘分镜与参考图修改",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 按设备选装",
        headline: "5.21 GB 完整离线扩散引擎",
        subtitle: "含扩散模型、文本编码器与解码器，机密概念图零外发",
        metricBadge: "5.21 GB · Q4_K_M",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 4 步极速扩散",
        headline: "从噪点到清晰分镜仅需 4 步",
        subtitle: "快速产出简化钢笔线稿、UI 场景分镜与情绪板",
        metricBadge: "4-Step 极速生成",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 参考图修改",
        headline: "锁定主体构图 · 局部精准重绘",
        subtitle: "喂入草图或参考图，一键切换材质、光影与细节元素",
        metricBadge: "参考图一致性",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "输入分镜描述体验 4 步成图",
        subtitle: "选择内置故事板提示词或自由输入，现场测试生图链路",
        metricBadge: "GPU 智能调度",
      },
    ],
    samplePrompts: [
      {
        label: "简化钢笔线稿分镜",
        input: "极简白底黑线钢笔画分镜：两位产品设计师在无限白板前讨论用户旅程图，干净留白，无灰调排线",
      },
      {
        label: "现代工作空间概念图",
        input: "北欧暖木色个人工作室，落地窗自然光，桌上放着平板与手绘草图本，电影级构图",
      },
    ],
  },
  {
    id: "qwen3-tts-0.6b-customvoice",
    slug: "qwen3-tts-0.6b-customvoice",
    name: "Qwen3-TTS 0.6B CustomVoice",
    capability: "中文朗读与原型配音",
    sizeLabel: "2.49 GB",
    installTier: "optional",
    installTierLabel: "按需下载",
    placementNote: "按需下载，包含主模型和语音 tokenizer",
    runtimeEngine: "Qwen3-TTS 0.6B CustomVoice + Speech Tokenizer",
    visualKind: "tts",
    accentFrom: "#06b6d4",
    accentTo: "#6366f1",
    summary:
      "自然拟真的本地中文朗读与原型配音引擎：完整包含 CustomVoice 主模型与语音 tokenizer，支持多款中英双语高保真音色，为数字人互动与产品演示视频一键配音。",
    strengths: [
      "自然韵律与中文断句表现出色，告别机械电子音",
      "内置多款预设音色（Vivian / Serena / Ryan / Uncle_Fu 等），支持中英混读",
      "离线合成免配音费用，与本地数字人和原型演示无缝衔接",
    ],
    useCases: [
      "AI 数字人免登录实时语音回复播报",
      "产品原型演示视频、用户故事板一键中文旁白配音",
      "长篇调研报告与会议纪要离线语音朗读",
    ],
    boundaries: [
      "完整主模型 + tokenizer 共 2.49 GB，建议有语音播报/配音需求时按需下载",
      "未下载本模型时客户端会自动回退系统语音，不影响基础文本功能",
    ],
    hardwareAdvice: "按需下载（2.49 GB），16 GB+ 内存体验最佳，支持暂停与断点续传。",
    videoTitle: "16 秒看懂 Qwen3-TTS 0.6B：自然中文朗读与原型配音",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 按需下载",
        headline: "2.49 GB 本地神经语音配音室",
        subtitle: "包含 CustomVoice 主模型与语音 tokenizer，离线可用",
        metricBadge: "2.49 GB · 多音色",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 音色定制",
        headline: "多款中英双语高保真音色",
        subtitle: "自由切换知性女声、沉稳男声与演示旁白风格",
        metricBadge: "CustomVoice",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 韵律合成",
        headline: "自然停顿与情感语调实时合成",
        subtitle: "中英文混排台词自然衔接，一键驱动数字人与演示配音",
        metricBadge: "自然神经语音",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "输入台词选择音色现场试听",
        subtitle: "在下方测试台输入中文旁白，实时合成并播放音频",
        metricBadge: "未装可自动回退",
      },
    ],
    samplePrompts: [
      {
        label: "产品演示旁白",
        input: "欢迎来到 WorkspaceX 本地模型实验室。所有核心数据都在本机安全处理，断网也能流畅协作。",
      },
      {
        label: "会议纪要播报",
        input: "今天的评审会达成三项结论：第一，基础模型包保持轻量化提示下载；第二，全面升级最新云端模型目录。",
      },
    ],
  },
  {
    id: "depth-anything-v2-small",
    slug: "depth-anything-v2-small",
    name: "Depth Anything V2 Small",
    capability: "单图空间分层草图",
    sizeLabel: "99.17 MB",
    installTier: "optional",
    installTierLabel: "按需下载",
    placementNote: "按需下载，推断相对深度，分层结果由用户调整",
    runtimeEngine: "ONNX Runtime (单目深度估计)",
    visualKind: "depth",
    accentFrom: "#14b8a6",
    accentTo: "#3b82f6",
    summary:
      "轻量级 99.17 MB 单目深度估计模型：从任意单张平面草图或实拍照片中推断出细腻的相对深度图，将画面拆分为前景 / 中景 / 背景空间图层，并允许用户手动微调分层阈值。",
    strengths: [
      "仅 99.17 MB，纯 CPU 即可快速推断高分辨率连续相对深度热力图",
      "自动拆解前景、中景、背景三层空间关系，支持滑杆实时调节景深切分面",
      "赋能 3D 空间草图视差预览、建筑/室内方案空间分析与背景虚化",
    ],
    useCases: [
      "建筑与室内设计草图：单张效果图一键生成前景/中景/背景空间分层",
      "交互原型与故事板制作 2.5D 视差景深动效",
      "用户自由微调深度分层阈值，导出分层遮罩继续编辑",
    ],
    boundaries: [
      "输出的是「相对深度」而非精确物理米数，适合分层构图与视差预览",
      "镜面反射或全透明玻璃区域可能产生深度偏移，支持用户手动调整分层滑杆修正",
    ],
    hardwareAdvice: "按需下载（99.17 MB），纯 CPU 流畅运行，适合空间设计与视觉原型场景。",
    videoTitle: "16 秒看懂 Depth Anything V2 Small：单图空间分层草图",
    videoDurationSec: 16,
    storyboard: [
      {
        index: 0,
        startSec: 0,
        endSec: 4,
        tag: "01 · 单目深度",
        headline: "99.17 MB 单图推断空间深度",
        subtitle: "按需下载 · 仅需一张平面图，自动理解前后空间纵深",
        metricBadge: "99.17 MB · ONNX",
      },
      {
        index: 1,
        startSec: 4,
        endSec: 8,
        tag: "02 · 相对深度图",
        headline: "生成细腻连续的深度热力场",
        subtitle: "暖色代表近景、冷色代表远景，轮廓边界清晰锐利",
        metricBadge: "相对深度估计",
      },
      {
        index: 2,
        startSec: 8,
        endSec: 12,
        tag: "03 · 空间分层",
        headline: "拆分为前景 / 中景 / 背景图层",
        subtitle: "分层阈值完全交给用户滑杆微调，轻松制作空间分层草图",
        metricBadge: "用户可调分层",
      },
      {
        index: 3,
        startSec: 12,
        endSec: 16,
        tag: "04 · 立即实测",
        headline: "拖动景深滑杆实时调整空间分层",
        subtitle: "在下方测试台上传场景图或点内置样本，现场体验空间分层",
        metricBadge: "实时交互调节",
      },
    ],
    samplePrompts: [
      {
        label: "内置工作室空间样本",
        input: "sample:studio-room",
      },
    ],
  },
];

export function modelIdToLabSlug(idOrSlug: string): string {
  const found = findLocalModelLabSpec(idOrSlug);
  if (found) return found.slug;
  return encodeURIComponent(idOrSlug.replace(/:/g, "-"));
}

export function findLocalModelLabSpec(idOrSlug: string): LocalModelLabSpec | undefined {
  const decoded = decodeURIComponent(idOrSlug).trim().toLowerCase();
  const alias =
    decoded === "sensevoice-small-int8" || decoded === "qwen3-asr:0.6b"
      ? "qwen3-asr-0.6b-int8"
      : decoded === "qwen3-tts-q5-k" || decoded === "qwen3-tts:0.6b"
        ? "qwen3-tts-0.6b-customvoice"
        : decoded;
  return LOCAL_MODEL_LAB_SPECS.find(
    (item) => item.slug.toLowerCase() === alias || item.id.toLowerCase() === alias,
  );
}
