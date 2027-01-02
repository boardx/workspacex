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

## 发布程序升级

DevApp、CN、US 共用同一个发布程序。完整发布和复用标签发布都会先以 Runner 身份运行 `/usr/local/bin/workspacex-image-release --check-release-support`。预期输出为 `wsx-unified-release-v2`。仅构建镜像不访问发布主机。旧入口无法通过检查时，工作流在调用特权命令前停止，原应用继续运行。

### 每台已有统一发布主机升级一次

1. 在审核过的提交上手动运行 [Unified release contracts](../../.github/workflows/unified-release-tests.yml)。发布契约和 PostgreSQL 事务测试通过后，下载对应提交的 `unified-release-worker-<完整 SHA>`。核对工作流 Summary 中的提交和压缩包 SHA-256。通过已有管理员通道将解压出的两个文件放入主机的 root 私有目录，勿使用生产 Runner 的工作区。
2. 在该目录中以 root 身份运行下列命令。将第一行改为本机的 `devapp`、`cn` 或 `us`。安装程序会检查旧的统一入口、主机环境、发布锁及未完成的发布，保留旧版本目录，原子替换启动脚本。此步骤不改 sudoers、不启动容器。

   ```bash
   environment=devapp
   set -eu
   umask 077
   sha256sum -c SHA256SUMS
   stage=$(mktemp -d /root/wsx-release.XXXXXXXX)
   tar --no-same-owner --no-same-permissions -xzf unified-release.tar.gz -C "$stage"
   /usr/bin/python3 -I -B "$stage/scripts/install-unified-release.py" "$environment"
   /usr/local/bin/workspacex-image-release --check-release-support
   ```

3. 用 Runner 身份复查上述版本。若提示 `UNIFIED_ENTRY_REQUIRED`，核对现有入口是否已使用 `unified-release-host.py`。旧版镜像发布程序和缺少主机配置的机器不能用此工具直接升级。发布程序不再安装、启动或探测本地媒体服务。已有独立容器及其数据需要单独核实归属，升级不会删除它们。

### 更换 DevApp 主机

确认旧主机不再接单，检查新机的挂载、Runner 服务、部署锁以及配置文件。使用 ECS 身份拉取镜像时，在发布锁内备份并更新 `/srv/workspacex/config/release.json` 的 `ecsAuth.ecsInstanceId`，核实原 RAM 角色和镜像仓库登录。保留已有的 `versions.json` 和数据库备份。

先检查源站 HTTPS 和 `/api/healthz`，再核对代理源站和公网健康状态。复用故障前最后成功的完整镜像标签运行 `image-release`。对照任务的 Runner、主机发布回执和公网 `/.well-known/workspacex-deployment` 中的 `deploymentMarker`，确认运行的是该标签对应的提交。镜像版本验证不覆盖备份时间之后的业务数据。
