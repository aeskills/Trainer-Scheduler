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

  it("blocks submission when trainedStudents is null or 0", () => {
    const resNull = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: null }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
    });
    expect(resNull.ok).toBe(false);
    expect(resNull.missing.some((m) => m.includes("Students trained today required"))).toBe(true);

    const resZero = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 0 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
    });
    expect(resZero.ok).toBe(false);
  });

  it("blocks submission when Entry photo is missing (even if Exit & Extra photos exist)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [exitPhoto, extraPhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(false);
    expect(res.missing).toContain('"TPS Udaipur": Entry photo required');
  });

  it("blocks submission when Exit photo is missing (even if Entry & Extra photos exist)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, extraPhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(false);
    expect(res.missing).toContain('"TPS Udaipur": Exit photo required');
  });

  it("allows submission with Entry + Exit photos and zero Extra photos (Extra is optional)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(true);
    expect(res.missing).toHaveLength(0);
  });

  it("allows submission with Entry + Exit + Extra photos", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [entryPhoto, exitPhoto, extraPhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(true);
    expect(res.missing).toHaveLength(0);
  });
});
