import { describe, it, expect, beforeEach, vi } from "vitest";
import * as XLSX from "xlsx";
import {
  extractWeekKeyFromFileName,
  getMondayOfWeek,
  mergeVisitsWithWeeklyAudits,
  parseWeeklyAuditWorkbook,
} from "../weeklyAuditExcel";
import { INITIAL_TRAINERS } from "../trainersData";
import { Visit } from "../../types";

function createStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

function makeTestWorkbookBuffer(sheets: Record<string, any[][]>): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  const u8 = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return u8;
}

describe("Weekly Reality-Check Excel parsing, filename week detection & unified live/audited analytics", () => {
  beforeEach(() => {
    vi.resetModules();
    const localMock = createStorageMock();
    (globalThis as any).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: localMock,
    };
    (globalThis as any).localStorage = localMock;
    (globalThis as any).fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url === "/api/store-visits") {
        return { ok: true, json: async () => ({ visits: {}, deletedVisitIds: [] }) };
      }
      if (url === "/api/weekly-audits") {
        return { ok: true, json: async () => ({ audits: {}, deletedWeekKeys: [] }) };
      }
      return { ok: true, json: async () => [] };
    });
  });

  it("extracts the exact Mon–Sat week Monday from filenames in Indian, ISO, and natural date formats", () => {
    expect(extractWeekKeyFromFileName("28-12-2026_to_02-01-2027.xlsx")).toBe("2026-12-28");
    expect(extractWeekKeyFromFileName("28-12-2026-02-01-2027.xlsx")).toBe("2026-12-28");
    expect(extractWeekKeyFromFileName("TrainerPlan_Week_28_12_2026-02_01_2027.xlsx")).toBe("2026-12-28");
    expect(extractWeekKeyFromFileName("28-12-26_to_02-01-27.xlsx")).toBe("2026-12-28");
    expect(extractWeekKeyFromFileName("2026-12-28_to_2027-01-02.xlsx")).toBe("2026-12-28");
    expect(extractWeekKeyFromFileName("Weekly_Report_28 Dec 2026.xlsx")).toBe("2026-12-28");
    expect(extractWeekKeyFromFileName("04-01-2027_to_09-01-2027.xlsx")).toBe("2027-01-04");
    expect(extractWeekKeyFromFileName("no_date_here.xlsx")).toBeNull();
  });

  it("parses the simple 6-column format (even with 'Target achived' spelling), cross-references live app visits, and detects week from filename", async () => {
    const headers = [
      "Date",
      "School name",
      "Target given",
      "Target achived",
      "Entry Image (Yes/No)",
      "Exit Image (Yes/No)",
    ];

    const liveVisits: Visit[] = [
      {
        id: "trainer_anirudh_2026-12-28",
        trainerId: "trainer_anirudh",
        trainerName: "Anirudh",
        state: "UP",
        date: "2026-12-28",
        dateKey: 20261228,
        status: "SUBMITTED",
        schools: [{ id: "s1", name: "Govt Inter College", targetStudents: 50, trainedStudents: 50 }],
        photos: {},
        photoCount: 2,
        adobeGalleryDone: true,
      },
      {
        id: "u_sumit2000_gmail_com_2026-12-28",
        trainerId: "u_sumit2000_gmail_com",
        trainerName: "Sumit",
        state: "Rajasthan",
        date: "2026-12-28",
        dateKey: 20261228,
        status: "SUBMITTED",
        schools: [{ id: "s2", name: "CM Shri School", targetStudents: 60, trainedStudents: 60 }],
        photos: {},
        photoCount: 1,
        adobeGalleryDone: false,
      },
    ];

    const buf = makeTestWorkbookBuffer({
      "Weekly Summary": [
        ["Trainer Name", "Target Given", "Target Achieved"],
        ["Anirudh", 100, 95],
      ],
      Anirudh: [
        headers,
        ["28/12/2026", "Govt Inter College", 50, 50, "Yes", "Yes"],
        ["29/12/2026", "PM Shri Primary", 50, 45, "Yes", "Yes"],
        ["TOTAL", "2/6 days", 100, 95, "", ""],
      ],
      Sumit: [
        headers,
        ["28/12/2026", "CM Shri School", 60, 30, "Yes", "No"],
      ],
    });

    const batch = await parseWeeklyAuditWorkbook({
      buffer: buf,
      fileName: "Trainer_Weekly_28-12-2026_to_02-01-2027.xlsx",
      trainers: INITIAL_TRAINERS,
      liveVisits,
    });

    expect(batch.weekKey).toBe("2026-12-28");
    expect(batch.weekEndDate).toBe("2027-01-02");
    expect(batch.detectedFrom).toBe("filename");
    expect(Object.keys(batch.trainers)).toHaveLength(2);

    const anirudh = batch.trainers["trainer_anirudh"];
    expect(anirudh.committedTarget).toBe(100);
    expect(anirudh.verifiedTrained).toBe(95);
    expect(anirudh.targetAchievedPct).toBe(95);
    expect(anirudh.entryPhotoYesCount).toBe(2);
    expect(anirudh.exitPhotoYesCount).toBe(2);
    expect(anirudh.proofCompliancePct).toBe(100);
    expect(anirudh.grade).toBe("A+");

    const sumit = batch.trainers["u_sumit2000_gmail_com"];
    expect(sumit.committedTarget).toBe(60);
    expect(sumit.claimedTrained).toBe(60); // cross-referenced automatically from liveVisits!
    expect(sumit.verifiedTrained).toBe(30);
    expect(sumit.claimVariance).toBe(-30);
    expect(sumit.targetAchievedPct).toBe(50);
    expect(sumit.proofCompliancePct).toBe(0); // Exit Image was "No"
    expect(sumit.reportingAccuracyPct).toBe(50);
    expect(sumit.flaggedRows).toBe(1);
    expect(sumit.grade).toBe("C");
  });

  it("merges verified Excel for Week 1 while preserving live day-by-day increments for Week 2, then upgrades Week 2 on Week 2 upload", async () => {
    const headers = [
      "Date",
      "School Name",
      "Target Given",
      "Target Achieved",
      "Entry Image (Yes/No)",
      "Exit Image (Yes/No)",
    ];

    // Live visits logged by Anirudh in Week 1 (28 Dec) and Week 2 (04 Jan)
    const liveVisits: Visit[] = [
      {
        id: "trainer_anirudh_2026-12-28",
        trainerId: "trainer_anirudh",
        trainerName: "Anirudh",
        state: "UP",
        date: "2026-12-28",
        dateKey: 20261228,
        status: "SUBMITTED",
        schools: [{ id: "s_w1", name: "School W1", targetStudents: 50, trainedStudents: 50 }],
        photos: {},
        photoCount: 2,
        adobeGalleryDone: true,
      },
      {
        id: "trainer_anirudh_2027-01-04",
        trainerId: "trainer_anirudh",
        trainerName: "Anirudh",
        state: "UP",
        date: "2027-01-04",
        dateKey: 20270104,
        status: "SUBMITTED",
        schools: [{ id: "s_w2", name: "School W2", targetStudents: 60, trainedStudents: 55 }],
        photos: {},
        photoCount: 2,
        adobeGalleryDone: true,
      },
    ];

    // Admin uploads Week 1 Excel on Sunday where Anirudh's real count was 42 (not 50)
    const week1Buf = makeTestWorkbookBuffer({
      Anirudh: [headers, ["28/12/2026", "School W1", 50, 42, "Yes", "Yes"]],
    });
    const w1Batch = await parseWeeklyAuditWorkbook({
      buffer: week1Buf,
      fileName: "28-12-2026_to_02-01-2027.xlsx",
      trainers: INITIAL_TRAINERS,
      liveVisits,
    });

    const mergedAfterW1 = mergeVisitsWithWeeklyAudits(liveVisits, [w1Batch]);
    const w1Visit = mergedAfterW1.find((v) => v.date === "2026-12-28");
    const w2Visit = mergedAfterW1.find((v) => v.date === "2027-01-04");

    // Week 1 is updated to verified Excel value (42), Week 2 remains live app value (55)
    expect(w1Visit?.schools[0].trainedStudents).toBe(42);
    expect(w2Visit?.schools[0].trainedStudents).toBe(55);

    // Next Sunday, Admin uploads Week 2 Excel where real count was 52; live Week 3 starts Mon 11 Jan
    const week2Buf = makeTestWorkbookBuffer({
      Anirudh: [headers, ["04/01/2027", "School W2", 60, 52, "Yes", "Yes"]],
    });
    const w2Batch = await parseWeeklyAuditWorkbook({
      buffer: week2Buf,
      fileName: "04-01-2027_to_09-01-2027.xlsx",
      trainers: INITIAL_TRAINERS,
      liveVisits,
    });

    const liveVisitsWithW3: Visit[] = [
      ...liveVisits,
      {
        id: "trainer_anirudh_2027-01-11",
        trainerId: "trainer_anirudh",
        trainerName: "Anirudh",
        state: "UP",
        date: "2027-01-11",
        dateKey: 20270111,
        status: "SUBMITTED",
        schools: [{ id: "s_w3", name: "School W3", targetStudents: 70, trainedStudents: 65 }],
        photos: {},
        photoCount: 2,
        adobeGalleryDone: true,
      },
    ];

    const mergedAfterW2 = mergeVisitsWithWeeklyAudits(liveVisitsWithW3, [w1Batch, w2Batch]);
    expect(mergedAfterW2.find((v) => v.date === "2026-12-28")?.schools[0].trainedStudents).toBe(42);
    expect(mergedAfterW2.find((v) => v.date === "2027-01-04")?.schools[0].trainedStudents).toBe(52);
    expect(mergedAfterW2.find((v) => v.date === "2027-01-11")?.schools[0].trainedStudents).toBe(65);
  });

  it("preserves prior weeks when uploading next week and updates ONLY the matching week on re-upload", async () => {
    const { mockStore } = await import("../mockStore");
    await mockStore.ready();

    const headers = [
      "Date",
      "School Name",
      "Target Given",
      "Target Achieved",
      "Entry Image (Yes/No)",
      "Exit Image (Yes/No)",
    ];

    const week1Buf = makeTestWorkbookBuffer({
      Anirudh: [headers, ["28/12/2026", "School A", 50, 40, "Yes", "Yes"]],
    });
    const week2Buf = makeTestWorkbookBuffer({
      Anirudh: [headers, ["04/01/2027", "School B", 60, 58, "Yes", "Yes"]],
    });
    const week1UpdatedBuf = makeTestWorkbookBuffer({
      Anirudh: [headers, ["28/12/2026", "School A", 50, 48, "Yes", "Yes"]],
    });

    const w1 = await parseWeeklyAuditWorkbook({
      buffer: week1Buf,
      fileName: "28-12-2026_to_02-01-2027.xlsx",
      trainers: INITIAL_TRAINERS,
    });
    const w2 = await parseWeeklyAuditWorkbook({
      buffer: week2Buf,
      fileName: "04-01-2027_to_09-01-2027.xlsx",
      trainers: INITIAL_TRAINERS,
    });

    mockStore.saveWeeklyAudit(w1);
    mockStore.saveWeeklyAudit(w2);

    expect(mockStore.getWeeklyAudits()).toHaveLength(2);
    expect(mockStore.getWeeklyAudit("2026-12-28")?.trainers["trainer_anirudh"].verifiedTrained).toBe(40);
    expect(mockStore.getWeeklyAudit("2027-01-04")?.trainers["trainer_anirudh"].verifiedTrained).toBe(58);

    // Re-upload Week 1 with corrected verified count — Week 2 remains completely untouched
    const w1Fixed = await parseWeeklyAuditWorkbook({
      buffer: week1UpdatedBuf,
      fileName: "28-12-2026_to_02-01-2027_updated.xlsx",
      trainers: INITIAL_TRAINERS,
    });
    mockStore.saveWeeklyAudit(w1Fixed);

    expect(mockStore.getWeeklyAudits()).toHaveLength(2);
    expect(mockStore.getWeeklyAudit("2026-12-28")?.trainers["trainer_anirudh"].verifiedTrained).toBe(48);
    expect(mockStore.getWeeklyAudit("2027-01-04")?.trainers["trainer_anirudh"].verifiedTrained).toBe(58);
  });

  it("maps Sunday date cleanly to the Mon–Sat week that just finished", () => {
    expect(getMondayOfWeek("2027-01-03")).toBe("2026-12-28");
    expect(getMondayOfWeek("2027-01-04")).toBe("2027-01-04");
  });
});
