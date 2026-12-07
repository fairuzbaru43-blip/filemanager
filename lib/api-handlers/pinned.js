const { Redis } = require("@upstash/redis");
const { requireAuth, logAuthError } = require("../auth");
const { getDrive, rootFolderId } = require("../drive");
const { AccessError, ConfigurationError, InvalidInputError } = require("../configuration");
const { sendDriveError } = require("../drive-error-response");

const MAX_PINNED_FOLDERS = 8;
const PIN_ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;
function pinKey(user) {
  return `drivebox:pinned:${encodeURIComponent(user.username)}:${user.role}`;
}
function parseStored(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
async function validateRootFolder(drive) {
  const root = rootFolderId();
  const { data } = await drive.files.get({ fileId: root, supportsAllDrives: true, fields: "id,mimeType,trashed" });
  if (data.trashed || data.mimeType !== "application/vnd.google-apps.folder") {
    throw new ConfigurationError("DRIVE_FOLDER_ID must point to an active Google Drive folder.");
  }
  return root;
}
async function getFolderPath(drive, folderId, role, root) {
  const path = [];
  let current = folderId;
  let folderMeta = null;
  for (let depth = 0; depth < 50 && current !== root; depth++) {
    const { data } = await drive.files.get({
      fileId: current,
      supportsAllDrives: true,
      fields: "id,name,mimeType,parents,trashed,webViewLink,appProperties"
    });
    if (data.trashed || data.mimeType !== "application/vnd.google-apps.folder") {
      throw new AccessError("Pinned folder is no longer available.");
    }
    if (role !== "admin" && data.appProperties?.hiddenFromUser === "true") {
      throw new AccessError("Pinned folder is not available to this account.");
    }
    if (current === folderId) folderMeta = data;
    path.unshift({ id: data.id, name: data.name });
    current = data.parents?.[0];
    if (!current) break;
  }
  if (current !== root) throw new AccessError("Pinned folder is outside the application folder.");
  return { path: [{ id: root, name: "All files" }, ...path], webViewLink: folderMeta?.webViewLink || null };
}
module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "PUT") return res.status(405).json({ error: "Method not allowed." });
  const user = await requireAuth(req, res);
  if (!user) return;
  res.setHeader("Cache-Control", "no-store");
  try {
    const redis = Redis.fromEnv();
    const drive = getDrive();
    const root = await validateRootFolder(drive);
    if (req.method === "GET") {
      const stored = parseStored(await redis.get(pinKey(user)));
      const seen = new Set();
      const candidates = stored.slice(0, MAX_PINNED_FOLDERS).filter(entry => {
        const id = typeof entry === "string" ? entry : entry?.id;
        if (typeof id !== "string" || !PIN_ID_PATTERN.test(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      const canonical = (await Promise.all(candidates.map(async entry => {
        const id = typeof entry === "string" ? entry : entry.id;
        try {
          const folder = await getFolderPath(drive, id, user.role, root);
          return { id, name: folder.path.at(-1).name, path: folder.path, webViewLink: folder.webViewLink };
        } catch (error) {
          if (error instanceof AccessError || error?.code === 404 || error?.response?.status === 404) return null;
          throw error;
        }
      }))).filter(Boolean);
      if (canonical.length !== stored.length) await redis.set(pinKey(user), JSON.stringify(canonical));
      return res.status(200).json({ folders: canonical });
    }

    const requested = req.body?.folders;
    if (!Array.isArray(requested) || requested.length > MAX_PINNED_FOLDERS) {
      return res.status(400).json({ error: `Pin up to ${MAX_PINNED_FOLDERS} folders.` });
    }
    const ids = requested.map(entry => typeof entry === "string" ? entry : entry?.id);
    if (ids.some(id => typeof id !== "string" || !PIN_ID_PATTERN.test(id)) || new Set(ids).size !== ids.length) {
      return res.status(400).json({ error: "Pinned folder list is invalid or contains duplicates." });
    }
    const canonical = [];
    for (const id of ids) {
      
      const folder = await getFolderPath(drive, id, user.role, root);
      canonical.push({ id, name: folder.path.at(-1).name, path: folder.path, webViewLink: folder.webViewLink });
    }
    await redis.set(pinKey(user), JSON.stringify(canonical));
    return res.status(200).json({ folders: canonical });
  } catch (error) {
    if (error instanceof ConfigurationError || error instanceof AccessError || error instanceof InvalidInputError) {
      return sendDriveError(res, error, "Pinned folders could not be updated.", "Pinned folder update failed.");
    }
    if (error?.response?.status || error?.name === "GaxiosError") {
      return sendDriveError(res, error, "Pinned folders could not be updated.", "Pinned folder update failed.");
    }
    logAuthError("Pinned folder storage failed.", error);
    return res.status(503).json({ error: "Pinned folder storage is temporarily unavailable." });
  }
};