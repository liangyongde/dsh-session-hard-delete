# dsh-session-hard-delete

在 [DeepSeek Harness](https://github.com/deepseek-ai/dsh) 里永久删除会话：把会话日志从磁盘移除，并把该行从侧栏列表中摘掉，全程不刷新页面。

[English](README.md)

DSH 只归档不删除：归档只是把行藏起来，日志仍留在磁盘，工作区注册表也一直给该会话 id 记账。本插件补上这项“带外”删除，并且走宿主自身的写路径。

## 它做什么

在会话行菜单（右键会话，或该行的“…”按钮）里加入 **永久删除…**。确认后 Host 依次：

1. 以 `stopActivity: true` 归档，停掉仍在跑的回合、子智能体、后台任务与提醒；
2. 释放活动会话及其 agent，在日志消失前关闭写句柄；
3. 删除 `~/.dsh/sessions/<工作区目录>/<会话 id>/`；
4. 从工作区注册表的 `sessionIds` 里摘掉该 id（`detachSession`）；
5. 把该 id 从归档集合与置顶集合中剔除。

后三步都走注册表与会话存储自身的 mutation，所以侧栏收到的是正常的推送更新，行自己就消失了。不刷新、不重启。

## 环境要求

- DSH `^0.3.0-rc.1`，Web 客户端。
- 客户端部分注册到 `sidebar.workspaces.session.menu.item` 槽位，依赖应用自带的 `@deepseek-ai/dsh-client-ui-workspace`。

## 安装

在插件市场里搜索 `dsh-session-hard-delete`，或：

```bash
dsh plugin add dsh-session-hard-delete
```

安装后刷新一次页面让客户端包加载，并在 **插件** 里确认该行已启用。

## 限制

- 删除不可撤销；搜索索引可能保留旧条目，直到重建。
- 若删的正是当前打开的会话，主区域可能停在一个不可用会话上，切到其他会话即可。
- 依赖宿主内部结构（`workspaceRegistry.entities` / `record.sessionIds` / `detachSession`，以及 `sessions`、`agents` 的 `detachEntered`）。DSH 升级若改名，需要同步更新插件。

详细说明：[docs/DETAIL.md](docs/DETAIL.md)（中文）· [docs/DETAIL.en.md](docs/DETAIL.en.md)（English）。

## 许可

MIT
