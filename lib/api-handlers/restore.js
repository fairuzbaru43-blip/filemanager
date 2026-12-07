const { requireAuth } = require("../auth");
const { getDrive, rootFolderId, ensureFolderInApp } = require("../drive");
const { AccessError, InvalidInputError } = require("../configuration");
const { sendDriveError } = require("../drive-error-response");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Metode tidak diizinkan." });
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    const { id } = req.body || {};
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(id) || id === rootFolderId()) {
      throw new InvalidInputError("ID item tidak valid.");
    }
    const drive = getDrive();
    const result = await drive.files.get({
      fileId: id,
      supportsAllDrives: true,
      fields: "id,name,mimeType,parents,trashed,appProperties"
    });
    const item = result.data;
    if (!item.trashed) return res.status(409).json({ error: "Item ini sudah tidak berada di Sampah." });
    if (user.role !== "admin" && item.appProperties?.hiddenFromUser === "true") {
      throw new AccessError("Item ini hanya dapat dipulihkan oleh admin.");
    }
    const parents = item.parents || [];
    let accessibleParent = false;
    for (const parentId of parents) {
      try { await ensureFolderInApp(drive, parentId, user.role); accessibleParent = true; break; }
      catch {}
    }
    if (!accessibleParent) {
      throw new AccessError("Pulihkan folder induknya terlebih dahulu sebelum memulihkan item ini.");
    }
    const restored = await drive.files.update({
      fileId: id,
      supportsAllDrives: true,
      requestBody: { trashed: false },
      fields: "id,name,mimeType,size,modifiedTime,parents"
    });
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ file: restored.data });
  } catch (error) {
    return sendDriveError(res, error, "Gagal memulihkan item dari Sampah.", "Google Drive item restore failed.");
  }
};