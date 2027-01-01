# 应用发布

日常开发从 `develop` 建分支，PR 合入 `develop`。合并或 push 运行代码检查。日常应用发布由操作者手动运行 GitHub Actions 的 `image-release`。

| 工作流分支 | `environment=auto` 的目标 |
| --- | --- |
| `develop` | DevApp |
| `main` | 中国生产 |
| `main-us` | 美国生产 |

`main` 和 `main-us` 同步已验证的 `develop` 提交。也可显式选择 `devapp`、`cn` 或 `us`，分支决定自动映射及新构建的来源。

## 发布镜像

1. 在 Actions 中打开 `image-release`，选定工作流分支和目标环境。
2. 应用发布使用 `service=all`，并关闭 `build_only`。只构建诊断镜像时可使用 `build_only`。
3. `tag` 留空会按工作流冻结的源码构建新镜像，普通构建标签为 `<run-id>-<run-attempt>`。填写已有不可变标签会跳过构建，使用已发布的镜像集合。将同一已验证版本推广到其他环境时，复用相同的标签和镜像摘要。
4. 从工作流 Summary 读取实际镜像标签，核对目标环境、源提交、镜像摘要及验收结果。按目标环境的备份、迁移、健康检查和失败恢复流程完成验收。

分支规则来源于[项目约定](../../.harness/instructions/project/PROJECT.md)。工作流输入和部署条件见 [image-release.yml](../../.github/workflows/image-release.yml)，环境映射和标签生成见 [registry-images.py](../../scripts/registry-images.py)。

独立的运维入口见 [云部署初始化](deployment-cloud-provision.md) 和 [已有 Compose 主机的镜像替换](deployment-compose-release.md)。合入前检查与定时回归见 [CI 验证](ci-verification.md)。

US 首次安装和发布 Runner 接入见 [US 镜像安装与发布](deployment-us.md)。

## 同机 LiveKit 启动检查

DevApp、CN、US 的完整发布和已有标签发布都先检查主机上的发布程序。仅构建镜像不访问发布主机。合并代码不会更新主机上由 root 管理的程序，默认情况下，未升级的主机会在调用部署命令前报错，当前应用继续运行。

### 仅恢复 DevApp 的已有应用镜像

如果镜像已构建成功，部署因旧版统一程序无法识别 LiveKit 检查参数而中断，可以在确认本次只发布应用后，从包含修复的 `develop` 重新运行 `image-release`。选 `environment=devapp`、`service=all`，填写原有 `tag`，取消 `build_only` 并勾选 `allow_legacy_devapp`。直接重跑原失败任务仍会使用旧版工作流。

此选项默认关闭，仅当解析出的目标是 DevApp、复用已有镜像且检测到旧版统一命令行的确切参数错误时生效。发布摘要会标记 `LiveKit pending`。旧程序仍负责镜像、迁移、就绪和回滚，应用发布成功不代表 LiveKit 可用。新程序照常执行 LiveKit 启动检查。中国和美国生产、新镜像构建、未知的探测异常与实际启动失败不适用此选项。

### 每台已有统一发布主机升级一次

1. 在审核过的提交上手动运行 [Unified release contracts](../../.github/workflows/unified-release-tests.yml)。Linux 容器和发布契约测试通过后，下载对应提交的 `unified-release-worker-<完整 SHA>`。核对工作流 Summary 中的提交和压缩包 SHA-256。通过已有管理员通道将解压出的两个文件放入主机的 root 私有目录，勿使用生产 Runner 的工作区。
2. 在该目录中以 root 身份运行下列命令。将第一行改为本机的 `devapp`、`cn` 或 `us`。安装程序会检查旧的统一入口、主机环境、发布锁及未完成的发布，保留旧版本目录，原子替换启动脚本。此步骤不改 sudoers、不写 LiveKit 密钥、不启动容器。

   ```bash
   environment=devapp
   set -eu
   umask 077
   sha256sum -c SHA256SUMS
   stage=$(mktemp -d /root/wsx-release.XXXXXXXX)
   tar --no-same-owner --no-same-permissions -xzf unified-release.tar.gz -C "$stage"
   /usr/bin/python3 -I -B "$stage/scripts/install-unified-release.py" "$environment"
   /usr/local/bin/workspacex-image-release --check-livekit-support
   ```

3. 确认非特权检查输出 `wsx-unified-livekit-v1`。若提示 `UNIFIED_ENTRY_REQUIRED`，先核对现有入口是否已使用 `unified-release-host.py`。旧版镜像发布程序和缺少主机配置的机器不能用此工具直接升级。受限网络（例如 CN）需在发布前确认镜像来源。可用 Docker 镜像加速或预拉取 [部署模块](../../scripts/unified-release-livekit.py) 中 `IMAGE` 对应的完整摘要。也可以把同一多架构清单按原摘要同步到应用所在私有仓库，在主机 `/srv/workspacex/config/release.json` 中设置 `"livekitMirrorRepository": "livekit-server"`。该字段只接受仓库短名，沿用现有 `registryPrefix` 与主机登录凭据，仍校验同一摘要。仅复制单个架构或同名标签无效。

### 下一次正常发布

- 发布程序在同一把发布锁内完成旧版本核验和迁移计划，随后检查 `127.0.0.1:7880` 的健康响应及 RoomService。健康的已有服务保持原状。仅启动符合受管标记、镜像、挂载与端口约束的已停止容器。无实例才按固定摘要创建 `workspacex-livekit`，并设置 Docker 自动重启。
- 新建实例使用独立的 `/srv/workspacex/config/livekit/livekit.yaml`（root 专用，0600），只读挂载，容器重建沿用原密钥。备份时按密钥管理，不要粘贴到日志、工单或工作流变量中。已有第三方实例仅探测服务和未授权响应，不接管密钥。若使用自定义端口，先让本机默认端口能访问该实例。
- 看到 `stage=livekit status=completed` 才会继续，主机本次发布记录中的 `livekit.json` 记录 `created`、`started` 或 `reused`。镜像拉取、端口冲突、配置异常或就绪失败会中止切换。执行 SQL 迁移后再检查一次，失败则走原有应用恢复流程。恢复旧版本不会依赖 LiveKit，也不会删除独立容器。
- 默认只向主机回环地址发布 HTTP 端口。此步骤不改会议媒体路由、TLS、TURN 或公网防火墙。后续将客户端接入 SFU 时需单独核验[信令及媒体端口](https://docs.livekit.io/transport/self-hosting/ports-firewall/)和跨网音视频。
