/**
 * Client half of the session hard-delete plugin.
 *
 * Adds a "永久删除" entry to the session row menu (the same menu the row's
 * "..." button and right-click open). The entry confirms, asks the Host to
 * remove the stored log and the Workspace account for that session, and then
 * lets the Workspace feed drop the row. Nothing reloads the page: the Host
 * detaches the id through the registry's own mutation, so the sidebar receives
 * the changed Workspace record like any other membership change.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-hard-delete',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { MenuItemButton } = require('@deepseek-ai/dsh-client-ui-primitives');

    const NS = 'sessionHardDelete';
    const ROUTE = '/plugin/dsh-session-hard-delete/delete';

    const en = {
      action: 'Delete permanently…',
      deleting: 'Deleting…',
      confirm: 'Permanently delete “{title}”?\n\nThe session log is removed from disk and the row leaves the list. This cannot be undone.',
      failed: 'Delete failed: {message}',
    };
    const zh = {
      action: '永久删除…',
      deleting: '正在删除…',
      confirm: '确定永久删除“{title}”吗？\n\n会话日志将从磁盘移除，并从列表中摘除。此操作无法撤销。',
      failed: '删除失败：{message}',
    };

    function PurgeMenuItem(props) {
      const { sessionId, displayTitle, useMenuOpenState, t } = props;
      const [, setMenuOpen] = useMenuOpenState();
      const [busy, setBusy] = React.useState(false);

      const run = React.useCallback(async () => {
        if (busy) return;
        setMenuOpen(false);
        if (!window.confirm(t('confirm', { title: displayTitle || sessionId }))) return;
        setBusy(true);
        try {
          const response = await fetch(ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          });
          const result = await response.json().catch(() => null);
          if (!result || result.ok !== true) {
            throw new Error((result && result.error) || `HTTP ${response.status}`);
          }
          // The row is already gone from the Host's Workspace account; the feed
          // publishes that change, so only the button state needs resetting.
          setBusy(false);
        } catch (reason) {
          setBusy(false);
          const message = reason instanceof Error ? reason.message : String(reason);
          window.alert(t('failed', { message }));
        }
      }, [busy, displayTitle, sessionId, setMenuOpen, t]);

      return h(
        MenuItemButton,
        { separatorBefore: true, onSelect: run, 'aria-label': t('action') },
        busy ? t('deleting') : t('action'),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { en, zh }),
          'session-hard-delete: dictionaries',
        );
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.menu.item',
          id: 'session-hard-delete.delete',
          order: 700,
          locale: NS,
        }, PurgeMenuItem));
      },
    };
  },
});
