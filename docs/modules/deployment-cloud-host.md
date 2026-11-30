# 云主机准备与初始化执行

## Prepare an existing ECS host

This explicit command runs on a dedicated Linux ECS as root, before the five-minute
provision timer. Docker, Docker Compose 2.30+, Node 22+, Git, AppArmor and
`apparmor_parser` must already be installed. It does not install packages, create cloud
resources, modify system ingress configuration, or restart any other service.

Use the clean checkout whose full Git SHA exactly matches `sourceRevision` in the
release manifest. The config, manifest and protected TLS reference must already be
available. The TLS payload contains `certificatePem` (leaf/full chain) and
`privateKeyPem`; the key must match the leaf, whose DNS name and validity must match
the deployment's HTTPS origin. This first ingress renderer requires port 443. The
checkout, input/secret files and every existing parent of the target paths must be
root-owned, contain no symlink component and deny group/other writes.
The bootstrap code itself must come from an externally verified release package. The
command then recursively verifies the checkout and records that result in its receipt;
provision revalidates the receipt and top-level trust without putting the full tree
walk inside the 300-second timed path.

```sh
node --import tsx packages/cloud-deploy/src/prepare-host-cli.ts \
  /etc/workspacex/deployment.json /etc/workspacex/release.json \
  /opt/workspacex-checkout /var/lib/workspacex-runtime
```

Both profiles prepare a new private runtime directory containing:

- `docker-seccomp.json` and `docker-apparmor-sessions`, taken from canonical files in
  the manifest's exact Git commit;
- private `ingress/fullchain.pem` and `ingress/private-key.pem`;
- `nginx.conf`, generated for the configured domain and local Web/API ports;
- `prepare-receipt.json`, containing the installation ID, input/file hashes, policy
  ownership status and explicit preparation boundary, never the private key.

Starter additionally creates the configured data directory with an ownership marker
and separate `postgres` and `redis` subdirectories. Production uses managed databases
and does not create local data directories. Parent directories must already exist;
the runtime, checkout and Starter data roots must be separate. The command refuses to
adopt an existing directory without its matching private receipt/ownership marker.

The command verifies Docker platform, adds only the canonical
`workspacex-native-sessions` AppArmor profile, confirms enforce mode, pulls the exact
manifest digests and verifies image platform/revision/digest metadata using the
existing release prewarm module. It never changes `docker-default`. An existing
unowned profile is rejected. A rerun can replace this application's profile only after
its own persisted receipt proves prior management and all protected files match their
recorded hashes. Changed certificates, release inputs or hand-edited files fail; they
are not silently replaced. Interrupted unproved AppArmor loading retains the shared
`provision.lock` for explicit inspection.

A successful command returns `readyForProvision: false`, `cloudVerified: false` and
`status: files-ready-ingress-installation-required`. Before provision, the operator
must review and install the generated Nginx include in the intended server's `http`
context, test that server's Nginx configuration, and apply a targeted ingress reload.
The command does not overwrite `/etc/nginx`, enable sites, claim DNS readiness or call
an endpoint before its ingress is installed. Provision still performs actual ECS
identity/role, TLS endpoint and dependent-service verification.

Preparation is separate from the provision SLA and permits up to one hour for image
prewarming. File hashes and receipts permit replay after a pull failure; no image
build occurs. A profile-load uncertainty or mismatched file requires explicit
inspection. Never discard a retained lock or overwrite changed files automatically.

Validation: mock command/filesystem tests cover Starter and production, private files,
exact-source copies, digest prewarm, safe replay, foreign paths and AppArmor profiles,
dirty checkout rejection, Mac rejection, and uncertain policy loading. No Linux host
mutation or cloud operation was performed by these tests; ECS execution remains a
separate acceptance check.

## Provision 执行核心

此模块负责执行纪律，不单独宣称应用安装成功。由实际部署入口提供 preflight → secrets → dependencies → migrate → bootstrap → start → readiness → business-probe 八个动作。Starter 需要在 dependencies 阶段启动 PG/Redis，生产则确认已准备的托管依赖。所有动作都在计时范围内。

- 总预算最多 300 秒，从调用入口开始计算；每步获得统一 AbortSignal 与剩余时间。
- 状态目录要求私有权限 0700，原子独占创建 provision.lock。并发运行明确失败。
- 每次尝试独立 UUID 报告，记录阶段、耗时和固定错误码，不覆盖历史记录，不记录原始异常或凭据。
- 普通阶段失败停止后续步骤，不删除已有用户数据，不自动执行危险回滚。重新运行所有阶段，各业务动作必须自身幂等。
- 超时/取消保留锁，原因是自定义动作可能不响应取消，不能在未知旧任务仍运行时启动新安装。确认旧进程与子进程结束、检查报告后才能由受控恢复流程解除锁；不以 PID 或文件年龄自动判断安全。
- POSIX 子进程执行使用 argv 和 shell:false，不拼 shell；取消时终止进程组。逃离进程组的守护进程不在此保证内，生产动作不得 daemonize，容器生命周期须经专用部署动作控制。
- 密钥引用支持 env: 与 file:。文件必须私有、常规文件、非符号链接、UTF-8 且 <=64KiB。自动密钥使用随机值原子发布，重跑和并发不会轮换已有值，损坏状态拒绝启动。

目前核心包含真实文件锁/报告/子进程/密钥测试。Docker、迁移、管理员初始化、HTTPS/模型/OSS/沙箱的实际动作正由独立工作项接入；本模块测试不能替代这些业务验收。宿主文件系统卡死、进程被强杀或事件循环被同步代码阻塞不能由 JavaScript 定时器提供硬实时保证，目标 Linux 部署命令须保持异步且受外层作业监督。
