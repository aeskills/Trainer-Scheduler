/**
 * TrainerPlan – Enterprise Google Drive Datahouse & Activity Links Webhook
 *
 * Dedicated Root Folder ("Trainer Scheduler Portal Datahouse"):
 *   https://drive.google.com/drive/folders/1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a
 *
 * Strict Hierarchy created automatically in Google Drive:
 *   Trainer Scheduler Portal Datahouse (1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a)
 *     └── {State Name}           (e.g. Uttar Pradesh, Delhi, Uttarakhand, Goa, Rajasthan...)
 *           └── {Trainer Name}   (auto-provisioned ONLY when trainer is Approved)
 *                 └── {DD/MM/YYYY} (e.g. 22/12/2026, 23/12/2026 — created LAZILY ONLY when a real photo is uploaded)
 *                       ├── EntryImage_{SchoolName}.jpg
 *                       ├── ExitImage_{SchoolName}.jpg
 *                       ├── 01_{SchoolName}.jpg
 *                       └── 02_{SchoolName}.jpg
 *
 * Zero-Garbage Policy:
 *   1. Approving a trainer creates ONLY {State Name} -> {Trainer Name}. No empty date folders are pre-created.
 *   2. A {DD/MM/YYYY} folder is created ONLY when an actual image is uploaded for that date.
 *   3. Replacing an Entry/Exit photo trashes the prior file so no duplicates accumulate.
 *   4. Deleting the last photo on a date automatically trashes the now-empty {DD/MM/YYYY} folder.
 */

var DATAHOUSE_ROOT_FOLDER_ID = "1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a";

var SHEET_IDS = {
  "Delhi": "1DLLKjvoUoo0DO45w3EZJGMBQfJfUztDY4W8tfNnr2uw",
  "Uttar Pradesh": "1Em3sqjwpjDO-dLffBrdNL5GDB3GxU3UBPMW5Qs3w3a8",
  "UP": "1Em3sqjwpjDO-dLffBrdNL5GDB3GxU3UBPMW5Qs3w3a8",
  "Uttarakhand": "1lSU9ZybieHdrja7jgcHETfouwvraljRQJm50lBI4EJU",
  "UK": "1lSU9ZybieHdrja7jgcHETfouwvraljRQJm50lBI4EJU"
};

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
  "goa": "Goa"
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
 * Run this once inside the Apps Script editor to verify Drive authorization
 * and inspect your Trainer Scheduler Portal Datahouse root folder.
 */
function authorizeDrive() {
  var root = getRootDatahouse();
  Logger.log("✅ Drive authorized! Datahouse Root: " + root.getName() + " (" + root.getUrl() + ")");
  return "Authorized: " + root.getName();
}

/**
 * Provision ONLY: Datahouse Root -> {State Name} -> {Trainer Name}
 * NEVER creates a date folder (zero-garbage guarantee).
 */
function provisionTrainerFolders(data) {
  var root = getRootDatahouse(data.rootFolderId);
  var stateName = normalizeStateFolderName(data.state);
  var trainerName = sanitizeFolderName(data.trainerName || data.trainer, "Field_Trainer");

  var stateFolder = getOrCreateFolder(root, stateName);
  var trainerFolder = getOrCreateFolder(stateFolder, trainerName);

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
 * Batch provision all Approved trainers: ensures State Folder -> Trainer Folder for each.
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

  return {
    ok: true,
    rootFolderName: root.getName(),
    rootFolderUrl: root.getUrl(),
    statesProvisioned: Object.keys(stateLinks).length,
    trainersProvisioned: Object.keys(trainerFolders).length,
    stateLinks: stateLinks,
    trainerFolders: trainerFolders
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
    // Fallback to exact client-provided standardized fileName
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
    // Only auto-remove if parent looks like a DD/MM/YYYY date folder and is now completely empty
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
 * Submits Adobe Express activity links to the state Google Sheet under Trainer's tab.
 */
function submitSheetLinks(data) {
  var state = normalizeStateFolderName(data.state || "Delhi");
  var sheetId = SHEET_IDS[state] || SHEET_IDS[data.state] || SHEET_IDS.Delhi;
  var ss = SpreadsheetApp.openById(sheetId);
  var trainerName = (data.trainerName || data.trainer || "Trainer").toString().trim();

  var sheets = ss.getSheets();
  var targetSheet = null;
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().trim().toLowerCase() === trainerName.toLowerCase()) {
      targetSheet = sheets[i];
      break;
    }
  }

  if (!targetSheet) {
    targetSheet = ss.insertSheet(trainerName);
    var header = targetSheet.getRange(1, 1, 1, 3);
    header.setValues([["DATE", "SCHOOL", "LINK"]]);
    header.setFontWeight("bold")
      .setBackground("#fce8e6")
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle");
    targetSheet.setRowHeight(1, 32);
    targetSheet.setColumnWidth(1, 140);
    targetSheet.setColumnWidth(2, 280);
    targetSheet.setColumnWidth(3, 650);
  }

  var rawLinks = data.links;
  var linkList = [];
  if (Array.isArray(rawLinks)) {
    linkList = rawLinks;
  } else if (typeof rawLinks === "string") {
    linkList = rawLinks.split(/[\r\n]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  }
  linkList = linkList.map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 5; });

  if (linkList.length === 0) {
    return { ok: false, error: "No valid links provided." };
  }

  var dateStr = (data.displayDate || data.date || Utilities.formatDate(new Date(), "Asia/Kolkata", "d MMMM")).toString().trim();
  var schoolName = (data.schoolName || "").toString().trim();

  var lastRow = targetSheet.getLastRow();
  var startRow = Math.max(2, lastRow + 1);

  var rows = linkList.map(function(link, idx) {
    return [
      idx === 0 ? dateStr : "",
      idx === 0 ? schoolName : "",
      link
    ];
  });

  var range = targetSheet.getRange(startRow, 1, rows.length, 3);
  range.setValues(rows);
  range.setVerticalAlignment("middle");

  return {
    ok: true,
    tabName: targetSheet.getName(),
    rowsAdded: rows.length,
    sheetUrl: ss.getUrl() + "#gid=" + targetSheet.getSheetId()
  };
}

/**
 * GET health check – confirms live connection to Trainer Scheduler Portal Datahouse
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
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      status: "ONLINE",
      message: "TrainerPlan Datahouse Webhook is ACTIVE!",
      executingUser: effectiveUser,
      rootFolderId: root.getId(),
      rootFolderName: root.getName(),
      rootFolderUrl: root.getUrl(),
      existingStateFolders: existingStates
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      status: "ERROR",
      error: err.toString(),
      hint: "Ensure the Web App is deployed with 'Execute as: Me' and 'Who has access: Anyone', and your account has Editor access to folder " + DATAHOUSE_ROOT_FOLDER_ID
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
    } else if (action === "deletePhoto") {
      output = handlePhotoDelete(data);
    } else if (action === "submitSheetLinks" || data.links) {
      output = submitSheetLinks(data);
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
