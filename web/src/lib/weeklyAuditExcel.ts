import { AppUser, Photo, TrainerWeeklyAudit, Visit, WeeklyAuditBatch, WeeklyAuditRow } from "../types";
import { dateKeyFromStr, displayDate, formatISTDate, getNowInIST } from "./dates";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Parse "yyyy-MM-dd" into a local Date safely without UTC shift */
function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Return yyyy-MM-dd string for Monday of the given date's Mon–Sat week.
 *  If no date is passed and today is Sunday, defaults to the Mon–Sat week that just finished. */
export function getMondayOfWeek(dateStr?: string): string {
  const base = dateStr ? parseYmd(dateStr) : getNowInIST();
  const dow = base.getDay(); // 0=Sun, 1=Mon..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(base.getFullYear(), base.getMonth(), base.getDate() + diffToMon);
  return formatISTDate(mon);
}

/** Return Saturday yyyy-MM-dd (Monday + 5 days) */
export function getSaturdayOfWeek(mondayStr: string): string {
  const mon = parseYmd(mondayStr);
  const sat = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 5);
  return formatISTDate(sat);
}

/** Shift a Monday yyyy-MM-dd by N weeks (+1 = next week, -1 = previous week) */
export function shiftWeekKey(mondayStr: string, weeksDelta: number): string {
  const mon = parseYmd(mondayStr);
  const shifted = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + weeksDelta * 7);
  return formatISTDate(shifted);
}

/** Format "yyyy-MM-dd" as "dd-MM-yyyy" for filename readability */
export function formatDmyDash(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  if (!y || !m || !d) return ymd;
  return `${d}-${m}-${y}`;
}

/** Human-readable week label: "28 Dec 2026 – 2 Jan 2027" */
export function formatWeekRangeLabel(mondayStr: string): string {
  const sat = getSaturdayOfWeek(mondayStr);
  return `${displayDate(mondayStr)} – ${displayDate(sat)}`;
}

/** All 6 working dates (Mon–Sat) for a week */
export function getMonToSatDates(mondayStr: string): { date: string; day: string }[] {
  const mon = parseYmd(mondayStr);
  const out: { date: string; day: string }[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
    out.push({
      date: formatISTDate(d),
      day: DAY_NAMES[d.getDay()],
    });
  }
  return out;
}

function isYesValue(val?: string): boolean {
  const clean = (val || "").trim().toLowerCase();
  return clean === "yes" || clean === "y" || clean === "true" || clean === "done" || clean === "1" || clean === "✓";
}

/**
 * Extract the Mon–Sat week Monday key directly from an uploaded filename.
 * Supports:
 *   - 28-12-2026_to_02-01-2027.xlsx / 28_12_2026-02_01_2027.xlsx / 28.12.2026_02.01.2027.xlsx
 *   - 2026-12-28_to_2027-01-02.xlsx / 2026_12_28.xlsx
 *   - 28 Dec 2026 - 02 Jan 2027.xlsx / 28Dec2026.xlsx
 */
export function extractWeekKeyFromFileName(fileName: string): string | null {
  const base = fileName.replace(/\.[^/.]+$/, "");
  const candidates: { index: number; priority: number; ymd: string }[] = [];

  // 1. YYYY[-_./]MM[-_./]DD (consistent separator)
  const isoRe = /(?<!\d)(20\d{2})([-_./])(\d{1,2})\2(\d{1,2})(?!\d)/g;
  for (const m of base.matchAll(isoRe)) {
    const y = Number(m[1]);
    const mo = Number(m[3]);
    const d = Number(m[4]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      candidates.push({
        index: m.index ?? 0,
        priority: 1,
        ymd: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      });
    }
  }

  // 2. DD[-_./]MM[-_./]YYYY (standard Indian date format like 28-12-2026 or 28_12_2026)
  const dmyRe = /(?<!\d)(\d{1,2})([-_./])(\d{1,2})\2(20\d{2})(?!\d)/g;
  for (const m of base.matchAll(dmyRe)) {
    const d = Number(m[1]);
    const mo = Number(m[3]);
    const y = Number(m[4]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      candidates.push({
        index: m.index ?? 0,
        priority: 1,
        ymd: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      });
    }
  }

  // 3. Natural month name: "28 Dec 2026" or "28Dec2026"
  const monthNames: Record<string, number> = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };
  const natRe =
    /(?<!\d)(\d{1,2})[\s_-]*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s_-]*(20\d{2})(?!\d)/gi;
  for (const m of base.matchAll(natRe)) {
    const d = Number(m[1]);
    const mo = monthNames[m[2].toLowerCase()];
    const y = Number(m[3]);
    if (mo && d >= 1 && d <= 31) {
      candidates.push({
        index: m.index ?? 0,
        priority: 1,
        ymd: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      });
    }
  }

  // 4. Short 2-digit year fallback: DD[-_./]MM[-_./]YY (e.g. 28-12-26_to_02-01-27)
  if (candidates.length === 0) {
    const dmyShortRe = /(?<!\d)(\d{1,2})([-_./])(\d{1,2})\2(\d{2})(?!\d)/g;
    for (const m of base.matchAll(dmyShortRe)) {
      const d = Number(m[1]);
      const mo = Number(m[3]);
      const y = 2000 + Number(m[4]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        candidates.push({
          index: m.index ?? 0,
          priority: 2,
          ymd: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  // Pick the earliest date in the filename (e.g., Monday start date in "28-12-2026-02-01-2027.xlsx")
  candidates.sort((a, b) => a.index - b.index || a.priority - b.priority);
  return getMondayOfWeek(candidates[0].ymd);
}

/** Compute TrainerWeeklyAudit metrics & reality grade from parsed rows */
export function buildTrainerWeeklyAudit(
  trainer: Pick<AppUser, "uid" | "name" | "state" | "email">,
  rows: WeeklyAuditRow[]
): TrainerWeeklyAudit {
  const activeDates = new Set<string>();
  let schoolsCount = 0;
  let committedTarget = 0;
  let claimedTrained = 0;
  let verifiedTrained = 0;
  let studentLinksCount = 0;
  let flaggedRows = 0;
  let entryPhotoYesCount = 0;
  let exitPhotoYesCount = 0;
  let bothPhotosCount = 0;
  let evaluatedProofRows = 0;

  for (const r of rows) {
    const hasActivity =
      r.schoolName.trim().length > 0 ||
      r.committedTarget > 0 ||
      r.claimedTrained > 0 ||
      r.verifiedTrained > 0;
    if (!hasActivity) continue;

    evaluatedProofRows += 1;
    const hasEntry = isYesValue(r.entryPhoto);
    const hasExit = isYesValue(r.exitPhoto);
    if (hasEntry) entryPhotoYesCount += 1;
    if (hasExit) exitPhotoYesCount += 1;
    if (hasEntry && hasExit) bothPhotosCount += 1;

    if (
      r.date &&
      (r.verifiedTrained > 0 ||
        r.claimedTrained > 0 ||
        hasEntry ||
        hasExit ||
        (r.visitStatus || "").toLowerCase() === "submitted")
    ) {
      activeDates.add(r.date);
    }
    if (r.schoolName.trim() && r.schoolName.trim() !== "(No school specified)") {
      schoolsCount += 1;
    }
    committedTarget += r.committedTarget;
    claimedTrained += r.claimedTrained;
    verifiedTrained += r.verifiedTrained;
    studentLinksCount += r.studentLinksCount || 0;

    const flagLower = (r.verificationFlag || "").trim().toLowerCase();
    const missingProofFlag = (r.committedTarget > 0 || r.verifiedTrained > 0) && (!hasEntry || !hasExit);
    if (
      (flagLower &&
        flagLower !== "verified" &&
        flagLower !== "ok" &&
        flagLower !== "matched" &&
        flagLower !== "-") ||
      missingProofFlag
    ) {
      flaggedRows += 1;
    }
  }

  const targetGap = verifiedTrained - committedTarget;
  const targetAchievedPct =
    committedTarget > 0 ? Math.round((verifiedTrained / committedTarget) * 100) : 0;

  const claimVariance = verifiedTrained - claimedTrained;
  let reportingAccuracyPct = 100;
  if (claimedTrained > 0) {
    const diffRatio =
      Math.abs(verifiedTrained - claimedTrained) / Math.max(claimedTrained, verifiedTrained);
    reportingAccuracyPct = Math.max(0, Math.min(100, Math.round((1 - diffRatio) * 100)));
  } else if (verifiedTrained === 0 && committedTarget === 0) {
    reportingAccuracyPct = 0;
  }

  const proofCompliancePct =
    evaluatedProofRows > 0 ? Math.round((bothPhotosCount / evaluatedProofRows) * 100) : 0;

  // Reality Performance Score (0–100):
  // 70% Real Target Achieved (capped at 100%) + 20% Entry & Exit Image Compliance + 10% Reporting Accuracy
  const cappedTargetPct = Math.min(100, targetAchievedPct);
  const score =
    committedTarget === 0 && verifiedTrained === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(cappedTargetPct * 0.7 + proofCompliancePct * 0.2 + reportingAccuracyPct * 0.1)
          )
        );

  let grade: "A+" | "A" | "B" | "C" = "C";
  if (score >= 90) grade = "A+";
  else if (score >= 80) grade = "A";
  else if (score >= 65) grade = "B";

  return {
    trainerId: trainer.uid,
    trainerName: trainer.name,
    state: trainer.state || "UP",
    email: trainer.email || "",
    daysActive: activeDates.size,
    schoolsCount,
    committedTarget,
    claimedTrained,
    verifiedTrained,
    targetGap,
    targetAchievedPct,
    claimVariance,
    reportingAccuracyPct,
    entryPhotoYesCount,
    exitPhotoYesCount,
    proofCompliancePct,
    studentLinksCount,
    flaggedRows,
    score,
    grade,
    rows,
  };
}

/**
 * UNIFIED ANALYTICS RECONCILIATION:
 * Combines Admin-uploaded verified weekly Excel batches with live day-by-day app visits.
 * - For any week that HAS an uploaded Admin Excel (e.g. Week 1: 28/12/2026 – 02/01/2027),
 *   the verified Excel rows REPLACE that exact week's live visits for the trainers in that audit.
 * - For any unaudited / upcoming / current week (e.g. Week 2: 04/01/2027 onwards),
 *   the app continues calculating analytics dynamically from live trainer submissions day by day!
 */
export function mergeVisitsWithWeeklyAudits(
  liveVisits: Visit[],
  audits: WeeklyAuditBatch[]
): Visit[] {
  if (!audits || audits.length === 0) return liveVisits;

  // Map every audited (trainerId + date) window so we replace only audited trainer-weeks
  const auditedRanges: { start: string; end: string; trainerIds: Set<string>; batch: WeeklyAuditBatch }[] =
    audits.map((batch) => ({
      start: batch.weekKey,
      end: batch.weekEndDate || getSaturdayOfWeek(batch.weekKey),
      trainerIds: new Set(Object.keys(batch.trainers || {})),
      batch,
    }));

  // Index original live visits for metadata fallback (e.g. adobeGalleryDone, drive links)
  const liveByTrainerDate = new Map<string, Visit>();
  for (const v of liveVisits) {
    liveByTrainerDate.set(`${v.trainerId}_${v.date}`, v);
  }

  // 1. Keep all live visits that are NOT covered by an audited week for that trainer
  const merged: Visit[] = [];
  for (const v of liveVisits) {
    const isOverridden = auditedRanges.some(
      (r) => v.date >= r.start && v.date <= r.end && r.trainerIds.has(v.trainerId)
    );
    if (!isOverridden) {
      merged.push(v);
    }
  }

  // 2. Synthesize verified Visit records from every uploaded audit batch (newest wins if duplicate weekKey)
  const sortedAudits = [...audits].sort((a, b) => a.weekKey.localeCompare(b.weekKey));
  for (const batch of sortedAudits) {
    for (const tAudit of Object.values(batch.trainers || {})) {
      // Group audited rows by date for this trainer
      const rowsByDate = new Map<string, WeeklyAuditRow[]>();
      for (const row of tAudit.rows || []) {
        const d = row.date || batch.weekKey;
        const arr = rowsByDate.get(d) || [];
        arr.push(row);
        rowsByDate.set(d, arr);
      }

      for (const [dateStr, dayRows] of rowsByDate.entries()) {
        const origLive = liveByTrainerDate.get(`${tAudit.trainerId}_${dateStr}`);
        const photosMap: Record<string, Photo[]> = {};
        let totalPhotoCount = 0;

        const schools = dayRows.map((r, idx) => {
          const schoolId = origLive?.schools?.[idx]?.id || `audit_${batch.weekKey}_${idx}`;
          const existingPhotos = origLive?.photos?.[schoolId] || [];
          const schoolPhotos: Photo[] = [];

          if (isYesValue(r.entryPhoto)) {
            const existingEntry = existingPhotos.find((p) => p.category === "entry");
            schoolPhotos.push(
              existingEntry || {
                id: `p_entry_${schoolId}`,
                driveFileId: "verified_excel",
                link: "https://drive.google.com",
                thumbUrl: "",
                fileName: `${(r.schoolName || "School").replace(/\s+/g, "_")}_Entry.jpg`,
                category: "entry",
                uploadedAt: batch.uploadedAt,
                uploadedBy: tAudit.trainerName,
              }
            );
          }
          if (isYesValue(r.exitPhoto)) {
            const existingExit = existingPhotos.find((p) => p.category === "exit");
            schoolPhotos.push(
              existingExit || {
                id: `p_exit_${schoolId}`,
                driveFileId: "verified_excel",
                link: "https://drive.google.com",
                thumbUrl: "",
                fileName: `${(r.schoolName || "School").replace(/\s+/g, "_")}_Exit.jpg`,
                category: "exit",
                uploadedAt: batch.uploadedAt,
                uploadedBy: tAudit.trainerName,
              }
            );
          }

          // Preserve extra photos from live visit if present
          for (const ep of existingPhotos) {
            if (ep.category !== "entry" && ep.category !== "exit") {
              schoolPhotos.push(ep);
            }
          }

          photosMap[schoolId] = schoolPhotos;
          totalPhotoCount += schoolPhotos.length;

          return {
            id: schoolId,
            name: r.schoolName || "School Visit",
            targetStudents: r.committedTarget,
            trainedStudents: r.verifiedTrained,
          };
        });

        const anyVerified = dayRows.some(
          (r) => r.verifiedTrained > 0 || isYesValue(r.entryPhoto) || isYesValue(r.exitPhoto)
        );
        const statusLower = (dayRows[0]?.visitStatus || "").toLowerCase();
        const status: Visit["status"] =
          statusLower === "missed"
            ? "MISSED"
            : anyVerified
            ? "SUBMITTED"
            : dayRows.some((r) => r.committedTarget > 0)
            ? "MISSED"
            : "SUBMITTED";

        merged.push({
          id: `${tAudit.trainerId}_${dateStr}`,
          trainerId: tAudit.trainerId,
          trainerName: tAudit.trainerName,
          state: tAudit.state,
          date: dateStr,
          dateKey: dateKeyFromStr(dateStr),
          status,
          schools,
          photos: photosMap,
          photoCount: totalPhotoCount,
          adobeGalleryDone:
            origLive?.adobeGalleryDone ??
            dayRows.some((r) => r.adobeGalleryDone || (isYesValue(r.entryPhoto) && isYesValue(r.exitPhoto))),
          submittedAt: origLive?.submittedAt || { toDate: () => new Date(batch.uploadedAt) },
          updatedAtMs: batch.uploadedAt,
        });
      }
    }
  }

  return merged.sort((a, b) => b.dateKey - a.dateKey);
}

/** Normalize header key for flexible matching across manual & generated spreadsheets */
function normHeader(h: unknown): string {
  return String(h ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Parse numeric cell cleanly */
function parseNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : null;
  const cleaned = String(v).replace(/[,%\s]/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === "—") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Parse Excel serial number or human date string into "yyyy-MM-dd" */
function parseExcelDate(val: unknown): string {
  if (val === null || val === undefined || val === "") return "";

  if (typeof val === "number" && val > 20000 && val < 80000) {
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  if (val instanceof Date && !isNaN(val.getTime())) {
    return formatISTDate(val);
  }

  const s = String(val).trim();
  if (!s) return "";

  // yyyy-MM-dd or yyyy/MM/dd
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }

  // dd/MM/yyyy or dd-MM-yyyy or dd.MM.yyyy
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[1].padStart(2, "0")}`;
  }

  // dd/MM/yy or dd-MM-yy
  const dmyShort = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (dmyShort) {
    return `20${dmyShort[3]}-${dmyShort[2].padStart(2, "0")}-${dmyShort[1].padStart(2, "0")}`;
  }

  // Natural date strings like "28 Dec 2026"
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime()) && parsed.getFullYear() >= 2020) {
    return formatISTDate(parsed);
  }

  return "";
}

/** Match a sheet name or cell string against trainer roster */
function matchTrainer(label: string, trainers: AppUser[]): AppUser | null {
  const clean = label.trim().toLowerCase();
  if (!clean) return null;

  let found = trainers.find(
    (t) =>
      t.name.trim().toLowerCase() === clean ||
      t.email.trim().toLowerCase() === clean ||
      t.uid.trim().toLowerCase() === clean
  );
  if (found) return found;

  const baseName = clean.replace(/\s*[\(\[-].*$/, "").trim();
  found = trainers.find((t) => t.name.trim().toLowerCase() === baseName);
  if (found) return found;

  found = trainers.find(
    (t) =>
      t.name.trim().toLowerCase().startsWith(baseName) ||
      baseName.startsWith(t.name.trim().toLowerCase())
  );
  return found || null;
}

const SKIP_SHEET_NAMES = new Set([
  "weekly summary",
  "summary",
  "overview",
  "all trainers",
  "dashboard",
  "instructions",
  "readme",
  "leaderboard",
  "state performance",
]);

function sanitizeSheetName(name: string, used: Set<string>): string {
  const cleaned = name.replace(/[\\/?*\[\]:]/g, "").trim().slice(0, 28) || "Trainer";
  let candidate = cleaned;
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${cleaned.slice(0, 25)}_${i}`;
    i++;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Generates and downloads a clean, simple 6-column multi-tab Weekly Excel (.xlsx) workbook
 * with the week dates right in the filename (e.g. TrainerPlan_Week_28-12-2026_to_02-01-2027.xlsx).
 *
 * Each trainer's tab has:
 *   Date | School Name | Target Given | Target Achieved | Entry Image (Yes/No) | Exit Image (Yes/No) | Sunday Remark
 */
export async function downloadWeeklyRealityTemplate(params: {
  weekKey: string; // Monday yyyy-MM-dd
  trainers: AppUser[];
  visits: Visit[];
}): Promise<void> {
  const XLSX = await import("xlsx");
  const { weekKey, trainers, visits } = params;
  const weekDates = getMonToSatDates(weekKey);
  const weekEnd = getSaturdayOfWeek(weekKey);
  const weekDateSet = new Set(weekDates.map((d) => d.date));

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>(["weekly summary"]);

  const onlyTrainers = trainers.filter((t) => t.role === "trainer");
  const summaryRows: any[] = [];
  const trainerSheets: { name: string; ws: any }[] = [];

  for (const trainer of onlyTrainers) {
    const trainerVisitsByDate = new Map<string, Visit>();
    for (const v of visits) {
      if (v.trainerId === trainer.uid && weekDateSet.has(v.date)) {
        trainerVisitsByDate.set(v.date, v);
      }
    }

    const aoa: any[][] = [
      [
        "Date",
        "School Name",
        "Target Given",
        "Target Achieved",
        "Entry Image (Yes/No)",
        "Exit Image (Yes/No)",
        "Sunday Remark (Optional)",
      ],
    ];

    let totalTarget = 0;
    let totalClaimed = 0;
    let submittedDays = 0;
    let excelRowNum = 2;

    for (const wd of weekDates) {
      const v = trainerVisitsByDate.get(wd.date);
      if (v && v.schools && v.schools.length > 0) {
        if (v.status === "SUBMITTED") submittedDays += 1;

        v.schools.forEach((s) => {
          const target = s.targetStudents || 0;
          const claimed = s.trainedStudents || 0;
          totalTarget += target;
          totalClaimed += claimed;

          const photos = v.photos?.[s.id] || [];
          const hasEntry = photos.some((p) => p.category === "entry");
          const hasExit = photos.some((p) => p.category === "exit");

          aoa.push([
            formatDmyDash(wd.date),
            s.name || "",
            target,
            claimed || "", // Admin verifies/updates real Target Achieved on Sunday
            hasEntry ? "Yes" : "No",
            hasExit ? "Yes" : "No",
            "",
          ]);
          excelRowNum += 1;
        });
      } else {
        aoa.push([formatDmyDash(wd.date), "", 0, "", "No", "No", ""]);
        excelRowNum += 1;
      }
    }

    const lastDataRow = excelRowNum - 1;
    aoa.push([
      "TOTAL",
      `${submittedDays}/6 days`,
      { f: `SUM(C2:C${lastDataRow})` },
      { f: `SUM(D2:D${lastDataRow})` },
      "",
      "",
      "",
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [
      { wch: 14 }, // Date
      { wch: 30 }, // School Name
      { wch: 15 }, // Target Given
      { wch: 17 }, // Target Achieved
      { wch: 22 }, // Entry Image
      { wch: 22 }, // Exit Image
      { wch: 30 }, // Remark
    ];

    const tabName = sanitizeSheetName(trainer.name, usedSheetNames);
    trainerSheets.push({ name: tabName, ws });

    summaryRows.push({
      "Trainer Name": trainer.name,
      State: trainer.state,
      "Week (Mon–Sat)": `${formatDmyDash(weekKey)} to ${formatDmyDash(weekEnd)}`,
      "Target Given": { f: `'${tabName}'!C${excelRowNum}` },
      "App Claimed": totalClaimed,
      "Target Achieved (Real)": { f: `'${tabName}'!D${excelRowNum}` },
      "Achieved %": { f: `IF('${tabName}'!C${excelRowNum}=0,0,ROUND('${tabName}'!D${excelRowNum}/'${tabName}'!C${excelRowNum}*100,0))` },
    });
  }

  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary["!cols"] = [
    { wch: 18 },
    { wch: 8 },
    { wch: 26 },
    { wch: 15 },
    { wch: 14 },
    { wch: 22 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Weekly Summary");

  for (const ts of trainerSheets) {
    XLSX.utils.book_append_sheet(wb, ts.ws, ts.name);
  }

  // Filename includes exact DD-MM-YYYY week dates so re-uploading auto-targets the exact week!
  const fileName = `TrainerPlan_Week_${formatDmyDash(weekKey)}_to_${formatDmyDash(weekEnd)}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * Parse an uploaded multi-tab (or single-tab) weekly Excel/CSV workbook into a WeeklyAuditBatch.
 * Supports the simple 6-column format:
 *   Date | School name | Target given | Target achieved | Entry Image (Yes/No) | Exit Image (Yes/No)
 * as well as full 19-column reality-check spreadsheets.
 *
 * Week detection priority (when useDetectedWeek=true):
 *   1. Dates in filename (e.g. "28-12-2026_to_02-01-2027.xlsx")
 *   2. Majority Monday from Date column inside the workbook
 *   3. Admin's selected Target Week fallback
 */
export async function parseWeeklyAuditWorkbook(params: {
  buffer: ArrayBuffer;
  fileName: string;
  trainers: AppUser[];
  liveVisits?: Visit[];
  selectedWeekKey?: string;
  useDetectedWeek?: boolean;
  uploadedBy?: string;
}): Promise<WeeklyAuditBatch> {
  const XLSX = await import("xlsx");
  const {
    buffer,
    fileName,
    trainers,
    liveVisits = [],
    selectedWeekKey,
    useDetectedWeek = true,
    uploadedBy = "Admin",
  } = params;

  const wb = XLSX.read(buffer, { type: "array", cellDates: false });
  const onlyTrainers = trainers.filter((t) => t.role === "trainer");

  // Index live app visits so even a 6-column Excel automatically compares against App Claimed counts!
  const liveByTrainerDate = new Map<string, Visit>();
  for (const v of liveVisits) {
    liveByTrainerDate.set(`${v.trainerId}_${v.date}`, v);
  }

  const rowsByTrainerId = new Map<string, { trainer: AppUser; rows: WeeklyAuditRow[] }>();
  const unmatchedTabs: string[] = [];
  const mondayVotes = new Map<string, number>();

  for (const sheetName of wb.SheetNames) {
    const cleanSheet = sheetName.trim().toLowerCase();
    if (SKIP_SHEET_NAMES.has(cleanSheet)) continue;

    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const rawRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    if (!rawRows || rawRows.length < 2) continue;

    // Locate header row
    let headerRowIdx = -1;
    for (let r = 0; r < Math.min(rawRows.length, 8); r++) {
      const cells = rawRows[r].map(normHeader);
      const hits = cells.filter(
        (c) =>
          c.includes("date") ||
          c.includes("school") ||
          c.includes("target") ||
          c.includes("trained") ||
          c.includes("achiev") ||
          c.includes("achiv") ||
          c.includes("verified") ||
          c.includes("entry") ||
          c.includes("exit") ||
          c.includes("trainer")
      ).length;
      if (hits >= 2) {
        headerRowIdx = r;
        break;
      }
    }
    if (headerRowIdx < 0) continue;

    const headers = rawRows[headerRowIdx].map(normHeader);
    const findCol = (patterns: string[]): number => {
      for (const p of patterns) {
        const exact = headers.findIndex((h) => h === p);
        if (exact >= 0) return exact;
      }
      for (const p of patterns) {
        const partial = headers.findIndex((h) => h.includes(p));
        if (partial >= 0) return partial;
      }
      return -1;
    };

    const colTrainer = findCol(["trainer name", "trainer", "email"]);
    const colDate = findCol(["visit date", "date"]);
    const colDay = findCol(["day"]);
    const colStatus = findCol(["visit status", "status"]);
    const colSchool = findCol(["school name", "school", "college", "institution"]);
    const colDistrict = findCol(["district", "city", "location"]);
    const colTarget = findCol([
      "target given",
      "committed target",
      "target students",
      "planned target",
      "morning target",
      "given target",
      "target",
    ]);
    const colClaimed = findCol([
      "claimed trained",
      "claimed trained app",
      "app trained",
      "reported trained",
      "claimed",
      "students trained",
    ]);
    const colVerified = findCol([
      "target achieved",
      "target achived",
      "achieved target",
      "achived target",
      "verified real trained",
      "verified trained",
      "real trained",
      "actual trained",
      "real students",
      "achieved",
      "achived",
      "verified",
      "final trained",
    ]);
    const colEntry = findCol(["entry image yes no", "entry image", "entry photo", "entry"]);
    const colExit = findCol(["exit image yes no", "exit image", "exit photo", "exit"]);
    const colExtra = findCol(["extra photos", "extra images", "extra"]);
    const colAdobe = findCol(["adobe gallery done", "adobe gallery", "adobe"]);
    const colLinks = findCol(["student links submitted", "student links", "links"]);
    const colSubTime = findCol(["submission time", "submitted at"]);
    const colFlag = findCol(["verification flag", "audit status", "flag"]);
    const colRemark = findCol([
      "sunday reality check remark",
      "reality check remark",
      "sunday remark optional",
      "sunday remark",
      "remark",
      "remarks",
      "notes",
      "feedback",
    ]);

    const sheetTrainer = matchTrainer(sheetName, onlyTrainers);
    const isMultiTrainerSheet = !sheetTrainer && colTrainer >= 0;

    if (!sheetTrainer && !isMultiTrainerSheet) {
      unmatchedTabs.push(sheetName);
      continue;
    }

    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r];
      if (!row || row.every((c) => c === "" || c === null || c === undefined)) continue;

      const firstCellStr = String(row[0] ?? "").trim().toLowerCase();
      if (firstCellStr === "total" || firstCellStr.startsWith("total ") || firstCellStr === "grand total") {
        continue;
      }

      let rowTrainer = sheetTrainer;
      if (isMultiTrainerSheet && colTrainer >= 0) {
        rowTrainer = matchTrainer(String(row[colTrainer] ?? ""), onlyTrainers);
      }
      if (!rowTrainer) continue;

      const parsedDate = colDate >= 0 ? parseExcelDate(row[colDate]) : "";
      if (parsedDate) {
        const mon = getMondayOfWeek(parsedDate);
        mondayVotes.set(mon, (mondayVotes.get(mon) || 0) + 1);
      }

      const schoolName = colSchool >= 0 ? String(row[colSchool] ?? "").trim() : "";
      const visitStatus = colStatus >= 0 ? String(row[colStatus] ?? "").trim() : "";
      const targetNum = colTarget >= 0 ? parseNum(row[colTarget]) : null;
      const claimedNum = colClaimed >= 0 ? parseNum(row[colClaimed]) : null;
      const verifiedNum = colVerified >= 0 ? parseNum(row[colVerified]) : null;
      const entryStr = colEntry >= 0 ? String(row[colEntry] ?? "").trim() : "";
      const exitStr = colExit >= 0 ? String(row[colExit] ?? "").trim() : "";
      const remark = colRemark >= 0 ? String(row[colRemark] ?? "").trim() : "";
      const verificationFlag = colFlag >= 0 ? String(row[colFlag] ?? "").trim() : "";

      const finalTarget = Math.max(0, targetNum ?? 0);
      const finalVerified = Math.max(
        0,
        verifiedNum !== null
          ? verifiedNum
          : colVerified < 0 && claimedNum !== null
          ? claimedNum
          : 0
      );

      // Cross-reference live app visit for Claimed Trained if Excel uses the simple 6-column format
      let appClaimedFallback: number | null = null;
      if (claimedNum === null && parsedDate) {
        const liveV = liveByTrainerDate.get(`${rowTrainer.uid}_${parsedDate}`);
        if (liveV?.schools?.length) {
          const matchedLiveSchool =
            liveV.schools.find(
              (s) => schoolName && s.name.trim().toLowerCase() === schoolName.toLowerCase()
            ) || liveV.schools[0];
          if (matchedLiveSchool && typeof matchedLiveSchool.trainedStudents === "number") {
            appClaimedFallback = matchedLiveSchool.trainedStudents;
          }
        }
      }

      const finalClaimed = Math.max(0, claimedNum ?? appClaimedFallback ?? finalVerified);

      // Skip blank template days with no school, no numbers, no Yes images, no remarks
      if (
        !schoolName &&
        finalTarget === 0 &&
        finalClaimed === 0 &&
        finalVerified === 0 &&
        !isYesValue(entryStr) &&
        !isYesValue(exitStr) &&
        !remark &&
        !verificationFlag
      ) {
        continue;
      }

      const dayStr =
        (colDay >= 0 && String(row[colDay] ?? "").trim()) ||
        (parsedDate ? DAY_NAMES[parseYmd(parsedDate).getDay()] : "");

      const adobeVal = colAdobe >= 0 ? String(row[colAdobe] ?? "").trim().toLowerCase() : "";

      const auditRow: WeeklyAuditRow = {
        date: parsedDate || "",
        day: dayStr,
        visitStatus:
          visitStatus ||
          (finalVerified > 0 || isYesValue(entryStr) || isYesValue(exitStr) ? "SUBMITTED" : "No Plan"),
        schoolName: schoolName || "(No school specified)",
        district: colDistrict >= 0 ? String(row[colDistrict] ?? "").trim() : "",
        committedTarget: finalTarget,
        claimedTrained: finalClaimed,
        verifiedTrained: finalVerified,
        entryPhoto: entryStr || "No",
        exitPhoto: exitStr || "No",
        extraPhotos: colExtra >= 0 ? Math.max(0, parseNum(row[colExtra]) ?? 0) : 0,
        adobeGalleryDone: adobeVal === "yes" || adobeVal === "true" || adobeVal === "done" || adobeVal === "1",
        studentLinksCount: colLinks >= 0 ? Math.max(0, parseNum(row[colLinks]) ?? 0) : 0,
        submissionTime: colSubTime >= 0 ? String(row[colSubTime] ?? "").trim() : "",
        verificationFlag,
        remark,
      };

      const bucket = rowsByTrainerId.get(rowTrainer.uid) || { trainer: rowTrainer, rows: [] };
      bucket.rows.push(auditRow);
      rowsByTrainerId.set(rowTrainer.uid, bucket);
    }
  }

  // Week detection priority: 1) filename dates, 2) row Date column majority, 3) Admin's selected week
  const filenameMonday = extractWeekKeyFromFileName(fileName);
  let rowsMonday = "";
  let bestVotes = 0;
  for (const [mon, count] of mondayVotes.entries()) {
    if (count > bestVotes) {
      bestVotes = count;
      rowsMonday = mon;
    }
  }

  let weekKey: string;
  let detectedFrom: WeeklyAuditBatch["detectedFrom"] = "selected";
  if (useDetectedWeek && filenameMonday) {
    weekKey = filenameMonday;
    detectedFrom = "filename";
  } else if (useDetectedWeek && rowsMonday) {
    weekKey = rowsMonday;
    detectedFrom = "dates";
  } else {
    weekKey = selectedWeekKey ? getMondayOfWeek(selectedWeekKey) : getMondayOfWeek();
    detectedFrom = "selected";
  }

  const trainerAudits: Record<string, TrainerWeeklyAudit> = {};
  for (const [uid, { trainer, rows }] of rowsByTrainerId.entries()) {
    // Backfill blank row dates with detected weekKey
    const normalizedRows = rows.map((r) => ({
      ...r,
      date: r.date || weekKey,
      day: r.day || DAY_NAMES[parseYmd(r.date || weekKey).getDay()],
    }));
    trainerAudits[uid] = buildTrainerWeeklyAudit(trainer, normalizedRows);
  }

  if (Object.keys(trainerAudits).length === 0) {
    throw new Error(
      "No matching trainer tabs or data rows found. Name each tab after the trainer (e.g. Anirudh, Sachin, Ritika) with columns: Date, School Name, Target Given, Target Achieved, Entry Image, Exit Image."
    );
  }

  return {
    weekKey,
    weekEndDate: getSaturdayOfWeek(weekKey),
    weekLabel: formatWeekRangeLabel(weekKey),
    detectedFrom,
    uploadedAt: Date.now(),
    uploadedBy,
    fileName,
    trainers: trainerAudits,
    unmatchedTabs: unmatchedTabs.length > 0 ? unmatchedTabs : undefined,
  };
}
