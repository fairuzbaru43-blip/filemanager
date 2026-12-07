const $ = (id) => document.getElementById(id);
let currentParent = null;
let rootId = null;
let allFiles = [];
let recentFiles = [];
let selectedFileId = null;
let crumbs = [];
let folderHistory = [];
let folderHistoryIndex = -1;
let sortOrder = "name-asc";
let fileViewMode = "grid";
try { fileViewMode = localStorage.getItem("drivebox:file-view-mode") === "list" ? "list" : "grid"; } catch {}
let fileInfoVisible = false;
const nameCollator = new Intl.Collator("id", { numeric: true, sensitivity: "base" });
let pinnedFolders = [];
let authFlowVersion = 0;
let clipboardItem = null;
let currentRole = null;
let currentUsername = null;
const INACTIVITY_TIMEOUT_MS = 2 * 60 * 60 * 1000;
let inactivityTimer;
let activeSection = "dashboardSection";
function applyTheme(theme) {
  const selected = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = selected;
  try { localStorage.setItem("dribox-theme", selected); } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = selected === "dark" ? "#11131a" : "#f6f7fb";
  for (const button of [$("loginThemeBtn"), $("desktopThemeBtn"), $("profileThemeBtn")]) {
    if (!button) continue;
    const label = selected === "dark" ? "Switch to light mode" : "Switch to dark mode";
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
  }
  document.querySelectorAll(".theme-label").forEach(label => { label.textContent = selected === "dark" ? "Tema terang" : "Tema gelap"; });
}
function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}
applyTheme(document.documentElement.dataset.theme);
for (const id of ["loginThemeBtn", "desktopThemeBtn", "profileThemeBtn"]) $(id)?.addEventListener("click", toggleTheme);
$("passwordToggle").addEventListener("click", () => {
  const input = $("password");
  const reveal = input.type === "password";
  input.type = reveal ? "text" : "password";
  $("passwordToggle").textContent = reveal ? "Sembunyikan" : "Tampilkan";
  $("passwordToggle").setAttribute("aria-label", reveal ? "Sembunyikan password" : "Tampilkan password");
  $("passwordToggle").setAttribute("aria-pressed", String(reveal));
  input.focus();
});
function setNavigation(active) {
  const desktopIds = ["homeBtn", "filesNavBtn", "historyNavBtn", "trashNavBtn"];
  const mobileMap = { dashboardSection: "mobileHomeBtn", filesSection: "mobileFilesBtn", historyPage: "mobileHistoryBtn", trashPage: "mobileTrashBtn", recentSection: "mobileHomeBtn", storageOverview: "mobileHomeBtn", pinnedDashboard: "mobileHomeBtn" };
  for (const id of desktopIds) {
    const button = $(id);
    const isActive = id === ({ dashboardSection: "homeBtn", filesSection: "filesNavBtn", historyPage: "historyNavBtn", trashPage: "trashNavBtn", recentSection: "homeBtn", pinnedDashboard: "homeBtn", storageOverview: "homeBtn" }[active]);
    button.classList.toggle("active", isActive);
    if (isActive) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
  }
  for (const id of ["mobileHomeBtn", "mobileFilesBtn", "mobileHistoryBtn", "mobileTrashBtn"]) {
    const button = $(id);
    const isActive = id === mobileMap[active];
    button.classList.toggle("active", isActive);
    if (isActive) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
  }
}
function navigateTo(sectionId) {
  const isFilesPage = sectionId === "filesSection";
  const isHistoryPage = sectionId === "historyPage";
  const isTrashPage = sectionId === "trashPage";
  $("appView").classList.toggle("view-files", isFilesPage);
  $("appView").classList.toggle("view-history", isHistoryPage);
  $("appView").classList.toggle("view-trash", isTrashPage);
  activeSection = sectionId;
  setNavigation(sectionId);
  if (isFilesPage || isHistoryPage || isTrashPage) window.scrollTo({ top: 0, behavior: "smooth" });
  if (isFilesPage) void loadFiles(currentParent, currentParent === null);
  else if (isHistoryPage) loadRecentFiles(100, "historyFiles");
  else if (isTrashPage) loadTrashItems();
  else if (!isFilesPage) $(sectionId).scrollIntoView({ behavior: "smooth", block: "start" });
}
function openProfileMenu(button) {
  const menu = $("profileMenu");
  const opening = menu.classList.contains("hidden");
  menu.classList.toggle("hidden", !opening);
  for (const id of ["desktopProfileBtn", "profileSidebarBtn"]) $(id).setAttribute("aria-expanded", String(opening));
  if (opening) button?.focus({ preventScroll: true });
}
function closeProfileMenu() {
  $("profileMenu").classList.add("hidden");
  for (const id of ["desktopProfileBtn", "profileSidebarBtn"]) $(id).setAttribute("aria-expanded", "false");
}
$("homeBtn").addEventListener("click", () => { $("appView").classList.remove("view-files", "view-history", "view-trash"); activeSection = "dashboardSection"; setNavigation("dashboardSection"); renderDashboard(); if (!recentFiles.length) void loadRecentFiles(); window.scrollTo({ top: 0, behavior: "smooth" }); });
$("filesNavBtn").addEventListener("click", () => navigateTo("filesSection"));
$("historyNavBtn").addEventListener("click", () => navigateTo("historyPage"));
$("trashNavBtn").addEventListener("click", () => navigateTo("trashPage"));

$("mobileHomeBtn").addEventListener("click", () => $("homeBtn").click());
$("mobileFilesBtn").addEventListener("click", () => navigateTo("filesSection"));
$("mobileHistoryBtn").addEventListener("click", () => navigateTo("historyPage"));
$("mobileTrashBtn").addEventListener("click", () => navigateTo("trashPage"));
$("refreshTrashBtn").addEventListener("click", loadTrashItems);
$("mobileUploadBtn").addEventListener("click", () => $("uploadInput").click());
$("dashboardUploadBtn").addEventListener("click", () => $("uploadInput").click());
$("dashboardFolderBtn").addEventListener("click", () => $("newFolderBtn").click());
$("managePinsBtn").addEventListener("click", () => navigateTo("pinnedDashboard"));
$("seeHistoryBtn").addEventListener("click", () => navigateTo("historyPage"));
$("imagePreviewCloseBtn").addEventListener("click", () => $("imagePreviewDialog").close());
$("imagePreviewDialog").addEventListener("click", event => {
  if (event.target === $("imagePreviewDialog")) $("imagePreviewDialog").close();
});
$("imagePreviewDialog").addEventListener("close", () => {
  $("imagePreviewImage").removeAttribute("src");
  $("imagePreviewImage").alt = "";
  $("imagePreviewError").classList.add("hidden");
  $("imagePreviewImage").classList.remove("hidden");
});
for (const id of ["desktopProfileBtn", "profileSidebarBtn"]) {
  $(id).addEventListener("click", event => openProfileMenu(event.currentTarget));
}
document.addEventListener("click", event => {
  if (!$("profileMenu").contains(event.target) && !["desktopProfileBtn", "profileSidebarBtn"].some(id => $(id).contains(event.target))) closeProfileMenu();
});
document.addEventListener("focusin", event => {
  if (window.matchMedia("(max-width: 680px)").matches && event.target.matches("input, select, textarea")) document.body.classList.add("input-focused");
});
document.addEventListener("focusout", () => {
  setTimeout(() => { if (!document.activeElement?.matches("input, select, textarea")) document.body.classList.remove("input-focused"); }, 0);
});
window.addEventListener("scroll", () => document.querySelector(".topbar")?.classList.toggle("scrolled", window.scrollY > 4), { passive: true });
document.addEventListener("keydown", event => {
  if ((event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) || (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey)) {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
    event.preventDefault(); $("searchInput").focus();
  }
  if (event.key === "Escape") { hideContextMenu(); closeProfileMenu(); }
});
async function api(path, options = {}) {
  const res = await fetch(`/api/${path}`, {
    credentials: "same-origin",
    ...options,
    headers: { ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `Permintaan gagal (${res.status})`);
    error.status = res.status;
    if (res.status === 401 && path !== "login" && path !== "logout") {
      showLogin();
      if (path !== "me") $("loginMessage").textContent = "Sesi berakhir. Silakan masuk kembali.";
    }
    throw error;
  }
  return data;
}
function showNotice(text, error = false) {
  const el = $("notice"); el.textContent = text; el.classList.remove("hidden", "error");
  if (error) el.classList.add("error");
}
function clearNotice() { $("notice").classList.add("hidden"); }
function hideContextMenu() { $("contextMenu").classList.add("hidden"); }
function addContextAction(menu, label, action) {
  const button = document.createElement("button");
  button.type = "button"; button.className = "context-menu-item"; button.textContent = label;
  button.setAttribute("role", "menuitem");
  button.addEventListener("click", async () => { hideContextMenu(); await action(); });
  menu.append(button);
}
function addContextSeparator(menu) {
  const separator = document.createElement("div"); separator.className = "context-menu-separator";
  menu.append(separator);
}
function showErrorPopup(message) {
  let dialog = $("errorPopup");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "errorPopup";
    dialog.className = "error-popup";
    const content = document.createElement("div"); content.className = "error-popup-content";
    const title = document.createElement("h2"); title.textContent = "Tidak berhasil";
    const detail = document.createElement("p"); detail.id = "errorPopupMessage";
    const close = document.createElement("button"); close.type = "button"; close.className = "primary"; close.textContent = "Tutup";
    close.addEventListener("click", () => dialog.close());
    content.append(title, detail, close); dialog.append(content); document.body.append(dialog);
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  }
  $("errorPopupMessage").textContent = message;
  if (!dialog.open) dialog.showModal();
}
async function createFolderZip(folder) {
  try {
    const result = await api("zip", { method: "POST", body: JSON.stringify({ id: folder.id }) });
    if (result.file?.parents?.includes(currentParent)) await loadFiles(currentParent);
  } catch (error) {
    showErrorPopup(error.message || "Gagal membuat ZIP folder.");
  }
}
async function copyDriveLink(file) {
  if (!file.webViewLink) return;
  try {
    await navigator.clipboard.writeText(file.webViewLink);
    showNotice("Drive link copied. The recipient still needs access to the item.");
  } catch {
    prompt("Copy this Google Drive link:", file.webViewLink);
  }
}function showContextMenu(event, file = null) {
  event.preventDefault();
  const menu = $("contextMenu");
  menu.replaceChildren();
  const folder = file?.mimeType === "application/vnd.google-apps.folder";
  const destinationId = folder ? file.id : (currentParent || rootId);

  if (file) {
    if (folder) addContextAction(menu, "Buat ZIP di Drive", () => createFolderZip(file));
    addContextAction(menu, "Ganti nama", () => renameItem(file));
    if (folder) {
      const pinned = pinnedFolders.some(item => item.id === file.id);
      addContextAction(menu, pinned ? "Unpin folder" : "Pin to dashboard", () => togglePinnedFolder(file));
    }
    if (file.webViewLink) addContextAction(menu, "Copy Drive link", () => copyDriveLink(file));
    addContextAction(menu, "Copy", () => {
      clipboardItem = { action: "copy", id: file.id, name: file.name };
      showNotice(`"${file.name}" disiapkan untuk disalin. Klik kanan lokasi tujuan lalu pilih Tempel.`);
    });
    addContextAction(menu, "Cut", () => {
      clipboardItem = { action: "cut", id: file.id, name: file.name };
      showNotice(`"${file.name}" disiapkan untuk dipindahkan. Klik kanan folder tujuan lalu pilih Tempel.`);
    });
    if (clipboardItem) addContextSeparator(menu);
  }
  if (clipboardItem) {
    addContextAction(menu, `Paste "${clipboardItem.name}" di sini`, () => pasteClipboard(destinationId));
  }
  if (file) {
    addContextSeparator(menu);
    addContextAction(menu, "Hapus", () => deleteItem(file));
    menu.lastElementChild.classList.add("context-menu-danger");
  }
  if (!menu.childElementCount) return;

  menu.classList.remove("hidden");
  const bounds = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(event.clientX, window.innerWidth - bounds.width - 8));
  const top = Math.max(8, Math.min(event.clientY, window.innerHeight - bounds.height - 8));
  menu.style.left = `${left}px`; menu.style.top = `${top}px`;
}
async function renameItem(file) {
  const proposedName = prompt("Nama baru:", file.name);
  if (proposedName === null) return;
  const name = proposedName.trim();
  if (!name || name === file.name) return;
  try {
    await api("rename", { method: "POST", body: JSON.stringify({ id: file.id, name }) });
    await loadFiles(currentParent);
    await syncPinnedFolders();
    showNotice("Name updated.");
  } catch (e) { showNotice(e.message, true); }
}
async function toggleFolderVisibility(file) {
  const hidden = file.appProperties?.hiddenFromUser !== "true";
  const action = hidden ? "sembunyikan dari username biasa" : "tampilkan untuk username biasa";
  if (!confirm(`Apakah Anda ingin ${action} folder "${file.name}"?`)) return;
  try {
    await api("visibility", {
      method: "POST",
      body: JSON.stringify({ id: file.id, hidden })
    });
    await loadFiles(currentParent);
    showNotice(hidden
      ? `Folder "${file.name}" sekarang hanya dapat dilihat admin.`
      : `Folder "${file.name}" sekarang dapat dilihat username biasa.`);
  } catch (error) {
    showNotice(error.message, true);
  }
}
async function deleteItem(file) {
  if (!confirm(`Pindahkan "${file.name}" ke Sampah Google Drive?`)) return;
  try {
    await api("delete", { method: "POST", body: JSON.stringify({ id: file.id }) });
    await loadFiles(currentParent);
    await syncPinnedFolders();
  } catch (e) { showNotice(e.message, true); }
}
async function pasteClipboard(parentId) {
  if (!clipboardItem || !parentId) return;
  const pending = clipboardItem;
  try {
    await api(pending.action === "cut" ? "move" : "copy", {
      method: "POST",
      body: JSON.stringify({ id: pending.id, parentId })
    });
    if (pending.action === "cut" && clipboardItem === pending) clipboardItem = null;
    await loadFiles(currentParent);
    showNotice(pending.action === "cut" ? "Item berhasil dipindahkan." : "Item berhasil disalin.");
  } catch (e) { showNotice(e.message, true); }
}
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;
const MAX_UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;
function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      if (comma < 0) reject(new Error("Gagal membaca file."));
      else resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}
async function uploadFileToDrive(file, parentId, onProgress = () => {}) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Ukuran maksimal 1 GB per file.");
  if (file.size <= 3 * 1024 * 1024) {
    const data = await readFileAsBase64(file);
    await api("upload", {
      method: "POST",
      body: JSON.stringify({
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        data,
        parentId
      })
    });
    return;
  }

  const { uploadUrl } = await api("upload", {
    method: "POST",
    body: JSON.stringify({
      action: "start",
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      parentId
    })
  });
  for (let offset = 0; offset < file.size;) {
    const end = Math.min(offset + MAX_UPLOAD_CHUNK_BYTES, file.size);
    onProgress(Math.floor((offset / file.size) * 100));
    const data = await readFileAsBase64(file.slice(offset, end));
    const result = await api("upload", {
      method: "POST",
      body: JSON.stringify({
        action: "chunk",
        uploadUrl,
        mimeType: file.type || "application/octet-stream",
        offset,
        size: file.size,
        data
      })
    });
    offset = end;
    onProgress(Math.floor((offset / file.size) * 100));
    if (offset === file.size && !result.complete) throw new Error("Google Drive belum menyelesaikan upload.");
  }
}
function readEntryFile(entry) {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}
function readEntryBatch(reader) {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}
async function readDroppedEntry(entry) {
  if (entry.isFile) {
    const file = await readEntryFile(entry);
    return { kind: "file", name: file.name, file };
  }
  if (!entry.isDirectory) return null;

  const reader = entry.createReader();
  const entries = [];
  while (true) {
    const batch = await readEntryBatch(reader);
    if (!batch.length) break;
    entries.push(...batch);
  }
  const children = (await Promise.all(entries.map(readDroppedEntry))).filter(Boolean);
  return { kind: "folder", name: entry.name, children };
}
function getDroppedNodes(dataTransfer) {
  const items = Array.from(dataTransfer.items || []).filter(item => item.kind === "file");
  const entries = [];
  const itemFiles = [];
  for (const item of items) {
    const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
    if (entry) entries.push(entry);
    else {
      const file = item.getAsFile();
      if (file) itemFiles.push({ kind: "file", name: file.name, file });
    }
  }
  const fallbackFiles = Array.from(dataTransfer.files || []).map(file => ({ kind: "file", name: file.name, file }));
  return Promise.all(entries.map(readDroppedEntry)).then(nodes => {
    const availableNodes = nodes.filter(Boolean);
    if (availableNodes.length || itemFiles.length) return [...availableNodes, ...itemFiles];
    return fallbackFiles;
  });
}
function countFiles(nodes) {
  return nodes.reduce((count, node) => count + (node.kind === "file" ? 1 : countFiles(node.children || [])), 0);
}
async function uploadNode(node, parentId, state) {
  if (node.kind === "folder") {
    showNotice(`Membuat folder: ${node.name}`);
    let folderId;
    try {
      const result = await api("folders", { method: "POST", body: JSON.stringify({ name: node.name, parentId }) });
      folderId = result.file.id;
      state.foldersUploaded += 1;
    } catch (error) {
      state.failed += 1;
      state.errors.push(`${node.name}: ${error.message}`);
      return;
    }
    for (const child of node.children) await uploadNode(child, folderId, state);
    return;
  }

  state.filesProcessed += 1;
  showNotice(`Mengunggah file ${state.filesProcessed}/${state.totalFiles}: ${node.name}`);
  try {
    await uploadFileToDrive(node.file, parentId, progress => {
      showNotice(`Mengunggah ${state.filesProcessed}/${state.totalFiles}: ${node.name} (${progress}%)`);
    });
    state.filesUploaded += 1;
  } catch (error) {
    state.failed += 1;
    state.errors.push(`${node.name}: ${error.message}`);
  }
}
async function uploadNodes(nodes, parentId) {
  if (!nodes.length) {
    showNotice("Tidak ada file atau folder yang bisa dibaca. Coba seret lagi dari File Explorer.", true);
    return;
  }
  const state = { totalFiles: countFiles(nodes), filesProcessed: 0, filesUploaded: 0, foldersUploaded: 0, failed: 0, errors: [] };
  for (const node of nodes) await uploadNode(node, parentId, state);
  const refreshed = await loadFiles(currentParent);
  if (!refreshed) return;
  let summary = `Upload selesai: ${state.filesUploaded} file dan ${state.foldersUploaded} folder berhasil.`;
  if (state.failed) {
    const details = state.errors.slice(0, 2).join("; ");
    const more = state.errors.length > 2 ? `; dan ${state.errors.length - 2} lainnya` : "";
    summary += ` Gagal ${state.failed}: ${details}${more}`;
  }
  showNotice(summary, state.failed > 0);
}
function hasDraggedFiles(event) {
  return Array.from(event.dataTransfer?.items || []).some(item => item.kind === "file") ||
    Array.from(event.dataTransfer?.types || []).includes("Files");
}
function showLogin() {
  document.body.classList.remove("input-focused");
  clearTimeout(inactivityTimer);
  currentRole = null;
  currentUsername = null;
  closeProfileMenu();
  $("loginMessage").textContent = "";
  $("loginView").classList.remove("hidden");
  $("appView").classList.add("hidden");
}
function showApp(username, role) {
  document.body.classList.remove("input-focused");
  const identityChanged = currentUsername !== username || currentRole !== role;
  currentUsername = username;
  currentRole = role;
  if (identityChanged) {
    pinnedFolders = loadPinnedFolders();
    allFiles = []; recentFiles = []; currentParent = null; rootId = null; crumbs = []; selectedFileId = null;
  }
  $("loginView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  const initial = username.trim().slice(0, 1).toUpperCase() || "U";
  $("greetingName").textContent = username;
  $("sidebarUserName").textContent = username;
  $("sidebarUserRole").textContent = role === "admin" ? "Administrator" : "Member";
  $("profileMenuName").textContent = username;
  $("profileMenuRole").textContent = role === "admin" ? "Administrator" : "Member";
  $("profileMenuAvatar").textContent = initial;
  document.querySelectorAll(".avatar").forEach(avatar => { if (avatar !== $("profileMenuAvatar")) avatar.textContent = initial; });
  renderPinnedFolders();
  renderFiles();
  renderDashboard();
  resetInactivityTimer();
}function resetInactivityTimer() {
  if (!currentRole) return;
  clearTimeout(inactivityTimer);
  inactivityTimer = setTimeout(async () => {
    let logoutError;
    try {
      await api("logout", { method: "POST", body: "{}" });
    } catch (error) {
      logoutError = error;
    }
    showLogin();
    $("loginMessage").textContent = logoutError
      ? `Anda otomatis keluar setelah 2 jam tidak aktif. Sesi server tidak dapat dicabut saat ini: ${logoutError.message}`
      : "Anda otomatis keluar setelah 2 jam tidak aktif.";
  }, INACTIVITY_TIMEOUT_MS);
}
function pinnedFoldersStorageKey() {
  return `drivebox:pinned-folders:${encodeURIComponent(currentUsername)}:${currentRole}`;
}
function loadPinnedFolders() {
  try {
    const saved = localStorage.getItem(pinnedFoldersStorageKey());
    if (!saved) return [];
    const folders = JSON.parse(saved);
    return Array.isArray(folders)
      ? folders.filter(folder => folder && typeof folder.id === "string" && typeof folder.name === "string")
      : [];
  } catch (e) {
    showNotice(`Daftar folder sematan tidak dapat dibaca: ${e.message}`, true);
    return [];
  }
}
function cachePinnedFolders() {
  try { localStorage.setItem(pinnedFoldersStorageKey(), JSON.stringify(pinnedFolders)); } catch {}
}
async function syncPinnedFolders() {
  try {
    const data = await api("pinned");
    pinnedFolders = Array.isArray(data.folders) ? data.folders : [];
    cachePinnedFolders();
    renderPinnedFolders();
  } catch (error) {
    console.error("DriveBox pinned folder rendering/sync failed:", error);
    showNotice(`Pinned folders could not be synced: ${error.message}`, true);
  }
}
async function persistPinnedFolders() {
  const data = await api("pinned", { method: "PUT", body: JSON.stringify({ folders: pinnedFolders.map(folder => folder.id) }) });
  pinnedFolders = Array.isArray(data.folders) ? data.folders : [];
  cachePinnedFolders();
  renderPinnedFolders();
}
async function togglePinnedFolder(folder) {
  const index = pinnedFolders.findIndex(item => item.id === folder.id);
  if (index < 0 && pinnedFolders.length >= 8) {
    showNotice("You can pin up to 8 folders.", true);
    return;
  }
  const previous = pinnedFolders.slice();
  if (index >= 0) pinnedFolders.splice(index, 1);
  else pinnedFolders.push({ id: folder.id, name: folder.name, path: [...crumbs, { id: folder.id, name: folder.name }] });
  renderPinnedFolders();
  try {
    await persistPinnedFolders();
    showNotice(index >= 0 ? `"${folder.name}" was unpinned.` : `"${folder.name}" was pinned.`);
  } catch (error) {
    pinnedFolders = previous;
    renderPinnedFolders();
    showNotice(`Pinned folder could not be saved: ${error.message}`, true);
  }
}
async function reorderPinnedFolders(sourceId, targetId) {
  const from = pinnedFolders.findIndex(folder => folder.id === sourceId);
  const to = pinnedFolders.findIndex(folder => folder.id === targetId);
  if (from < 0 || to < 0 || from === to) return;
  const previous = pinnedFolders.slice();
  const [moved] = pinnedFolders.splice(from, 1);
  pinnedFolders.splice(to, 0, moved);
  renderPinnedFolders();
  try { await persistPinnedFolders(); }
  catch (error) { pinnedFolders = previous; renderPinnedFolders(); showNotice(error.message, true); }
}async function checkSession() {
  const version = authFlowVersion;
  try {
    const me = await api("me");
    if (version !== authFlowVersion) return;
    showApp(me.username, me.role);
    await Promise.all([syncPinnedFolders(), loadStorageOverview(), loadRecentFiles(3)]);
  }
  catch (e) {
    if (version !== authFlowVersion) return;
    showLogin();
    if (e.status === 503) $("loginMessage").textContent = e.message;
  }
}
$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const version = ++authFlowVersion;
  const submitButton = $("loginSubmit");
  submitButton.disabled = true;
  submitButton.querySelector("span:first-child").textContent = "Memeriksa...";
  $("loginMessage").textContent = "Memeriksa...";
  try {
    const data = await api("login", { method: "POST", body: JSON.stringify({ username: $("username").value.trim(), password: $("password").value }) });
    if (version !== authFlowVersion) return;
    $("password").value = ""; $("loginMessage").textContent = "";
    showApp(data.username, data.role);
    await Promise.all([syncPinnedFolders(), loadStorageOverview(), loadRecentFiles(3)]);
  } catch (e) {
    if (version === authFlowVersion) $("loginMessage").textContent = e.message;
  } finally {
    if (version === authFlowVersion) {
      submitButton.disabled = false;
      submitButton.querySelector("span:first-child").textContent = "Masuk";
    }
  }
});
$("logoutBtn").addEventListener("click", async () => {
  try {
    await api("logout", { method: "POST", body: "{}" });
    showLogin();
  } catch (e) {
    showNotice(e.message, true);
  }
});

$("newFolderBtn").addEventListener("click", async () => {
  const name = prompt("Nama folder baru:");
  if (!name || !name.trim()) return;
  try {
    await api("folders", { method: "POST", body: JSON.stringify({ name: name.trim(), parentId: currentParent }) });
    showNotice("Folder berhasil dibuat."); await loadFiles(currentParent);
  } catch (e) { showNotice(e.message, true); }
});
$("uploadInput").addEventListener("change", async (event) => {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  await uploadNodes(files.map(file => ({ kind: "file", name: file.name, file })), currentParent);
  event.target.value = "";
});
const appView = $("appView");
appView.addEventListener("dragenter", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  appView.classList.add("drag-over");
});
appView.addEventListener("dragover", event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  appView.classList.add("drag-over");
});
appView.addEventListener("dragleave", event => {
  if (!appView.contains(event.relatedTarget)) appView.classList.remove("drag-over");
});
appView.addEventListener("drop", async event => {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  appView.classList.remove("drag-over");
  const destinationId = currentParent;
  showNotice("Membaca file dan folder...");
  try {
    const nodes = await getDroppedNodes(event.dataTransfer);
    await uploadNodes(nodes, destinationId);
  } catch (error) {
    showNotice(error.message || "Tidak dapat membaca file atau folder yang diseret.", true);
  }
});
document.addEventListener("dragover", event => { if (hasDraggedFiles(event)) event.preventDefault(); });
document.addEventListener("drop", event => { if (hasDraggedFiles(event)) event.preventDefault(); });
$("searchInput").addEventListener("input", renderFiles);
$("sortSelect").addEventListener("change", event => {
  sortOrder = event.target.value;
  renderFiles();
});
function setFileViewMode(mode) {
  fileViewMode = mode === "grid" ? "grid" : "list";
  $("tableCard").classList.toggle("grid-mode", fileViewMode === "grid");
  for (const [id, selected] of [["listViewBtn", fileViewMode === "list"], ["gridViewBtn", fileViewMode === "grid"]]) {
    const button = $(id);
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
  try { localStorage.setItem("drivebox:file-view-mode", fileViewMode); } catch {}
  renderFiles();
}
$("listViewBtn").addEventListener("click", () => setFileViewMode("list"));
$("gridViewBtn").addEventListener("click", () => setFileViewMode("grid"));
$("fileInfoToggle").addEventListener("click", () => {
  fileInfoVisible = !fileInfoVisible;
  $("fileDetails").classList.toggle("hidden", !fileInfoVisible);
  $("fileBrowser").classList.toggle("details-hidden", !fileInfoVisible);
  const button = $("fileInfoToggle");
  button.setAttribute("aria-expanded", String(fileInfoVisible));
  button.setAttribute("aria-label", fileInfoVisible ? "Hide file details" : "Show file details");
  button.title = fileInfoVisible ? "Hide file details" : "Show file details";
});
setFileViewMode(fileViewMode);
$("fileDetails").classList.toggle("hidden", !fileInfoVisible);
$("fileBrowser").classList.toggle("details-hidden", !fileInfoVisible);
document.querySelector(".table-wrap").addEventListener("contextmenu", event => showContextMenu(event));
document.addEventListener("click", event => {
  if (!$("contextMenu").contains(event.target)) hideContextMenu();
});
document.addEventListener("keydown", event => { if (event.key === "Escape") hideContextMenu(); });
for (const eventName of ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"]) {
  document.addEventListener(eventName, resetInactivityTimer, { passive: true });
}

function recordFolderLocation(id, mode) {
  if (mode === "push") {
    if (folderHistoryIndex >= 0 && folderHistory[folderHistoryIndex]?.id === id) {
      folderHistory[folderHistoryIndex].crumbs = crumbs.map(crumb => ({ ...crumb }));
    } else {
      folderHistory = folderHistory.slice(0, folderHistoryIndex + 1);
      folderHistory.push({ id, crumbs: crumbs.map(crumb => ({ ...crumb })) });
      folderHistoryIndex = folderHistory.length - 1;
    }
  }
  updateFolderHistoryButtons();
}
function moveFolderHistory(offset) {
  const nextIndex = folderHistoryIndex + offset;
  if (nextIndex < 0 || nextIndex >= folderHistory.length) return;
  folderHistoryIndex = nextIndex;
  const location = folderHistory[folderHistoryIndex];
  crumbs = location.crumbs.map(crumb => ({ ...crumb }));
  loadFiles(location.id, location.id === rootId, "history");
}
function updateFolderHistoryButtons() {
  const back = $("folderBackBtn"), forward = $("folderForwardBtn");
  if (back) back.disabled = folderHistoryIndex <= 0;
  if (forward) forward.disabled = folderHistoryIndex < 0 || folderHistoryIndex >= folderHistory.length - 1;
}
async function loadFiles(parentId = null, reset = false, historyMode = "push") {
  clearNotice();
  if (reset || (parentId && parentId !== currentParent)) selectedFileId = null;
  const tbody = $("fileRows");
  tbody.replaceChildren();
  const loading = document.createElement("tr"), loadingCell = document.createElement("td");
  loadingCell.colSpan = 5; loadingCell.className = "empty"; loadingCell.textContent = "Memuat file...";
  loading.append(loadingCell); tbody.append(loading);
  try {
    const data = await api("files" + (parentId ? `?parentId=${encodeURIComponent(parentId)}` : ""));
    rootId = data.rootId; currentParent = parentId || rootId; allFiles = data.files || [];
    $("fileCount").textContent = String(allFiles.length);
    if (reset || !parentId) crumbs = [{ id: rootId, name: "Semua file" }];
    recordFolderLocation(currentParent, historyMode);
    renderCrumbs(); renderFiles(); renderPinnedFolders(); renderDashboard();
    if (activeSection === "dashboardSection") void loadRecentFiles();
    return true;
  } catch (e) {
    if (/login|sesi/i.test(e.message)) {
      showLogin(); $("loginMessage").textContent = e.message;
    }
    else { console.error("DriveBox file loading/rendering failed:", e); showNotice(e.message, true); }
    return false;
  }
}
function createFolderGlyph(className = "folder-art") {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 40 32"); icon.setAttribute("aria-hidden", "true"); icon.classList.add(className);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M3 7a3 3 0 0 1 3-3h9l4 4h15a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7Z");
  icon.append(path); return icon;
}
function openPinnedFolder(folder) {
  crumbs = Array.isArray(folder.path) ? folder.path : [{ id: rootId, name: "All files" }, folder];
  loadFiles(folder.id, false);
  navigateTo("filesSection");
}
function renderPinnedCard(folder, index) {
  const card = document.createElement("article");
  card.className = "pinned-card";
  card.draggable = true;
  card.dataset.folderId = folder.id;
  card.addEventListener("click", event => { if (event.target.closest("button")) return; openPinnedFolder(folder); });
  card.addEventListener("dragstart", event => {
    event.dataTransfer?.setData("text/plain", folder.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  card.addEventListener("dragend", () => card.classList.remove("dragging"));
  card.addEventListener("dragover", event => { event.preventDefault(); card.classList.add("drag-target"); });
  card.addEventListener("dragleave", () => card.classList.remove("drag-target"));
  card.addEventListener("drop", event => {
    event.preventDefault(); card.classList.remove("drag-target");
    const sourceId = event.dataTransfer?.getData("text/plain");
    if (sourceId) reorderPinnedFolders(sourceId, folder.id);
  });
  const top = document.createElement("div"); top.className = "pinned-card-top";
  const glyph = createFolderGlyph(); glyph.classList.add(`folder-color-${index % 5}`);
  const pin = document.createElement("span"); pin.className = "pinned-mark"; pin.textContent = "PINNED";
  const more = document.createElement("button"); more.type = "button"; more.className = "icon-button folder-more"; more.textContent = "···";
  more.setAttribute("aria-label", `Actions for ${folder.name}`);
  more.addEventListener("click", event => {
    const bounds = more.getBoundingClientRect();
    showContextMenu({ preventDefault() {}, clientX: bounds.right, clientY: bounds.bottom }, { ...folder, mimeType: "application/vnd.google-apps.folder" });
    event.stopPropagation();
  });
  top.append(glyph, pin, more);
  const name = document.createElement("button"); name.type = "button"; name.className = "pinned-name"; name.textContent = folder.name; name.title = folder.name;
  name.addEventListener("click", () => openPinnedFolder(folder));
  const caption = document.createElement("span"); caption.className = "pinned-caption"; caption.textContent = "Open folder";
  card.append(top, name, caption);
  return card;
}
function renderPinnedFolders() {
  const pinCount = $("pinnedCount");
  if (pinCount) pinCount.textContent = String(pinnedFolders.length);
  const list = $("folderTree"); list.replaceChildren();
  const cards = $("pinnedCards"); cards.replaceChildren();
  setNavigation(activeSection);
  if (!pinnedFolders.length) {
    const empty = document.createElement("div"); empty.className = "folder-tree-empty"; empty.textContent = "Right-click a folder in My Files to pin it."; list.append(empty);
    const cardEmpty = document.createElement("div"); cardEmpty.className = "dashboard-empty"; cardEmpty.textContent = "No pinned folders yet. Use a folder menu in My Files to add one."; cards.append(cardEmpty);
    return;
  }
  pinnedFolders.forEach((folder, index) => {
    const row = document.createElement("div"); row.className = "folder-tree-row"; row.draggable = true; row.dataset.folderId = folder.id;
    row.addEventListener("dragstart", event => { event.dataTransfer?.setData("text/plain", folder.id); if (event.dataTransfer) event.dataTransfer.effectAllowed = "move"; });
    row.addEventListener("dragover", event => event.preventDefault());
    row.addEventListener("drop", event => { event.preventDefault(); const sourceId = event.dataTransfer?.getData("text/plain"); if (sourceId) reorderPinnedFolders(sourceId, folder.id); });
    const button = document.createElement("button"); button.type = "button"; button.className = "folder-tree-name";
    if (currentParent === folder.id) button.classList.add("selected");
    button.textContent = folder.name; button.title = folder.name; button.addEventListener("click", () => openPinnedFolder(folder));
    row.append(button); row.addEventListener("contextmenu", event => { event.stopPropagation(); showContextMenu(event, { ...folder, mimeType: "application/vnd.google-apps.folder" }); });
    list.append(row);
    cards.append(renderPinnedCard(folder, index));
  });
}
function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "--";
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let size = value / 1024, unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unit]}`;
}
async function loadStorageOverview() {
  try {
    const data = await api("storage");
    const used = data.usage ?? data.usageInDrive;
    const limit = data.limit;
    const hasUsage = used !== null && used !== undefined && Number.isFinite(Number(used));
    const hasLimit = Number.isFinite(Number(limit)) && Number(limit) > 0;
    $("storageUsed").textContent = hasUsage ? formatBytes(used) : "Not reported";
    $("storageTotal").textContent = hasLimit ? formatBytes(limit) : "Not reported";
    const available = hasUsage && hasLimit ? Math.max(0, Number(limit) - Number(used)) : null;
    $("storageAvailable").textContent = available === null ? "--" : formatBytes(available);
    const percent = hasUsage && hasLimit ? Math.min(100, Math.round((Number(used) / Number(limit)) * 100)) : null;
    $("storagePercent").textContent = percent === null ? "--" : `${percent}%`;
    const circumference = 2 * Math.PI * 48;
    $("storageRing").style.strokeDasharray = String(circumference);
    $("storageRing").style.strokeDashoffset = String(percent === null ? circumference : circumference * (1 - percent / 100));
    $("storageUsageBar").style.width = percent === null ? "0%" : `${percent}%`;
    $("storageUsageLabel").textContent = percent === null ? "Quota not reported" : `${percent}% used`;
    $("storageAccountUsage").textContent = hasUsage ? formatBytes(used) : "--";
    $("storageStatus").textContent = hasLimit ? "Google Drive account" : "Quota not reported by Drive";
    $("storageHint").textContent = hasLimit ? "Quota data provided by Google Drive." : "Drive did not report a storage limit for this account.";
    $("sidebarStorageValue").textContent = hasUsage ? formatBytes(used) : "Drive storage";
    $("sidebarStorageLabel").textContent = hasLimit ? `${percent}% of ${formatBytes(limit)} used` : "Quota not reported";
  } catch (error) {
    $("storageStatus").textContent = "Storage details unavailable";
    $("storageHint").textContent = error.message;
    $("sidebarStorageLabel").textContent = "Quota unavailable";
  }
}
function renderRecentFiles(listId = "recentFiles", files = recentFiles) {
  const list = $(listId);
  if (!list) return;
  list.replaceChildren();
  if (!files.length) {
    const empty = document.createElement("div"); empty.className = "dashboard-empty"; empty.textContent = "No recent files in this folder."; list.append(empty); return;
  }
  for (const file of files) {
    const row = document.createElement("article"); row.className = "recent-row";
    const icon = document.createElement("span"); icon.className = "recent-type-icon";
    const ext = file.name.includes(".") ? file.name.split(".").pop().slice(0, 4).toUpperCase() : "FILE";
    icon.textContent = ext;
    const info = document.createElement("button"); info.type = "button"; info.className = "recent-file-info";
    const name = document.createElement("strong"); name.textContent = file.name; name.title = file.name;
    const meta = document.createElement("small");
    const modified = file.modifiedTime ? new Date(file.modifiedTime).toLocaleDateString("en-US", { day: "numeric", month: "short" }) : "Date unavailable";
    meta.textContent = `${(file.mimeType || "File").split("/").pop()} � ${formatBytes(file.size)} � ${modified}`;
    info.append(name, meta); info.addEventListener("click", () => openFile(file));
    const actions = document.createElement("div"); actions.className = "recent-actions";
    if (file.webViewLink) {
      const share = document.createElement("button"); share.type = "button"; share.className = "recent-action"; share.textContent = "Share"; share.setAttribute("aria-label", `Copy Drive link for ${file.name}`);
      share.addEventListener("click", () => copyDriveLink(file)); actions.append(share);
      const open = document.createElement("button"); open.type = "button"; open.className = "recent-action"; open.textContent = "Drive"; open.setAttribute("aria-label", `Open ${file.name} in Drive`);
      open.addEventListener("click", () => window.open(file.webViewLink, "_blank", "noopener,noreferrer")); actions.append(open);
    }
    const canExport = ["application/vnd.google-apps.document", "application/vnd.google-apps.spreadsheet", "application/vnd.google-apps.presentation", "application/vnd.google-apps.drawing"].includes(file.mimeType);
    if (!file.mimeType.startsWith("application/vnd.google-apps.") || canExport) {
      const download = document.createElement("button"); download.type = "button"; download.className = "recent-action"; download.textContent = "Download"; download.setAttribute("aria-label", `Download ${file.name}`);
      download.addEventListener("click", () => { window.location.href = `/api/download?id=${encodeURIComponent(file.id)}`; }); actions.append(download);
    }
    row.append(icon, info, actions); list.append(row);
  }
}
async function loadTrashItems() {
  const tbody = $("trashRows");
  tbody.replaceChildren();
  const loading = document.createElement("tr"), cell = document.createElement("td");
  cell.colSpan = 4; cell.className = "empty"; cell.textContent = "Memuat Sampah...";
  loading.append(cell); tbody.append(loading);
  try {
    const data = await api("trash");
    const items = data.items || [];
    $("trashCount").textContent = String(items.length);
    tbody.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("tr"), emptyCell = document.createElement("td");
      emptyCell.colSpan = 4; emptyCell.className = "empty"; emptyCell.textContent = "Sampah kosong.";
      empty.append(emptyCell); tbody.append(empty); return;
    }
    for (const item of items) {
      const isFolder = item.mimeType === "application/vnd.google-apps.folder";
      const row = document.createElement("tr");
      const nameCell = document.createElement("td");
      const name = document.createElement("div"); name.className = "file-name trash-item-name";
      const icon = document.createElement("span"); icon.className = "file-icon";
      if (isFolder) { icon.append(createFolderGlyph()); }
      else {
        const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg"); glyph.setAttribute("viewBox", "0 0 24 24"); glyph.setAttribute("aria-hidden", "true");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", "M6 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V3.5Zm8 0v4h4M9 12h6m-6 3h6");
        glyph.append(path); icon.append(glyph);
      }
      const label = document.createElement("span"); label.textContent = item.name || "Item tanpa nama";
      name.append(icon, label); nameCell.append(name); row.append(nameCell);
      addCell(row, item.parentName || "Lokasi asal");
      addCell(row, isFolder ? "Folder" : (item.mimeType || "File").split("/").pop());
      const actions = document.createElement("td");
      const restore = document.createElement("button"); restore.type = "button"; restore.className = "small-action restore-action"; restore.textContent = "Pulihkan";
      restore.addEventListener("click", event => { event.stopPropagation(); restoreTrashItem(item); });
      actions.append(restore); row.append(actions); tbody.append(row);
    }
  } catch (error) {
    tbody.replaceChildren();
    $("trashCount").textContent = "0";
    showErrorPopup(error.message || "Gagal memuat Sampah.");
  }
}
async function restoreTrashItem(item) {
  try {
    const result = await api("restore", { method: "POST", body: JSON.stringify({ id: item.id }) });
    await loadTrashItems();
    if (result.file?.parents?.includes(currentParent)) await loadFiles(currentParent);
  } catch (error) {
    showErrorPopup(error.message || "Gagal memulihkan item.");
  }
}
async function loadRecentFiles(limit = 3, listId = "recentFiles") {
  const list = $(listId);
  if (!list) return;
  try {
    const params = new URLSearchParams({ limit: String(limit) });
    const parentId = currentParent || rootId;
    if (parentId) params.set("parentId", parentId);
    const data = await api(`recent?${params}`);
    const files = Array.isArray(data.files) ? data.files : [];
    if (listId === "recentFiles") recentFiles = files;
    renderRecentFiles(listId, files);
  } catch (error) {
    list.replaceChildren();
    const message = document.createElement("div"); message.className = "dashboard-empty"; message.textContent = error.message;
    list.append(message);
  }
}
function renderDashboard() {
  renderRecentFiles("recentFiles", recentFiles);
}
function renderCrumbs() {
  const container = $("breadcrumbs");
  container.replaceChildren();
  const controls = document.createElement("span");
  controls.className = "folder-history-controls";
  for (const [id, symbol, label, offset] of [["folderBackBtn", String.fromCharCode(8249), "Kembali ke folder sebelumnya", -1], ["folderForwardBtn", String.fromCharCode(8250), "Maju ke folder berikutnya", 1]]) {
    const button = document.createElement("button");
    button.type = "button"; button.id = id; button.className = "folder-history-btn";
    button.textContent = symbol; button.setAttribute("aria-label", label); button.title = label;
    button.addEventListener("click", () => moveFolderHistory(offset));
    controls.append(button);
  }
  container.append(controls);
  updateFolderHistoryButtons();
  crumbs.forEach((crumb, index) => {
    const btn = document.createElement("button"); btn.className = "crumb"; btn.textContent = crumb.name;
    btn.addEventListener("click", () => { crumbs = crumbs.slice(0, index + 1); loadFiles(crumb.id, index === 0); });
    container.append(btn);
    if (index < crumbs.length - 1) { const sep = document.createElement("span"); sep.textContent = String.fromCharCode(8250); container.append(sep); }
  });
}
function formatSize(bytes) {
  if (bytes == null || bytes === "") return "—";
  const n = Number(bytes); if (!Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`; if (n < 1024*1024) return `${(n/1024).toFixed(1)} KB`;
  return `${(n/(1024*1024)).toFixed(1)} MB`;
}
function addCell(row, text) { const td = document.createElement("td"); td.textContent = text; row.append(td); return td; }
function compareFiles(a, b) {
  const aFolder = a.mimeType === "application/vnd.google-apps.folder";
  const bFolder = b.mimeType === "application/vnd.google-apps.folder";
  if (aFolder !== bFolder) return aFolder ? -1 : 1;

  let result = 0;
  if (sortOrder === "size-asc" || sortOrder === "size-desc") {
    const aSize = Number(a.size), bSize = Number(b.size);
    const aHasSize = !aFolder && a.size != null && a.size !== "" && Number.isFinite(aSize);
    const bHasSize = !bFolder && b.size != null && b.size !== "" && Number.isFinite(bSize);
    if (aHasSize !== bHasSize) return aHasSize ? -1 : 1;
    if (aHasSize) result = sortOrder === "size-asc" ? aSize - bSize : bSize - aSize;
  } else if (sortOrder === "newest" || sortOrder === "oldest") {
    const aTime = Date.parse(a.modifiedTime);
    const bTime = Date.parse(b.modifiedTime);
    const aHasTime = Number.isFinite(aTime);
    const bHasTime = Number.isFinite(bTime);
    if (aHasTime !== bHasTime) return aHasTime ? -1 : 1;
    if (aHasTime) result = sortOrder === "newest" ? bTime - aTime : aTime - bTime;
  } else {
    result = nameCollator.compare(a.name, b.name);
    if (sortOrder === "name-desc") result *= -1;
  }
  return result || nameCollator.compare(a.name, b.name);
}
function renderFiles() {
  const tbody = $("fileRows"); tbody.replaceChildren();
  const query = $("searchInput").value.trim().toLowerCase();
  const items = allFiles.filter(f => f.name.toLowerCase().includes(query)).sort(compareFiles);
  if (!items.length) {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 5; td.className = "empty"; td.textContent = query ? "File tidak ditemukan." : "Folder ini masih kosong.";
    tr.append(td); tbody.append(tr); renderFileDetails(); return;
  }
  for (const file of items) {
    const folder = file.mimeType === "application/vnd.google-apps.folder";
    const tr = document.createElement("tr");
    if (folder) tr.classList.add("folder-row");
    if (selectedFileId === file.id) tr.classList.add("selected");
    tr.addEventListener("click", event => {
      if (event.target.closest(".small-action")) return;
      tbody.querySelector("tr.selected")?.classList.remove("selected");
      selectedFileId = file.id;
      tr.classList.add("selected");
      renderFileDetails();
    });
    tr.addEventListener("dblclick", event => {
      if (event.target.closest(".small-action")) return;
      openFile(file);
    });
    tr.addEventListener("contextmenu", event => {
      event.stopPropagation(); showContextMenu(event, file);
    });
    const nameCell = document.createElement("td"), wrap = document.createElement("div"), icon = document.createElement("span");
    wrap.className = "file-name"; icon.className = "file-icon";
    const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg"); glyph.setAttribute("viewBox", "0 0 24 24"); glyph.setAttribute("aria-hidden", "true");
    const glyphPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    glyphPath.setAttribute("d", folder ? "M3.5 6.5A1.5 1.5 0 0 1 5 5h5l2 2h7A1.5 1.5 0 0 1 20.5 8.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-11Z" : "M6 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V3.5Zm8 0v4h4M9 12h6m-6 3h6");
    if (!folder && isPreviewableImage(file)) {
      tr.classList.add("has-thumbnail");
      glyphPath.setAttribute("d", "M4 5h16v14H4z M4 15l4-4 3 3 3-4 6 7 M9 9h.01");
    }
    glyph.append(glyphPath); icon.append(glyph); wrap.append(icon);    if (folder) {
      const btn = document.createElement("button"); btn.className = "folder-name"; btn.textContent = file.name;
      wrap.append(btn);
    } else { const span = document.createElement("span"); span.textContent = file.name; wrap.append(span); }
    nameCell.append(wrap);
    if (!folder && isPreviewableImage(file)) {
      const thumbnail = document.createElement("img");
      thumbnail.className = "file-card-thumbnail";
      thumbnail.src = `/api/download?id=${encodeURIComponent(file.id)}&thumbnail=1`;
      thumbnail.alt = "";
      thumbnail.loading = "lazy";
      thumbnail.decoding = "async";
      thumbnail.addEventListener("error", async () => {
        if (thumbnail.dataset.errorChecked) return;
        thumbnail.dataset.errorChecked = "true";
        try {
          const response = await fetch(thumbnail.src, { credentials: "same-origin" });
          const contentType = response.headers.get("content-type") || "unknown response";
          const payload = response.ok ? {} : await response.json().catch(() => ({}));
          const detail = response.ok
            ? `server mengirim ${contentType}, tetapi gambar tidak terbaca`
            : `HTTP ${response.status}: ${payload.error || contentType}`;
          showNotice(`Pratinjau "${file.name}" gagal dimuat (${detail}).`, true);
        } catch {
          showNotice(`Endpoint gambar untuk "${file.name}" tidak dapat dijangkau.`, true);
        }
      });
      nameCell.append(thumbnail);
    }
    tr.append(nameCell);
    addCell(tr, folder ? "Folder" : (file.mimeType || "File").split("/").pop());
    addCell(tr, folder ? "—" : formatSize(file.size));
    addCell(tr, file.modifiedTime ? new Date(file.modifiedTime).toLocaleString("id-ID") : "—");
    const actions = document.createElement("td");
    if (!folder) {
      const nativeGoogleFile = file.mimeType.startsWith("application/vnd.google-apps.");
      const canExport = [
        "application/vnd.google-apps.document",
        "application/vnd.google-apps.spreadsheet",
        "application/vnd.google-apps.presentation",
        "application/vnd.google-apps.drawing"
      ].includes(file.mimeType);
      if (isPreviewableImage(file)) {
        const preview = document.createElement("button"); preview.className = "small-action"; preview.textContent = "Lihat";
        preview.addEventListener("click", () => showImagePreview(file)); actions.append(preview);
      }
      if (!nativeGoogleFile || canExport) {
        const dl = document.createElement("button"); dl.className = "small-action"; dl.textContent = "Unduh";
        dl.addEventListener("click", () => { window.location.href = `/api/download?id=${encodeURIComponent(file.id)}`; });
        actions.append(dl);
      }
      if (file.webViewLink) { const open = document.createElement("button"); open.className = "small-action"; open.textContent = "Drive"; open.addEventListener("click", () => window.open(file.webViewLink, "_blank", "noopener,noreferrer")); actions.append(open); }
    } else {
      const rename = document.createElement("button"); rename.className = "small-action"; rename.textContent = "Ganti nama";
      rename.addEventListener("click", () => renameItem(file));
      actions.append(rename);
      if (currentRole === "admin") {
        const hidden = file.appProperties?.hiddenFromUser === "true";
        const visibility = document.createElement("button");
        visibility.className = "small-action";
        visibility.textContent = hidden ? "Tampilkan ke user" : "Privatkan";
        visibility.title = hidden ? "Izinkan username biasa melihat folder" : "Hanya admin yang dapat melihat folder";
        visibility.addEventListener("click", () => toggleFolderVisibility(file));
        actions.append(visibility);
      }
    }
    const del = document.createElement("button"); del.className = "small-action delete-action"; del.textContent = "Hapus";
    del.addEventListener("click", () => deleteItem(file));
    actions.append(del);
    const more = document.createElement("button");
    more.type = "button";
    more.className = "small-action grid-more-action";
    const moreIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    moreIcon.setAttribute("viewBox", "0 0 24 24");
    moreIcon.setAttribute("aria-hidden", "true");
    for (const y of [5, 12, 19]) {
      const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", "12");
      dot.setAttribute("cy", String(y));
      dot.setAttribute("r", "1.7");
      moreIcon.append(dot);
    }
    more.append(moreIcon);
    more.setAttribute("aria-label", "Menu opsi file");
    more.title = "Menu opsi";
    more.addEventListener("click", event => { event.stopPropagation(); showContextMenu(event, file); });
    if (fileViewMode === "grid") nameCell.append(more);
    else actions.append(more);
    tr.append(actions); tbody.append(tr);
  }
  renderFileDetails();
}
const PREVIEWABLE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif"]);
function isPreviewableImage(file) { return PREVIEWABLE_IMAGE_TYPES.has(file.mimeType); }
function showImagePreview(file) {
  if (!isPreviewableImage(file)) return false;
  const dialog = $("imagePreviewDialog");
  const image = $("imagePreviewImage");
  const error = $("imagePreviewError");
  $("imagePreviewTitle").textContent = file.name;
  $("imagePreviewStatus").textContent = "Memuat gambar...";
  error.classList.add("hidden");
  image.classList.remove("hidden");
  image.alt = file.name;
  image.onload = () => { $("imagePreviewStatus").textContent = "Gambar berhasil dimuat"; };
  image.onerror = () => {
    image.classList.add("hidden");
    error.classList.remove("hidden");
    $("imagePreviewStatus").textContent = "Pratinjau gagal dimuat";
  };
  image.src = `/api/download?id=${encodeURIComponent(file.id)}&preview=1`;
  $("imagePreviewDownload").href = `/api/download?id=${encodeURIComponent(file.id)}`;
  const driveLink = $("imagePreviewDriveLink");
  driveLink.classList.toggle("hidden", !file.webViewLink);
  driveLink.href = file.webViewLink || "#";
  if (!dialog.open) dialog.showModal();
  return true;
}
function openFile(file) {
  if (file.mimeType === "application/vnd.google-apps.folder") {
    crumbs.push({ id: file.id, name: file.name });
    loadFiles(file.id);
    return;
  }
  if (showImagePreview(file)) return;
  if (!file.webViewLink) {
    showNotice(`File "${file.name}" tidak memiliki tautan untuk dibuka.`, true);
    return;
  }
  window.open(file.webViewLink, "_blank", "noopener,noreferrer");
}function renderFileDetails() {
  const panel = $("fileDetails");
  panel.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Detail file";
  panel.append(title);

  const file = allFiles.find(item => item.id === selectedFileId);
  if (!file) {
    selectedFileId = null;
    const empty = document.createElement("p");
    empty.className = "file-details-empty";
    empty.textContent = "Pilih file atau folder untuk melihat detailnya.";
    panel.append(empty);
    return;
  }

  const folder = file.mimeType === "application/vnd.google-apps.folder";
  const name = document.createElement("h3");
  name.className = "file-details-name";
  name.textContent = file.name;
  panel.append(name);
  const metadata = [
    ["Jenis", folder ? "Folder" : (file.mimeType || "File").split("/").pop()],
    ["Ukuran", folder ? "—" : formatSize(file.size)],
    ["Terakhir diubah", file.modifiedTime ? new Date(file.modifiedTime).toLocaleString("id-ID") : "—"]
  ];
  for (const [label, value] of metadata) {
    const item = document.createElement("div");
    item.className = "file-details-item";
    const key = document.createElement("span");
    key.textContent = label;
    const detail = document.createElement("strong");
    detail.textContent = value;
    item.append(key, detail);
    panel.append(item);
  }
  if (folder) {
    const open = document.createElement("button");
    open.type = "button";
    open.className = "primary file-details-open";
    open.textContent = "Buka folder";
    open.addEventListener("click", () => openFile(file));
    panel.append(open);
  } else {
    if (isPreviewableImage(file)) {
      const preview = document.createElement("button");
      preview.type = "button"; preview.className = "primary file-details-open"; preview.textContent = "Lihat gambar";
      preview.addEventListener("click", () => showImagePreview(file)); panel.append(preview);
    }
    if (file.webViewLink) {
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary file-details-open";
      open.textContent = "Buka di Google Drive";
      open.addEventListener("click", () => window.open(file.webViewLink, "_blank", "noopener,noreferrer"));
      panel.append(open);
    }
    const nativeGoogleFile = file.mimeType.startsWith("application/vnd.google-apps.");
    const canExport = [
      "application/vnd.google-apps.document",
      "application/vnd.google-apps.spreadsheet",
      "application/vnd.google-apps.presentation",
      "application/vnd.google-apps.drawing"
    ].includes(file.mimeType);
    if (!nativeGoogleFile || canExport) {
      const download = document.createElement("button");
      download.type = "button";
      download.className = "secondary file-details-download";
      download.textContent = "Unduh";
      download.addEventListener("click", () => {
        window.location.href = `/api/download?id=${encodeURIComponent(file.id)}`;
      });
      panel.append(download);
    }
  }
}
checkSession();
