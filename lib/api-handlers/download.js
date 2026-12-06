const { requireAuth } = require("../auth");
const { getDrive, driveRequest, ensureFileInApp } = require("../drive");
const { sendDriveError } = require("../drive-error-response");
const { pipeline } = require("node:stream");

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const PREVIEWABLE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif"]);

const exportsByMimeType = {
  "application/vnd.google-apps.document": { mimeType: "application/pdf", extension: ".pdf" },
  "application/vnd.google-apps.spreadsheet": {
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: ".xlsx"
  },
  "application/vnd.google-apps.presentation": {
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extension: ".pptx"
  },
  "application/vnd.google-apps.drawing": { mimeType: "application/pdf", extension: ".pdf" }
};

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Metode tidak diizinkan." });
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    const id = req.query.id;
    if (typeof id !== "string" || !id) return res.status(400).json({ error: "ID file atau folder wajib diisi." });
    const drive = getDrive();
    const meta = await ensureFileInApp(drive, id, user.role);
    const thumbnailPreview = req.query.thumbnail === "1";
    const inlinePreview = req.query.preview === "1" || thumbnailPreview;
    if (inlinePreview && !PREVIEWABLE_IMAGE_TYPES.has(meta.mimeType)) {
      return res.status(415).json({ error: "Pratinjau hanya tersedia untuk file gambar yang didukung." });
    }
    if (meta.mimeType === FOLDER_MIME_TYPE) {
      return res.status(400).json({ error: "Unduhan folder tidak tersedia. Unduh file satu per satu." });
    }
    const exportFormat = exportsByMimeType[meta.mimeType];
    if (meta.mimeType.startsWith("application/vnd.google-apps.") && !exportFormat) {
      return res.status(415).json({ error: "Jenis file Google ini harus diunduh dari Google Drive." });
    }
    if (thumbnailPreview) {
      if (!meta.thumbnailLink) return res.status(404).json({ error: "Google Drive belum menyediakan thumbnail untuk gambar ini." });
      const thumbnailUrl = new URL(meta.thumbnailLink);
      if (thumbnailUrl.protocol !== "https:" ||
          !(thumbnailUrl.hostname === "drive.google.com" || thumbnailUrl.hostname.endsWith(".googleusercontent.com"))) {
        return res.status(502).json({ error: "URL thumbnail Google Drive tidak valid." });
      }
      const thumbnail = await driveRequest(drive, { url: thumbnailUrl.href, responseType: "arraybuffer" });
      const data = thumbnail.data;
      const image = Buffer.isBuffer(data)
        ? data
        : ArrayBuffer.isView(data)
          ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
          : data instanceof ArrayBuffer
            ? Buffer.from(data)
            : Buffer.from(data || []);
      const headers = thumbnail.headers;
      const rawImageType = typeof headers?.get === "function"
        ? headers.get("content-type")
        : headers?.["content-type"] || headers?.["Content-Type"];
      const imageType = String(rawImageType || "").split(";")[0].toLowerCase();
      if (!image.length || image.length > 4 * 1024 * 1024 || !PREVIEWABLE_IMAGE_TYPES.has(imageType)) {
        return res.status(502).json({ error: "Google Drive mengembalikan thumbnail gambar yang tidak valid." });
      }
      res.setHeader("Content-Type", imageType);
      res.setHeader("Content-Length", String(image.length));
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("Content-Disposition", "inline");
      return res.status(200).end(image);
    }
    const result = exportFormat
      ? await drive.files.export({ fileId: id, mimeType: exportFormat.mimeType }, { responseType: "stream" })
      : await drive.files.get({ fileId: id, supportsAllDrives: true, alt: "media" }, { responseType: "stream" });
    const originalName = String(meta.name || "download");
    const name = exportFormat && !originalName.toLowerCase().endsWith(exportFormat.extension)
      ? `${originalName}${exportFormat.extension}`
      : originalName;
    const safeName = String(name).replace(/["\r\n]/g, "_");
    res.setHeader("Content-Type", exportFormat?.mimeType || meta.mimeType || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    const disposition = inlinePreview ? "inline" : "attachment";
    res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    pipeline(result.data, res, error => {
      if (!error || req.aborted || error.code === "ERR_STREAM_PREMATURE_CLOSE") return;
      console.error("DriveBox file stream failed.", {
        errorType: error.name || "Error",
        code: error.code || "unknown"
      });
    });
  } catch (e) {
    return sendDriveError(res, e, "Gagal mengunduh file.", "Google Drive file download failed.");
  }
};
