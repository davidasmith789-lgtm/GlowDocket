import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { collectSyncableState, ensureCloudSnapshot, readAccountRefresh } from "../src/cloudSync.js";

test("background refresh skips pending saves and unchanged or older revisions", async () => {
  const status = { busy: true, revision: 4, snapshot: {} };
  const read = (load) => readAccountRefresh(load, () => ({ ...status }));
  assert.equal(await read(() => assert.fail("read during debounce")), null);
  status.busy = false;
  for (const revision of [3, 4]) assert.equal(await read(async () => ({ revision })), null);
  assert.deepEqual(await read(async () => ({ revision: 5 })), { revision: 5 });
});

test("a click, save or account change during a refresh wins over the response", async () => {
  for (const change of [{ snapshot: {} }, { busy: true }, { revision: 5 }]) {
    const status = { busy: false, revision: 4, snapshot: {} };
    const refresh = readAccountRefresh(async () => ({ revision: 6 }), () => ({ ...status }));
    Object.assign(status, change);
    assert.equal(await refresh, null);
  }
});

const emptyState = (workspaceLayout = {}) => collectSyncableState({
  tasks: [],
  courses: ["Other"],
  courseColors: {},
  userSettings: {},
  checklists: [],
  workspaceLayout,
  displayName: "Student",
});

test("a new authenticated account creates exactly one initial snapshot after no row is found", async () => {
  const calls = [];
  const local = emptyState();
  const result = await ensureCloudSnapshot({}, "authenticated-user-id", local, {
    load: async (_client, userId) => { calls.push(["load", userId]); return null; },
    create: async (_client, userId, state) => { calls.push(["create", userId, state]); return { revision: 1, updated_at: "2026-07-15T12:00:00Z" }; },
  });
  assert.deepEqual(calls.map(([operation, userId]) => [operation, userId]), [["load", "authenticated-user-id"], ["create", "authenticated-user-id"]]);
  assert.equal(result.created, true);
  assert.equal(result.snapshot.revision, 1);
  assert.deepEqual(calls[1][2], local);
});

test("an existing account loads its snapshot without attempting another insert", async () => {
  let creates = 0;
  const existing = { state: emptyState(), revision: 8, updatedAt: "2026-07-15T12:00:00Z" };
  const result = await ensureCloudSnapshot({}, "existing-user", emptyState(), {
    load: async () => existing,
    create: async () => { creates += 1; },
  });
  assert.equal(result.created, false);
  assert.strictEqual(result.snapshot, existing);
  assert.equal(creates, 0);
});

test("a widget-only default state is valid for initial snapshot creation", async () => {
  const workspace = { desktop: { dashboard: [{ id: "recommended-1", type: "recommended", x: 0, y: 0, width: 320, height: 260 }] }, mobile: {}, collapsed: {}, locked: { desktop: true, mobile: false } };
  let uploaded;
  await ensureCloudSnapshot({}, "new-user", emptyState(workspace), {
    load: async () => null,
    create: async (_client, _userId, state) => { uploaded = state; return { revision: 1, updated_at: "2026-07-15T12:00:00Z" }; },
  });
  assert.deepEqual(uploaded.workspaceLayout, workspace);
});

test("initial request failures are surfaced to the caller", async () => {
  const failure = new Error("request failed");
  await assert.rejects(() => ensureCloudSnapshot({}, "new-user", emptyState(), { load: async () => { throw failure; } }), failure);
});

test("invalid local preparation does not report that a cloud request was attempted", async () => {
  let requestStage = "";
  await assert.rejects(() => ensureCloudSnapshot({}, "new-user", { tasks: "invalid" }, {
    onRequest: (stage) => { requestStage = stage; },
    load: async () => null,
  }), /invalid/i);
  assert.equal(requestStage, "");
});

test("Retry reruns hydration instead of exiting through the post-hydration save guard", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /const retryCloudSync = \(\) => \{[\s\S]*?setSyncRetryNonce\(\(value\) => value \+ 1\);/);
  assert.match(app, /\}, \[currentUser, accountMode, syncRetryNonce, settingsStorageKey\]\);/);
  assert.match(app, /syncStatus === "failed"[^\n]+onClick=\{retryCloudSync\}>Retry/);
});

test("signed-in devices refresh account data while open and when revisited", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /setInterval\(refreshFromAccount, 15000\)/);
  assert.match(app, /addEventListener\("focus", refreshFromAccount\)/);
  assert.match(app, /addEventListener\("visibilitychange", handleVisibilityChange\)/);
  assert.match(app, /setSyncRetryNonce\(\(value\) => value \+ 1\)/);
});

test("email confirmation is not part of snapshot ownership or initialization", async () => {
  const cloudSync = await readFile(new URL("../src/cloudSync.js", import.meta.url), "utf8");
  assert.doesNotMatch(cloudSync, /email_confirmed|emailConfirmed|confirmed_at/);
  assert.match(cloudSync, /user_id: userId/);
});

test("launch reconciliation uses the protected account identity merge", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /await reconcileCloudAccountIdentities\(client, local\)/);
  assert.match(app, /const selected = \{ \.\.\.cloud\.state, workspaceLayout: local\?\.workspaceLayout \|\| \{\} \}/);
  assert.match(app, /Use another device’s data/);
  assert.match(app, /Keep this device’s data/);
  assert.match(app, /Decide later/);
});
