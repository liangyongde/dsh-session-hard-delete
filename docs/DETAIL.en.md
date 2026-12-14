# Permanent session delete

Adds a **Delete permanently…** item to the session row menu (right-click, or the row’s “…” button) that removes a session from disk and from the sidebar at once, **without reloading the page**.

## What it does

After you pick the item and confirm, the Host runs these steps in order:

1. **Archive** with `stopActivity: true`, which stops whatever the session is still running: turns, subagents, background jobs and scheduled reminders.
2. **Release the live session**: detach the session and its agent from the Host’s in-memory stores (`detachEntered`), closing the write handle and emitting `session/disposed`. Without this step the log would be gone and the account cleared, yet the row would linger in the sidebar as “ungrouped”.
3. **Delete the log**: remove the whole `~/.dsh/sessions/<workspace-directory>/<session-id>/` directory.
4. **Detach from the workspace record**: call the Workspace registry’s own `detachSession`, which drops the id from that workspace’s `sessionIds`.
5. **Prune the global sets**: remove the id from `archivedSessionIds` and `pinnedSessionIds`.

Steps 2, 4 and 5 go through the Host’s own write paths, so they emit `domain/changed` / `session/disposed`; the sidebar’s Workspace and session feeds update immediately and the row disappears. **Nothing reloads the page, and DSH does not need a restart.**

## Why a session normally only becomes archived

The Workspace registry accounts for session ids in `sessionIds` indefinitely; archiving only adds a marker to `archivedSessionIds` and leaves the account alone. DSH ships no interface for removing that account, so a row whose log was deleted by hand or by an older tool stays visible in its archived state.

## Rows whose log is already gone

If a row’s log no longer exists, pick **Delete permanently…** once more: the Host skips the deletion, releases the live session and detaches the account, and answers with `alreadyGone: true`.

## Usage

1. Install and enable the plugin, then reload the page once (only needed after the first install or a client update).
2. Right-click the session → **Delete permanently…** → confirm.
3. The row disappears as the feed arrives; no reload, no restart, and the session you are working in is untouched.

## Limitations

- **Irreversible**: a deleted log cannot be restored and no longer appears in search.
- The search index (the SQLite cache under `~/.dsh/storages`) may keep stale entries until it is rebuilt.
- Deleting the session that is currently open can leave the main area on an unusable session; switch to another one.
- Only the session log and that session’s account are removed; workspace folders, attachment objects and other sessions are untouched.
- It relies on Host internals (`workspaceRegistry.entities`, `record.sessionIds`, `detachSession`, and `detachEntered` on `sessions`/`agents`). A DSH upgrade that renames them needs a matching plugin update.
