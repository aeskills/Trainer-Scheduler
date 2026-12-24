import { describe, it, expect } from "vitest";
import { validateForSubmit } from "../visitValidation";

describe("validateForSubmit", () => {
  const entryPhoto = {
    id: "p_entry",
    driveFileId: "d1",
    link: "https://drive.google.com/file/d/1",
    thumbUrl: "data:image/jpeg;base64,abc",
    fileName: "TPS_Udaipur_Entry.jpg",
    category: "entry" as const,
    uploadedAt: Date.now(),
    uploadedBy: "Anirudh",
  };

  const exitPhoto = {
    id: "p_exit",
    driveFileId: "d2",
    link: "https://drive.google.com/file/d/2",
    thumbUrl: "data:image/jpeg;base64,def",
    fileName: "TPS_Udaipur_Exit.jpg",
    category: "exit" as const,
    uploadedAt: Date.now(),
    uploadedBy: "Anirudh",
  };

  const extraPhoto = {
    id: "p_extra",
    driveFileId: "d3",
    link: "https://drive.google.com/file/d/3",
    thumbUrl: "data:image/jpeg;base64,ghi",
    fileName: "TPS_Udaipur_Extra_1.jpg",
    category: "extra" as const,
    uploadedAt: Date.now(),
    uploadedBy: "Anirudh",
  };

  const fiveLinks = [
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:11111111-1111-1111-1111-111111111111",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:22222222-2222-2222-2222-222222222222",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:33333333-3333-3333-3333-333333333333",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:44444444-4444-4444-4444-444444444444",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:55555555-5555-5555-5555-555555555555",
  ];

  const validExportEntry = {
    id: "entry_1",
    schoolName: "TPS Udaipur",
    rawText: fiveLinks.join("\n"),
    links: fiveLinks,
  };

  it("blocks submission when trainedStudents is null or 0", () => {
    const resNull = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: null }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [validExportEntry],
    });
    expect(resNull.ok).toBe(false);
    expect(resNull.missing.some((m) => m.includes("Students trained today required"))).toBe(true);

    const resZero = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 0 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [validExportEntry],
    });
    expect(resZero.ok).toBe(false);
  });

  it("blocks submission when Entry photo is missing (even if Exit & Extra photos exist)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [exitPhoto, extraPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [validExportEntry],
    });
    expect(res.ok).toBe(false);
    expect(res.missing).toContain('"TPS Udaipur": Entry photo required');
  });

  it("blocks submission when Exit photo is missing (even if Entry & Extra photos exist)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, extraPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [validExportEntry],
    });
    expect(res.ok).toBe(false);
    expect(res.missing).toContain('"TPS Udaipur": Exit photo required');
  });

  it("blocks submission when Export Links entry has fewer than 5 unique links or missing school name", () => {
    const resNone = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [],
    });
    expect(resNone.ok).toBe(false);
    expect(resNone.missing.some((m) => m.includes("minimum 5 Adobe Express export links"))).toBe(true);

    const res4 = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [{ id: "entry_1", schoolName: "TPS Udaipur", links: fiveLinks.slice(0, 4) }],
    });
    expect(res4.ok).toBe(false);
    expect(res4.missing).toContain(
      'Export Links ("TPS Udaipur"): Minimum 5 Adobe Express export links required (4/5 added)'
    );

    // Duplicate links must not bypass the minimum of 5 unique links
    const resDupes = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [
        { id: "entry_1", schoolName: "TPS Udaipur", rawText: Array(6).fill(fiveLinks[0]).join("\n") },
      ],
    });
    expect(resDupes.ok).toBe(false);
    expect(resDupes.missing).toContain(
      'Export Links ("TPS Udaipur"): Minimum 5 Adobe Express export links required (1/5 added)'
    );
  });

  it("validates additional school link entries added via '+' button and allows a 2-school visit with 1 or 2 link entries", () => {
    // 2 schools visited, trainer only enters export links for 1 school -> allowed
    const resOneEntry = validateForSubmit({
      schools: [
        { id: "s1", name: "DPS Rohini", targetStudents: 100, trainedStudents: 90 },
        { id: "s2", name: "KV Pitampura", targetStudents: 80, trainedStudents: 75 },
      ],
      photos: {
        s1: [entryPhoto, exitPhoto],
        s2: [entryPhoto, exitPhoto],
      },
      adobeGalleryDone: true,
      exportLinkEntries: [{ id: "entry_1", schoolName: "DPS Rohini", links: fiveLinks }],
    });
    expect(resOneEntry.ok).toBe(true);

    // Trainer clicked '+' to add 2nd school links entry, but only pasted 3 links -> blocked until completed or removed
    const resIncompleteSecond = validateForSubmit({
      schools: [
        { id: "s1", name: "DPS Rohini", targetStudents: 100, trainedStudents: 90 },
        { id: "s2", name: "KV Pitampura", targetStudents: 80, trainedStudents: 75 },
      ],
      photos: {
        s1: [entryPhoto, exitPhoto],
        s2: [entryPhoto, exitPhoto],
      },
      adobeGalleryDone: true,
      exportLinkEntries: [
        { id: "entry_1", schoolName: "DPS Rohini", links: fiveLinks },
        { id: "entry_2", schoolName: "KV Pitampura", links: fiveLinks.slice(0, 3) },
      ],
    });
    expect(resIncompleteSecond.ok).toBe(false);
    expect(resIncompleteSecond.missing).toContain(
      'Export Links ("KV Pitampura"): Minimum 5 Adobe Express export links required (3/5 added)'
    );

    // Both '+' entries complete (including paragraph-pasted links in entry 2) -> valid!
    const resBothComplete = validateForSubmit({
      schools: [
        { id: "s1", name: "DPS Rohini", targetStudents: 100, trainedStudents: 90 },
        { id: "s2", name: "KV Pitampura", targetStudents: 80, trainedStudents: 75 },
      ],
      photos: {
        s1: [entryPhoto, exitPhoto],
        s2: [entryPhoto, exitPhoto, extraPhoto],
      },
      adobeGalleryDone: true,
      exportLinkEntries: [
        { id: "entry_1", schoolName: "DPS Rohini", links: fiveLinks },
        {
          id: "entry_2",
          schoolName: "KV Pitampura",
          rawText: `School 2 links in para: 1. ${fiveLinks[0]}, 2. ${fiveLinks[1]} 3) ${fiveLinks[2]}; ${fiveLinks[3]} and (${fiveLinks[4]}).`,
        },
      ],
    });
    expect(resBothComplete.ok).toBe(true);
    expect(resBothComplete.missing).toHaveLength(0);
  });

  it("allows submission with Entry + Exit photos, 5 export links, and zero Extra photos (Extra is optional)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [validExportEntry],
    });
    expect(res.ok).toBe(true);
    expect(res.missing).toHaveLength(0);
  });

  it("allows submission with Entry + Exit + Extra photos and 5 export links", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto, extraPhoto] },
      adobeGalleryDone: true,
      exportLinkEntries: [validExportEntry],
    });
    expect(res.ok).toBe(true);
    expect(res.missing).toHaveLength(0);
  });
});
