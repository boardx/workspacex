# 个人实时转录两轮操作验证

[问题与修复顺序 #8478](https://github.com/boardx/workspacex/issues/8478)。基线为已包含 #8427 的 `develop` 提交 `23b948303f`。两轮均用电脑操作浏览器，桌面为 1280 × 720，小屏为 375 × 667。

## 第一轮

在 Next.js 的 `/rec` 访客页停用本地 API，输入名称和标签并创建。原页面提示已就绪，点击开始后进入重连，尚未录音就提示有音频缺失。手工录入两句正文、保存并刷新，原链接显示操作失败，历史卡片仍在。修复后先复测同一链接，正文完整恢复。本机记录继续支持编辑和导出，页面明确说明无法为该记录启动实时转录。返回历史可重新加载服务。

用真实个人转录组件、隔离身份、内存 HTTP 接口和本地 WebSocket 补测录音与长文。选择合成音源，开始录音，观察临时句与确认句，停止后检查尾句。首次录音收到 448 个 PCM 数据帧，合计 1,145,174 字节，检测到非静音采样。校对保存并返回，卡片显示 00:35。打开长稿，搜索「目标」，定位到第三处，再校对或续录。

| 操作 | 修复前 | 复测结果 |
| --- | --- | --- |
| 从长稿末段命中进入编辑 | 回到第 0 个字符 | 光标偏移 1729，目标可见，无选区 |
| 在小屏保持第三处匹配并续录 | 正文高 60 px，命中顶部 638 超过底边 634 | 正文高 208 px，命中顶部 516，底边 610 |
| 录音时离开文末 | 回到最新按钮遮住正文 | 按钮单独占行，点击后恢复跟随 |

上述几何值是指定窗口和测试内容下的实测值。其他字体、语言与设备会改变换行。复测时应检查活动命中可见、正文不被覆盖。

## 第二轮

在同一电脑上用仓库的 local-runtime 启动独立 PGlite，完成 517 项迁移和测试账号播种。使用隔离账号登录的会话，经本地代理向真实 Nest API 发 HTTP 请求。Web 组件通过真实票据直连 WebSocket。音源由合成音轨提供，经过 AudioWorklet 和 PCM 分帧，识别端使用仓库的 `loopback-asr-provider.ts`。

1. 在空历史中新建并添加「回归」标签。选择合成音频，开始、停止，然后继续录音并再次停止。观察到确认文本分别包含 219820 和 189270 字节，两次结果均只保留一次。
2. 搜索「回环测试」，按 Enter 跳至第二处再点编辑，光标位于偏移 18。添加换行及「校对完成。」后按 Ctrl+S。返回历史，按标签和名称筛选，打开并刷新，正文含换行逐字符相同。
3. 修改名称并回车，切到小屏核对标题和正文。返回列表焦点回到对应卡片。数据库只读核对得到 2 个批次，共 12,784 毫秒，0 个活动批次，状态 idle，正文与校对稿逐字符一致。

对照检查可在隔离库当前测试组织内执行，前提是已设置同一会话的组织上下文。

```sql
SELECT p.name, p.tags, p.status, char_length(p.content) AS characters,
       count(r.id) AS batches, count(r.id) FILTER (WHERE r.ended_at IS NULL) AS active,
       sum(r.duration_ms) AS duration_ms
FROM personal_transcriptions p
JOIN recording_sessions r ON r.org_id = p.org_id AND r.source_type = 'personal' AND r.source_ref_id = p.id
WHERE p.name = '复测完成 · 客户需求访谈'
GROUP BY p.id, p.name, p.tags, p.status, p.content;
```

## 访客权限补测

在同一浏览器中让隔离组件页收到云端访客对应的 HTTP 401 和 `GUEST_LOCAL_OFFLINE`。页面说明需要登录，隐藏无效的重新加载按钮。重新打开第一轮本地稿，编辑后保存并刷新，新增文字仍在。手工编辑和 TXT、Markdown 导出可用，纯本机稿没有「沉淀至大脑」操作。测试接口只收到列表和标签的读取请求，未收到正文提交请求。

## 自动回归

从仓库根目录运行。附加故障覆盖包括同一记录在另一个标签页被移除、存储配额不足、历史读取失败、已登录账号的访客链接隔离、首次连接失败和真实断线提示的区别。

```sh
pnpm --filter web exec vitest run --maxWorkers=1 --minWorkers=1 \
  tests/ui/realtime-transcription- tests/ui/transcript-reading.test.tsx \
  tests/ui/transcription-ux-9-score.test.tsx tests/lib/guest-transcription-storage.test.ts \
  tests/ui/guest-studio-projects-e05-e10.test.tsx tests/ui/create-transcription-focus.test.tsx \
  tests/ui/recording-controller-i18n.test.tsx tests/ui/bilingual-studio-suite-r15.test.tsx \
  tests/e2e/personal-realtime-transcription-smoke.test.ts tests/lib/boardx-realtime-asr-client.test.ts
```

本轮未采集现场声音，未访问外部识别供应商。没有测量物理设备兼容性、识别准确率或生产计费。第二轮使用组件测试页和本地测试身份，未覆盖正式登录界面或生产部署。
