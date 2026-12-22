import { describe, it, expect } from "vitest";
import { validateForSubmit } from "../visitValidation";

describe("validateForSubmit", () => {
  const samplePhoto = {
    id: "p1",
    driveFileId: "d1",
    link: "https://drive.google.com/file/d/1",
    thumbUrl: "https://example.com/1.jpg",
    fileName: "TPS_Udaipur_1.jpg",
    uploadedAt: Date.now(),
    uploadedBy: "Test 2",
  };

  it("blocks submission when trainedStudents is null (morning plan only)", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: null }],
      photos: { s1: [samplePhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(false);
    expect(res.missing.some((m) => m.includes("Students trained today required"))).toBe(true);
  });

  it("blocks submission when trainedStudents is 0", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 0 }],
      photos: { s1: [samplePhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(false);
    expect(res.missing.some((m) => m.includes("Students trained today required"))).toBe(true);
  });

  it("blocks submission when trainedStudents is NaN or negative", () => {
    const resNaN = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: Number.NaN }],
      photos: { s1: [samplePhoto] },
      adobeGalleryDone: true,
    });
    expect(resNaN.ok).toBe(false);

    const resNeg = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: -5 }],
      photos: { s1: [samplePhoto] },
      adobeGalleryDone: true,
    });
    expect(resNeg.ok).toBe(false);
  });

  it("allows submission once at least 1 trained student is entered", () => {
    const res = validateForSubmit({
      schools: [{ id: "s1", name: "TPS Udaipur", targetStudents: 150, trainedStudents: 120 }],
      photos: { s1: [samplePhoto] },
      adobeGalleryDone: true,
    });
    expect(res.ok).toBe(true);
    expect(res.missing).toHaveLength(0);
  });
});
