# dsh-session-hard-delete

Permanently delete a session in [DeepSeek Harness](https://github.com/deepseek-ai/dsh): removes its stored log and drops its row from the sidebar, without reloading the page.

[中文说明](README.zh.md)

DSH archives sessions but never deletes them: archiving hides a row and leaves the log on disk, and the Workspace registry keeps the session id accounted for good. This plugin performs that out-of-band deletion, through the Host’s own write paths.

## What it does

Adds **Delete permanently…** to the session row menu (right-click a session, or use its “…” button). After you confirm, the Host:

1. archives the session with `stopActivity: true`, stopping running turns, subagents, background jobs and reminders;
2. detaches the live session and its agent, closing the write handle before the log disappears;
3. deletes `~/.dsh/sessions/<workspace-directory>/<session-id>/`;
4. detaches the id from the Workspace registry record (`detachSession`);
5. prunes the id from the archived and pinned sets.

The last three steps use the registry’s and the session store’s own mutations, so the sidebar receives normal feed updates and the row disappears on its own. No reload, no restart.

## Requirements

- DSH `^0.3.0-rc.1` with the web client.
- The client half registers into the `sidebar.workspaces.session.menu.item` slot and needs `@deepseek-ai/dsh-client-ui-workspace`, which the app provides.

## Install

From the plugin market (search `dsh-session-hard-delete`), or:

```bash
dsh plugin add dsh-session-hard-delete
```

Then reload the page once so the client bundle loads, and check the plugin row in **Plugins**.

## Limitations

- Deletion is irreversible, and the search index may keep stale entries until it is rebuilt.
- Deleting the session you currently have open can leave the main area on an unusable session; switch to another one.
- It depends on Host internals (`workspaceRegistry.entities` / `record.sessionIds` / `detachSession`, `detachEntered` on `sessions` and `agents`). A DSH release that renames them needs a matching plugin update.

Full details: [docs/DETAIL.en.md](docs/DETAIL.en.md) (English) · [docs/DETAIL.md](docs/DETAIL.md) (中文).

## License

MIT
