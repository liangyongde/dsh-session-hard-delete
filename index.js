/**
 * Host half of the session hard-delete plugin.
 *
 * DSH has no session-deletion interface on purpose: the persistence seam
 * documents pruning as out-of-band backend maintenance, and the Workspace
 * registry keeps its session account forever (archiving only hides a row).
 * This plugin performs that out-of-band work:
 *
 *   1. archive the session, which stops its running work;
 *   2. remove its stored log directory;
 *   3. detach the id from its Workspace record so the row leaves the list;
 *   4. drop the id from the archived and pinned sets.
 *
 * Step 3 uses the registry's own `detachSession` mutation, so the change is
 * durable and reaches the sidebar through the normal Workspace feed.
 */
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROUTE = '/plugin/dsh-session-hard-delete/delete';
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{5,80}$/;
const MAX_BODY_BYTES = 4096;

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

export function sessionsRoot() {
  return path.join(os.homedir(), '.dsh', 'sessions');
}

/** Archive first so running work stops before its log disappears. */
export async function archiveQuietly(ctx, sessionId) {
  const registry = ctx.get('workspaceRegistry');
  if (registry === undefined) return false;
  try {
    await registry.archiveSession(sessionId, { stopActivity: true });
    return true;
  } catch {
    return false;
  }
}

export async function removeStoredLog(sessionId) {
  const root = sessionsRoot();
  let entries;
  try {
    entries = await fsp.readdir(root);
  } catch {
    throw new Error(`Session storage directory not found: ${root}`);
  }
  const removed = [];
  for (const entry of entries) {
    const target = path.join(root, entry, sessionId);
    let stat;
    try {
      stat = await fsp.stat(target);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    await fsp.rm(target, { recursive: true, force: true });
    removed.push(target);
  }
  if (removed.length === 0) throw new Error('No stored log found for this session; it may already be deleted');
  return removed;
}

/**
 * Drop a live session and its agent from the Host's in-memory stores.
 *
 * A session that is still live keeps showing under "未分组" even after its log
 * and Workspace account are gone, because the session catalog is served from
 * these stores. Detaching the entered entries closes the write handle and emits
 * the paired disposal, so nothing can rewrite the log we are about to delete.
 */
export function disposeLive(ctx, sessionId) {
  const result = { agentDisposed: false, sessionDisposed: false };
  const agents = ctx.get('agents');
  try {
    const entry = agents?.store?.get?.(sessionId);
    if (entry !== undefined && entry !== null && typeof agents.detachEntered === 'function') {
      agents.detachEntered(entry);
      result.agentDisposed = true;
    }
  } catch {
    /* keep going: a failed agent detach must not block the purge */
  }
  const sessions = ctx.get('sessions');
  try {
    const entry = sessions?.store?.get?.(sessionId);
    if (entry !== undefined && entry !== null && typeof sessions.detachEntered === 'function') {
      sessions.detachEntered(entry);
      result.sessionDisposed = true;
    }
  } catch {
    /* keep going */
  }
  return result;
}

/**
 * Remove the session id from the Workspace account and from the global
 * archived/pinned sets. Returns which parts actually changed.
 */
export async function detachFromRegistry(ctx, sessionId) {
  const registry = ctx.get('workspaceRegistry');
  const result = { detached: false, pruned: false };
  if (registry === undefined) return result;

  const entities = registry.entities;
  if (entities !== null && typeof entities === 'object' && typeof entities.values === 'function') {
    for (const entity of entities.values()) {
      const ids = entity?.record?.sessionIds;
      if (!Array.isArray(ids) || !ids.includes(sessionId)) continue;
      if (typeof entity.detachSession !== 'function') continue;
      await entity.detachSession(sessionId);
      result.detached = true;
      break;
    }
  }

  const state = registry.state;
  const archived = Array.isArray(state?.archivedSessionIds) ? state.archivedSessionIds : [];
  const pinned = Array.isArray(state?.pinnedSessionIds) ? state.pinnedSessionIds : [];
  const nextArchived = archived.filter((id) => id !== sessionId);
  const nextPinned = pinned.filter((id) => id !== sessionId);
  if (nextArchived.length !== archived.length || nextPinned.length !== pinned.length) {
    if (typeof registry.setState === 'function') {
      await registry.setState({ ...state, archivedSessionIds: nextArchived, pinnedSessionIds: nextPinned });
      result.pruned = true;
    }
  }
  return result;
}

/** Read-only inspection of one session's registry account, used for diagnosis. */
function inspectRegistry(ctx, sessionId) {
  const registry = ctx.get('workspaceRegistry');
  const result = { registry: registry !== undefined, accounted: false, hasDetach: false, archived: false, pinned: false, live: false, agent: false };
  if (registry !== undefined) {
    const entities = registry.entities;
    if (entities !== null && typeof entities === 'object' && typeof entities.values === 'function') {
      for (const entity of entities.values()) {
        const ids = entity?.record?.sessionIds;
        if (!Array.isArray(ids) || !ids.includes(sessionId)) continue;
        result.accounted = true;
        result.hasDetach = typeof entity.detachSession === 'function';
        break;
      }
    }
    const state = registry.state;
    if (Array.isArray(state?.archivedSessionIds)) result.archived = state.archivedSessionIds.includes(sessionId);
    if (Array.isArray(state?.pinnedSessionIds)) result.pinned = state.pinnedSessionIds.includes(sessionId);
  }
  const sessions = ctx.get('sessions');
  if (sessions !== undefined && typeof sessions.get === 'function') result.live = sessions.get(sessionId) !== undefined;
  const agents = ctx.get('agents');
  if (agents !== undefined && typeof agents.get === 'function') result.agent = agents.get(sessionId) !== undefined;
  return result;
}

async function handlePurge(ctx, req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'method not allowed' });
    return;
  }
  let body;
  try {
    const raw = await readBody(req);
    body = JSON.parse(raw || '{}');
  } catch (error) {
    sendJson(res, 400, { ok: false, error: `Cannot parse the request: ${error instanceof Error ? error.message : String(error)}` });
    return;
  }
  const sessionId = body.sessionId;
  if (typeof sessionId !== 'string' || !ID_PATTERN.test(sessionId)) {
    sendJson(res, 400, { ok: false, error: 'Invalid session id' });
    return;
  }

  if (body.dryRun === true) {
    const registry = ctx.get('workspaceRegistry');
    const debug = { registryKeys: [], entityCount: 0, entityShape: null };
    if (registry !== undefined && registry !== null) {
      debug.registryKeys = Object.keys(registry).slice(0, 20);
      const entities = registry.entities;
      if (entities !== null && typeof entities === 'object') {
        debug.entityCount = typeof entities.size === 'number' ? entities.size : -1;
        const first = typeof entities.values === 'function' ? entities.values().next().value : undefined;
        if (first !== undefined) {
          debug.entityShape = {
            keys: Object.keys(first).slice(0, 20),
            hasRecord: first.record !== undefined,
            recordKeys: first.record !== undefined && first.record !== null ? Object.keys(first.record).slice(0, 20) : null,
            sessionSample: Array.isArray(first.record?.sessionIds) ? first.record.sessionIds.slice(0, 3) : null,
          };
        }
      }
    }
    sendJson(res, 200, { ok: true, dryRun: true, ...inspectRegistry(ctx, sessionId), debug });
    return;
  }

  const archived = await archiveQuietly(ctx, sessionId);

  const disposed = disposeLive(ctx, sessionId);

  let removed = [];
  let logError = null;
  try {
    removed = await removeStoredLog(sessionId);
  } catch (error) {
    logError = error instanceof Error ? error.message : String(error);
  }

  let detached = false;
  let pruned = false;
  let detachError = null;
  try {
    const outcome = await detachFromRegistry(ctx, sessionId);
    detached = outcome.detached;
    pruned = outcome.pruned;
  } catch (error) {
    detachError = error instanceof Error ? error.message : String(error);
  }

  const cleanedLive = disposed.agentDisposed || disposed.sessionDisposed;
  // A row whose log is already gone (for example one purged before this
  // version) still needs its Workspace account removed.
  if (logError !== null && !detached && !cleanedLive) {
    sendJson(res, 404, { ok: false, archived, removed: 0, error: logError });
    return;
  }

  sendJson(res, detachError === null ? 200 : 500, {
    ok: detachError === null,
    archived,
    detached,
    pruned,
    removed: removed.length,
    alreadyGone: logError !== null,
    ...disposed,
    ...(detachError === null ? {} : { error: `The log was removed, but detaching the row failed: ${detachError}` }),
  });
}

export const inject = ['webServer'];

export function apply(ctx) {
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: ROUTE,
      handler: (req, res) => handlePurge(ctx, req, res),
    }),
    'session-hard-delete: delete route',
  );
}
