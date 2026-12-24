import { Photo, PhotoCategory } from "../types";

/**
 * Dedicated Google Drive Root Datahouse: "Trainer Scheduler Portal Datahouse"
 * Folder hierarchy:
 *   Trainer Scheduler Portal Datahouse
 *     └── {State Name}           (e.g. Uttar Pradesh, Delhi, Uttarakhand, Goa, ...)
 *           └── {Trainer Name}   (auto-provisioned upon Admin approval)
 *                 └── {DD/MM/YYYY} (created LAZILY only when at least 1 photo is uploaded — zero empty folders)
 *                       ├── EntryImage_{SchoolName}.jpg
 *                       ├── ExitImage_{SchoolName}.jpg
 *                       ├── 01_{SchoolName}.jpg
 *                       └── 02_{SchoolName}.jpg
 */
export const DATAHOUSE_ROOT_NAME = "Trainer Scheduler Portal Datahouse";
export const DATAHOUSE_ROOT_FOLDER_ID = "1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a";
export const DATAHOUSE_ROOT_FOLDER_URL = `https://drive.google.com/drive/folders/${DATAHOUSE_ROOT_FOLDER_ID}`;
export const EXPORT_LINKS_SHEET_NAME = "Trainer Export Links - Trainer Scheduler Portal";
export const EXPORT_LINKS_SHEET_ID = "1mOyZ3jgS74b5NZPErB0C_Jdjt-O1UR0Jc4rn0_2Z7Nc";
export const EXPORT_LINKS_SHEET_URL = `https://docs.google.com/spreadsheets/d/${EXPORT_LINKS_SHEET_ID}/edit`;
export const DEFAULT_DRIVE_WEBHOOK_URL =
  import.meta.env?.VITE_DRIVE_WEBHOOK_URL ||
  "https://script.google.com/macros/s/AKfycbwWuynLIUZThrjRtkf0dVR0SNRQKtIW3J1g6jweR5YTYGiUyBUWPQ1UnPX4AbNB4ckSAA/exec";

/** Extract Google Spreadsheet ID from either a raw ID or a full docs.google.com/spreadsheets/d/{ID}/... URL */
export function extractSpreadsheetId(raw?: string | null): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) return s;
  return "";
}

export function buildSpreadsheetUrl(sheetId?: string | null): string {
  const id = extractSpreadsheetId(sheetId);
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : "";
}

export const DEFAULT_STATES: string[] = [
  "Uttar Pradesh",
  "Delhi",
  "Uttarakhand",
  "Goa",
  "Rajasthan",
];

/** Canonical state alias map so legacy codes ("UP", "UK") and typos normalize cleanly */
const STATE_ALIAS_MAP: Record<string, string> = {
  up: "Uttar Pradesh",
  "u.p.": "Uttar Pradesh",
  "uttar pradesh": "Uttar Pradesh",
  "uttar pardesh": "Uttar Pradesh",
  uk: "Uttarakhand",
  "u.k.": "Uttarakhand",
  uttarakhand: "Uttarakhand",
  uttrakhand: "Uttarakhand",
  dl: "Delhi",
  delhi: "Delhi",
  "new delhi": "Delhi",
  "delhi ncr": "Delhi",
  goa: "Goa",
};

/** Short display code for compact badges / pills */
const STATE_SHORT_CODE: Record<string, string> = {
  "Uttar Pradesh": "UP",
  Uttarakhand: "UK",
  Delhi: "DL",
  Goa: "GA",
};

/** Normalize any state string ("UP", "uttar pardesh", "goa", "madhya pradesh") to a clean canonical folder/display name */
export function normalizeStateName(raw?: string | null): string {
  const cleaned = (raw || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "Uttar Pradesh";

  const alias = STATE_ALIAS_MAP[cleaned.toLowerCase()];
  if (alias) return alias;

  // Title-case multi-word state names cleanly (e.g. "madhya pradesh" -> "Madhya Pradesh")
  return cleaned
    .split(" ")
    .map((word) => {
      if (!word) return "";
      if (word.length <= 2 && word === word.toUpperCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/** Compact 2-letter code for avatar badges (e.g. "Uttar Pradesh" -> "UP", "Rajasthan" -> "RA") */
export function getStateShortCode(state?: string | null): string {
  const canonical = normalizeStateName(state);
  if (STATE_SHORT_CODE[canonical]) return STATE_SHORT_CODE[canonical];
  const words = canonical.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return canonical.slice(0, 2).toUpperCase();
}

/** Merge default states, configured states, and any states on trainers/visits into a clean sorted list */
export function collectAvailableStates(
  configuredStates?: string[],
  extraStates?: (string | undefined | null)[]
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const add = (s?: string | null) => {
    if (!s || !s.trim()) return;
    const norm = normalizeStateName(s);
    if (!seen.has(norm)) {
      seen.add(norm);
      ordered.push(norm);
    }
  };

  for (const s of DEFAULT_STATES) add(s);
  for (const s of configuredStates || []) add(s);
  for (const s of extraStates || []) add(s);

  return ordered;
}

/** Lookup helper for state-keyed maps (checks canonical name plus legacy UP/UK aliases) */
export function lookupStateMapValue(
  map: Record<string, string> | undefined,
  state?: string | null
): string {
  if (!map || !state) return "";
  const canonical = normalizeStateName(state);
  if (map[canonical]) return map[canonical];
  if (map[state]) return map[state];
  const short = STATE_SHORT_CODE[canonical];
  if (short && map[short]) return map[short];
  // Legacy key fallback ("UP", "UK")
  if (canonical === "Uttar Pradesh" && map.UP) return map.UP;
  if (canonical === "Uttarakhand" && map.UK) return map.UK;
  return "";
}

/** Clean folder name for State or Trainer inside Google Drive (strips illegal characters) */
export function sanitizeDriveFolderName(name: string, fallback = "General"): string {
  const cleaned = (name || "")
    .replace(/[\\/:*?"<>|#%]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

/**
 * Format an ISO visit date ("2026-12-23") into the exact Drive Date Folder name: "23/12/2026" (DD/MM/YYYY).
 * If already in DD/MM/YYYY format, returns normalized DD/MM/YYYY.
 */
export function formatDriveDateFolder(dateStr: string): string {
  const s = (dateStr || "").trim();
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }
  return s || "Unknown_Date";
}

/**
 * Sanitize a School Name for unambiguous file naming across multi-school visits.
 * Example: "PM Shri Padri (Jhansi)" -> "PM_Shri_Padri_Jhansi"
 */
export function sanitizeSchoolFileSegment(schoolName: string): string {
  const cleaned = (schoolName || "")
    .normalize("NFKD")
    .replace(/[\\/:*?"<>|#%&',.()[\]{}]+/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
  return cleaned || "School";
}

/**
 * Compute the next zero-padded extra photo index (1 -> "01", 2 -> "02") for a school,
 * scanning existing extra photos so deletions never cause duplicate filenames.
 */
export function getNextExtraPhotoIndex(existingSchoolPhotos: Photo[]): number {
  const extras = existingSchoolPhotos.filter(
    (p) => p.category !== "entry" && p.category !== "exit"
  );
  let maxNum = 0;
  for (const p of extras) {
    const m = (p.fileName || "").match(/^(\d{1,3})_/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return Math.max(maxNum + 1, extras.length + 1);
}

/**
 * Build the exact standardized Datahouse filename:
 *   - entry -> EntryImage_{SchoolName}.jpg
 *   - exit  -> ExitImage_{SchoolName}.jpg
 *   - extra -> 01_{SchoolName}.jpg, 02_{SchoolName}.jpg, ...
 */
export function buildDrivePhotoFileName(params: {
  schoolName: string;
  category: PhotoCategory;
  extraIndex?: number;
  ext?: string;
}): string {
  const schoolSeg = sanitizeSchoolFileSegment(params.schoolName);
  const ext = (params.ext || "jpg").replace(/^\./, "").toLowerCase() || "jpg";

  if (params.category === "entry") {
    return `EntryImage_${schoolSeg}.${ext}`;
  }
  if (params.category === "exit") {
    return `ExitImage_${schoolSeg}.${ext}`;
  }
  const idx = Math.max(1, Math.floor(params.extraIndex || 1));
  const padded = String(idx).padStart(2, "0");
  return `${padded}_${schoolSeg}.${ext}`;
}

/** Human-readable Google Drive hierarchy path for UI display & audit logs */
export function buildDriveHierarchyPreview(params: {
  state: string;
  trainerName: string;
  date?: string;
  fileName?: string;
}): string {
  const segments = [
    DATAHOUSE_ROOT_NAME,
    normalizeStateName(params.state),
    sanitizeDriveFolderName(params.trainerName, "Field_Trainer"),
  ];
  if (params.date) {
    segments.push(formatDriveDateFolder(params.date));
  }
  if (params.fileName) {
    segments.push(params.fileName);
  }
  return segments.join(" / ");
}
