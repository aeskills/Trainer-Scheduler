import { describe, expect, it } from "vitest";
import { generateOtp, hashOtp, isSixDigits, newSalt, verifyOtpHash } from "../src/auth/otpUtils";
import { dateStrToKey, displayDate, displayTime, hhmmToMinutes, isValidDateStr, istDateStr, istMinutesNow } from "../src/lib/ist";
import { validateForSubmit } from "../src/visits/validation";

describe("otpUtils", () => {
  it("generates 6-digit codes", () => {
    for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });
  it("hashes with salt and verifies timing-safely", () => {
    const salt = newSalt();
    const h = hashOtp("123456", salt);
    expect(h).not.toContain("123456");
    expect(verifyOtpHash("123456", salt, h)).toBe(true);
    expect(verifyOtpHash("123457", salt, h)).toBe(false);
    expect(verifyOtpHash("123456", newSalt(), h)).toBe(false);
  });
  it("validates code shape", () => {
    expect(isSixDigits("012345")).toBe(true);
    expect(isSixDigits("12345")).toBe(false);
    expect(isSixDigits(123456)).toBe(false);
  });
});

describe("ist", () => {
  it("converts UTC to IST date across midnight", () => {
    expect(istDateStr(new Date("2026-11-04T18:29:00Z"))).toBe("2026-11-04");
    expect(istDateStr(new Date("2026-11-04T18:30:00Z"))).toBe("2026-11-05");
  });
  it("computes IST minutes", () => {
    expect(istMinutesNow(new Date("2026-11-05T12:30:00Z"))).toBe(18 * 60);
  });
  it("formats", () => {
    expect(displayDate("2026-11-02")).toBe("2 Nov 2026");
    expect(displayTime("18:00")).toBe("6:00 PM");
    expect(displayTime("00:05")).toBe("12:05 AM");
    expect(hhmmToMinutes("21:30")).toBe(1290);
    expect(dateStrToKey("2026-11-02")).toBe(20261102);
  });
  it("validates dates", () => {
    expect(isValidDateStr("2026-02-29")).toBe(false);
    expect(isValidDateStr("2028-02-29")).toBe(true);
    expect(isValidDateStr("2026-13-01")).toBe(false);
  });
});

describe("validateForSubmit", () => {
  const fiveLinks = [
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:1111",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:2222",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:3333",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:4444",
    "https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:5555",
  ];
  const base = {
    schools: [{ id: "a", name: "DPS", targetStudents: 40, trainedStudents: 35 }],
    photos: {
      a: [
        { id: "p1", driveFileId: "x1", link: "", thumbUrl: "", fileName: "DPS_Entry.jpg", category: "entry" as const, uploadedAt: 0, uploadedBy: "u" },
        { id: "p2", driveFileId: "x2", link: "", thumbUrl: "", fileName: "DPS_Exit.jpg", category: "exit" as const, uploadedAt: 0, uploadedBy: "u" },
      ],
    },
    adobeGalleryDone: true,
    exportLinkEntries: [{ id: "entry_1", schoolName: "DPS", links: fiveLinks }],
  };
  it("passes a complete visit", () => {
    expect(validateForSubmit(base).ok).toBe(true);
  });
  it("lists missing items", () => {
    const r = validateForSubmit({
      ...base,
      schools: [{ id: "a", name: "", targetStudents: null, trainedStudents: null }],
      photos: {},
      adobeGalleryDone: false,
      exportLinkEntries: [],
    });
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual([
      "School 1: name",
      "School 1: target students",
      "School 1: students trained",
      "School 1: entry photo",
      "School 1: exit photo",
      "Confirm Adobe Express gallery upload",
      "Export links: at least 5 links required",
    ]);
  });
  it("bifurcates paragraph export links and validates '+' school entries", () => {
    const r = validateForSubmit({
      ...base,
      exportLinkEntries: [
        {
          id: "entry_1",
          schoolName: "DPS",
          rawText: `1. ${fiveLinks[0]}, 2. ${fiveLinks[1]} 3.${fiveLinks[2]}https://new.express.adobe.com/published/v2/urn:aaid:sc:AP:4444 (${fiveLinks[4]}).`,
        },
        {
          id: "entry_2",
          schoolName: "KV Pitampura",
          links: fiveLinks,
        },
      ],
    });
    expect(r.ok).toBe(true);
  });
  it("warns but allows trained > target", () => {
    const r = validateForSubmit({ ...base, schools: [{ ...base.schools[0], trainedStudents: 50 }] });
    expect(r.ok).toBe(true);
    expect(r.warnings).toHaveLength(1);
  });
});
