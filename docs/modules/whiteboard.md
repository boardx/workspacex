# 白板

白板与聊天的往返、评论存储、第三方导入和可移植白板包。服务端集成见 [服务账号 API](whiteboard-service-actor-api.md)，部署见 [白板自托管](whiteboard-self-host.md)，验证入口见 [白板 CI 验收](../whiteboard/board-acceptance-ci.md)。

相关实现见 [白板核心](whiteboard-core.md) 和 [白板存储及容量](whiteboard-storage.md)。

## Chat → Board 图形往返

支持实际 Chat 的 Mermaid flowchart/sequence 与内置 persona 围栏。先通过 Chat 保存产物，再点击“插入 Board”。捕获的是当前 Fabric 模型，服务端从不可变产物字节验证逻辑源；不重新运行布局，不以截图代替节点。

- Flowchart 的圆角/终止/菱形/圆形映射 canonical ShapeContent；标签、边类型、绘制顺序保留。
- Persona 的真实入口是 ChatCanvasFabric。保留原生标题、字段、区域和便签及其样式/元数据。
- Sequence 的参与者标题和虚线 lifeline 是可持久化对象，消息用真实世界端点保持不同的 seqY。自调用保留回折路径。来源元数据保留参与者 IDs、顺序和版本。
- “图形源码”从当前 canonical 标签、几何和连接生成 Mermaid/Persona；缺失节点/混合来源拒绝导出。下载的 Markdown 可以重新作为 Chat/图形编辑源使用。Mermaid 源码格式本身不承载绝对坐标；保存绝对坐标请用标准 canonical/portable 导出。
- 网络失败重试保留 requestId、版本与完整请求；明确 CAS 冲突后用户重新确认才刷新版本。

### 权限

Chat source 搬运与 Chat source 重开共用 `canReadChatArtifactSource` → `resolveVisibility`。原线程不可见/已删除拒绝；draft 即使组织层允许也仅 landing 创建者可读。既有布局 binding 重放再次检查。迁移 `20260928000500_whiteboard_artifact_layout_variants.sql` 允许同一不可变版本保存多个逐次验证的 layout digest；不替换旧记录。普通非 Chat artifact 仍沿既有 artifact ACL；不从前端 URL 取源字节。真实 Chat 版本的 hash 是 materialization plan 中 content.md 与 provenance.json 的有序组合摘要；读取复用 requiredFiles/storageKey/versionContentHash，并验证全部文件，不能把它当 content.md 的单文件 SHA。

### 当前边界（不能宣称已覆盖）

仓库当前没有任何应用注册 `setTemplateBackgroundProvider`，默认 persona 是原生节点。非默认 `image` 节点、其它 Mermaid 家族明确拒绝，绝不把图片转成空矩形。新增 PDF 背景须另接经鉴权的来源与 Board asset 上传/引用，不能直接相信任意 src。

Sequence 消息、self-loop 回程和 lifeline 使用 canonical attached endpoints：`from/to` 绑定参与者，`fromOffset/toOffset` 是相对 bottom anchor 的局部像素位移，由 `WhiteboardConnector` 单源契约校验。它保留捕获的初始世界坐标和每条消息的相对时序 Y；移动、缩放或旋转参与者时按同一局部坐标函数更新端点，单独垂直移动一位参与者时仅该端的 Y 随动，不把消息吸到标题中心。删除并保留连接会将当前解析结果转为 free endpoint 并移除 offset；普通无 offset 的自连线仍拒绝。只有三图真实浏览器验收通过后才能声明本用户旅程通过。

### 主会话真实验收

`apps/web/e2e/support/chat-board-three-diagram-producer.ts` 导出 `produceChatBoardThreeDiagramEvidence`。输入已鉴权的真实 Page、API origin、已发布/已授权 board:read actor，以及三条真实持久化 assistant 图形页面（每页面首个对应图须是目标）。producer 会：

1. 每图创建独立 Board；真实 Chat 最大化→保存产物→关闭→插入 UI。
2. 捕获实际 UI handoff 请求，逐个比较 versioned canonical Read 的文本、世界几何、来源与关系；时序要求至少两条不同高度消息和真实 lifeline。
3. 打开 Board 后 reload，从产品“图形源码”入口比较当前 canonical 生成的完整源码。
4. 对相同 source version 的第二份真实布局发布/replay成功；同 requestId 改 layout 拒绝，改逻辑文字即使重新算 hash 仍拒绝。
5. 返回版本/对象数/hash/源代码证据；不伪造消息、artifact、模型回复或对象 API。

可执行 spec `chat-board-three-diagram.spec.ts` 接受 `BOARD_CHAT_FLOWCHART_URL`、`BOARD_CHAT_SEQUENCE_URL`、`BOARD_CHAT_PERSONA_URL`，使用 FULLSTACK_E2E 真实账号。对应 config 继承标准 fullstack 启动；不能拿另一个隔离库的 URL 当当前来源。主会话可以在同一栈的生成图旅程后直接调用 producer，或预先提供确实存在于该隔离栈的来源 URL。缺少来源会失败，不 skip。

只做 collect（不会启动浏览器/服务）：使用标准隔离端口环境后 `pnpm --dir apps/web exec playwright test --config=e2e/support/chat-board-three-diagram-fullstack.config.ts --list`。

## Comment body file storage

Comment thread metadata remains in `whiteboard_comment_threads.payload`, including author/mentions, anchors, status and revision. `comments[].body` exists only in a verified immutable ObjectStore body map. PostgreSQL stores `body_object_key/body_hash/body_bytes`. Idempotency responses, which also contain historical comment text, move into immutable response blobs with `response_object_key/response_hash/response_bytes`; their old `response` is NULL after migration. Audit events contain no text and are unchanged.

Every list/dispatch/capture obtains fresh board ACL and the board row lock before disclosure or migration. ObjectStore put-once and readback size/MIME/digest checks precede PG pointer publication. An outer transaction failure leaves the original legacy row intact; any unreferenced file is handled by existing grace-period GC. Both current bodies and replay receipts are GC roots protected by the existing purge fence. A missing/corrupt pointed file fails closed and never falls back to an old plaintext copy.

Migration `20260927205000_whiteboard_comment_bodies.sql` is additive. Authorized board access and backup capture migrate all legacy thread bodies and replay responses for that board under its lock. An operator can invoke `migrateLegacyInTransaction` inside a tenant transaction with a principal authorized for that board. It is resumable and does not require two facts to be written. No production database backfill was run in this change; untouched/archived boards can still contain legacy payloads until a permitted migration is performed.

Rollback means rolling back a failed transaction or operating a version with this dual-format reader. A pre-pointer application binary cannot read migrated rows and is not a safe deployment rollback target. Do not repopulate legacy plaintext alongside pointers. Preserve the additive schema and this reader when rolling back unrelated application behavior.

Body schema is `{version:1,bodies:{commentUUID:body}}`; no board identity is embedded. Capacity follows existing `WHITEBOARD_COLLABORATION_LIMITS` (comment characters, comments per thread and bounded checkpoint bytes), not a new independent ceiling. Backup types and strict schemas live in `application/whiteboard/comment-backup-contract.ts`; metadata rejects embedded body fields. `captureBackupInTransaction` returns descriptors after verified legacy conversion. `restoreBackupInTransaction` requires a fresh empty target owned by the principal and verified target-scoped copies, rewrites boardId in thread/comment metadata, and publishes refs. Archived-object threads remain captured; their original object IDs need not still exist in a restored live snapshot. Active anchors should be checked against the snapshot by the backup service.

Object deletion/undo changes only metadata status/revision/archivedAt and must keep them aligned between indexed columns and JSON metadata. Those transitions do not rewrite the body map.

## Whiteboard import formats and evidence boundary

The importer accepts bounded JSON, text CSV and ZIP packages. It does not decode Miro RTB backups or contact either vendor API. API credentials and remote image URLs are never fetched by this importer.

### Miro REST v2 JSON

Supply a complete `{data:[...]}` response (or assembled `{items:[...],connectors:[...]}` package). A response with a next-page link/cursor is rejected: collect all pages first and remove pagination metadata only after assembling them. Connectors come from their separate source API and must be included to preserve relationships. An items-only response cannot prove a complete board export.

The adapter reads `data.content`/`data.title`/`data.shape`, `geometry`, `position`, `parent`, and connector `startItem`/`endItem` references where supplied. Center-origin positions become canonical top-left geometry. Parent-top-left coordinates are resolved after all source items are read. Missing relative parents, cyclic references, unsupported relative origins and rotated relative containers are rejected rather than guessed.

Rich text is converted to plain text with a downgrade report. Unsupported typography, routing and arrow styles are reported. An image must have a matching local asset path in a ZIP package; API image URLs alone cannot import image bytes. Unsupported objects remain visible in the loss report.

Sources: [REST v1/v2 comparison](https://developers.miro.com/docs/rest-api-comparison-guide), [position and parent coordinate semantics](https://developers.miro.com/reference/create-image-item-using-local-file).

### CSV

CSV with explicit `type`/`kind`/`widgetType` and geometry columns uses the existing normalized adapter. Other CSV is treated as text-only: every nonempty row, including the first row, becomes a text object in a new grid. No vendor header is guessed. Cells are joined with a separator; quoted multiline text is preserved. Every row reports that original geometry, types and relationships are unavailable. Miro's official CSV is a text export, not a full-fidelity board backup: [export documentation](https://help.miro.com/hc/en-us/articles/360017572754-How-to-export-your-board).

### Mural public REST v1

Users with an OAuth token containing `murals:read` can retrieve
`GET https://app.mural.co/api/public/v1/murals/{muralId}/widgets`.
The official paginated response is `{value:[widgets],next?:token}`. Follow `next` with unchanged filters/limit until the field is absent, then concatenate the `value` arrays into one complete `{value:[...]}` JSON file. Do not upload only the final page. A file still containing `next` is rejected. The endpoint explicitly excludes drawings; an API collection therefore cannot reproduce drawings absent from its response.

The adapter reads the actual REST discriminator types: area, arrow, sticky note, shape, text and image; comments, files, icons and other unsupported records receive individual skipped outcomes. `htmlText` takes priority over `text` and is flattened with a loss report. `x/y` are top-left coordinates relative to `parentId`; nested areas are resolved to canonical world coordinates. `stackingOrder` is preserved. Eight-digit RGBA fills retain RGB; nonopaque alpha is reported as a loss. Arrow `startRefId`/`endRefId` become endpoint references and `label.labels[].text` becomes a multiline canonical label; routing and label positioning are reported as normalized. Missing endpoints fail individually. Hidden/invisible widgets and their descendants are skipped rather than exposing restricted content on a visible canonical object.

Image REST responses supply expiring `url` values (possibly null when download is restricted), not embedded bytes. The importer does not fetch these URLs. To import images, obtain authorized original bytes while available and package them in ZIP with explicit per-widget `assetPath`; missing bytes fail that image with ASSET_MISSING. Local image assets pass the existing decoding, path, expansion and digest validation. No arbitrary URL-fetching backend is introduced.

The legacy normalized items/widgets representation remains accepted. Public-schema tests are not captured real-user exports; three actual migration boards and visual acceptance are still pending.

Official sources checked 2026-09-27:
- [Get widgets](https://developers.mural.co/public/reference/getmuralwidgets): its embedded public OpenAPI `document.api.schema` defines `PaginatedList`, `Widget` and the concrete widget schemas.
- [Pagination](https://developers.mural.co/public/docs/pagination).
- [Shape text and parent-relative geometry](https://developers.mural.co/public/reference/updateshapewidget).
- [Arrow references](https://developers.mural.co/public/reference/createarrow).
- [Image fields](https://developers.mural.co/public/reference/createimage); the GET schema additionally defines expiring `url` and cropping `mask`.


### Import API and input bounds

The import API provides upload, preflight, execute, status and report routes. The upload route uses a dedicated JSON parser sized for the 32 MiB binary limit plus base64 overhead. JSON, CSV and ZIP inputs are constrained by size and depth. ZIP also has entry count, expanded size and compression ratio limits. Archive traversal, symlinks, invalid MIME and unverified images are rejected.

### Atomicity and retries

`WHITEBOARD_IMPORT_LIMITS.objects` is the single capacity source. Oversized imports reject the entire batch and report discovered/unsupported counts and an OBJECT_LIMIT issue; no canonical objects or image assets are created. No partial success is represented. Retrying the same file/source in the same open panel reuses upload/preflight/execute IDs and the original expected epoch after network failure. Closing the panel loses this local attempt; cross-session resumability is not implemented.

### Verification boundary

Parser and mapping tests are executable contract examples derived from public documentation, not captured vendor exports. Existing synthetic brainstorm/diagram/workshop fixtures do not prove three real migration boards. Real fullstack migration, image loading, peer refresh and standard-export/reimport equivalence remain acceptance work. The legacy standard JSON export has no media; use the separate portable-bundle API for canonical objects plus images.

### Portable canonical roundtrip

The separate versioned canonical+image package is documented in [可移植白板包](#portable-canonical-board-bundle-v1). It is not a vendor decoder and does not make Miro/Mural conversions lossless. The captured-source inventory, diagnostic fixtures and real-stack acceptance producer are tracked in [vendor-migration-evidence.md](../whiteboard/vendor-migration-evidence.md); three real-account source boards remain unverified.

## Portable canonical board bundle v1

`POST /whiteboards/:boardId/portable/export` returns a downloadable `*.board.json` file envelope (`sha256`, `sizeBytes`, `contentBase64`, `fileName`, `mime`). Owner/editor access is checked before reads and again before delivery. Its contents use `workspacex.board.bundle.v1`:

- `revision`: the canonical snapshot epoch/seq.
- `objects`: fixed path `objects.json`, hash/byte size of `JSON.stringify(content)`, and validated canonical objects.
- `media`: fixed `images/<sha256>` paths, source asset IDs, MIME/hash/size and base64 image bytes. These paths are logical manifest entries, never filesystem or ObjectStore instructions.

The file is JSON, not ZIP: there is no decompression or archive extraction. Whole-file and decoded aggregate limits reuse `WHITEBOARD_IMPORT_LIMITS.uploadBytes`; media count uses its files limit. Object count uses `WHITEBOARD_LIMITS.objects`, including future changes to that single source. The current base checkout has 5000; this implementation does not independently claim 10000 support. PNG/JPEG/WebP/GIF are fully decoded before import; exports use durable stored raster bytes. Images nested in template blueprints use the same media traversal and target rebinding. Nested tile cover assets fail closed, as do top-level cover assets. Pending/failed images, local-session assets, missing bytes and unsupported tile cover assets fail the whole export/import instead of creating placeholders. Other canonical content is preserved; vendor conversion is not involved.

`POST /whiteboards/:boardId/portable/import` accepts `{requestId,expectedEpoch,file:{sha256,sizeBytes,contentBase64}}`. It validates the entire package, image bytes, unique object/asset/path IDs and parent/connector graph before publishing. Object IDs become `portable_<sha256(requestId + ':' + oldId).slice(0,32)>`; parent and connector references follow that map. Source tombstone provenance is removed. Image source URLs are cleared; verified media is written under the destination tenant/board asset prefix with fresh server metadata. Imported locks, hidden flags, geometry, text, styles, contentObject and spatial settings remain intact.

All image files are verified first. Destination asset refs, canonical commands and the idempotency receipt publish in **one** tenant transaction under the fresh board ACL lock. Commands use existing small import-sized chunks in that transaction. A later chunk, epoch conflict or commit failure rolls back all PG roots and objects; unreferenced immutable files may remain for normal grace-period GC. There is no partial-success result. The metadata-only receipt binds actor/board/request to the entire input digest and epoch. Equal retries replay; changed packages conflict. No ACK is issued until commit.

The existing `/imports/standard-export` remains unchanged and returns single canonical JSON without media. This legacy `workspacex.board.v1` JSON is also accepted by portable import when it has no image content. This is not advertised as a media migration path. Comments/backups are separate features and are not included in portable v1.

### Real acceptance producer

`apps/web/e2e/support/board-portable-producer.ts` exports `producePortableRoundtripEvidence`. Call it from the isolated fullstack lane with an APIRequestContext, source/target URLs and authenticated tokens, and a disposable source fixture board containing nested objects, a connector and a real durable image. Different URLs/tokens support separate instances/tenants. It creates a target board, exports/imports/replays, compares complete remapped canonical objects, authenticated image bytes and real decoded pixel hashes, and verifies changed-input idempotency rejection. It does not start a service. Root must additionally run the existing image refresh/independent-peer browser checks on the returned targetBoardId and capture actual PG/ObjectStore refs; unit tests cannot replace those checks.

Targeted tests use real Y.Doc and FsObjectStore/Sharp with a transactional test adapter, including cross-tenant keys, corrupted media, commit rollback and 401 objects across multiple atomic chunks. They do not claim a live PostgreSQL or browser acceptance run.

`producePortableRevocationRaceEvidence` adds the actual concurrent ACL gate. Give it two dedicated PostgreSQL clients, a disposable initialized board, its editor token/ID and a valid exported file. It locks the board, deletes editor membership without changing the board tuple, starts import, observes `pg_blocking_pids` before committing revocation, and requires hidden-existence 404 plus unchanged document revision/asset/receipt metadata. It deliberately retains revocation. This producer has not been executed by the implementation worker.
