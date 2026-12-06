# 消息与共享白板界面

本文件引用 3 张截图，目录下实际 3 张。

工作区顶栏切换在线和本机。在线消息沿用 AppShell 的侧栏和未读角标；侧栏展示找同事、好友和申请以及最近私聊。会话标题显示成员在线状态和当前可执行的好友操作。从私聊或项目发起或加入协作空间，房间可以在 2D 与 3D 间切换，保留白板身份和同步状态。

[桌面原型与实际点击路径](../../../../docs/design/workspace-messaging-mvp/desktop-collaboration-preview.md) · [签核时的界面设计](../../../../docs/design/workspace-messaging-mvp/design-signoff.md#①-界面) · [原型验收记录](../../ui-preview/README.md)

## 原生原型

- [消息、好友申请与私聊](../../ui-preview/workspace-messaging/friends-and-private-chat.png)
- [同一块白板在 3D 讨论室的位置](../../ui-preview/workspace-messaging/shared-3d-board.png)
- [切回同一白板的 Fabric 2D 编辑视图](../../ui-preview/workspace-messaging/shared-2d-board.png)

正式客户端采用现有 Electron 外壳。在线模式保留网站工作台与组织的会话，本机模式借助本机菜单选用离线模型。冷启动时无模型仍能打开工作台。Windows 和 macOS 在各自系统上验收同窗导航、本机模型、好友、私聊和共享房间。
