/**
 * TrainerPlan – Enterprise Google Drive Datahouse & School-Wise Export Links Webhook
 *
 * Dedicated Root Folder ("Trainer Scheduler Portal Datahouse"):
 *   https://drive.google.com/drive/folders/1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a
 *
 * 1. Strict Drive Hierarchy created automatically in Google Drive:
 *    Trainer Scheduler Portal Datahouse (1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a)
 *      ├── Trainer Export Links - Adobe Express   (Unified Google Sheet with one tab per trainer)
 *      └── {State Name}                           (e.g. Uttar Pradesh, Delhi, Uttarakhand, Goa, Rajasthan...)
 *            └── {Trainer Name}                   (auto-provisioned ONLY when trainer is Approved)
 *                  └── {DD/MM/YYYY}               (created LAZILY ONLY when a real photo is uploaded)
 *                        ├── EntryImage_{SchoolName}.jpg
 *                        ├── ExitImage_{SchoolName}.jpg
 *                        ├── 01_{SchoolName}.jpg
 *                        └── 02_{SchoolName}.jpg
 *
 * 2. Unified Export Links Google Sheet ("Trainer Export Links - Adobe Express"):
 *    - School-wise (NOT state-wise!) with one personal tab per trainer (e.g. Anirudh, Ashish Dokwal, Test, Sumit...)
 *    - Columns in every trainer tab:
 *        Timestamp | Date | School Name | Export Link
 *    - Links pasted in paragraphs, numbered lists, commas, or multiple lines are bifurcated
 *      automatically so each single link is written on its own row.
 *    - Multiple school visits on the same date append cleanly with each visit's exact save Timestamp.
 */

var DATAHOUSE_ROOT_FOLDER_ID = "1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a";
var EXPORT_LINKS_SHEET_NAME = "Trainer Export Links - Adobe Express";
var EXPORT_LINKS_SHEET_ID = "1mOyZ3jgS74b5NZPErB0C_Jdjt-O1UR0Jc4rn0_2Z7Nc"; // Live Export Links Sheet inside Datahouse
var DEFAULT_TRAINER_TABS = ["Anirudh", "Ashish Dokwal", "Test", "Sumit"];

var STATE_ALIASES = {
  "up": "Uttar Pradesh",
  "u.p.": "Uttar Pradesh",
  "uttar pradesh": "Uttar Pradesh",
  "uttar pardesh": "Uttar Pradesh",
  "uk": "Uttarakhand",
  "u.k.": "Uttarakhand",
  "uttarakhand": "Uttarakhand",
  "uttrakhand": "Uttarakhand",
  "dl": "Delhi",
  "delhi": "Delhi",
  "new delhi": "Delhi",
  "delhi ncr": "Delhi",
  "goa": "Goa",
  "rajasthan": "Rajasthan",
  "rj": "Rajasthan"
};

function normalizeStateFolderName(raw) {
  var cleaned = (raw || "").toString().trim().replace(/\s+/g, " ");
  if (!cleaned) return "Uttar Pradesh";
  var alias = STATE_ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;
  return cleaned.split(" ").map(function(word) {
    if (!word) return "";
    if (word.length <= 2 && word === word.toUpperCase()) return word;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).join(" ");
}

function sanitizeFolderName(raw, fallback) {
  var cleaned = (raw || "").toString().replace(/[\\/:*?"<>|#%]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || (fallback || "General");
}

function sanitizeSheetTabName(raw, fallback) {
  var cleaned = (raw || "").toString()
    .replace(/[\\/?*\[\]:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 95);
  return cleaned || (fallback || "Trainer");
}

function extractSheetIdFromInput(raw) {
  var s = (raw || "").toString().trim();
  if (!s) return "";
  var m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) return s;
  return "";
}

function formatDateFolderDmy(rawDate) {
  var s = (rawDate || "").toString().trim();
  if (!s) {
    return Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy");
  }
  var iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    var d1 = ("0" + iso[3]).slice(-2);
    var m1 = ("0" + iso[2]).slice(-2);
    return d1 + "/" + m1 + "/" + iso[1];
  }
  var dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    var d2 = ("0" + dmy[1]).slice(-2);
    var m2 = ("0" + dmy[2]).slice(-2);
    return d2 + "/" + m2 + "/" + dmy[3];
  }
  return s;
}

function formatIstTimestampNow() {
  return Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy, hh:mm:ss a");
}

function sanitizeSchoolFileSegment(rawSchool) {
  var cleaned = (rawSchool || "School").toString()
    .replace(/[\\/:*?"<>|#%&',.()[\]{}]+/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
  return cleaned || "School";
}

function getRootDatahouse(customRootId) {
  var id = (customRootId || DATAHOUSE_ROOT_FOLDER_ID).toString().trim();
  return DriveApp.getFolderById(id);
}

/**
 * Finds an existing child folder by name (case-insensitive) inside parentFolder,
 * or creates it if missing. Guarantees zero duplicate folders.
 */
function getOrCreateFolder(parentFolder, folderName) {
  var nameToFind = (folderName || "General").toString().trim();
  var folders = parentFolder.getFolders();
  while (folders.hasNext()) {
    var f = folders.next();
    if (!f.isTrashed() && f.getName().trim().toLowerCase() === nameToFind.toLowerCase()) {
      return f;
    }
  }
  return parentFolder.createFolder(nameToFind);
}

/**
 * Finds or creates the unified "Trainer Export Links - Adobe Express" Google Sheet
 * directly inside the Trainer Scheduler Portal Datahouse root folder.
 */
function getOrCreateExportLinksSpreadsheet(customSheetId, customRootId) {
  var props = PropertiesService.getScriptProperties();

  // 1. Explicit sheet ID from payload or constant
  var explicitId = extractSheetIdFromInput(customSheetId) || extractSheetIdFromInput(EXPORT_LINKS_SHEET_ID);
  if (explicitId) {
    var explicitSs = SpreadsheetApp.openById(explicitId);
    props.setProperty("EXPORT_LINKS_SHEET_ID", explicitSs.getId());
    return explicitSs;
  }

  // 2. Cached sheet ID in Script Properties (verify not trashed)
  var cachedId = props.getProperty("EXPORT_LINKS_SHEET_ID");
  if (cachedId) {
    try {
      var cachedFile = DriveApp.getFileById(cachedId);
      if (cachedFile && !cachedFile.isTrashed()) {
        return SpreadsheetApp.openById(cachedId);
      }
    } catch (cacheErr) {
      Logger.log("Cached Export Links sheet lookup notice: " + cacheErr);
    }
  }

  // 3. Search inside Datahouse root folder for an existing non-trashed Google Sheet with this name
  var root = getRootDatahouse(customRootId);
  var files = root.getFilesByType(MimeType.GOOGLE_SHEETS);
  while (files.hasNext()) {
    var f = files.next();
    if (!f.isTrashed() && f.getName().trim().toLowerCase() === EXPORT_LINKS_SHEET_NAME.toLowerCase()) {
      props.setProperty("EXPORT_LINKS_SHEET_ID", f.getId());
      return SpreadsheetApp.openById(f.getId());
    }
  }

  // 4. Create brand-new Google Sheet and move it cleanly into Trainer Scheduler Portal Datahouse
  var ss = SpreadsheetApp.create(EXPORT_LINKS_SHEET_NAME);
  var ssFile = DriveApp.getFileById(ss.getId());
  try {
    ssFile.moveTo(root);
  } catch (moveErr) {
    Logger.log("Sheet moveTo notice: " + moveErr);
  }
  try {
    ssFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (shareErr) {
    Logger.log("Sheet sharing notice: " + shareErr);
  }

  props.setProperty("EXPORT_LINKS_SHEET_ID", ss.getId());
  return ss;
}

/**
 * Ensures a trainer's personal tab exists in the Export Links Google Sheet
 * with formatted 4-column header: Timestamp | Date | School Name | Export Link
 */
function ensureTrainerLinksTab(ss, trainerName) {
  var cleanName = sanitizeSheetTabName(trainerName, "Trainer");
  var sheets = ss.getSheets();
  var targetSheet = null;

  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === cleanName.toLowerCase()) {
      targetSheet = sheets[i];
      break;
    }
  }

  var isNewTab = false;
  if (!targetSheet) {
    targetSheet = ss.insertSheet(cleanName);
    isNewTab = true;
  }

  // Initialize header row on new tabs or completely empty tabs
  var lastRow = targetSheet.getLastRow();
  var firstCell = lastRow > 0 ? String(targetSheet.getRange(1, 1).getValue() || "").trim() : "";

  if (isNewTab || lastRow === 0 || (lastRow === 1 && firstCell.toUpperCase() === "DATE")) {
    var header = targetSheet.getRange(1, 1, 1, 4);
    header.setValues([["Timestamp", "Date", "School Name", "Export Link"]]);
    header
      .setFontWeight("bold")
      .setFontColor("#ffffff")
      .setBackground("#4f46e5")
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle");
    targetSheet.setRowHeight(1, 34);
    targetSheet.setFrozenRows(1);
    targetSheet.setColumnWidth(1, 200); // Timestamp
    targetSheet.setColumnWidth(2, 125); // Date
    targetSheet.setColumnWidth(3, 280); // School Name
    targetSheet.setColumnWidth(4, 660); // Export Link
  }

  return targetSheet;
}

/**
 * Removes default empty "Sheet1" tab once at least one real trainer tab exists.
 */
function removeEmptyDefaultSheet1(ss) {
  try {
    var sheets = ss.getSheets();
    if (sheets.length <= 1) return;
    var defaultSheet = ss.getSheetByName("Sheet1");
    if (defaultSheet && defaultSheet.getLastRow() === 0) {
      ss.deleteSheet(defaultSheet);
    }
  } catch (err) {
    Logger.log("Cleanup Sheet1 notice: " + err);
  }
}

/**
 * Bifurcate pasted URLs (paragraph, numbered list, comma/semicolon-separated,
 * glued together without spaces, or multi-line) into clean unique single URLs.
 */
function extractExportLinksFromPayload(rawLinks, rawText) {
  var parts = [];
  if (Array.isArray(rawLinks)) {
    parts.push(rawLinks.join("\n"));
  } else if (typeof rawLinks === "string" && rawLinks.trim()) {
    parts.push(rawLinks);
  }
  if (typeof rawText === "string" && rawText.trim()) {
    parts.push(rawText);
  }

  var combined = parts.join("\n").trim();
  if (!combined) return [];

  var separated = combined
    .replace(/(https?:\/\/)/gi, " $1")
    .replace(/([,;)\]}])((?:www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/))/gi, "$1 $2");

  var urlRegex = /(?:https?:\/\/|www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/)[^\s<>"'`,;|]+/gi;
  var validUrlRegex = /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:\/[^\s]*)?$/i;

  var matches = separated.match(urlRegex) || [];
  var seen = {};
  var out = [];

  for (var i = 0; i < matches.length; i++) {
    var url = matches[i]
      .trim()
      .replace(/^[([{"'<]+/, "")
      .replace(/[)\]}"'>.,;:!?]+$/g, "");
    if (!/^https?:\/\//i.test(url)) {
      url = "https://" + url;
    }
    if (url.length < 10 || !validUrlRegex.test(url)) {
      continue;
    }
    var key = url.replace(/\/+$/, "");
    var protoHostMatch = key.match(/^(https?:\/\/[^\/]+)(.*)$/i);
    if (protoHostMatch) {
      key = protoHostMatch[1].toLowerCase() + protoHostMatch[2];
    }
    if (!seen[key]) {
      seen[key] = true;
      out.push(url);
    }
  }

  return out;
}

/**
 * Run this once inside the Apps Script editor to authorize BOTH Google Drive & Google Sheets
 * and create/verify the "Trainer Export Links - Adobe Express" sheet with all active trainer tabs.
 */
function authorizeDriveAndSheets() {
  var root = getRootDatahouse();
  var sheetInfo = provisionExportLinksSheet({
    rootFolderId: root.getId(),
    trainers: DEFAULT_TRAINER_TABS
  });
  Logger.log("✅ Drive authorized! Datahouse Root: " + root.getName() + " (" + root.getUrl() + ")");
  Logger.log("✅ Export Links Sheet ready: " + sheetInfo.sheetName + " (" + sheetInfo.sheetUrl + ")");
  Logger.log("✅ Trainer tabs: " + sheetInfo.tabs.join(", "));
  return "Authorized Drive (" + root.getName() + ") & Export Links Sheet (" + sheetInfo.sheetUrl + ")";
}

/** Alias kept for backward compatibility */
function authorizeDrive() {
  return authorizeDriveAndSheets();
}

/**
 * Provision the unified Export Links Google Sheet & tabs for all active trainers.
 */
function provisionExportLinksSheet(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getOrCreateExportLinksSpreadsheet(data.sheetId, data.rootFolderId);
    var rawTrainers = Array.isArray(data.trainers) && data.trainers.length > 0
      ? data.trainers
      : DEFAULT_TRAINER_TABS;

    var tabNames = [];
    var trainerTabUrls = {};

    for (var i = 0; i < rawTrainers.length; i++) {
      var item = rawTrainers[i];
      var name = typeof item === "string" ? item : (item && (item.name || item.trainerName));
      if (!name || !String(name).trim()) continue;
      var tab = ensureTrainerLinksTab(ss, name);
      tabNames.push(tab.getName());
      trainerTabUrls[tab.getName()] = ss.getUrl() + "#gid=" + tab.getSheetId();
    }

    removeEmptyDefaultSheet1(ss);

    return {
      ok: true,
      schemaVersion: 2,
      sheetId: ss.getId(),
      sheetName: ss.getName(),
      sheetUrl: ss.getUrl(),
      tabs: tabNames,
      trainerTabUrls: trainerTabUrls,
      tabsProvisioned: tabNames.length
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Provision ONLY: Datahouse Root -> {State Name} -> {Trainer Name}
 * Also ensures the trainer's tab exists in the unified Export Links Google Sheet.
 * NEVER creates a date folder (zero-garbage guarantee).
 */
function provisionTrainerFolders(data) {
  var root = getRootDatahouse(data.rootFolderId);
  var stateName = normalizeStateFolderName(data.state);
  var trainerName = sanitizeFolderName(data.trainerName || data.trainer, "Field_Trainer");

  var stateFolder = getOrCreateFolder(root, stateName);
  var trainerFolder = getOrCreateFolder(stateFolder, trainerName);

  var exportLinksSheetId = "";
  var exportLinksSheetUrl = "";
  var trainerTabUrl = "";
  try {
    var ss = getOrCreateExportLinksSpreadsheet(data.sheetId, data.rootFolderId);
    var tab = ensureTrainerLinksTab(ss, trainerName);
    removeEmptyDefaultSheet1(ss);
    exportLinksSheetId = ss.getId();
    exportLinksSheetUrl = ss.getUrl();
    trainerTabUrl = ss.getUrl() + "#gid=" + tab.getSheetId();
  } catch (sheetErr) {
    Logger.log("Auto-provisioning trainer sheet tab notice: " + sheetErr);
  }

  return {
    ok: true,
    stateName: stateFolder.getName(),
    stateFolderId: stateFolder.getId(),
    stateFolderUrl: stateFolder.getUrl(),
    trainerName: trainerFolder.getName(),
    trainerFolderId: trainerFolder.getId(),
    trainerFolderUrl: trainerFolder.getUrl(),
    rootFolderName: root.getName(),
    rootFolderUrl: root.getUrl(),
    exportLinksSheetId: exportLinksSheetId,
    exportLinksSheetUrl: exportLinksSheetUrl,
    trainerTabUrl: trainerTabUrl,
    hierarchy: root.getName() + " > " + stateFolder.getName() + " > " + trainerFolder.getName()
  };
}

/**
 * Provision ONLY a State Folder under Datahouse Root.
 */
function provisionStateFolder(data) {
  var root = getRootDatahouse(data.rootFolderId);
  var stateName = normalizeStateFolderName(data.state);
  var stateFolder = getOrCreateFolder(root, stateName);
  return {
    ok: true,
    stateName: stateFolder.getName(),
    stateFolderId: stateFolder.getId(),
    stateFolderUrl: stateFolder.getUrl(),
    hierarchy: root.getName() + " > " + stateFolder.getName()
  };
}

/**
 * Batch provision all Approved trainers: ensures State Folder -> Trainer Folder AND Trainer Export Links Sheet tabs.
 */
function provisionAllTrainers(data) {
  var root = getRootDatahouse(data.rootFolderId);
  var trainers = Array.isArray(data.trainers) ? data.trainers : [];
  var states = Array.isArray(data.states) ? data.states : [];

  var stateFolderCache = {};
  var stateLinks = {};
  var trainerFolders = {};

  function resolveState(rawState) {
    var st = normalizeStateFolderName(rawState);
    if (!stateFolderCache[st]) {
      var sf = getOrCreateFolder(root, st);
      stateFolderCache[st] = sf;
      stateLinks[st] = sf.getUrl();
    }
    return stateFolderCache[st];
  }

  for (var sIdx = 0; sIdx < states.length; sIdx++) {
    resolveState(states[sIdx]);
  }

  for (var i = 0; i < trainers.length; i++) {
    var t = trainers[i];
    if (!t || !t.name) continue;
    var sf = resolveState(t.state);
    var tf = getOrCreateFolder(sf, sanitizeFolderName(t.name, "Field_Trainer"));
    if (t.uid) {
      trainerFolders[t.uid] = {
        driveFolderId: tf.getId(),
        driveFolderUrl: tf.getUrl(),
        stateDriveFolderUrl: sf.getUrl(),
        state: sf.getName()
      };
    }
  }

  var exportLinksSheetId = "";
  var exportLinksSheetUrl = "";
  try {
    var sheetRes = provisionExportLinksSheet({
      sheetId: data.sheetId,
      rootFolderId: data.rootFolderId,
      trainers: trainers.length > 0 ? trainers : DEFAULT_TRAINER_TABS
    });
    exportLinksSheetId = sheetRes.sheetId || "";
    exportLinksSheetUrl = sheetRes.sheetUrl || "";
  } catch (sheetErr) {
    Logger.log("Batch provision sheet notice: " + sheetErr);
  }

  return {
    ok: true,
    rootFolderName: root.getName(),
    rootFolderUrl: root.getUrl(),
    statesProvisioned: Object.keys(stateLinks).length,
    trainersProvisioned: Object.keys(trainerFolders).length,
    stateLinks: stateLinks,
    trainerFolders: trainerFolders,
    exportLinksSheetId: exportLinksSheetId,
    exportLinksSheetUrl: exportLinksSheetUrl
  };
}

/**
 * Upload a real photo into:
 *   Datahouse Root -> {State Name} -> {Trainer Name} -> {DD/MM/YYYY}
 * File naming:
 *   - entry -> EntryImage_{SchoolName}.jpg (replaces older EntryImage for same school)
 *   - exit  -> ExitImage_{SchoolName}.jpg  (replaces older ExitImage for same school)
 *   - extra -> 01_{SchoolName}.jpg, 02_{SchoolName}.jpg, ...
 */
function handlePhotoUpload(data) {
  if (!data.base64 || data.base64.toString().trim().length === 0) {
    return {
      ok: false,
      error: "Empty image payload rejected — no date folder created (zero-garbage policy)."
    };
  }

  var root = getRootDatahouse(data.rootFolderId);
  var stateName = normalizeStateFolderName(data.state);
  var trainerName = sanitizeFolderName(data.trainerName || data.trainer, "Field_Trainer");
  var dateFolderName = formatDateFolderDmy(data.date);

  // Lazy hierarchy: State -> Trainer -> DD/MM/YYYY (date folder ONLY created right here on upload!)
  var stateFolder = getOrCreateFolder(root, stateName);
  var trainerFolder = getOrCreateFolder(stateFolder, trainerName);
  var dateFolder = getOrCreateFolder(trainerFolder, dateFolderName);

  var category = (data.category || "extra").toString().trim().toLowerCase();
  var schoolSeg = sanitizeSchoolFileSegment(data.schoolName || "");
  var ext = "jpg";
  if (data.mimeType === "image/png") ext = "png";
  else if (data.mimeType === "image/webp") ext = "webp";

  var finalFileName = "";
  if (category === "entry" && schoolSeg !== "School") {
    finalFileName = "EntryImage_" + schoolSeg + "." + ext;
  } else if (category === "exit" && schoolSeg !== "School") {
    finalFileName = "ExitImage_" + schoolSeg + "." + ext;
  } else if (category === "extra" && schoolSeg !== "School") {
    var startIdx = parseInt(data.extraIndex, 10);
    if (isNaN(startIdx) || startIdx < 1) startIdx = 1;
    var num = startIdx;
    var padded = num < 10 ? "0" + num : String(num);
    finalFileName = padded + "_" + schoolSeg + "." + ext;
    while (dateFolder.getFilesByName(finalFileName).hasNext()) {
      num++;
      padded = num < 10 ? "0" + num : String(num);
      finalFileName = padded + "_" + schoolSeg + "." + ext;
    }
  } else {
    finalFileName = (data.fileName || "01_School.jpg").toString().trim();
    if (!/\.(jpg|jpeg|png|webp)$/i.test(finalFileName)) {
      finalFileName = finalFileName + "." + ext;
    }
  }

  // For Entry / Exit slots, trash any prior photo with the exact same name so replacing never leaves garbage
  if (category === "entry" || category === "exit") {
    var existing = dateFolder.getFilesByName(finalFileName);
    while (existing.hasNext()) {
      try {
        existing.next().setTrashed(true);
      } catch (trashErr) {
        Logger.log("Replace trash notice: " + trashErr);
      }
    }
  }

  var decoded = Utilities.base64Decode(data.base64);
  var blob = Utilities.newBlob(decoded, data.mimeType || "image/jpeg", finalFileName);
  var file = dateFolder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (shareErr) {
    Logger.log("Sharing permission note: " + shareErr);
  }

  return {
    ok: true,
    fileId: file.getId(),
    link: file.getUrl(),
    dateFolderId: dateFolder.getId(),
    dateFolderUrl: dateFolder.getUrl(),
    folderLink: dateFolder.getUrl(),
    trainerFolderId: trainerFolder.getId(),
    trainerFolderUrl: trainerFolder.getUrl(),
    trainerFolderLink: trainerFolder.getUrl(),
    stateFolderId: stateFolder.getId(),
    stateFolderUrl: stateFolder.getUrl(),
    stateFolderLink: stateFolder.getUrl(),
    thumbUrl: "https://drive.google.com/thumbnail?id=" + file.getId() + "&sz=w480",
    fileName: file.getName(),
    hierarchy:
      root.getName() +
      " > " +
      stateFolder.getName() +
      " > " +
      trainerFolder.getName() +
      " > " +
      dateFolder.getName() +
      " > " +
      file.getName()
  };
}

/**
 * Delete a photo from Drive AND automatically trash its parent {DD/MM/YYYY} date folder
 * if that was the last file in the date folder (zero empty date folders!).
 */
function handlePhotoDelete(data) {
  var fileId = (data.fileId || "").toString().trim();
  if (!fileId || fileId.indexOf("drive_") === 0 || fileId.indexOf("mock") === 0) {
    return { ok: true, skipped: true };
  }

  var file = DriveApp.getFileById(fileId);
  var parents = file.getParents();
  var parentDateFolder = parents.hasNext() ? parents.next() : null;
  file.setTrashed(true);

  var cleanedEmptyDateFolder = false;
  if (parentDateFolder) {
    var folderName = parentDateFolder.getName().trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(folderName)) {
      var hasFiles = parentDateFolder.getFiles().hasNext();
      var hasSubfolders = parentDateFolder.getFolders().hasNext();
      if (!hasFiles && !hasSubfolders) {
        parentDateFolder.setTrashed(true);
        cleanedEmptyDateFolder = true;
      }
    }
  }

  return {
    ok: true,
    trashedFileId: fileId,
    cleanedEmptyDateFolder: cleanedEmptyDateFolder
  };
}

/**
 * School-wise submission of bifurcated Adobe Express export links
 * into the unified Export Links Google Sheet under the Trainer's personal tab.
 *
 * Columns (1 single link per row):
 *   Timestamp | Date | School Name | Export Link
 */
function submitSchoolExportLinks(data) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var trainerName = (data.trainerName || data.trainer || "Trainer").toString().trim();
    var schoolName = (data.schoolName || "").toString().trim();
    if (!schoolName) {
      return { ok: false, error: "School Name is required." };
    }

    var linkList = extractExportLinksFromPayload(data.exportLinks || data.links, data.rawText);
    if (linkList.length === 0) {
      return { ok: false, error: "No valid export links detected." };
    }

    var ss = getOrCreateExportLinksSpreadsheet(data.sheetId, data.rootFolderId);
    var targetSheet = ensureTrainerLinksTab(ss, trainerName);
    removeEmptyDefaultSheet1(ss);

    var timestampStr = (data.timestamp || "").toString().trim() || formatIstTimestampNow();
    var dateStr = formatDateFolderDmy(data.date || data.displayDate);

    var lastRow = targetSheet.getLastRow();
    var startRow = Math.max(2, lastRow + 1);

    // First row of this response holds Timestamp, Date & School Name; remaining links keep cols A–C blank
    var rows = linkList.map(function(link, idx) {
      return [
        idx === 0 ? timestampStr : "",
        idx === 0 ? dateStr : "",
        idx === 0 ? schoolName : "",
        link
      ];
    });

    // Keep columns 1-3 as plain text so DD/MM/YYYY dates never get flipped to MM/DD/YYYY; leave col 4 auto-linked
    targetSheet.getRange(startRow, 1, rows.length, 3).setNumberFormat("@");

    var range = targetSheet.getRange(startRow, 1, rows.length, 4);
    range.setValues(rows);
    range.setVerticalAlignment("middle");

    // Subtle visual grouping between separate school visit submissions
    var prevBg = startRow > 2 ? targetSheet.getRange(startRow - 1, 1).getBackground() : "#ffffff";
    var batchBg = prevBg === "#f8fafc" ? "#ffffff" : "#f8fafc";
    range.setBackground(batchBg);
    if (startRow > 2) {
      targetSheet.getRange(startRow, 1, 1, 4).setBorder(true, null, null, null, null, null, "#cbd5e1", SpreadsheetApp.BorderStyle.SOLID);
    }

    return {
      ok: true,
      schemaVersion: 2,
      syncedToGoogleSheet: true,
      sheetId: ss.getId(),
      sheetName: ss.getName(),
      sheetUrl: ss.getUrl(),
      tabUrl: ss.getUrl() + "#gid=" + targetSheet.getSheetId(),
      tabName: targetSheet.getName(),
      timestamp: timestampStr,
      date: dateStr,
      schoolName: schoolName,
      rowsAdded: rows.length,
      links: linkList
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * GET health check – confirms live connection to Datahouse Drive & Export Links Google Sheet
 */
function doGet(e) {
  try {
    var rootId = (e && e.parameter && e.parameter.rootFolderId) || DATAHOUSE_ROOT_FOLDER_ID;
    var root = getRootDatahouse(rootId);
    var effectiveUser = Session.getEffectiveUser().getEmail();
    var existingStates = [];
    var it = root.getFolders();
    while (it.hasNext()) {
      var f = it.next();
      if (!f.isTrashed()) existingStates.push(f.getName());
    }

    var sheetId = "";
    var sheetUrl = "";
    try {
      var cachedId = PropertiesService.getScriptProperties().getProperty("EXPORT_LINKS_SHEET_ID");
      if (cachedId) {
        var fSheet = DriveApp.getFileById(cachedId);
        if (fSheet && !fSheet.isTrashed()) {
          sheetId = fSheet.getId();
          sheetUrl = fSheet.getUrl();
        }
      }
    } catch (sheetCheckErr) {
      Logger.log("doGet sheet check notice: " + sheetCheckErr);
    }

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      schemaVersion: 2,
      status: "ONLINE",
      message: "TrainerPlan Datahouse & Export Links Webhook is ACTIVE!",
      executingUser: effectiveUser,
      rootFolderId: root.getId(),
      rootFolderName: root.getName(),
      rootFolderUrl: root.getUrl(),
      existingStateFolders: existingStates,
      exportLinksSheetId: sheetId,
      exportLinksSheetUrl: sheetUrl
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      status: "ERROR",
      error: err.toString(),
      hint: "Ensure the Web App is deployed with 'Execute as: Me' and 'Who has access: Anyone', and authorized for both Drive & Google Sheets."
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * POST router
 */
function doPost(e) {
  try {
    var raw = e && e.postData ? e.postData.contents : "{}";
    var data = JSON.parse(raw);
    var action = (data.action || "").toString().trim();

    var output;
    if (action === "provisionTrainer") {
      output = provisionTrainerFolders(data);
    } else if (action === "provisionState") {
      output = provisionStateFolder(data);
    } else if (action === "provisionAll") {
      output = provisionAllTrainers(data);
    } else if (action === "provisionExportLinksSheet") {
      output = provisionExportLinksSheet(data);
    } else if (action === "deletePhoto") {
      output = handlePhotoDelete(data);
    } else if (action === "submitSchoolExportLinks" || action === "submitSheetLinks" || data.exportLinks || data.links) {
      output = submitSchoolExportLinks(data);
    } else {
      output = handlePhotoUpload(data);
    }

    return ContentService.createTextOutput(JSON.stringify(output))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: err.toString(),
      stack: err.stack || ""
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
