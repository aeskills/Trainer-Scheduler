import { ExportLinkEntry, School, Visit } from "../types";

export const MIN_EXPORT_LINKS_PER_SCHOOL = 5;

export interface ValidationResult {
  ok: boolean;
  missing: string[];
  warnings: string[];
}

const URL_MATCH_REGEX =
  /(?:https?:\/\/|www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/)[^\s<>"'`,;|]+/gi;

const VALID_HTTP_URL_REGEX =
  /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:\/[^\s]*)?$/i;

export function extractExportLinksFromSource(source?: string | string[] | null): string[] {
  const combined = Array.isArray(source) ? source.join("\n") : String(source || "");
  if (!combined.trim()) return [];

  const separated = combined
    .replace(/(https?:\/\/)/gi, " $1")
    .replace(/([,;)\]}])((?:www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/))/gi, "$1 $2");

  const matches = separated.match(URL_MATCH_REGEX) || [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of matches) {
    let url = raw
      .trim()
      .replace(/^[([{"'<]+/, "")
      .replace(/[)\]}"'>.,;:!?]+$/g, "");
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    if (url.length < 10 || !VALID_HTTP_URL_REGEX.test(url)) continue;
    let key = url.replace(/\/+$/, "");
    try {
      const parsed = new URL(url);
      key = `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}${parsed.hash}`;
    } catch {
      // keep fallback key
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

export function extractSchoolExportLinks(school: Pick<School, "exportLinks" | "exportLinksText">): string[] {
  if (typeof school.exportLinksText === "string") {
    return extractExportLinksFromSource(school.exportLinksText);
  }
  return extractExportLinksFromSource(school.exportLinks);
}

export function extractEntryExportLinks(entry: Pick<ExportLinkEntry, "links" | "rawText">): string[] {
  if (typeof entry.rawText === "string") {
    return extractExportLinksFromSource(entry.rawText);
  }
  return extractExportLinksFromSource(entry.links);
}

/** Mirrors web/src/lib/visitValidation.ts – keep the two in sync. */
export function validateForSubmit(
  visit: Pick<Visit, "schools" | "photos" | "adobeGalleryDone" | "exportLinkEntries">
): ValidationResult {
  const missing: string[] = [];
  const warnings: string[] = [];
  if (!visit.schools?.length) missing.push("Add at least one school");

  visit.schools.forEach((s, i) => {
    const label = s.name?.trim() || `School ${i + 1}`;
    if (!s.name?.trim()) missing.push(`School ${i + 1}: name`);
    if (!Number.isInteger(s.targetStudents) || (s.targetStudents ?? 0) <= 0) missing.push(`${label}: target students`);
    if (!Number.isInteger(s.trainedStudents) || (s.trainedStudents ?? 0) <= 0) missing.push(`${label}: students trained`);
    const schoolPhotos = visit.photos?.[s.id] ?? [];
    if (!schoolPhotos.some((p) => p.category === "entry")) missing.push(`${label}: entry photo`);
    if (!schoolPhotos.some((p) => p.category === "exit")) missing.push(`${label}: exit photo`);
    if (
      Number.isInteger(s.targetStudents) &&
      Number.isInteger(s.trainedStudents) &&
      (s.trainedStudents as number) > (s.targetStudents as number)
    ) {
      warnings.push(`${label}: trained (${s.trainedStudents}) is more than target (${s.targetStudents})`);
    }
  });

  if (!visit.adobeGalleryDone) missing.push("Confirm Adobe Express gallery upload");

  // Resolve checklist-level exportLinkEntries (with backward compatibility for legacy school.exportLinks)
  let entries: ExportLinkEntry[] = Array.isArray(visit.exportLinkEntries)
    ? visit.exportLinkEntries
    : [];
  if (entries.length === 0) {
    entries = (visit.schools || [])
      .filter((s) => extractSchoolExportLinks(s).length > 0)
      .map((s) => ({
        id: `entry_${s.id}`,
        schoolName: s.name || "",
        links: extractSchoolExportLinks(s),
      }));
  }

  if (entries.length === 0) {
    missing.push(`Export links: at least ${MIN_EXPORT_LINKS_PER_SCHOOL} links required`);
  } else {
    entries.forEach((entry, idx) => {
      const label = entry.schoolName?.trim()
        ? `Export links (${entry.schoolName.trim()})`
        : `Export links entry ${idx + 1}`;
      if (!entry.schoolName?.trim()) {
        missing.push(`Export links entry ${idx + 1}: school name`);
      }
      const links = extractEntryExportLinks(entry);
      if (links.length < MIN_EXPORT_LINKS_PER_SCHOOL) {
        missing.push(`${label}: at least ${MIN_EXPORT_LINKS_PER_SCHOOL} export links (${links.length}/${MIN_EXPORT_LINKS_PER_SCHOOL})`);
      }
    });
  }

  return { ok: missing.length === 0, missing, warnings };
}
