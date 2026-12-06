const { requireAuth } = require("../lib/auth");
const { getDrive } = require("../lib/drive");
const { sendDriveError } = require("../lib/drive-error-response");

function toBytes(value) {
  if (value === undefined || value === null || value === "") return null;
  const bytes = Number(value);
  return Number.isFinite(bytes) && bytes >= 0 ? bytes : null;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Metode tidak diizinkan." });
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    const drive = getDrive();
    const result = await drive.about.get({ fields: "storageQuota" });
    const quota = result.data.storageQuota || {};
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      limit: toBytes(quota.limit),
      usage: toBytes(quota.usage),
      usageInDrive: toBytes(quota.usageInDrive),
      usageInDriveTrash: toBytes(quota.usageInDriveTrash)
    });
  } catch (error) {
    return sendDriveError(res, error, "Informasi penyimpanan Drive tidak tersedia.", "Google Drive storage lookup failed.");
  }
};