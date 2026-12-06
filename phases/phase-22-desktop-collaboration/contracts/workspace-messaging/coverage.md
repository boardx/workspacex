# 界面与用例覆盖

| 行键 | 界面入口 | API 操作 | 验证 |
|---|---|---|---|
| V1 | 找同事、好友列表、会话标题 | `listColleagues`、`presence` | 双账号、空闲、多标签页、切组织 |
| V2 | 好友和申请、成员私聊标题 | `listFriends`、`requestFriend`、`resolveFriendRequest` | 双账号以及越权、重试和版本冲突 |
| V3 | 消息侧栏、私聊正文、未读角标 | `openDirectRoom`、`sendMessage`、`listMessages`、`markRead` | 唯一会话、服务持久化、补拉、重复回执、未读竞态 |
| V4 | 项目、会话邀请、2D 与 3D 视图 | `createCollaborationRoom`、`joinCollaborationRoom`、既有 whiteboard 契约 | 同一板 ID、跨视图双向编辑与权限失效 |

V1 至 V4 分别对应 [用例 UC-COM-01 至 UC-COM-04](usecases.md)。客户端同窗、模型选型及两平台打包调用现有 WorkspaceX 接口，由各自的可执行验收覆盖。
