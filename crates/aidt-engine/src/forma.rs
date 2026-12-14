use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde_json::{json, Value};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct FormaTemplate {
    id: &'static str,
    name: &'static str,
    name_en: &'static str,
    category: &'static str,
    description: &'static str,
    keywords: &'static [&'static str],
    script: &'static str,
}

const SAND3D_TEMPLATES: &[FormaTemplate] = &[
    FormaTemplate {
        id: "smart-campus-kiosk",
        name: "智慧校园交互终端",
        name_en: "Smart Campus Kiosk",
        category: "空间与公共设施",
        description: "落地式校园导览与自助服务信息亭，含防滑底座、立柱、斜切屏幕机身与置物托盘。",
        keywords: &["kiosk", "终端", "导览", "校园", "信息亭", "自助", "站台", "屏幕"],
        script: r#"units("mm")
base = box(520, 420, 60, z0=0)
  | bevel(vertical, 24, segs=3)
  | mat("matte_slate", color=(0.20, 0.24, 0.30), metallic=0.2, roughness=0.65)
pedestal = box(240, 180, 960, z0=50)
  | bevel(vertical, 20, segs=3)
  | mat("warm_sand", color=(0.86, 0.84, 0.78), metallic=0.1, roughness=0.55)
screen = box(400, 18, 520, at=(0, -82, 1185))
  | mat("display_glass", color=(0.08, 0.14, 0.22), metallic=0.15, roughness=0.12)
tray = box(360, 180, 26, at=(0, -140, 840))
  | bevel(vertical, 12, segs=2)
  | mat("brushed_alu", color=(0.74, 0.78, 0.82), metallic=0.85, roughness=0.28)
housing = box(460, 110, 620, at=(0, -30, 1180))
  | bevel(vertical, 18, segs=3)
  | mat("anodized_teal", color=(0.14, 0.48, 0.54), metallic=0.45, roughness=0.35)"#,
    },
    FormaTemplate {
        id: "ergonomic-desk-lamp",
        name: "人体工学护眼台灯",
        name_en: "Ergonomic Desk Lamp",
        category: "消费硬件",
        description: "桌面阅读与学习照明原型，包含配重底座、黄铜调光旋钮、弯折悬臂与柔光灯罩。",
        keywords: &["lamp", "light", "台灯", "灯", "照明", "阅读", "护眼"],
        script: r#"units("mm")
base = cyl(85, 22, segs=40, z0=0)
  | mat("matte_charcoal", color=(0.18, 0.20, 0.24), metallic=0.25, roughness=0.60)
dial = cyl(18, 10, segs=28, at=(0, -45, 25))
  | mat("warm_brass", color=(0.82, 0.66, 0.30), metallic=0.88, roughness=0.25)
stem = cyl(10, 320, segs=24, at=(0, 35, 175))
  | mat("brushed_alu", color=(0.76, 0.79, 0.83), metallic=0.85, roughness=0.28)
arm = tube([(0, 35, 325), (0, 20, 395), (0, -65, 425), (0, -135, 415)], r=9)
  | mat("brushed_alu", color=(0.76, 0.79, 0.83), metallic=0.85, roughness=0.28)
diffuser = cyl(56, 8, segs=36, at=(0, -145, 348))
  | mat("warm_led", color=(0.98, 0.92, 0.76), metallic=0.0, roughness=0.20)
shade = cone(28, 62, 72, segs=36, at=(0, -145, 382))
  | mat("sage_ceramic", color=(0.42, 0.56, 0.48), metallic=0.10, roughness=0.45)"#,
    },
    FormaTemplate {
        id: "modular-smart-speaker",
        name: "模块化智能音箱中枢",
        name_en: "Modular Smart Speaker Hub",
        category: "智能家居",
        description: "圆柱织物声学腔体搭配环形语音状态光圈与顶部物理静音键的家庭中枢设备。",
        keywords: &["speaker", "hub", "audio", "音箱", "语音", "助手", "中枢", "家居"],
        script: r#"units("mm")
foot = cyl(64, 14, segs=40, z0=0)
  | mat("silicone_dark", color=(0.14, 0.15, 0.18), metallic=0.0, roughness=0.85)
ring = torus(66, 6, segs=40)
  | move(0, 0, 177)
  | mat("led_cyan", color=(0.20, 0.78, 0.88), metallic=0.2, roughness=0.20)
top_cap = cyl(68, 12, segs=48, z0=172)
  | mat("matte_ivory", color=(0.90, 0.89, 0.85), metallic=0.1, roughness=0.45)
button = cyl(14, 5, segs=28, z0=183)
  | mat("brushed_brass", color=(0.82, 0.66, 0.30), metallic=0.85, roughness=0.25)
body = cyl(72, 165, segs=48, z0=12)
  | mat("woven_fabric", color=(0.30, 0.35, 0.42), metallic=0.05, roughness=0.82)"#,
    },
    FormaTemplate {
        id: "wearable-health-band",
        name: "可穿戴健康手环",
        name_en: "Wearable Health Band",
        category: "可穿戴设备",
        description: "轻量化运动与健康监测腕带，包含亲肤环形表带、倒角钛金属表壳、玻璃屏幕与侧边表冠。",
        keywords: &["watch", "band", "wearable", "wrist", "手环", "手表", "穿戴", "健康", "监测"],
        script: r#"units("mm")
strap = pipe(32, 27, 22, segs=48, axis=y, at=(0, 0, 32))
  | mat("sport_silicone", color=(0.16, 0.22, 0.28), metallic=0.0, roughness=0.78)
glass = box(28, 38, 3, at=(0, 0, 70))
  | bevel(vertical, 5, segs=2)
  | mat("oled_glass", color=(0.06, 0.10, 0.16), metallic=0.15, roughness=0.08)
crown = cyl(3.5, 5, segs=24, axis=x, at=(18, 4, 64))
  | mat("accent_coral", color=(0.88, 0.34, 0.26), metallic=0.5, roughness=0.30)
case_body = box(34, 44, 11, at=(0, 0, 64))
  | bevel(vertical, 7, segs=3)
  | mat("titanium_silver", color=(0.74, 0.77, 0.82), metallic=0.90, roughness=0.24)"#,
    },
    FormaTemplate {
        id: "smart-mug",
        name: "智能温控保温杯",
        name_en: "Smart Thermal Mug",
        category: "日用产品",
        description: "带人体工学弧形手柄、底部无线温控充电杯垫与前置温度指示灯的陶瓷感智能杯。",
        keywords: &["mug", "cup", "bottle", "杯", "水杯", "保温", "咖啡", "饮水"],
        script: r#"units("mm")
coaster = cyl(52, 10, segs=40, z0=-10)
  | mat("matte_slate", color=(0.20, 0.23, 0.27), metallic=0.35, roughness=0.50)
status_led = box(14, 4, 3, at=(0, -44, 18))
  | mat("warm_amber", color=(0.95, 0.62, 0.18), metallic=0.1, roughness=0.20)
_body = cyl(44, 108, segs=40, z0=0) | shell(6, open_top=true)
_handle = arc_tube(center=(42, 0, 56), rx=24, rz=28, start=-85, end=85, r=6)
mug = _body | add(_handle)
  | mat("terracotta_ceramic", color=(0.74, 0.38, 0.26), metallic=0.05, roughness=0.62)"#,
    },
    FormaTemplate {
        id: "campus-rest-bench",
        name: "校园模块化休憩座椅",
        name_en: "Campus Rest Bench Pod",
        category: "空间与公共设施",
        description: "结合混凝土基座、温润原木座面靠背与太阳能遮阳顶棚的户外公共休憩微空间。",
        keywords: &["bench", "chair", "seat", "pod", "椅", "凳", "休息", "休憩", "座椅", "亭"],
        script: r#"units("mm")
leg_l = box(90, 520, 420, at=(-660, 0, 210))
  | bevel(vertical, 16, segs=2)
  | mat("concrete_grey", color=(0.56, 0.58, 0.60), metallic=0.05, roughness=0.85)
leg_r = box(90, 520, 420, at=(660, 0, 210))
  | bevel(vertical, 16, segs=2)
  | mat("concrete_grey", color=(0.56, 0.58, 0.60), metallic=0.05, roughness=0.85)
backrest = box(1480, 46, 320, at=(0, 240, 690))
  | bevel(vertical, 16, segs=2)
  | mat("warm_oak", color=(0.68, 0.50, 0.32), metallic=0.0, roughness=0.68)
canopy = box(1640, 740, 36, at=(0, 120, 1180))
  | bevel(vertical, 24, segs=3)
  | mat("solar_teal", color=(0.16, 0.44, 0.52), metallic=0.40, roughness=0.35)
pillar_l = cyl(24, 760, segs=20, at=(-660, 220, 810))
  | mat("powder_steel", color=(0.24, 0.27, 0.32), metallic=0.75, roughness=0.35)
pillar_r = cyl(24, 760, segs=20, at=(660, 220, 810))
  | mat("powder_steel", color=(0.24, 0.27, 0.32), metallic=0.75, roughness=0.35)
seat = box(1560, 560, 56, at=(0, 0, 445))
  | bevel(vertical, 24, segs=3)
  | mat("warm_oak", color=(0.68, 0.50, 0.32), metallic=0.0, roughness=0.68)"#,
    },
    FormaTemplate {
        id: "portable-iot-sensor",
        name: "便携式环境传感盒",
        name_en: "Portable IoT Sensor Box",
        category: "物联网硬件",
        description: "含散热进气格栅、顶置 OLED 显示窗、球形环境光探头与通信天线的紧凑型传感终端。",
        keywords: &["sensor", "iot", "box", "enclosure", "传感", "监测", "盒", "外壳", "硬件", "设备"],
        script: r#"units("mm")
display = box(54, 34, 3, at=(-10, 0, 33))
  | bevel(vertical, 3, segs=2)
  | mat("oled_screen", color=(0.07, 0.12, 0.18), metallic=0.1, roughness=0.10)
sensor_dome = sphere(10, segs=24)
  | move(30, 0, 32)
  | mat("frosted_lens", color=(0.92, 0.94, 0.96), metallic=0.05, roughness=0.25)
antenna = cyl(3.5, 48, segs=18, at=(34, 22, 52))
  | mat("matte_black", color=(0.15, 0.16, 0.18), metallic=0.2, roughness=0.65)
_vent = box(4, 24, 16)
enclosure = box(96, 68, 32, z0=0)
  | bevel(vertical, 10, segs=3)
  | cut(_vent, at=[(-18, -34, 16), (-6, -34, 16), (6, -34, 16), (18, -34, 16)])
  | mat("anodized_teal", color=(0.16, 0.54, 0.58), metallic=0.60, roughness=0.34)"#,
    },
    FormaTemplate {
        id: "elderly-ai-companion",
        name: "适老一键呼叫 AI 陪伴终端",
        name_en: "Elderly One-Touch AI Companion",
        category: "适老与康养",
        description: "桌面式适老语音陪伴与一键呼救设备，含大尺寸红色物理呼救键、倾斜高对比大字屏、柔光呼吸灯环与前置声学扬声器。",
        keywords: &["elderly", "senior", "companion", "sos", "老人", "适老", "陪伴", "呼叫", "独居", "养老", "长辈"],
        script: r#"units("mm")
base = box(168, 128, 18, z0=0)
  | bevel(vertical, 16, segs=3)
  | mat("warm_oak", color=(0.70, 0.54, 0.36), metallic=0.05, roughness=0.58)
body = box(156, 98, 118, at=(0, 8, 72))
  | bevel(vertical, 20, segs=3)
  | mat("warm_ivory", color=(0.94, 0.91, 0.85), metallic=0.05, roughness=0.45)
screen = box(124, 10, 74, at=(0, -40, 86))
  | bevel(vertical, 6, segs=2)
  | rot(-12, 0, 0)
  | mat("high_contrast_oled", color=(0.08, 0.14, 0.22), metallic=0.12, roughness=0.12)
sos_ring = cyl(24, 6, segs=36, z0=130, at=(0, 6, 130))
  | mat("warm_amber_glow", color=(0.96, 0.72, 0.28), metallic=0.1, roughness=0.22)
sos_btn = cyl(19, 10, segs=36, z0=132, at=(0, 6, 132))
  | mat("tactile_crimson", color=(0.84, 0.20, 0.18), metallic=0.15, roughness=0.35)
speaker_bar = box(112, 8, 20, at=(0, -42, 34))
  | bevel(vertical, 4, segs=2)
  | mat("woven_linen", color=(0.64, 0.58, 0.50), metallic=0.0, roughness=0.85)"#,
    },
    FormaTemplate {
        id: "smart-pill-dispenser",
        name: "智能分格提醒药盒",
        name_en: "Smart Daily Pill Dispenser",
        category: "适老与康养",
        description: "七日分格与声光服药提醒盒，含圆润易开启握持槽、顶置状态灯条与大字显示屏。",
        keywords: &["pill", "medicine", "health", "药", "药盒", "服药", "医疗", "康复", "健康"],
        script: r#"units("mm")
tray = box(196, 92, 34, z0=0)
  | bevel(vertical, 14, segs=3)
  | mat("soft_mint", color=(0.74, 0.88, 0.82), metallic=0.05, roughness=0.42)
lid = box(188, 84, 10, z0=34)
  | bevel(vertical, 10, segs=2)
  | mat("frosted_white", color=(0.94, 0.96, 0.95), metallic=0.05, roughness=0.28)
led_bar = box(156, 6, 4, at=(0, -43, 28))
  | mat("amber_led", color=(0.98, 0.68, 0.22), metallic=0.1, roughness=0.18)
display = box(64, 34, 4, at=(-48, 0, 44))
  | bevel(vertical, 4, segs=2)
  | mat("display_dark", color=(0.08, 0.13, 0.20), metallic=0.1, roughness=0.10)
btn = cyl(14, 6, segs=28, at=(62, 0, 44))
  | mat("coral_accent", color=(0.88, 0.36, 0.28), metallic=0.1, roughness=0.35)"#,
    },
    FormaTemplate {
        id: "wearable-sos-pendant",
        name: "随身一键呼救挂坠",
        name_en: "Wearable SOS Pebble Pendant",
        category: "可穿戴设备",
        description: "鹅卵石轻量化随身呼救徽章，含防误触凹陷红色按键、顶部挂绳环与软胶防滑边缘。",
        keywords: &["pendant", "badge", "alarm", "挂坠", "胸牌", "呼救", "定位", "随身", "防走失"],
        script: r#"units("mm")
ring = torus(11, 2.8, segs=28)
  | rot(90, 0, 0)
  | move(0, 0, 62)
  | mat("brushed_silver", color=(0.80, 0.83, 0.87), metallic=0.88, roughness=0.22)
body = box(48, 16, 56, at=(0, 0, 28))
  | bevel(vertical, 14, segs=3)
  | mat("matte_ivory", color=(0.92, 0.90, 0.86), metallic=0.08, roughness=0.42)
sos_btn = cyl(13, 5, segs=32, axis=y, at=(0, -8, 28))
  | mat("sos_red", color=(0.86, 0.18, 0.16), metallic=0.12, roughness=0.32)
led = cyl(3, 3, segs=18, axis=y, at=(0, -8, 46))
  | mat("emerald_led", color=(0.18, 0.78, 0.54), metallic=0.1, roughness=0.18)"#,
    },
    FormaTemplate {
        id: "community-micro-library",
        name: "社区共享互助驿站柜",
        name_en: "Community Sharing Micro-Hub",
        category: "空间与公共设施",
        description: "社区邻里共享书籍与物品交换微驿站，含防雨坡顶、透明展示格口、双层木质储物柜与立柱底座。",
        keywords: &["community", "library", "cabinet", "shelf", "社区", "邻里", "互助", "共享", "书亭", "驿站", "储物"],
        script: r#"units("mm")
plinth = box(680, 420, 80, z0=0)
  | bevel(vertical, 16, segs=2)
  | mat("concrete_base", color=(0.48, 0.50, 0.52), metallic=0.05, roughness=0.85)
pillars_l = box(64, 64, 720, at=(-260, 0, 440))
  | mat("powder_steel", color=(0.22, 0.26, 0.30), metallic=0.72, roughness=0.38)
pillars_r = box(64, 64, 720, at=(260, 0, 440))
  | mat("powder_steel", color=(0.22, 0.26, 0.30), metallic=0.72, roughness=0.38)
cabinet = box(640, 360, 680, at=(0, 0, 1120))
  | bevel(vertical, 18, segs=3)
  | mat("warm_cedar", color=(0.68, 0.48, 0.30), metallic=0.0, roughness=0.65)
window = box(520, 14, 460, at=(0, -178, 1140))
  | mat("clear_glass", color=(0.76, 0.88, 0.94), metallic=0.1, roughness=0.08)
roof = box(760, 480, 48, at=(0, 0, 1480))
  | bevel(vertical, 18, segs=2)
  | mat("forest_teal", color=(0.14, 0.44, 0.42), metallic=0.35, roughness=0.40)"#,
    },
    FormaTemplate {
        id: "smart-study-timer",
        name: "专注番茄钟桌面伴侣",
        name_en: "Focus Study Timer Companion",
        category: "消费硬件",
        description: "面向学生与自习场景的桌面实体计时伴侣，含倾斜墨水屏、顶部旋转调时旋钮与暖光氛围底座。",
        keywords: &["timer", "study", "focus", "clock", "学习", "专注", "番茄钟", "学生", "桌面", "计时", "提醒"],
        script: r#"units("mm")
glow_base = cyl(54, 12, segs=40, z0=0)
  | mat("warm_glow", color=(0.98, 0.84, 0.56), metallic=0.05, roughness=0.25)
body = cyl(52, 86, segs=44, z0=10)
  | mat("matte_sage", color=(0.38, 0.52, 0.46), metallic=0.10, roughness=0.50)
dial = cyl(44, 16, segs=40, z0=94)
  | mat("warm_brass", color=(0.84, 0.68, 0.32), metallic=0.86, roughness=0.24)
face = box(62, 10, 46, at=(0, -48, 56))
  | bevel(vertical, 6, segs=2)
  | mat("eink_screen", color=(0.92, 0.93, 0.90), metallic=0.0, roughness=0.40)"#,
    },
    FormaTemplate {
        id: "eco-sorting-bin",
        name: "社区智能分类回收站",
        name_en: "Smart Eco Sorting Station",
        category: "空间与公共设施",
        description: "双仓分类环保回收终端，含倾斜投口顶盖、交互识别屏与底部防滑底座。",
        keywords: &["recycle", "eco", "trash", "bin", "环保", "垃圾", "分类", "回收", "低碳", "绿色"],
        script: r#"units("mm")
base = box(720, 420, 48, z0=0)
  | bevel(vertical, 16, segs=2)
  | mat("dark_steel", color=(0.18, 0.20, 0.24), metallic=0.65, roughness=0.40)
bin_l = box(330, 360, 760, at=(-175, 0, 425))
  | bevel(vertical, 18, segs=3)
  | mat("eco_green", color=(0.20, 0.58, 0.40), metallic=0.15, roughness=0.45)
bin_r = box(330, 360, 760, at=(175, 0, 425))
  | bevel(vertical, 18, segs=3)
  | mat("recycle_blue", color=(0.20, 0.46, 0.72), metallic=0.15, roughness=0.45)
hood = box(710, 390, 140, at=(0, 0, 865))
  | bevel(vertical, 20, segs=3)
  | mat("matte_ivory", color=(0.92, 0.92, 0.89), metallic=0.10, roughness=0.42)
screen = box(180, 14, 100, at=(0, -196, 865))
  | bevel(vertical, 6, segs=2)
  | mat("oled_dark", color=(0.08, 0.14, 0.22), metallic=0.12, roughness=0.10)"#,
    },
    FormaTemplate {
        id: "minimalist-device-dock",
        name: "极简手机平板支架",
        name_en: "Minimalist Phone & Tablet Dock",
        category: "桌面配件",
        description: "胡桃木理线底座搭配倾斜阳极氧化铝背板与防滑毛毡贴片的桌面设备支架。",
        keywords: &["dock", "stand", "phone", "tablet", "支架", "底座", "手机", "平板", "桌面"],
        script: r#"units("mm")
backplate = box(128, 12, 118, at=(0, 14, 78))
  | bevel(vertical, 8, segs=2)
  | rot(-16, 0, 0)
  | mat("brushed_alu", color=(0.78, 0.81, 0.85), metallic=0.88, roughness=0.26)
pad = box(116, 4, 96, at=(0, 7, 76))
  | rot(-16, 0, 0)
  | mat("soft_felt", color=(0.28, 0.30, 0.34), metallic=0.0, roughness=0.90)
_slot = box(140, 16, 20, at=(0, -14, 24))
_cable = cyl(7, 40, segs=20, axis=y, at=(0, 26, 12))
dock = box(160, 96, 28, z0=0)
  | bevel(vertical, 14, segs=3)
  | cut(_slot)
  | cut(_cable)
  | mat("warm_walnut", color=(0.48, 0.34, 0.22), metallic=0.05, roughness=0.60)"#,
    },
];

const FORMA_DSL_CHEAT_SHEET: &str = r#"You are a parametric 3D CAD engineer writing Forma-Pipe (Forma v0.4.4) DSL.
Output ONLY raw valid Forma-Pipe code — NO markdown fences, NO explanations, NO comments.

Forma-Pipe v0.4.4 Rules (Z-up, watertight solids):
- Start with: units("mm")
- Assignment: part_name = primitive | op | op (multi-line `|` supported). Prefix temporary cutters/helpers with `_` (e.g. `_hole = cyl(...)`) so they stay hidden. Put the primary hero part LAST.
- Common kwargs on primitives: at=(x,y,z), z0=Z (rests bottom at Z), rot=(rx,ry,rz).
- Primitives:
  - box(sx, sy, sz, at=, z0=)
  - cyl(r, h, segs=32, axis=x|y|z, at=, z0=)  (axis is unquoted: axis=x, axis=y, axis=z)
  - cone(r0, r1, h, segs=32, at=, z0=)
  - pipe(r_out, r_in, h, segs=32, axis=x|y|z, at=, z0=)
  - sphere(r, segs=24)
  - torus(R, r, segs=32)
  - arc_tube(center=(x,y,z), rx=, rz=, start=-85, end=85, r=6)
  - tube([(x,y,z), ...], r=8)
  - gear(teeth, module=2.0, h=8.0, bore=4)
  - revolve([(r,z), ...], segs=32)
  - extrude2d([(x,y), ...], z0=0, z1=10)
- Operations:
  - add(b, at=) | cut(b, at=) | intersect(b)  (make cutting shapes taller than target to avoid coplanar errors; overlap add() parts by 1-2mm)
  - bevel(vertical, w, segs=3)  (valid edge selectors: vertical, top_rim, bottom_rim, outer_rim, sharp, all; apply bevel BEFORE shell)
  - shell(t, open_top=true)
  - move(x, y, z) | rot(rx, ry, rz) | scale(sx, sy, sz) | align_z0(z)
  - mat("name", color=(r,g,b), metallic=0.2, roughness=0.5)  (r,g,b in 0.0..1.0)
- Keep models clean: 3 to 7 well-proportioned named parts with distinct PBR materials."#;

pub fn sand3d_prototype_templates() -> Value {
    let items: Vec<Value> = SAND3D_TEMPLATES
        .iter()
        .map(|t| {
            json!({
                "id": t.id,
                "name": t.name,
                "nameEn": t.name_en,
                "category": t.category,
                "description": t.description,
                "keywords": t.keywords,
                "script": t.script,
            })
        })
        .collect();
    Value::Array(items)
}

fn find_template(id: &str) -> Option<&'static FormaTemplate> {
    let needle = id.trim();
    if needle.is_empty() {
        return None;
    }
    SAND3D_TEMPLATES.iter().find(|t| t.id == needle)
}

fn pick_fallback_template(idea: &str, description: &str) -> &'static FormaTemplate {
    let haystack = format!("{} {}", idea, description).to_lowercase();
    let mut best: Option<(&'static FormaTemplate, usize)> = None;
    for tpl in SAND3D_TEMPLATES {
        let score = tpl.keywords.iter().filter(|kw| haystack.contains(**kw)).count();
        if score > 0 && best.map(|(_, s)| score > s).unwrap_or(true) {
            best = Some((tpl, score));
        }
    }
    best.map(|(t, _)| t).unwrap_or(&SAND3D_TEMPLATES[0])
}

fn forma_bin_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "forma.exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        "forma"
    }
}

pub fn find_forma_binary(root_dir: &Path) -> Option<PathBuf> {
    let bin_name = forma_bin_name();

    if let Ok(env_bin) = std::env::var("AIDT_FORMA_BIN") {
        let p = PathBuf::from(env_bin.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    let direct_runtime = root_dir.join("runtime").join(bin_name);
    if direct_runtime.is_file() {
        return Some(direct_runtime);
    }

    if let Some(parent) = root_dir.parent() {
        let parent_runtime = parent.join("runtime").join(bin_name);
        if parent_runtime.is_file() {
            return Some(parent_runtime);
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            let exe_runtime = exe_dir.join("runtime").join(bin_name);
            if exe_runtime.is_file() {
                return Some(exe_runtime);
            }
            if let Some(app_dir) = exe_dir.parent() {
                let app_runtime = app_dir.join("runtime").join(bin_name);
                if app_runtime.is_file() {
                    return Some(app_runtime);
                }
            }
        }
    }

    let dev_macos = root_dir.join("third_party").join("forma-macos").join("forma");
    if dev_macos.is_file() {
        return Some(dev_macos);
    }
    if let Some(parent) = root_dir.parent() {
        let parent_dev_macos = parent.join("third_party").join("forma-macos").join("forma");
        if parent_dev_macos.is_file() {
            return Some(parent_dev_macos);
        }
    }

    if let Some(path_os) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_os) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

fn build_forma_command(bin: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(bin);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn check_forma_engine(root_dir: &Path) -> Value {
    static FORMA_CACHE: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    FORMA_CACHE
        .get_or_init(|| check_forma_engine_uncached(root_dir))
        .clone()
}

fn check_forma_engine_uncached(root_dir: &Path) -> Value {
    match find_forma_binary(root_dir) {
        Some(bin) => {
            let out = build_forma_command(&bin).arg("--version").output();
            match out {
                Ok(output) if output.status.success() => {
                    let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    json!({
                        "ok": true,
                        "binary": bin.to_string_lossy(),
                        "version": version,
                        "message": format!("Forma 3D 引擎就绪（{version} · 零 GPU 纯 Rust 本地渲染）"),
                    })
                }
                Ok(output) => {
                    let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
                    json!({
                        "ok": false,
                        "binary": bin.to_string_lossy(),
                        "version": "",
                        "message": format!("Forma 3D 引擎检测失败：{err}"),
                    })
                }
                Err(e) => json!({
                    "ok": false,
                    "binary": bin.to_string_lossy(),
                    "version": "",
                    "message": format!("无法启动 Forma 3D 引擎：{e}"),
                }),
            }
        }
        None => json!({
            "ok": false,
            "binary": "",
            "version": "",
            "message": "未检测到本地 Forma 3D 引擎（runtime/forma 或 third_party/forma-macos/forma）",
        }),
    }
}

fn clean_dsl_output(raw: &str) -> String {
    let trimmed = raw.trim();
    // Strip markdown code fences if the model wrapped the script
    if let Some(start) = trimmed.find("```") {
        let after_open = &trimmed[start + 3..];
        let body_start = after_open.find('\n').map(|i| i + 1).unwrap_or(0);
        let body = &after_open[body_start..];
        if let Some(end) = body.find("```") {
            return body[..end].trim().to_string();
        }
        return body.trim().to_string();
    }
    trimmed.to_string()
}

fn execute_forma_sync(
    bin: &Path,
    script: &str,
    glb_path: &Path,
    stl_path: &Path,
    png_path: &Path,
    svg_path: &Path,
) -> Result<(), String> {
    let tmp_script = std::env::temp_dir().join(format!("aidt_forma_{}.forma", uuid::Uuid::new_v4().simple()));
    std::fs::write(&tmp_script, script).map_err(|e| format!("写入临时 Forma 脚本失败：{e}"))?;

    // Run multi-part GLB + 4-view PNG + vector SVG blueprint AND primary-solid STL in parallel!
    let (glb_res, stl_res) = std::thread::scope(|s| {
        let h_glb = s.spawn(|| {
            let out_glb = build_forma_command(bin)
                .args(["eval", "--no-strict", "--scene", "--out"])
                .arg(glb_path)
                .arg("--render")
                .arg(png_path)
                .args(["--size", "640", "--view", "quad"])
                .arg("--draw")
                .arg(svg_path)
                .arg(&tmp_script)
                .output();
            match out_glb {
                Ok(o) if o.status.success() => Ok(()),
                Ok(o) => {
                    let stderr = String::from_utf8_lossy(&o.stderr).trim().to_string();
                    let stdout = String::from_utf8_lossy(&o.stdout).trim().to_string();
                    let detail = if !stderr.is_empty() { stderr } else { stdout };
                    Err(format!("Forma 脚本语法错误（exit {:?}）：{detail}", o.status.code()))
                }
                Err(e) => Err(format!("执行 Forma CLI 失败：{e}")),
            }
        });
        let h_stl = s.spawn(|| {
            let out_stl = build_forma_command(bin)
                .args(["eval", "--no-strict", "--out"])
                .arg(stl_path)
                .arg(&tmp_script)
                .output();
            match out_stl {
                Ok(o) if o.status.success() => Ok(()),
                Ok(o) => {
                    let stderr = String::from_utf8_lossy(&o.stderr).trim().to_string();
                    Err(format!("Forma STL 导出失败（exit {:?}）：{stderr}", o.status.code()))
                }
                Err(e) => Err(format!("执行 Forma STL 导出失败：{e}")),
            }
        });
        (
            h_glb.join().unwrap_or_else(|_| Err("Forma GLB 线程异常".to_string())),
            h_stl.join().unwrap_or_else(|_| Err("Forma STL 线程异常".to_string())),
        )
    });

    let _ = std::fs::remove_file(&tmp_script);
    glb_res?;
    stl_res?;

    if !glb_path.is_file() || !png_path.is_file() || !stl_path.is_file() {
        return Err("Forma 执行成功但未生成完整的 GLB/STL/PNG 输出文件".to_string());
    }

    Ok(())
}

async fn run_forma(
    bin: PathBuf,
    script: String,
    glb_path: PathBuf,
    stl_path: PathBuf,
    png_path: PathBuf,
    svg_path: PathBuf,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        execute_forma_sync(&bin, &script, &glb_path, &stl_path, &png_path, &svg_path)
    })
    .await
    .map_err(|e| format!("Forma 后台线程异常：{e}"))?
}

fn summarize_sand3d_program(obj: &Value) -> String {
    let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("3D Object");
    let family = obj.get("family").and_then(|v| v.as_str()).unwrap_or("");
    let parts_cnt = obj.get("parts").and_then(|v| v.as_u64()).unwrap_or(0);
    let program = obj.get("program").and_then(|v| v.as_str()).unwrap_or("");
    let mut part_names: Vec<String> = Vec::new();
    for line in program.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("def ") {
            if let Some(fn_sig) = rest.split(':').next() {
                let clean = fn_sig.trim();
                if !clean.is_empty() && part_names.len() < 18 {
                    part_names.push(clean.to_string());
                }
            }
        }
    }
    if part_names.is_empty() {
        format!("Base model: {name} (category: {family}, total sub-parts: {parts_cnt})")
    } else {
        format!(
            "Base model: {name} (category: {family}, total sub-parts: {parts_cnt}). Recognizable structural components: {}",
            part_names.join("; ")
        )
    }
}

fn sanitize_ident(raw: &str, idx: usize) -> String {
    let mut s: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
        .collect();
    while s.contains("__") {
        s = s.replace("__", "_");
    }
    let s = s.trim_matches('_').to_string();
    let reserved = ["box", "cyl", "sphere", "cone", "torus", "pipe", "mat", "move", "add", "cut", "bevel", "shell", "units"];
    if s.is_empty()
        || !s.chars().next().map(|c| c.is_ascii_alphabetic()).unwrap_or(false)
        || reserved.contains(&s.as_str())
    {
        format!("part_{idx}")
    } else {
        format!("{s}_{idx}")
    }
}

fn compile_parts_json_to_forma(parts: &[Value]) -> String {
    let mut lines: Vec<String> = vec!["units(\"mm\")".to_string()];
    let mut count = 0usize;
    for (idx, p) in parts.iter().take(24).enumerate() {
        let shape = p
            .get("shape")
            .and_then(|v| v.as_str())
            .unwrap_or("box")
            .trim()
            .to_lowercase();
        let raw_name = p.get("name").and_then(|v| v.as_str()).unwrap_or("part");
        let var_name = sanitize_ident(raw_name, idx + 1);
        let x = p.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0).clamp(-1500.0, 1500.0);
        let y = p.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0).clamp(-1500.0, 1500.0);
        let z = p.get("z").and_then(|v| v.as_f64()).unwrap_or(20.0).clamp(-500.0, 2000.0);
        let w = p.get("w").and_then(|v| v.as_f64()).unwrap_or(80.0).clamp(4.0, 1200.0);
        let d = p.get("d").and_then(|v| v.as_f64()).unwrap_or((w * 0.75).max(10.0)).clamp(4.0, 1200.0);
        let h = p.get("h").and_then(|v| v.as_f64()).unwrap_or(60.0).clamp(3.0, 1200.0);
        let r = p.get("r").and_then(|v| v.as_f64()).unwrap_or((w.min(d) * 0.5).max(6.0)).clamp(3.0, 1200.0);
        let r_top = p.get("rTop").and_then(|v| v.as_f64()).unwrap_or((r * 0.65).max(2.0)).clamp(1.5, 1200.0);
        let tube_r = p.get("tubeR").and_then(|v| v.as_f64()).unwrap_or((r * 0.16).max(2.5)).clamp(2.0, (r * 0.45).max(2.5));
        let axis = p.get("axis").and_then(|v| v.as_str()).unwrap_or("z").trim().to_lowercase();

        let color_arr = p.get("color").and_then(|v| v.as_array());
        let cr = color_arr.and_then(|a| a.first()).and_then(|v| v.as_f64()).unwrap_or(0.72).clamp(0.02, 0.98);
        let cg = color_arr.and_then(|a| a.get(1)).and_then(|v| v.as_f64()).unwrap_or(0.75).clamp(0.02, 0.98);
        let cb = color_arr.and_then(|a| a.get(2)).and_then(|v| v.as_f64()).unwrap_or(0.78).clamp(0.02, 0.98);
        let metallic = p.get("metallic").and_then(|v| v.as_f64()).unwrap_or(0.2).clamp(0.0, 1.0);
        let roughness = p.get("roughness").and_then(|v| v.as_f64()).unwrap_or(0.48).clamp(0.08, 0.95);
        let mat_name = format!("m_{var_name}");

        let geom = match shape.as_str() {
            "cyl" | "cylinder" => {
                let axis_arg = match axis.as_str() {
                    "x" => ", axis=x",
                    "y" => ", axis=y",
                    _ => "",
                };
                format!("cyl({r:.1}, {h:.1}, segs=36{axis_arg}, at=({x:.1}, {y:.1}, {z:.1}))")
            }
            "sphere" => format!("sphere({r:.1}, segs=28) | move({x:.1}, {y:.1}, {z:.1})"),
            "cone" => format!("cone({r_top:.1}, {r:.1}, {h:.1}, segs=32, at=({x:.1}, {y:.1}, {z:.1}))"),
            "torus" | "ring" => format!("torus({r:.1}, {tube_r:.1}, segs=32) | move({x:.1}, {y:.1}, {z:.1})"),
            _ => {
                let bev = p.get("bevel").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let max_bev = (w.min(d) * 0.28).min(24.0);
                if bev >= 2.0 && max_bev >= 2.0 {
                    let b = bev.min(max_bev);
                    format!("box({w:.1}, {d:.1}, {h:.1}, at=({x:.1}, {y:.1}, {z:.1})) | bevel(vertical, {b:.1}, segs=2)")
                } else {
                    format!("box({w:.1}, {d:.1}, {h:.1}, at=({x:.1}, {y:.1}, {z:.1}))")
                }
            }
        };
        lines.push(format!(
            "{var_name} = {geom}\n  | mat(\"{mat_name}\", color=({cr:.2}, {cg:.2}, {cb:.2}), metallic={metallic:.2}, roughness={roughness:.2})"
        ));
        count += 1;
    }
    if count == 0 {
        return String::new();
    }
    lines.join("\n")
}

async fn generate_3d_parts_json_llm(
    sand3d_summary: &str,
    prev_parts: Option<&Value>,
    idea: &str,
    purpose: &str,
    description: &str,
    iteration_note: &str,
    ollama_model: &str,
    ollama_port: u16,
) -> Option<Vec<Value>> {
    if ollama_model.trim().is_empty() {
        return None;
    }
    let schema = json!({
        "type": "object",
        "required": ["parts"],
        "additionalProperties": false,
        "properties": {
            "parts": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["name", "shape", "x", "y", "z", "color"],
                    "additionalProperties": false,
                    "properties": {
                        "name": { "type": "string" },
                        "shape": { "type": "string", "enum": ["box", "cyl", "sphere", "cone", "torus"] },
                        "w": { "type": "number" },
                        "d": { "type": "number" },
                        "h": { "type": "number" },
                        "r": { "type": "number" },
                        "rTop": { "type": "number" },
                        "tubeR": { "type": "number" },
                        "bevel": { "type": "number" },
                        "axis": { "type": "string", "enum": ["x", "y", "z"] },
                        "x": { "type": "number" },
                        "y": { "type": "number" },
                        "z": { "type": "number" },
                        "color": { "type": "array", "items": { "type": "number" } },
                        "metallic": { "type": "number" },
                        "roughness": { "type": "number" }
                    }
                }
            }
        }
    });

    let sys = "You are a senior 3D CAD industrial designer. Output ONLY strict JSON with a 'parts' array of 8 to 14 solid 3D geometric primitives (in millimeters, typical tabletop size 80-320mm, Z-up, ground at z=0, centered around x=0, y=0) that form a true 3D, well-proportioned, recognizable product assembly.\n\
    CRITICAL 3D PROPORTION RULES:\n\
    - Z is UP! Bottom base sits at z = h/2. Every upper part MUST touch or slightly overlap the part below it (NO floating gaps!).\n\
    - ALWAYS provide realistic 3D depth 'd' (comparable to 'w', NEVER flat paper-thin slabs!) and mix 'cyl', 'sphere', 'cone', 'box', 'torus' naturally to match the real object silhouette!\n\
    - Example of a well-proportioned 3D Robot on a tabletop scale (all parts touching cleanly):\n\
      [{\"name\":\"base\",\"shape\":\"cyl\",\"r\":85,\"h\":16,\"x\":0,\"y\":0,\"z\":8,\"color\":[0.2,0.22,0.26]},\
      {\"name\":\"leg_l\",\"shape\":\"cyl\",\"r\":12,\"h\":50,\"x\":-24,\"y\":0,\"z\":41,\"color\":[0.72,0.75,0.8]},\
      {\"name\":\"leg_r\",\"shape\":\"cyl\",\"r\":12,\"h\":50,\"x\":24,\"y\":0,\"z\":41,\"color\":[0.72,0.75,0.8]},\
      {\"name\":\"torso\",\"shape\":\"box\",\"w\":76,\"d\":56,\"h\":82,\"bevel\":10,\"x\":0,\"y\":0,\"z\":105,\"color\":[0.92,0.93,0.95]},\
      {\"name\":\"chest_btn\",\"shape\":\"cyl\",\"r\":12,\"h\":8,\"axis\":\"y\",\"x\":0,\"y\":-30,\"z\":110,\"color\":[0.86,0.15,0.15]},\
      {\"name\":\"arm_l\",\"shape\":\"cyl\",\"r\":10,\"h\":60,\"x\":-48,\"y\":0,\"z\":105,\"color\":[0.72,0.75,0.8]},\
      {\"name\":\"arm_r\",\"shape\":\"cyl\",\"r\":10,\"h\":60,\"x\":48,\"y\":0,\"z\":105,\"color\":[0.72,0.75,0.8]},\
      {\"name\":\"head\",\"shape\":\"sphere\",\"r\":34,\"x\":0,\"y\":0,\"z\":174,\"color\":[0.92,0.93,0.95]},\
      {\"name\":\"visor\",\"shape\":\"box\",\"w\":46,\"d\":14,\"h\":18,\"bevel\":4,\"x\":0,\"y\":-28,\"z\":176,\"color\":[0.1,0.15,0.22]}]\n\
    - RGB colors (0.0-1.0): Red/红色=[0.86,0.15,0.15], White/白色=[0.95,0.95,0.96], Yellow/黄色=[0.96,0.80,0.12], Blue/蓝色=[0.16,0.45,0.85], Green/绿色=[0.18,0.65,0.36], Black/黑色=[0.14,0.16,0.19], Silver/银色=[0.78,0.80,0.84], Grey/灰色=[0.48,0.52,0.56], Orange/橙色=[0.94,0.48,0.14], Wood/木色=[0.68,0.48,0.30].\n\
    - STRICTLY obey EVERY user color, size, scale, and part modification request! Only change the specific parts the user asked to change (e.g., if user asks for red base, make ONLY the base red, keep body/head natural colors).";

    let prompt = if let Some(prev) = prev_parts {
        let prev_str = serde_json::to_string(prev).unwrap_or_default();
        format!(
            "CURRENT 3D MODEL PARTS (JSON):\n{prev_str}\n\n\
            USER MODIFICATION REQUEST (MUST APPLY EXACTLY!):\n{iteration_note}\n\n\
            Context: {idea} {purpose}\n\
            Modify the current parts JSON to strictly apply the user's exact request (e.g., if user asks to enlarge the base 3x and make it red, multiply the base's w/d/r by 3 and set its color to [0.86,0.15,0.15]; if user asks to make buttons yellow and housing white, change those exact RGB colors!). Keep all unmodified parts intact and properly stacked with no floating gaps."
        )
    } else if !sand3d_summary.is_empty() {
        format!(
            "SELECTED SAND3D BASE MODEL (MUST PRESERVE ITS RECOGNIZABLE FORM & PARTS!):\n{sand3d_summary}\n\n\
            USER'S TARGET MODIFICATION / DESIGN PROMPT (MUST STRICTLY OBEY!):\n{}\n\n\
            Workshop context:\n- Idea: {idea}\n- Purpose: {purpose}\n- Description: {description}\n\n\
            Build a recognizable 9-16 part 3D assembly faithful to the selected Sand3D base model (e.g., if it is a Robot, build its base, legs, torso, arms, head, visor/eyes, antenna; if it is a Lamp, build base, arm, shade, bulb; if it is a Fidget Cube / Controller / Speaker, build its exact iconic silhouette and buttons!), AND strictly apply EVERY color, size, scale, and structural modification requested by the user!",
            if iteration_note.trim().is_empty() {
                "保持该 Sand3D 基底模型的经典造型结构，结合本工作坊场景优化比例与交互部件"
            } else {
                iteration_note.trim()
            }
        )
    } else {
        format!(
            "Design a recognizable 8-14 part 3D physical prototype assembly for:\n\
            - Core Idea: {idea}\n\
            - Purpose: {purpose}\n\
            - Description: {description}\n\
            - User's Specific Requirements (MUST STRICTLY OBEY!): {iteration_note}\n\n\
            Ensure all parts touch cleanly on Z-up coordinates (ground at z=0) with realistic proportions and exact requested colors."
        )
    };

    let res = crate::ollama::generate_json(
        ollama_model,
        ollama_port,
        sys,
        &prompt,
        schema,
        0.25,
        1800,
    )
    .await
    .ok()?;

    let arr = res.get("parts")?.as_array()?;
    if arr.len() >= 2 {
        Some(arr.clone())
    } else {
        None
    }
}

/// Deterministically enforce explicit user scale/dimension requests (e.g. "高一倍", "2x taller", "加宽")
/// so small local LLMs never ignore clear geometric modification instructions.
fn apply_explicit_scale_tweaks(parts: &mut [Value], note: &str) {
    let n = note.trim().to_lowercase();
    if n.is_empty() {
        return;
    }
    let mut sx = 1.0_f64;
    let mut sy = 1.0_f64;
    let mut sz = 1.0_f64;

    if n.contains("高一倍") || n.contains("两倍高") || n.contains("2倍高") || n.contains("2x tall") || n.contains("double height") || n.contains("twice as tall") {
        sz = 2.0;
    } else if n.contains("加高") || n.contains("更高") || n.contains("拉高") || n.contains("taller") {
        sz = 1.5;
    } else if n.contains("矮一半") || n.contains("半高") || n.contains("half height") || n.contains("shorter") {
        sz = 0.55;
    }

    if n.contains("宽一倍") || n.contains("两倍宽") || n.contains("2x wide") || n.contains("double width") {
        sx = 1.8;
        sy = 1.5;
    } else if n.contains("加宽") || n.contains("更宽") || n.contains("wider") {
        sx = 1.4;
        sy = 1.25;
    }

    if n.contains("放大一倍") || n.contains("大一倍") || n.contains("2x bigger") || n.contains("double size") {
        sx *= 1.6;
        sy *= 1.6;
        sz *= 1.6;
    } else if n.contains("缩小一半") || n.contains("小一半") || n.contains("half size") || n.contains("smaller") {
        sx *= 0.6;
        sy *= 0.6;
        sz *= 0.6;
    }

    if (sx - 1.0).abs() < 0.01 && (sy - 1.0).abs() < 0.01 && (sz - 1.0).abs() < 0.01 {
        return;
    }
    for p in parts.iter_mut() {
        if let Some(size) = p.get_mut("size").and_then(|v| v.as_array_mut()) {
            if size.len() >= 3 {
                if let Some(x) = size[0].as_f64() { size[0] = json!((x * sx * 10.0).round() / 10.0); }
                if let Some(y) = size[1].as_f64() { size[1] = json!((y * sy * 10.0).round() / 10.0); }
                if let Some(z) = size[2].as_f64() { size[2] = json!((z * sz * 10.0).round() / 10.0); }
            }
        }
        if let Some(pos) = p.get_mut("pos").and_then(|v| v.as_array_mut()) {
            if pos.len() >= 3 {
                if let Some(x) = pos[0].as_f64() { pos[0] = json!((x * sx * 10.0).round() / 10.0); }
                if let Some(y) = pos[1].as_f64() { pos[1] = json!((y * sy * 10.0).round() / 10.0); }
                if let Some(z) = pos[2].as_f64() { pos[2] = json!((z * sz * 10.0).round() / 10.0); }
            }
        }
    }
}

pub async fn generate_3d_prototype(
    root_dir: &Path,
    out_dir: &Path,
    idea: &str,
    purpose: &str,
    description: &str,
    iteration_note: &str,
    custom_script: Option<&str>,
    template_id: Option<&str>,
    sand3d_ref_id: Option<&str>,
    prev_parts: Option<&Value>,
    ollama_model: &str,
    ollama_port: u16,
) -> Result<Value, String> {
    let started = Instant::now();
    let forma_bin = find_forma_binary(root_dir)
        .ok_or_else(|| "未检测到本地 Forma 3D 引擎二进制，请确认已打包 runtime/forma".to_string())?;

    std::fs::create_dir_all(out_dir).map_err(|e| format!("创建 3D 输出目录失败：{e}"))?;

    let matched_template = template_id.and_then(find_template);
    let fallback_template = matched_template.unwrap_or_else(|| pick_fallback_template(idea, description));

    let mut used_ollama = false;
    let mut repaired = false;
    let mut used_fallback = false;
    let mut dsl = String::new();
    let mut generated_parts: Option<Vec<Value>> = None;
    let mut sand3d_source_meta: Option<Value> = None;

    // 1. Custom hand-edited Forma script takes highest priority
    if let Some(custom) = custom_script.map(str::trim).filter(|s| !s.is_empty()) {
        dsl = clean_dsl_output(custom);
    } else if let Some(ref_id) = sand3d_ref_id.map(str::trim).filter(|s| !s.is_empty()) {
        // 2. Live Sand3D HuggingFace base model adaptation via syntax-safe JSON-to-Forma compiler!
        let mut summary = format!("Base model ID: {ref_id}");
        if let Ok(obj) = fetch_sand3d_object(ref_id).await {
            let ref_name = obj.get("name").and_then(|v| v.as_str()).unwrap_or(ref_id).to_string();
            let ref_family = obj.get("family").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let ref_dataset = obj.get("dataset").and_then(|v| v.as_str()).unwrap_or("sand3d").to_string();
            let ref_dataset_url = obj
                .get("dataset_url")
                .and_then(|v| v.as_str())
                .unwrap_or("https://huggingface.co/collections/Sandflow/sand3d")
                .to_string();
            summary = summarize_sand3d_program(&obj);
            sand3d_source_meta = Some(json!({
                "id": ref_id,
                "name": ref_name,
                "family": ref_family,
                "dataset": ref_dataset,
                "datasetUrl": ref_dataset_url,
            }));
        }
        if let Some(mut parts) = generate_3d_parts_json_llm(
            &summary,
            None,
            idea,
            purpose,
            description,
            iteration_note,
            ollama_model,
            ollama_port,
        )
        .await
        {
            apply_explicit_scale_tweaks(&mut parts, iteration_note);
            let compiled = compile_parts_json_to_forma(&parts);
            if !compiled.is_empty() {
                dsl = compiled;
                generated_parts = Some(parts);
                used_ollama = true;
            }
        }
    } else if prev_parts.is_some() && !iteration_note.trim().is_empty() && matched_template.is_none() {
        // 3. Direct iterative modification of the currently selected 3D model's parts JSON!
        if let Some(mut parts) = generate_3d_parts_json_llm(
            "",
            prev_parts,
            idea,
            purpose,
            description,
            iteration_note,
            ollama_model,
            ollama_port,
        )
        .await
        {
            apply_explicit_scale_tweaks(&mut parts, iteration_note);
            let compiled = compile_parts_json_to_forma(&parts);
            if !compiled.is_empty() {
                dsl = compiled;
                generated_parts = Some(parts);
                used_ollama = true;
            }
        }
    } else if let Some(tpl) = matched_template {
        if iteration_note.trim().is_empty() {
            dsl = tpl.script.to_string();
        } else if let Some(parts) = generate_3d_parts_json_llm(
            &format!("Base template: {} ({})", tpl.name, tpl.description),
            None,
            idea,
            purpose,
            description,
            iteration_note,
            ollama_model,
            ollama_port,
        )
        .await
        {
            let compiled = compile_parts_json_to_forma(&parts);
            if !compiled.is_empty() {
                dsl = compiled;
                generated_parts = Some(parts);
                used_ollama = true;
            }
        }
    } else if !ollama_model.trim().is_empty() {
        // 4. Fresh AI custom 3D prototype via syntax-safe JSON-to-Forma compiler!
        if let Some(parts) = generate_3d_parts_json_llm(
            "",
            None,
            idea,
            purpose,
            description,
            iteration_note,
            ollama_model,
            ollama_port,
        )
        .await
        {
            let compiled = compile_parts_json_to_forma(&parts);
            if !compiled.is_empty() {
                dsl = compiled;
                generated_parts = Some(parts);
                used_ollama = true;
            }
        }
    }

    if dsl.is_empty() {
        dsl = fallback_template.script.to_string();
        used_fallback = true;
    }

    let id_suffix = uuid::Uuid::new_v4().simple().to_string();
    let short_id = &id_suffix[..12];
    let glb_filename = format!("proto_{short_id}.glb");
    let stl_filename = format!("proto_{short_id}.stl");
    let png_filename = format!("proto_{short_id}.png");
    let svg_filename = format!("proto_{short_id}.svg");
    let glb_path = out_dir.join(&glb_filename);
    let stl_path = out_dir.join(&stl_filename);
    let png_path = out_dir.join(&png_filename);
    let svg_path = out_dir.join(&svg_filename);

    let first_run = run_forma(
        forma_bin.clone(),
        dsl.clone(),
        glb_path.clone(),
        stl_path.clone(),
        png_path.clone(),
        svg_path.clone(),
    )
    .await;

    if let Err(first_err) = first_run {
        if !used_ollama {
            // User explicitly provided a custom script that failed to evaluate
            return Err(first_err);
        }

        // 1 automatic self-repair retry passing exact Forma stderr back to Ollama
        let repair_prompt = format!(
            "The following Forma-Pipe v0.4.4 script failed with an error.\n\nBroken script:\n{dsl}\n\nExact Forma error:\n{first_err}\n\nFix the script so it evaluates cleanly in Forma v0.4.4. Output ONLY the corrected raw Forma-Pipe code."
        );
        let repaired_candidate = crate::ollama::generate_text(
            ollama_model,
            ollama_port,
            FORMA_DSL_CHEAT_SHEET,
            &repair_prompt,
            None,
            0.15,
            900,
        )
        .await
        .ok()
        .map(|s| clean_dsl_output(&s))
        .filter(|s| !s.is_empty());

        let mut retry_ok = false;
        if let Some(fixed) = repaired_candidate {
            if run_forma(
                forma_bin.clone(),
                fixed.clone(),
                glb_path.clone(),
                stl_path.clone(),
                png_path.clone(),
                svg_path.clone(),
            )
            .await
            .is_ok()
            {
                dsl = fixed;
                repaired = true;
                retry_ok = true;
            }
        }

        if !retry_ok {
            // Guaranteed-valid Sand3D parametric fallback so the user always gets a working 3D model
            dsl = fallback_template.script.to_string();
            repaired = true;
            used_fallback = true;
            run_forma(
                forma_bin.clone(),
                dsl.clone(),
                glb_path.clone(),
                stl_path.clone(),
                png_path.clone(),
                svg_path.clone(),
            )
            .await?;
        }
    }

    let png_bytes = std::fs::read(&png_path).map_err(|e| format!("读取 Forma 预览图失败：{e}"))?;
    let _ = std::fs::remove_file(&png_path);
    let preview_data_url = format!("data:image/png;base64,{}", BASE64.encode(&png_bytes));
    let has_svg = svg_path.is_file();

    Ok(json!({
        "ok": true,
        "script": dsl,
        "parts": generated_parts,
        "previewDataUrl": preview_data_url,
        "glbFile": glb_filename,
        "stlFile": stl_filename,
        "blueprintFile": if has_svg { svg_filename } else { String::new() },
        "elapsedMs": started.elapsed().as_millis() as u64,
        "repaired": repaired,
        "fallback": used_fallback,
        "templateId": matched_template.map(|t| t.id).unwrap_or(if used_fallback { fallback_template.id } else { "" }),
        "sand3dRef": sand3d_source_meta,
    }))
}

const SAND3D_EXPLORER_BASE: &str = "https://sandflow-sand3d-explorer.hf.space";

fn sand3d_http_client(timeout_secs: u64) -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .user_agent("AIDT-Workshop/2.2.37")
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

fn heuristic_zh_to_sand3d_query(text: &str) -> String {
    let rules: &[(&[&str], &str)] = &[
        (&["老人", "陪伴", "呼叫", "音箱", "语音", "中枢", "守护", "sos", "求助"], "speaker"),
        (&["台灯", "照明", "灯", "阅读", "护眼"], "lamp"),
        (&["药盒", "医药", "急救", "健康", "医疗"], "medicine box"),
        (&["椅", "凳", "座椅", "长椅", "休息", "休憩", "沙发"], "chair"),
        (&["桌", "书桌", "茶几", "课桌"], "table"),
        (&["杯", "水杯", "保温", "咖啡", "瓶"], "mug"),
        (&["手环", "手表", "穿戴", "腕带"], "watch"),
        (&["终端", "信息亭", "导览", "自助", "站台", "屏幕", "亭"], "kiosk"),
        (&["手机", "支架", "充电", "移动"], "phone stand"),
        (&["垃圾", "分类", "回收", "环保", "桶"], "trash bin"),
        (&["车", "推车", "轮椅", "代步", "助行"], "cart"),
        (&["柜", "收纳", "储物", "箱", "盒"], "cabinet"),
        (&["机器", "机器人", "宠物"], "robot"),
        (&["相机", "摄像", "监控", "传感器"], "camera"),
    ];
    let low = text.to_lowercase();
    for (keys, en) in rules {
        if keys.iter().any(|k| low.contains(k)) {
            return (*en).to_string();
        }
    }
    "gadget".to_string()
}

pub async fn resolve_sand3d_english_query(
    raw_query: &str,
    context: &str,
    ollama_model: &str,
    ollama_port: u16,
) -> String {
    let trimmed = raw_query.trim();
    let has_cjk = |s: &str| s.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c));
    if !trimmed.is_empty() && !has_cjk(trimmed) {
        return trimmed.to_string();
    }
    let source = if !trimmed.is_empty() { trimmed } else { context.trim() };
    if source.is_empty() {
        return "smart device".to_string();
    }
    if !ollama_model.trim().is_empty() {
        let prompt = format!(
            "Convert this product design description into 1-2 simple, common English physical object nouns to search a 3D CAD/Objaverse library (examples: 'desk lamp', 'speaker', 'chair', 'cabinet', 'kiosk', 'watch', 'pill box', 'bench', 'sensor', 'bottle', 'cart').\n\
            Description: {source}\n\
            Output ONLY 1-2 lowercase English words, nothing else."
        );
        let fut = crate::ollama::generate_text(
            ollama_model,
            ollama_port,
            "Output ONLY 1-2 simple English object search words for a 3D model database. No punctuation, no Chinese, no explanation.",
            &prompt,
            None,
            0.1,
            24,
        );
        if let Ok(Ok(raw)) = tokio::time::timeout(std::time::Duration::from_secs(12), fut).await {
            let clean: String = raw
                .trim()
                .trim_matches('"')
                .trim_matches('\'')
                .split('\n')
                .next()
                .unwrap_or("")
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == ' ' || *c == '-')
                .collect::<String>()
                .split_whitespace()
                .take(3)
                .collect::<Vec<_>>()
                .join(" ");
            if !clean.is_empty() {
                return clean;
            }
        }
    }
    heuristic_zh_to_sand3d_query(source)
}

pub async fn search_sand3d_hf(
    raw_query: &str,
    context: &str,
    limit: usize,
    ollama_model: &str,
    ollama_port: u16,
) -> Result<Value, String> {
    let resolved = resolve_sand3d_english_query(raw_query, context, ollama_model, ollama_port).await;
    let lim = limit.clamp(4, 16);
    let client = sand3d_http_client(15);
    let encoded_q: String = resolved
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            b' ' => "+".to_string(),
            _ => format!("%{:02X}", b),
        })
        .collect();
    let url = format!("{SAND3D_EXPLORER_BASE}/api/search?q={encoded_q}&limit={lim}");
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("连接 HuggingFace Sand3D 数据库失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("Sand3D 检索接口返回 HTTP {}", res.status()));
    }
    let body: Value = res
        .json()
        .await
        .map_err(|e| format!("解析 Sand3D 检索结果失败：{e}"))?;

    let total = body.get("total").and_then(|v| v.as_u64()).unwrap_or(0);
    let items: Vec<Value> = body
        .get("items")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|it| {
                    let id = it.get("id").and_then(|v| v.as_str())?.trim();
                    let name = it.get("name").and_then(|v| v.as_str()).unwrap_or(id);
                    let dataset = it.get("dataset").and_then(|v| v.as_str()).unwrap_or("objaverse");
                    let family = it.get("family").and_then(|v| v.as_str()).unwrap_or("");
                    let parts = it.get("parts").and_then(|v| v.as_u64()).unwrap_or(0);
                    let joints = it.get("joints").and_then(|v| v.as_u64()).unwrap_or(0);
                    let loc = it.get("loc").and_then(|v| v.as_u64()).unwrap_or(0);
                    let has_glb = it.get("glb").and_then(|v| v.as_bool()).unwrap_or(false);
                    let img_path = it.get("image_url").and_then(|v| v.as_str()).unwrap_or("");
                    let proxied_img = if img_path.starts_with("/r/") {
                        format!("/api/forma/sand3d/asset?path={img_path}")
                    } else {
                        String::new()
                    };
                    let proxied_glb = if has_glb {
                        format!("/api/forma/sand3d/asset?path=/glb/{id}.glb")
                    } else {
                        String::new()
                    };
                    Some(json!({
                        "id": id,
                        "name": name,
                        "dataset": dataset,
                        "family": family,
                        "parts": parts,
                        "joints": joints,
                        "loc": loc,
                        "hasGlb": has_glb,
                        "imageUrl": proxied_img,
                        "glbUrl": proxied_glb,
                        "hfDatasetUrl": format!("https://huggingface.co/datasets/Sandflow/sand3d-{dataset}"),
                    }))
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(json!({
        "ok": true,
        "collectionUrl": "https://huggingface.co/collections/Sandflow/sand3d",
        "query": raw_query.trim(),
        "resolvedQuery": resolved,
        "total": total,
        "items": items,
    }))
}

pub async fn fetch_sand3d_object(id: &str) -> Result<Value, String> {
    let clean_id = id.trim();
    if clean_id.is_empty()
        || !clean_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err("无效的 Sand3D 模型 ID".to_string());
    }
    let client = sand3d_http_client(15);
    let url = format!("{SAND3D_EXPLORER_BASE}/api/object/{clean_id}");
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("获取 Sand3D 模型源码失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("Sand3D 模型接口返回 HTTP {}", res.status()));
    }
    res.json::<Value>()
        .await
        .map_err(|e| format!("解析 Sand3D 模型详情失败：{e}"))
}

pub async fn proxy_sand3d_asset(path: &str) -> Result<(Vec<u8>, String), String> {
    let clean = path.trim();
    let is_valid = (clean.starts_with("/r/") && clean.ends_with(".png"))
        || (clean.starts_with("/glb/") && clean.ends_with(".glb"));
    if !is_valid || clean.contains("..") || clean.contains('\\') || clean.contains('?') {
        return Err("不允许的 Sand3D 资源路径".to_string());
    }
    let client = sand3d_http_client(20);
    let url = format!("{SAND3D_EXPLORER_BASE}{clean}");
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("拉取 Sand3D 模型资源失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("Sand3D 资源返回 HTTP {}", res.status()));
    }
    let mime = if clean.ends_with(".glb") {
        "model/gltf-binary".to_string()
    } else {
        "image/png".to_string()
    };
    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("读取 Sand3D 资源字节失败：{e}"))?;
    Ok((bytes.to_vec(), mime))
}

pub async fn generate_contextual_3d_options(
    ws_title: &str,
    hmw: &str,
    idea: &str,
    purpose: &str,
    description: &str,
    ollama_model: &str,
    ollama_port: u16,
) -> Vec<Value> {
    let topic = if !idea.trim().is_empty() {
        idea.trim()
    } else if !ws_title.trim().is_empty() {
        ws_title.trim()
    } else {
        "设计思维原型"
    };

    if !ollama_model.trim().is_empty() {
        let schema = json!({
            "type": "object",
            "properties": {
                "options": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": { "type": "string" },
                            "category": { "type": "string" },
                            "description": { "type": "string" },
                            "dimensions": { "type": "string" }
                        },
                        "required": ["name", "category", "description", "dimensions"]
                    }
                }
            },
            "required": ["options"]
        });
        let system = "You are an industrial & spatial design thinking mentor. Given a student team's specific project, propose 4 distinct, concrete, buildable 3D physical/hardware/spatial prototype options tailored strictly to THEIR project (never generic unrelated items like random mugs or lamps unless their project is about mugs or lamps). Output JSON only in concise Chinese.";
        let user_prompt = format!(
            "工作坊主题：{ws_title}\nHMW 问题：{hmw}\n胜出点子：{idea}\n原型用途：{purpose}\n设计说明：{description}\n\n请围绕这个具体项目，生成 4 个不同切入角度、可直接用 3D 建模验证的实体原型选项（例如：核心主机/终端、关键交互部件、空间装置结构、随身/桌面配套载体）。每项包含简短中文名称(name，6-14字)、类型标签(category，4字内)、结构与造型描述(description，20-40字，含关键几何结构便于3D建模)、建议尺寸(dimensions，如 240×160×90 mm)。"
        );
        if let Ok(val) = crate::ollama::generate_json(ollama_model, ollama_port, system, &user_prompt, schema, 0.45, 700).await {
            if let Some(arr) = val.get("options").and_then(|v| v.as_array()) {
                let cleaned: Vec<Value> = arr
                    .iter()
                    .enumerate()
                    .filter_map(|(idx, item)| {
                        let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let desc = item.get("description").and_then(|v| v.as_str()).unwrap_or("").trim();
                        if name.is_empty() || desc.is_empty() {
                            return None;
                        }
                        let cat = item.get("category").and_then(|v| v.as_str()).unwrap_or("定制3D").trim();
                        let dims = item.get("dimensions").and_then(|v| v.as_str()).unwrap_or("").trim();
                        Some(json!({
                            "id": format!("ctx-opt-{}", idx + 1),
                            "name": name,
                            "category": cat,
                            "description": desc,
                            "dimensions": dims
                        }))
                    })
                    .take(5)
                    .collect();
                if cleaned.len() >= 2 {
                    return cleaned;
                }
            }
        }
    }

    // Dynamic contextual fallback derived directly from current project topic (never unrelated hardcoded objects)
    let short_topic: String = topic.chars().take(12).collect();
    vec![
        json!({
            "id": "ctx-opt-1",
            "name": format!("{short_topic} · 主体实体原型"),
            "category": "整机结构",
            "description": format!("围绕「{topic}」构建完整外部轮廓、人机操作面与稳固底座，验证整体尺度与视觉辨识度。"),
            "dimensions": "320 × 220 × 180 mm"
        }),
        json!({
            "id": "ctx-opt-2",
            "name": format!("{short_topic} · 核心交互模块"),
            "category": "交互组件",
            "description": format!("聚焦「{topic}」用户高频触控/旋钮/提示灯区域，放大验证盲操手感与状态反馈。"),
            "dimensions": "140 × 100 × 45 mm"
        }),
        json!({
            "id": "ctx-opt-3",
            "name": format!("{short_topic} · 场景空间装置"),
            "category": "空间布局",
            "description": format!("呈现「{topic}」在真实使用环境中的立式/桌面支撑结构、导视面板与动线布局。"),
            "dimensions": "900 × 600 × 1450 mm"
        }),
        json!({
            "id": "ctx-opt-4",
            "name": format!("{short_topic} · 便携配套载体"),
            "category": "配套配件",
            "description": format!("为「{topic}」设计轻量化手持或收纳配套结构，验证携带、取放与快速归还体验。"),
            "dimensions": "110 × 75 × 28 mm"
        }),
    ]
}
