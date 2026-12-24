import { ExportLinkEntry, School, Visit } from "../types";

export const MIN_EXPORT_LINKS_PER_SCHOOL = 5;

export interface ExtractedLinksResult {
  links: string[];
  duplicateCount: number;
  rawMatchCount: number;
}

const URL_MATCH_REGEX =
  /(?:https?:\/\/|www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/)[^\s<>"'`,;|]+/gi;

const VALID_HTTP_URL_REGEX =
  /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:\/[^\s]*)?$/i;

/**
 * Clean trailing sentence punctuation from a matched URL without damaging valid query/URN segments.
 */
function cleanMatchedUrl(raw: string): string {
  let url = raw.trim();
  // Strip leading opening wrappers if any slipped through
  url = url.replace(/^[([{"'<]+/, "");
  // Strip trailing punctuation/wrappers often pasted from paragraphs or WhatsApp messages
  url = url.replace(/[)\]}"'>.,;:!?]+$/g, "");
  // Ensure protocol for bare domains like "new.express.adobe.com/..." or "www.example.com/..."
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  return url;
}

/**
 * Normalize URL key for duplicate detection (case-insensitive protocol/host, strips trailing slash).
 */
function canonicalLinkKey(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.host.toLowerCase();
    const proto = parsed.protocol.toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${proto}//${host}${path}${parsed.search}${parsed.hash}`;
  } catch {
    return url.trim().replace(/\/+$/, "");
  }
}

/**
 * Bifurcate pasted links (whether one per line, numbered list, comma/semicolon-separated,
 * glued together without spaces, or embedded inside a free-form paragraph) into clean,
 * deduplicated single URLs suitable for row-by-row storage in Google Sheets.
 */
export function extractExportLinks(
  input: string | string[] | null | undefined
): ExtractedLinksResult {
  if (!input) {
    return { links: [], duplicateCount: 0, rawMatchCount: 0 };
  }

  const combined = Array.isArray(input) ? input.join("\n") : String(input);
  if (!combined.trim()) {
    return { links: [], duplicateCount: 0, rawMatchCount: 0 };
  }

  // Insert whitespace before glued protocols or known bare Adobe Express URLs so concatenated links split cleanly
  const separated = combined
    .replace(/(https?:\/\/)/gi, " $1")
    .replace(/([,;)\]}])((?:www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/))/gi, "$1 $2");

  const matches = separated.match(URL_MATCH_REGEX) || [];
  const seen = new Set<string>();
  const links: string[] = [];
  let duplicateCount = 0;
  let rawMatchCount = 0;

  for (const m of matches) {
    const cleaned = cleanMatchedUrl(m);
    if (cleaned.length < 10 || !VALID_HTTP_URL_REGEX.test(cleaned)) {
      continue;
    }
    rawMatchCount += 1;
    const key = canonicalLinkKey(cleaned);
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    links.push(cleaned);
  }

  return { links, duplicateCount, rawMatchCount };
}

/**
 * Resolve the current clean bifurcated export links for a school.
 * Uses `exportLinksText` when present (so live edits are always reflected),
 * falling back to `exportLinks` array when loaded from structured data.
 */
export function getSchoolExportLinks(
  school: Pick<School, "exportLinks" | "exportLinksText"> | null | undefined
): string[] {
  if (!school) return [];
  if (typeof school.exportLinksText === "string") {
    return extractExportLinks(school.exportLinksText).links;
  }
  return extractExportLinks(school.exportLinks).links;
}

/**
 * Resolve clean bifurcated export links for an ExportLinkEntry.
 */
export function getEntryExportLinks(
  entry: Pick<ExportLinkEntry, "links" | "rawText"> | null | undefined
): string[] {
  if (!entry) return [];
  if (typeof entry.rawText === "string") {
    return extractExportLinks(entry.rawText).links;
  }
  return extractExportLinks(entry.links).links;
}

/**
 * Resolve all normalized ExportLinkEntry items for a visit, supporting both
 * the checklist-level `exportLinkEntries` and any legacy school/visit-level links.
 */
export function getVisitExportLinkEntries(
  visit: Pick<Visit, "exportLinkEntries" | "schools" | "adobeSubmissionLinks"> | null | undefined
): ExportLinkEntry[] {
  if (!visit) return [];
  if (Array.isArray(visit.exportLinkEntries) && visit.exportLinkEntries.length > 0) {
    return visit.exportLinkEntries;
  }
  // Backward compatibility: lift legacy school-level or visit-level links if present
  const fromSchools: ExportLinkEntry[] = [];
  for (const s of visit.schools || []) {
    const links = getSchoolExportLinks(s);
    if (links.length > 0 || (typeof s.exportLinksText === "string" && s.exportLinksText.trim())) {
      fromSchools.push({
        id: `entry_${s.id}`,
        schoolName: s.name || "",
        rawText: s.exportLinksText ?? links.join("\n"),
        links,
        submittedAt: s.exportLinksSubmittedAt,
        submittedCount: s.exportLinksSubmittedCount,
        submittedHash: s.exportLinksSubmittedHash,
        tabName: s.exportLinksTabName,
        sheetUrl: s.exportLinksSheetUrl,
      });
    }
  }
  if (fromSchools.length > 0) return fromSchools;

  if (Array.isArray(visit.adobeSubmissionLinks) && visit.adobeSubmissionLinks.length > 0) {
    return [
      {
        id: "entry_legacy_1",
        schoolName: visit.schools?.[0]?.name || "",
        rawText: visit.adobeSubmissionLinks.join("\n"),
        links: extractExportLinks(visit.adobeSubmissionLinks).links,
      },
    ];
  }
  return [];
}

/**
 * Deterministic fingerprint of a school's name + bifurcated links to prevent
 * duplicate Google Sheet submissions when the exact same batch was already saved.
 */
export function buildExportLinksFingerprint(
  schoolName: string,
  links: string[]
): string {
  const normSchool = (schoolName || "").trim().toLowerCase();
  const normLinks = links.map(canonicalLinkKey).join("|");
  return `${normSchool}::${normLinks}`;
}

/**
 * Format an ISO visit date ("2026-12-24") into "DD/MM/YYYY" ("24/12/2026") for Google Sheets.
 */
export function formatSheetDateDmy(rawDate?: string): string {
  const s = (rawDate || "").trim();
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    return `${iso[3].padStart(2, "0")}/${iso[2].padStart(2, "0")}/${iso[1]}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    return `${dmy[1].padStart(2, "0")}/${dmy[2].padStart(2, "0")}/${dmy[3]}`;
  }
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const ist = new Date(utc + 330 * 60000);
  const dd = String(ist.getDate()).padStart(2, "0");
  const mm = String(ist.getMonth() + 1).padStart(2, "0");
  const yyyy = ist.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Format current timestamp in IST as "DD/MM/YYYY, hh:mm:ss AM/PM" for the Timestamp column.
 */
export function formatISTTimestamp(date: Date = new Date()): string {
  const utc = date.getTime() + date.getTimezoneOffset() * 60000;
  const ist = new Date(utc + 330 * 60000);
  const dd = String(ist.getDate()).padStart(2, "0");
  const mm = String(ist.getMonth() + 1).padStart(2, "0");
  const yyyy = ist.getFullYear();
  const h24 = ist.getHours();
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = String(h24 % 12 || 12).padStart(2, "0");
  const min = String(ist.getMinutes()).padStart(2, "0");
  const sec = String(ist.getSeconds()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy}, ${h12}:${min}:${sec} ${ampm}`;
}
