# 中国环境发布与专用操作索引

日常应用镜像发布从 [应用发布](deployment-release.md) 进入。选择 CN 目标，按需要复用不可变镜像标签，或从所选分支冻结的提交构建。以当前 [发布工作流](../../.github/workflows/image-release.yml) 的实际参数和验证结果为准。

| 用途 | 对应入口 |
| --- | --- |
| 主机及云配置 | [云部署配置](deployment-cloud-provision.md)、[云主机准备](deployment-cloud-host.md)、[OSS](deployment-cloud-storage.md) |
| 已审查的专用交付与恢复 | [持续发布入口](../operations/cn-release-entry/README.md)、[持久化运行时打包](../operations/cn-release-entry/linux-runtime-package.md)、[恢复驱动](../operations/cn-release-entry/recovery-driver.md) |
| 平台内容同步 | [确定性平台内容发布契约](../operations/cn-content-sync/README.md) |
| 历史发布、旧路由与结构迁移 | [旧 GitHub 晋级流程](../deployment/cn-production-github-release.md)、[历史标签路由事件](../operations/tag-schema-release.md)、[结构升级记录](../operations/cn-schema-release-policy.md) |

专用发布合同及历史记录中的提交、运行、批准和摘要仅适用于对应候选。发布配方以原路径及内容摘要定位输入，索引链接到原件。
