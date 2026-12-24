import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  buildExportLinksFingerprint,
  extractExportLinks,
  formatISTTimestamp,
  formatSheetDateDmy,
  getSchoolExportLinks,
  MIN_EXPORT_LINKS_PER_SCHOOL,
} from "../exportLinks";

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

describe("School-wise Adobe Express Export Links – paragraph bifurcation, multi-visit timestamps & trainer tabs", () => {
  it("bifurcates links pasted inside a messy paragraph, numbered list, commas, brackets, and glued URLs into clean individual rows", () => {
    const messyParagraph = `
      Today's training at DPS Rohini went great! Student links:
      1. https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:aaa111,
      2)https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:bbb222;
      (https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:ccc333) and glued:
      https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:ddd444https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:eee555.
      Plus bare domain: new.express.adobe.com/published/v2/urn:aaid:sc:AP:fff666!
    `;

    const res = extractExportLinks(messyParagraph);
    expect(res.duplicateCount).toBe(0);
    expect(res.links).toEqual([
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:aaa111",
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:bbb222",
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:ccc333",
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:ddd444",
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:eee555",
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:fff666",
    ]);
  });

  it("deduplicates repeated URLs and reports duplicateCount transparently", () => {
    const raw = `
      https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:111
      HTTPS://NEW.EXPRESS.ADOBE.COM/published/v2/urn:aaid:sc:AP:111/
      https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:222
    `;
    const res = extractExportLinks(raw);
    expect(res.links).toEqual([
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:111",
      "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:222",
    ]);
    expect(res.duplicateCount).toBe(1);
    expect(res.rawMatchCount).toBe(3);
  });

  it("formats dates cleanly as DD/MM/YYYY and IST timestamps with AM/PM", () => {
    expect(formatSheetDateDmy("2026-12-24")).toBe("24/12/2026");
    expect(formatSheetDateDmy("24-12-2026")).toBe("24/12/2026");
    expect(formatISTTimestamp(new Date("2026-12-24T12:45:30Z"))).toBe("24/12/2026, 06:15:30 PM");
  });

  it("resolves getSchoolExportLinks from live exportLinksText and computes deterministic fingerprints", () => {
    const links = getSchoolExportLinks({
      exportLinksText:
        "https://adobe.ly/one, https://adobe.ly/two https://adobe.ly/three; https://adobe.ly/four https://adobe.ly/five",
    });
    expect(links).toHaveLength(MIN_EXPORT_LINKS_PER_SCHOOL);
    expect(buildExportLinksFingerprint("DPS Rohini", links)).toBe(
      buildExportLinksFingerprint("  dps rohini  ", links)
    );
  });

  describe("submitSchoolExportLinks end-to-end flow for 2 school visits on the same date under trainer tab", () => {
    beforeEach(() => {
      vi.resetModules();
      const localMock = createStorageMock();
      (globalThis as any).window = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        localStorage: localMock,
      };
      (globalThis as any).localStorage = localMock;
    });

    it("submits School 1 and School 2 independently on 24/12/2026 to Ashish Dokwal tab with distinct timestamps and row-wise links", async () => {
      const sentPayloads: any[] = [];
      let callNum = 0;

      (globalThis as any).fetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
        const body = init?.body ? JSON.parse(init.body) : undefined;
        if (url === "/api/store-visits") {
          return {
            ok: true,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({ visits: {}, deletedVisitIds: [] }),
          };
        }
        if (url === "/api/weekly-audits") {
          return {
            ok: true,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({ audits: {}, deletedWeekKeys: [] }),
          };
        }
        if (url === "/api/store-settings") {
          return {
            ok: true,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({}),
          };
        }
        if (url === "/api/submit-sheet-links") {
          callNum += 1;
          sentPayloads.push(body);
          return {
            ok: true,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({
              ok: true,
              schemaVersion: 2,
              syncedToGoogleSheet: true,
              sheetId: "sheet_master_12345678901234567890",
              sheetName: "Trainer Export Links - Adobe Express",
              sheetUrl: "https://docs.google.com/spreadsheets/d/sheet_master_12345678901234567890/edit",
              tabUrl: "https://docs.google.com/spreadsheets/d/sheet_master_12345678901234567890/edit#gid=42",
              tabName: body.trainerName,
              timestamp: body.timestamp,
              date: body.displayDate,
              schoolName: body.schoolName,
              rowsAdded: body.exportLinks.length,
              links: body.exportLinks,
            }),
          };
        }
        return {
          ok: true,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => [],
        };
      });

      const { submitSchoolExportLinks, savePlan } = await import("../../services/visitsApi");
      const { mockStore } = await import("../mockStore");
      await mockStore.ready();

      const visitId = "u_ashishdokwal2001_gmail_com_2026-12-24";
      await savePlan({
        trainerId: "u_ashishdokwal2001_gmail_com",
        trainerName: "Ashish Dokwal",
        state: "Delhi",
        date: "2026-12-24",
        dateKey: 20261224,
        schools: [
          { id: "s1", name: "DPS Rohini", targetStudents: 60, trainedStudents: 55 },
          { id: "s2", name: "KV Pitampura", targetStudents: 50, trainedStudents: 48 },
        ],
      });

      // School 1 pasted as a single paragraph
      const res1 = await submitSchoolExportLinks({
        visitId,
        trainerId: "u_ashishdokwal2001_gmail_com",
        trainerName: "Ashish Dokwal",
        state: "Delhi",
        date: "2026-12-24",
        schoolId: "s1",
        schoolName: "DPS Rohini",
        links: [],
        rawText:
          "1. https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s1a, 2. https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s1b 3) https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s1c; https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s1d and https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s1e.",
        timestamp: "24/12/2026, 01:15:00 PM",
      });

      expect(res1.ok).toBe(true);
      expect(res1.syncedToGoogleSheet).toBe(true);
      expect(res1.tabName).toBe("Ashish Dokwal");
      expect(res1.date).toBe("24/12/2026");
      expect(res1.timestamp).toBe("24/12/2026, 01:15:00 PM");
      expect(res1.rowsAdded).toBe(5);
      expect(res1.links).toHaveLength(5);

      // School 2 on the SAME date (24/12/2026) with a later timestamp
      const res2 = await submitSchoolExportLinks({
        visitId,
        trainerId: "u_ashishdokwal2001_gmail_com",
        trainerName: "Ashish Dokwal",
        state: "Delhi",
        date: "2026-12-24",
        schoolId: "s2",
        schoolName: "KV Pitampura",
        links: [],
        rawText: [
          "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s2a",
          "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s2b",
          "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s2c",
          "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s2d",
          "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s2e",
          "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:s2f",
        ].join(" "),
        timestamp: "24/12/2026, 04:40:12 PM",
      });

      expect(res2.ok).toBe(true);
      expect(res2.tabName).toBe("Ashish Dokwal");
      expect(res2.date).toBe("24/12/2026");
      expect(res2.timestamp).toBe("24/12/2026, 04:40:12 PM");
      expect(res2.rowsAdded).toBe(6);

      // Both payloads sent separately school-wise to the unified Export Links Sheet
      expect(callNum).toBe(2);
      expect(sentPayloads[0].action).toBe("submitSchoolExportLinks");
      expect(sentPayloads[0].schoolName).toBe("DPS Rohini");
      expect(sentPayloads[0].exportLinks).toHaveLength(5);
      expect(sentPayloads[1].schoolName).toBe("KV Pitampura");
      expect(sentPayloads[1].exportLinks).toHaveLength(6);

      // Auto-cached master Export Links sheet URL into AppSettings
      expect(mockStore.getSettings().exportLinksSheetId).toBe("sheet_master_12345678901234567890");
      expect(mockStore.getSettings().exportLinksSheetUrl).toBe(
        "https://docs.google.com/spreadsheets/d/sheet_master_12345678901234567890/edit"
      );

      // Visit retains both export link entries & their distinct timestamps
      const savedVisit = mockStore.getVisit(visitId);
      expect(savedVisit?.exportLinkEntries).toHaveLength(2);
      expect(savedVisit?.exportLinkEntries?.[0].schoolName).toBe("DPS Rohini");
      expect(savedVisit?.exportLinkEntries?.[0].submittedCount).toBe(5);
      expect(savedVisit?.exportLinkEntries?.[0].submittedAt).toBe("24/12/2026, 01:15:00 PM");
      expect(savedVisit?.exportLinkEntries?.[1].schoolName).toBe("KV Pitampura");
      expect(savedVisit?.exportLinkEntries?.[1].submittedCount).toBe(6);
      expect(savedVisit?.exportLinkEntries?.[1].submittedAt).toBe("24/12/2026, 04:40:12 PM");
    });

    it("rejects saving fewer than 5 valid links for a school", async () => {
      (globalThis as any).fetch = vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({}),
      });
      const { submitSchoolExportLinks } = await import("../../services/visitsApi");
      await expect(
        submitSchoolExportLinks({
          trainerName: "Ashish Dokwal",
          date: "2026-12-24",
          schoolId: "s1",
          schoolName: "DPS Rohini",
          links: [
            "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:1",
            "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:2",
          ],
        })
      ).rejects.toThrow(/at least 5/i);
    });
  });
});
