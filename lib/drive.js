const { google } = require("googleapis");
const { AccessError, ConfigurationError, InvalidInputError } = require("./configuration");

function getDrive() {
  const oauthVariables = [
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "GOOGLE_OAUTH_REFRESH_TOKEN"
  ];
  const configuredOAuthVariables = oauthVariables.filter(name => process.env[name]?.trim());
  if (configuredOAuthVariables.length) {
    const missing = oauthVariables.filter(name => !process.env[name]?.trim());
    if (missing.length) {
      throw new ConfigurationError(`Konfigurasi Google OAuth belum lengkap: ${missing.join(", ")}.`);
    }
    if (oauthVariables.some(name => process.env[name] !== process.env[name].trim())) {
      throw new ConfigurationError("Nilai kredensial Google OAuth tidak boleh memiliki spasi di awal atau akhir.");
    }
    const auth = new google.auth.OAuth2(
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      process.env.GOOGLE_OAUTH_CLIENT_SECRET
    );
    auth.setCredentials({ refresh_token: process.env.GOOGLE_OAUTH_REFRESH_TOKEN });
    return google.drive({ version: "v3", auth });
  }

  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new ConfigurationError(
      "Konfigurasi server belum lengkap: isi kredensial Google OAuth atau GOOGLE_SERVICE_ACCOUNT_JSON."
    );
  }
  let credentials;
  try { credentials = JSON.parse(raw); }
  catch { throw new ConfigurationError("GOOGLE_SERVICE_ACCOUNT_JSON harus berisi JSON service account yang valid."); }
  if (!credentials || typeof credentials.client_email !== "string" || typeof credentials.private_key !== "string") {
    throw new ConfigurationError("GOOGLE_SERVICE_ACCOUNT_JSON tidak berisi kredensial service account yang valid.");
  }
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ["https://www.googleapis.com/auth/drive"]
  });
  return google.drive({ version: "v3", auth });
}

function driveRequest(drive, options) {
  return drive.context._options.auth.request(options);
}

function rootFolderId() {
  const id = process.env.DRIVE_FOLDER_ID;
  if (!id) throw new ConfigurationError("Konfigurasi server belum lengkap: DRIVE_FOLDER_ID.");
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) {
    throw new ConfigurationError("DRIVE_FOLDER_ID tidak valid.");
  }
  return id;
}

async function isFolderInApp(drive, folderId, root, role = "admin") {
  if (folderId === root) return true;
  let current = folderId;
  for (let depth = 0; depth < 50; depth++) {
    const result = await drive.files.get({
      fileId: current,
      supportsAllDrives: true,
      fields: "id,mimeType,parents,trashed,appProperties"
    });
    if (result.data.trashed || result.data.mimeType !== "application/vnd.google-apps.folder") return false;
    if (role !== "admin" && result.data.appProperties?.hiddenFromUser === "true") return false;
    const parents = result.data.parents || [];
    if (parents.includes(root)) return true;
    if (!parents.length) return false;
    current = parents[0];
  }
  return false;
}

async function ensureFolderInApp(drive, folderId, role = "admin") {
  const root = rootFolderId();
  if (typeof folderId !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(folderId)) {
    throw new InvalidInputError("ID folder tidak valid.");
  }
  const rootResult = await drive.files.get({ fileId: root, supportsAllDrives: true, fields: "id,mimeType,trashed" });
  if (rootResult.data.trashed || rootResult.data.mimeType !== "application/vnd.google-apps.folder") {
    throw new ConfigurationError("DRIVE_FOLDER_ID harus mengarah ke folder Google Drive yang aktif.");
  }
  if (await isFolderInApp(drive, folderId, root, role)) return true;
  throw new AccessError("Akses hanya diizinkan di dalam folder aplikasi.");
}

async function ensureFileInApp(drive, fileId, role = "admin") {
  if (typeof fileId !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(fileId)) {
    throw new InvalidInputError("ID file tidak valid.");
  }
  const root = rootFolderId();
  const rootResult = await drive.files.get({ fileId: root, supportsAllDrives: true, fields: "id,mimeType,trashed" });
  if (rootResult.data.trashed || rootResult.data.mimeType !== "application/vnd.google-apps.folder") {
    throw new ConfigurationError("DRIVE_FOLDER_ID harus mengarah ke folder Google Drive yang aktif.");
  }
  const result = await drive.files.get({
    fileId,
    supportsAllDrives: true,
    fields: "id,name,mimeType,size,parents,trashed,appProperties,thumbnailLink"
  });
  if (result.data.trashed) throw new AccessError("Item sudah berada di Sampah.");
  if (role !== "admin" && result.data.mimeType === "application/vnd.google-apps.folder" &&
      result.data.appProperties?.hiddenFromUser === "true") {
    throw new AccessError("Folder ini hanya dapat diakses oleh admin.");
  }
  const parents = result.data.parents || [];
  for (const parent of parents) {
    if (await isFolderInApp(drive, parent, root, role)) return result.data;
  }
  throw new AccessError("Akses hanya diizinkan untuk item di dalam folder aplikasi.");
}

async function ensureNoHiddenDescendants(drive, folderId, role = "admin") {
  if (role === "admin") return true;
  const pending = [folderId];
  let scannedItems = 0;
  while (pending.length) {
    const current = pending.pop();
    let pageToken;
    do {
      const result = await drive.files.list({
        q: `'${current}' in parents and trashed = false`,
        pageSize: 1000,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        fields: "nextPageToken,files(id,mimeType,appProperties)"
      });
      const children = result.data.files || [];
      scannedItems += children.length;
      if (scannedItems > 10000) throw new AccessError("Folder terlalu besar untuk memastikan item privat tetap aman.");
      for (const child of children) {
        if (child.mimeType !== "application/vnd.google-apps.folder") continue;
        if (child.appProperties?.hiddenFromUser === "true") {
          throw new AccessError("Folder ini berisi folder privat yang hanya dapat dikelola admin.");
        }
        pending.push(child.id);
      }
      pageToken = result.data.nextPageToken;
    } while (pageToken);
  }
  return true;
}

module.exports = {
  getDrive,
  driveRequest,
  rootFolderId,
  ensureFolderInApp,
  ensureFileInApp,
  ensureNoHiddenDescendants
};
