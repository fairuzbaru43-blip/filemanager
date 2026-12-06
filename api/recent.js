const { requireAuth } = require("../lib/auth");
const { getDrive, rootFolderId, ensureFolderInApp } = require("../lib/drive");
const { sendDriveError } = require("../lib/drive-error-response");

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed." });
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    if (req.query.parentId !== undefined && typeof req.query.parentId !== "string") {
      return res.status(400).json({ error: "Invalid folder ID." });
    }
    const parentId = typeof req.query.parentId === "string" ? req.query.parentId : rootFolderId();
    const requestedLimit = req.query.limit === undefined ? 5 : Number(req.query.limit);
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
      return res.status(400).json({ error: "Invalid history limit." });
    }
    const drive = getDrive();
    await ensureFolderInApp(drive, parentId, user.role);
    const result = await drive.files.list({
      q: `'${parentId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
      pageSize: requestedLimit,
      orderBy: "modifiedTime desc",
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: "files(id,name,mimeType,size,modifiedTime,webViewLink)"
    });
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ files: result.data.files || [] });
  } catch (error) {
    return sendDriveError(res, error, "Could not load recent Drive files.", "Google Drive recent files lookup failed.");
  }
};