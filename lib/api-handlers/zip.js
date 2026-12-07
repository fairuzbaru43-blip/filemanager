const { requireAuth } = require("../auth");
const { getDrive, ensureFileInApp, ensureFolderInApp } = require("../drive");
const { InvalidInputError } = require("../configuration");
const { sendDriveError } = require("../drive-error-response");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream");
const { crc32 } = require("node:zlib");

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_ARCHIVE_ENTRIES = 10000;
const MAX_FOLDER_DEPTH = 30;
const MAX_ZIP32_SIZE = 0xffffffff;
const exportTypes = {
  "application/vnd.google-apps.document": { mimeType: "application/pdf", extension: ".pdf" },
  "application/vnd.google-apps.spreadsheet": { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extension: ".xlsx" },
  "application/vnd.google-apps.presentation": { mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extension: ".pptx" },
  "application/vnd.google-apps.drawing": { mimeType: "application/pdf", extension: ".pdf" }
};

function safeName(value) {
  const name = String(value || "file").replace(/[\\/\0-\x1f\x7f]/g, "_").trim();
  return !name || /^\.+$/.test(name) ? "_" : name;
}

async function collectFolder(drive, folderId, prefix, role, entries, depth) {
  if (depth > MAX_FOLDER_DEPTH) throw new InvalidInputError(`ZIP dibatasi sampai kedalaman folder ${MAX_FOLDER_DEPTH}.`);
  let pageToken;
  do {
    const result = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: "nextPageToken,files(id,name,mimeType,size,appProperties)"
    });
    const children = result.data.files || [];
    for (const child of children) {
      if (role !== "admin" && child.appProperties?.hiddenFromUser === "true") continue;
      const name = safeName(child.name);
      if (child.mimeType === FOLDER_MIME_TYPE) {
        entries.push({ name: `${prefix}${name}/`, directory: true });
        if (entries.length > MAX_ARCHIVE_ENTRIES) throw new InvalidInputError(`ZIP dibatasi maksimal ${MAX_ARCHIVE_ENTRIES} item.`);
        await collectFolder(drive, child.id, `${prefix}${name}/`, role, entries, depth + 1);
      } else {
        const exportType = exportTypes[child.mimeType];
        if (child.mimeType?.startsWith("application/vnd.google-apps.") && !exportType) {
          throw new InvalidInputError(`File Google "${name}" belum didukung untuk ZIP.`);
        }
        const outputName = exportType && !name.toLowerCase().endsWith(exportType.extension)
          ? `${name}${exportType.extension}`
          : name;
        entries.push({ id: child.id, mimeType: child.mimeType, exportType, name: `${prefix}${outputName}` });
        if (entries.length > MAX_ARCHIVE_ENTRIES) throw new InvalidInputError(`ZIP dibatasi maksimal ${MAX_ARCHIVE_ENTRIES} item.`);
      }
    }
    pageToken = result.data.nextPageToken;
  } while (pageToken);
}

function dosTimestamp(date = new Date()) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function localHeader(name, timestamp) {
  const buffer = Buffer.alloc(30 + name.length);
  buffer.writeUInt32LE(0x04034b50, 0);
  buffer.writeUInt16LE(20, 4);
  buffer.writeUInt16LE(0x0808, 6); // UTF-8 names and trailing data descriptor
  buffer.writeUInt16LE(0, 8); // Store entries without recompressing media
  buffer.writeUInt16LE(timestamp.time, 10);
  buffer.writeUInt16LE(timestamp.date, 12);
  buffer.writeUInt16LE(name.length, 26);
  name.copy(buffer, 30);
  return buffer;
}

function dataDescriptor(crc, size) {
  const buffer = Buffer.alloc(16);
  buffer.writeUInt32LE(0x08074b50, 0);
  buffer.writeUInt32LE(crc >>> 0, 4);
  buffer.writeUInt32LE(size, 8);
  buffer.writeUInt32LE(size, 12);
  return buffer;
}

function centralHeader(entry, timestamp) {
  const name = Buffer.from(entry.name, "utf8");
  const buffer = Buffer.alloc(46 + name.length);
  buffer.writeUInt32LE(0x02014b50, 0);
  buffer.writeUInt16LE(20, 4);
  buffer.writeUInt16LE(20, 6);
  buffer.writeUInt16LE(0x0808, 8);
  buffer.writeUInt16LE(0, 10);
  buffer.writeUInt16LE(timestamp.time, 12);
  buffer.writeUInt16LE(timestamp.date, 14);
  buffer.writeUInt32LE(entry.crc >>> 0, 16);
  buffer.writeUInt32LE(entry.size, 20);
  buffer.writeUInt32LE(entry.size, 24);
  buffer.writeUInt16LE(name.length, 28);
  if (entry.directory) buffer.writeUInt32LE(0x10, 38);
  buffer.writeUInt32LE(entry.offset, 42);
  name.copy(buffer, 46);
  return buffer;
}

async function* zipStream(drive, entries) {
  let offset = 0;
  const central = [];
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    if (name.length > 0xffff || offset > MAX_ZIP32_SIZE) throw new InvalidInputError("ZIP terlalu besar untuk format yang didukung.");
    const timestamp = dosTimestamp();
    entry.offset = offset;
    const header = localHeader(name, timestamp);
    yield header;
    offset += header.length;
    let size = 0;
    let crc = 0;
    if (!entry.directory) {
      const response = entry.exportType
        ? await drive.files.export({ fileId: entry.id, mimeType: entry.exportType.mimeType }, { responseType: "stream" })
        : await drive.files.get({ fileId: entry.id, supportsAllDrives: true, alt: "media" }, { responseType: "stream" });
      for await (const part of response.data) {
        const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
        size += chunk.length;
        if (size > MAX_ZIP32_SIZE || offset + size > MAX_ZIP32_SIZE) throw new InvalidInputError("ZIP melebihi batas ukuran 4 GB.");
        crc = crc32(chunk, crc);
        yield chunk;
      }
    }
    entry.size = size;
    entry.crc = crc >>> 0;
    const descriptor = dataDescriptor(entry.crc, size);
    yield descriptor;
    offset += size + descriptor.length;
    central.push(centralHeader(entry, timestamp));
  }
  const centralOffset = offset;
  const centralSize = central.reduce((sum, item) => sum + item.length, 0);
  for (const item of central) { yield item; offset += item.length; }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralOffset, 16);
  yield end;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Metode tidak diizinkan." });
  const user = await requireAuth(req, res);
  if (!user) return;
  try {
    const id = req.body?.id;
    if (typeof id !== "string" || !id) return res.status(400).json({ error: "ID folder wajib diisi." });
    const drive = getDrive();
    const folder = await ensureFileInApp(drive, id, user.role);
    if (folder.mimeType !== FOLDER_MIME_TYPE) return res.status(400).json({ error: "ZIP hanya dapat dibuat dari folder." });
    const parentId = folder.parents?.[0];
    if (!parentId) return res.status(400).json({ error: "Folder ini tidak memiliki lokasi induk untuk menyimpan ZIP." });
    await ensureFolderInApp(drive, parentId, user.role);
    const entries = [];
    await collectFolder(drive, folder.id, "", user.role, entries, 1);
    const archiveName = `${safeName(folder.name || "folder").replace(/\.zip$/i, "")}.zip`;
    const created = await drive.files.create({
      supportsAllDrives: true,
      requestBody: { name: archiveName, mimeType: "application/zip", parents: [parentId] },
      media: { mimeType: "application/zip", body: Readable.from(zipStream(drive, entries)) },
      fields: "id,name,mimeType,size,modifiedTime,parents"
    });
    res.setHeader("Cache-Control", "no-store");
    return res.status(201).json({ file: created.data });
  } catch (error) {
    return sendDriveError(res, error, "Gagal membuat ZIP folder di Google Drive.", "Google Drive folder ZIP creation failed.");
  }
};