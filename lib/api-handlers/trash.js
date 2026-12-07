const { requireAuth } = require("../auth");
const { getDrive, rootFolderId, ensureFolderInApp } = require("../drive");
const { InvalidInputError } = require("../configuration");
const { sendDriveError } = require("../drive-error-response");

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_ITEMS = 10000;

async function listChildren(drive, parentId, trashed) {
  const items = [];
  let pageToken;
  do {
    const result = await drive.files.list({
      q: `'${parentId}' in parents and trashed = ${trashed}`,
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,appProperties)"
    });
    items.push(...(result.data.files || []));
    if (items.length > MAX_ITEMS) throw new InvalidInputError(`Sampah dibatasi maksimal ${MAX_ITEMS} item.`);
    pageToken = result.data.nextPageToken;
  } while (pageToken);
  return items;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Metode tidak diizinkan." });
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    const drive = getDrive();
    const rootId = rootFolderId();
    await ensureFolderInApp(drive, rootId, user.role);
    const pending = [{ id: rootId, name: "DriveBox" }];
    const visited = new Set();
    const items = [];
    while (pending.length) {
      const parent = pending.shift();
      if (visited.has(parent.id)) continue;
      visited.add(parent.id);
      const [trashed, active] = await Promise.all([
        listChildren(drive, parent.id, true),
        listChildren(drive, parent.id, false)
      ]);
      for (const item of trashed) {
        if (user.role !== "admin" && item.appProperties?.hiddenFromUser === "true") continue;
        items.push({ ...item, parentName: parent.name });
        if (items.length > MAX_ITEMS) throw new InvalidInputError(`Sampah dibatasi maksimal ${MAX_ITEMS} item.`);
      }
      for (const item of active) {
        if (item.mimeType !== FOLDER_MIME_TYPE) continue;
        if (user.role !== "admin" && item.appProperties?.hiddenFromUser === "true") continue;
        pending.push({ id: item.id, name: item.name });
      }
    }
    items.sort((a, b) => String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")));
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ items });
  } catch (error) {
    return sendDriveError(res, error, "Gagal memuat Sampah Google Drive.", "Google Drive trash listing failed.");
  }
};