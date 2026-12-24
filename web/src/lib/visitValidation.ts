import { Visit } from "../types";
import {
  getEntryExportLinks,
  getVisitExportLinkEntries,
  MIN_EXPORT_LINKS_PER_SCHOOL,
} from "./exportLinks";

export interface ValidationResult {
  ok: boolean;
  missing: string[];
  warnings: string[];
}

/**
 * Validates whether a visit has met all criteria for final submission.
 * Mirrors the server-side validator in functions/src/visits/validation.ts.
 */
export function validateForSubmit(
  visit: Pick<Visit, "schools" | "photos" | "adobeGalleryDone" | "exportLinkEntries" | "adobeSubmissionLinks">
): ValidationResult {
  const missing: string[] = [];
  const warnings: string[] = [];

  if (!visit.schools || visit.schools.length === 0) {
    missing.push("Add at least one school");
    return { ok: false, missing, warnings };
  }

  visit.schools.forEach((s, i) => {
    const label = s.name?.trim() ? `"${s.name.trim()}"` : `School ${i + 1}`;

    if (!s.name?.trim()) {
      missing.push(`School ${i + 1}: Name required`);
    }

    if (
      s.targetStudents === null ||
      s.targetStudents === undefined ||
      !Number.isInteger(s.targetStudents) ||
      s.targetStudents <= 0
    ) {
      missing.push(`${label}: Target students number required`);
    }

    if (
      s.trainedStudents === null ||
      s.trainedStudents === undefined ||
      !Number.isInteger(s.trainedStudents) ||
      s.trainedStudents <= 0
    ) {
      missing.push(`${label}: Students trained today required (must be at least 1)`);
    }

    const photoList = visit.photos?.[s.id] || [];
    const hasEntryPhoto = photoList.some((p) => p.category === "entry");
    const hasExitPhoto = photoList.some((p) => p.category === "exit");

    if (!hasEntryPhoto) {
      missing.push(`${label}: Entry photo required`);
    }

    if (!hasExitPhoto) {
      missing.push(`${label}: Exit photo required`);
    }

    if (
      s.targetStudents !== null &&
      s.trainedStudents !== null &&
      s.trainedStudents > s.targetStudents
    ) {
      warnings.push(`${label}: Students trained (${s.trainedStudents}) exceeds target (${s.targetStudents})`);
    }
  });

  if (!visit.adobeGalleryDone) {
    missing.push("Confirmation of top pictures uploaded to Adobe Express gallery");
  }

  // Validate Export Links entries (placed below the Adobe Express Gallery checkbox)
  const linkEntries = getVisitExportLinkEntries(visit);
  if (linkEntries.length === 0) {
    missing.push(
      `Export Links: Add school name & minimum ${MIN_EXPORT_LINKS_PER_SCHOOL} Adobe Express export links`
    );
  } else {
    linkEntries.forEach((entry, idx) => {
      const entryLabel = entry.schoolName?.trim()
        ? `Export Links ("${entry.schoolName.trim()}")`
        : `Export Links Entry ${idx + 1}`;

      if (!entry.schoolName?.trim()) {
        missing.push(`Export Links Entry ${idx + 1}: School name required`);
      }

      const links = getEntryExportLinks(entry);
      if (links.length < MIN_EXPORT_LINKS_PER_SCHOOL) {
        missing.push(
          `${entryLabel}: Minimum ${MIN_EXPORT_LINKS_PER_SCHOOL} Adobe Express export links required (${links.length}/${MIN_EXPORT_LINKS_PER_SCHOOL} added)`
        );
      }
    });
  }

  return {
    ok: missing.length === 0,
    missing,
    warnings,
  };
}
