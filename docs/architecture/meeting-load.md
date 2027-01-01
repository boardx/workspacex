# 用 GitHub Actions 压测会议媒体

[运行 meeting-load](https://github.com/boardx/workspacex/actions/workflows/meeting-load.yml) → Run workflow → 选择 develop，首次用 all 和 20 秒。结果见每个 job 的 Summary 和保留 14 天的 `meeting-load-<profile>-<attempt>` 压缩包。也可以使用命令行。

```bash
gh workflow run meeting-load.yml --repo boardx/workspacex --ref develop -f profile=all -f seconds=20
gh run list --repo boardx/workspacex --workflow meeting-load.yml --limit 5
# 将 RUN_ID 设置成上一步返回的运行编号
gh run watch "$RUN_ID" --repo boardx/workspacex --exit-status
gh run download "$RUN_ID" --repo boardx/workspacex --dir "meeting-load-$RUN_ID"
```

[GitHub 手动触发规则](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)要求工作流已在默认分支注册。全部场景都由人工触发，以保持 PR 和合并队列的轻量检查。日常回归建议先跑 smoke 和 weak3。每个矩阵任务单独使用一台临时 Ubuntu runner，最多同时运行三台。没有生产目标地址或部署密钥输入。

## 场景

每个成员在独立的 Chromium 浏览器上下文里运行真实 MeetingMedia，全部开麦，每场由第一位成员共享。输入为测试音、640 × 360 动态摄像头和 1280 × 720 动态画布。所有信令经本地内存转发，按会次隔离。直连场景仅配置本机 STUN，weak3 强制使用临时回环 TURN。无须登录或连接业务 API。

| profile | 场数 × 人数 | 每场开镜 | WebRTC 连接端点 | 音频 / 摄像 / 共享接收轨 |
| --- | ---: | ---: | ---: | ---: |
| smoke | 1 × 3 | 3 | 6 | 6 / 6 / 2 |
| grid4 | 1 × 4 | 4 | 12 | 12 / 12 / 3 |
| grid6 | 1 × 6 | 6 | 30 | 30 / 30 / 5 |
| avatar6 | 1 × 6 | 6 路合成动作 | 30 | 30 / 0 / 5 |
| presenter8 | 1 × 8 | 1 | 56 | 56 / 7 / 7 |
| twin3 | 2 × 3 | 3 | 12 | 12 / 12 / 4 |
| weak3 | 1 × 3 | 1 | 6 | 6 / 2 / 2 |

- **先跑规模对比。** 只比较相同媒体配置的场景。grid6 和 twin3 的总人数相同，全互连导致两者的端点数量不同。presenter8 只开一路摄像头。20、60、120 秒选项只控制稳定阶段时长。
- **再看弱网恢复。** weak3 只让主持人开摄像头，同时向两位听众发送相同内容，减少并行编码对对照端的干扰。在采样前预热 15 秒。基线末两条线路都要连续 3 次测得往返时间低于 320 毫秒、共享上限至少 1 Mbps 且编码未受 CPU 限制。未满足时保留全部采样，最多延长 60 秒，仍无稳定基线则判失败。随后向第二位成员的 TURN 下行增加 735 毫秒延迟，持续 20 秒，随后放通并观察 60 秒。核对主持人到受限端的真实往返时间、摄像与共享发送上限降低、随后恢复，并检查到第三位成员的限制。对照端若自行拥塞，保留失败记录并查看该端带宽和编码负载。
- **复核重复性。** 在相同提交、同一场景上用 60 或 120 秒重复运行。记录浏览器版本和 runner 规格。保留失败样本，检查 CPU 饱和、实际带宽下降、视频冻结和丢包是否同时发生。测试门限只用于发现回归，不能作为通话质量承诺。

## 怎样判读

- `summary.md` 汇总每阶段的端点、接收轨、最慢一路的平均解码帧率、往返时间与整机 CPU 的第 95 百分位、剩余内存及采样开销。CPU 只统计本阶段内完整的采样区间，跳过起始快照。入会计时从下发完整名单到所有预期轨首次收到数据，共享计时从开始共享到所有观众首次收到共享帧，均包含轮询等待。
- `summary.json` 按接收者、发送者、轨道种类记录码率、帧率、冻结、丢包和无进展时间。音频要同时有有效样本和能量增量。每 2 秒左右采样一次，持续至少 6 秒无进展、缺轨、计数重置、连接重建、路径错误或停止共享后 4 秒仍无增量均会失败。短于采样周期的中断需要结合冻结计数分析。
- `measurements.json` 保留逐次测量。outbound 的 camera 和 screen 单位为 bps，代表发送上限。availableKbps 是浏览器估计可用带宽，cpuLimited 表示编码器报告 CPU 受限。实际流量看接收轨字节差。所有成员共享 runner 资源，CPU 指标包括发送、接收、渲染和测量程序。
- **边界。** 该测试覆盖单机浏览器媒体链路，不覆盖真实登录、数据库、在线成员服务、生产中继、跨运营商、手机微信或 UI 操作。不能将多台 runner 各自运行小会议的总人数当作一场会议的容量。验证大型会议需要受控测试环境、独立的媒体转发服务和跨机器客户端，见[媒体架构](meeting-media.md)。

## 发布后验证普通会议

在 [DevApp 会议验证](https://github.com/boardx/workspacex/actions/workflows/meeting-v2-devapp.yml) 选择 `relay`，使用 develop 分支，填写已发布的完整提交 SHA 和镜像标签。两个独立 Chromium 通过应用下发的 TURN 服务入会，使用不同频率的合成音、动态摄像头画面和桌面共享。检查双方播放的音频来自对端、仅有一个发声播放器，连续采样接收端的有效音频样本、丢包补偿、视频解码和渲染、丢帧与冻结。判据见 [devapp-relay.mjs](../../apps/web/scripts/meeting-load/devapp-relay.mjs)。

这项检查能发现软件回送。真机验收还需一台电脑和一部使用移动网络的手机，放在不同房间，用扬声器先轮流说话、再同时说话，并切换摄像头、开始和结束桌面共享。两端分别检查能否听清对方、是否听见自己延迟返回的声音、画面是否连续。

## 发布后验证快速会议 V2

先用 `avatar6` 检查 30 个方向的动作序号持续变化、独立共享、语音和摄像头发送限制。该场景注入合成的 AXMC 动作，不加载六个识别模型。

[三人 devapp 验证](https://github.com/boardx/workspacex/actions/workflows/meeting-v2-devapp.yml) 仅从 develop 手动运行。填写发布任务的完整提交 SHA 和实际镜像标签。Runner 在测试前后核对容器版本，使用现有 QA 账号从页面创建一场 V2 会议，两位未登录访客分别通过短链接和会议号入会。浏览器使用模拟麦克风、合成人脸和动态画布，动作识别、网页、API、信令及 WebRTC 走实际实现。检查六路远端语音播放、两个接收端的动作包和共享帧增长、停止共享与离会。失败时只输出步骤和计数，并尝试结束本次新建的会议。不会覆盖真实手机、跨运营商或物理回声。

## 在本机复现

使用仓库指定的 Node 和 pnpm，从仓库根目录运行。weak3 另需本机安装 coturn，可用 TURN_SERVER_BIN 指定 turnserver 的路径。子进程只监听回环，使用一次性凭据，在结束时清理。

```bash
pnpm install --frozen-lockfile
pnpm --filter web exec playwright install chromium
MEETING_PROFILE=smoke MEETING_SECONDS=20 node --import tsx apps/web/scripts/meeting-load/run.ts
```

本机默认输出到 `test-results/meeting-load/<profile>/`，可用 MEETING_RESULTS_DIR 更改父目录。
