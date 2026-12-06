const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { AccessError, ConfigurationError, InvalidInputError } = require("../lib/configuration");

const rootId = "root-folder-123";
let user = { username: "alice", role: "user" };
const stored = new Map();
const redis = {
  async get(key) { const value = stored.get(key); return value ? JSON.parse(value) : null; },
  async set(key, value) { stored.set(key, value); return "OK"; }
};
class MockRedis {}
MockRedis.fromEnv = () => redis;
const drive = {
  files: {
    async get({ fileId }) {
      if (fileId === rootId) return { data: { id: rootId, name: "Root", mimeType: "application/vnd.google-apps.folder", parents: [] } };
      return { data: { id: fileId, name: `Name ${fileId}`, mimeType: "application/vnd.google-apps.folder", parents: [rootId], webViewLink: `https://drive.google.com/drive/folders/${fileId}`, appProperties: fileId === "private-folder-123" ? { hiddenFromUser: "true" } : {} } };
    }
  }
};
const authMock = {
  async requireAuth(_req, _res) { return user; },
  logAuthError() {}
};
const driveMock = {
  getDrive() { return drive; },
  rootFolderId() { return rootId; },
  async ensureFolderInApp(_drive, id) {
    if (id === "private-folder-123") throw new AccessError("Folder is not accessible.");
    return true;
  }
};
const responseMock = {
  sendDriveError(res, error) { return res.status(error instanceof AccessError ? 403 : 500).json({ error: error.message }); }
};
const originalLoad = Module._load;
let handler;
Module._load = function (request, parent, isMain) {
  if (request === "@upstash/redis") return { Redis: MockRedis };
  if (request === "../lib/auth" && parent?.filename.endsWith("api\\pinned.js")) return authMock;
  if (request === "../lib/drive" && parent?.filename.endsWith("api\\pinned.js")) return driveMock;
  if (request === "../lib/configuration" && parent?.filename.endsWith("api\\pinned.js")) return { AccessError, ConfigurationError, InvalidInputError };
  if (request === "../lib/drive-error-response" && parent?.filename.endsWith("api\\pinned.js")) return responseMock;
  return originalLoad.call(this, request, parent, isMain);
};
try { handler = require("../lib/api-handlers/pinned"); }
finally { Module._load = originalLoad; }

function response() {
  return {
    headers: {}, statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test("pinned folders persist in account-specific order and include canonical Drive paths", async () => {
  stored.clear();
  user = { username: "alice", role: "user" };
  const save = response();
  await handler({ method: "PUT", body: { folders: ["folder-one-123", "folder-two-123"] } }, save);
  assert.equal(save.statusCode, 200);
  assert.deepEqual(save.body.folders.map(folder => folder.id), ["folder-one-123", "folder-two-123"]);
  assert.equal(save.body.folders[0].path[0].id, rootId);
  assert.equal(save.body.folders[0].webViewLink, "https://drive.google.com/drive/folders/folder-one-123");

  const load = response();
  await handler({ method: "GET" }, load);
  assert.deepEqual(load.body.folders.map(folder => folder.id), ["folder-one-123", "folder-two-123"]);

  user = { username: "bob", role: "user" };
  const isolated = response();
  await handler({ method: "GET" }, isolated);
  assert.deepEqual(isolated.body.folders, []);
});

test("pinned folders enforce the eight-folder limit and access checks", async () => {
  const tooMany = response();
  const folders = Array.from({ length: 9 }, (_, index) => `folder-item-${index}-123`);
  await handler({ method: "PUT", body: { folders } }, tooMany);
  assert.equal(tooMany.statusCode, 400);

  const forbidden = response();
  await handler({ method: "PUT", body: { folders: ["private-folder-123"] } }, forbidden);
  assert.equal(forbidden.statusCode, 403);
});