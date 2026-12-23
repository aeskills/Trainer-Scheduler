import { createHash } from "node:crypto";
import { DATAHOUSE_ROOT_FOLDER_ID, DRIVE_ROOT_FOLDER_ID } from "../config";
import { col, FieldValue } from "../lib/firebase";
import { PhotoCategory } from "../types";
import { DriveService, getDriveService } from "./DriveService";

const STATE_ALIASES: Record<string, string> = {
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

/** Normalize legacy abbreviations & custom state names into clean State Folder titles */
export function normalizeStateFolderName(raw?: string | null): string {
  const cleaned = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "Uttar Pradesh";
  const alias = STATE_ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;
  return cleaned
    .split(" ")
    .map((word) => {
      if (!word) return "";
      if (word.length <= 2 && word === word.toUpperCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/** Clean regular folder names (State / Trainer) */
export function cleanName(s: string): string {
  return s.replace(/[\\/:*?"<>|#%]+/g, " ").replace(/\s+/g, " ").trim() || "Unnamed";
}

/** Format "2026-12-23" -> "23/12/2026" (DD/MM/YYYY) for Drive Date Folder */
export function formatDateFolderDmy(dateStr: string): string {
  const s = (dateStr || "").trim();
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return `${iso[3].padStart(2, "0")}/${iso[2].padStart(2, "0")}/${iso[1]}`;
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) return `${dmy[1].padStart(2, "0")}/${dmy[2].padStart(2, "0")}/${dmy[3]}`;
  return cleanName(s);
}

/** File-name-safe school prefix: "St. Mary's School" -> "St_Marys_School". */
export function filePrefix(schoolName: string): string {
  return (
    schoolName
      .normalize("NFKD")
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .trim()
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 60) || "School"
  );
}

/**
 * Standardized Datahouse file naming:
 *   - entry -> EntryImage_{SchoolName}.{ext}
 *   - exit  -> ExitImage_{SchoolName}.{ext}
 *   - extra -> 01_{SchoolName}.{ext}, 02_{SchoolName}.{ext}, ...
 */
export function buildDatahouseFileName(params: {
  schoolName: string;
  category: PhotoCategory;
  extraIndex?: number;
  ext: string;
}): string {
  const seg = filePrefix(params.schoolName);
  const ext = params.ext.replace(/^\./, "").toLowerCase() || "jpg";
  if (params.category === "entry") return `EntryImage_${seg}.${ext}`;
  if (params.category === "exit") return `ExitImage_${seg}.${ext}`;
  const idx = Math.max(1, Math.floor(params.extraIndex ?? 1));
  return `${String(idx).padStart(2, "0")}_${seg}.${ext}`;
}

export function driveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${folderId}`;
}

export function rootFolderId(): string {
  return DRIVE_ROOT_FOLDER_ID.value() || DATAHOUSE_ROOT_FOLDER_ID;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Find-or-create one folder under `parentId`, cached in Firestore. A create()
 * lock prevents duplicate folders when several uploads race.
 */
async function ensureChild(drive: DriveService, parentId: string, name: string): Promise<string> {
  const key = createHash("sha256").update(`${drive.mode}|${parentId}|${name}`).digest("hex").slice(0, 40);
  const ref = col.driveFolders().doc(key);

  const cached = await ref.get();
  if (cached.get("folderId")) return cached.get("folderId");

  let haveLock = false;
  try {
    await ref.create({ parentId, name, status: "creating", createdAt: FieldValue.serverTimestamp() });
    haveLock = true;
  } catch {
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const s = await ref.get();
      if (s.get("folderId")) return s.get("folderId");
    }
  }

  try {
    const folderId = (await drive.findFolder(name, parentId)) ?? (await drive.createFolder(name, parentId));
    await ref.set({ parentId, name, folderId, status: "ready", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return folderId;
  } catch (e) {
    if (haveLock) await ref.delete().catch(() => undefined);
    throw e;
  }
}

/** Ensure State Folder -> Trainer Folder upon Trainer Approval (NEVER creates a date folder). */
export async function trainerFolder(
  state: string,
  trainerName: string,
  drive: DriveService = getDriveService(),
): Promise<{ stateName: string; stateFolderId: string; stateFolderUrl: string; trainerFolderId: string; trainerFolderUrl: string }> {
  const canonicalState = normalizeStateFolderName(state);
  const stateFolderId = await ensureChild(drive, rootFolderId(), cleanName(canonicalState));
  const trainerFolderId = await ensureChild(drive, stateFolderId, cleanName(trainerName));
  return {
    stateName: canonicalState,
    stateFolderId,
    stateFolderUrl: driveFolderUrl(stateFolderId),
    trainerFolderId,
    trainerFolderUrl: driveFolderUrl(trainerFolderId),
  };
}

/**
 * Lazily ensure Datahouse/{State}/{Trainer Name}/{DD/MM/YYYY} ONLY when a real photo is uploaded!
 * No empty date folders are ever created on plan saves or zero-upload days.
 */
export async function photosFolder(
  state: string,
  trainerName: string,
  date: string,
  drive: DriveService = getDriveService(),
): Promise<string> {
  const { trainerFolderId } = await trainerFolder(state, trainerName, drive);
  const dmyName = formatDateFolderDmy(date);
  return ensureChild(drive, trainerFolderId, dmyName);
}
