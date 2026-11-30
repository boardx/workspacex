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
