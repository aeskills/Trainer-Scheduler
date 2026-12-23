import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  buildDriveHierarchyPreview,
  buildDrivePhotoFileName,
  collectAvailableStates,
  DATAHOUSE_ROOT_FOLDER_ID,
  formatDriveDateFolder,
  getNextExtraPhotoIndex,
  normalizeStateName,
} from "../driveConfig";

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

describe("Trainer Scheduler Portal Datahouse – Drive hierarchy, naming, dynamic states & zero-garbage policy", () => {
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

  it("uses the dedicated Datahouse root folder ID and normalizes legacy & custom state names cleanly", () => {
    expect(DATAHOUSE_ROOT_FOLDER_ID).toBe("1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a");
    expect(normalizeStateName("UP")).toBe("Uttar Pradesh");
    expect(normalizeStateName("Uttar Pardesh")).toBe("Uttar Pradesh");
    expect(normalizeStateName("UK")).toBe("Uttarakhand");
    expect(normalizeStateName("Uttrakhand")).toBe("Uttarakhand");
    expect(normalizeStateName("Delhi")).toBe("Delhi");
    expect(normalizeStateName("goa")).toBe("Goa");
    expect(normalizeStateName("madhya pradesh")).toBe("Madhya Pradesh");

    const merged = collectAvailableStates(["Uttar Pradesh", "Delhi"], ["Goa", "Maharashtra"]);
    expect(merged).toEqual(["Uttar Pradesh", "Delhi", "Uttarakhand", "Goa", "Rajasthan", "Maharashtra"]);
  });

  it("formats Date folders strictly as DD/MM/YYYY and builds unambiguous multi-school filenames", () => {
    expect(formatDriveDateFolder("2026-12-22")).toBe("22/12/2026");
    expect(formatDriveDateFolder("2026-12-23")).toBe("23/12/2026");

    // School 1 on same day
    expect(buildDrivePhotoFileName({ schoolName: "PM Shri Padri", category: "entry" })).toBe(
      "EntryImage_PM_Shri_Padri.jpg"
    );
    expect(buildDrivePhotoFileName({ schoolName: "PM Shri Padri", category: "exit" })).toBe(
      "ExitImage_PM_Shri_Padri.jpg"
    );
    expect(buildDrivePhotoFileName({ schoolName: "PM Shri Padri", category: "extra", extraIndex: 1 })).toBe(
      "01_PM_Shri_Padri.jpg"
    );
    expect(buildDrivePhotoFileName({ schoolName: "PM Shri Padri", category: "extra", extraIndex: 2 })).toBe(
      "02_PM_Shri_Padri.jpg"
    );

    // School 2 on same day — clearly differentiated by SchoolName
    expect(buildDrivePhotoFileName({ schoolName: "Govt Inter College", category: "entry" })).toBe(
      "EntryImage_Govt_Inter_College.jpg"
    );
    expect(buildDrivePhotoFileName({ schoolName: "Govt Inter College", category: "exit" })).toBe(
      "ExitImage_Govt_Inter_College.jpg"
    );
    expect(
      buildDrivePhotoFileName({ schoolName: "Govt Inter College", category: "extra", extraIndex: 1 })
    ).toBe("01_Govt_Inter_College.jpg");

    // Next extra index skips existing 01 / 02 cleanly even after a deletion
    const nextIdx = getNextExtraPhotoIndex([
      {
        id: "p1",
        driveFileId: "d1",
        link: "",
        thumbUrl: "",
        fileName: "EntryImage_PM_Shri_Padri.jpg",
        category: "entry",
        uploadedAt: 1,
        uploadedBy: "Anirudh",
      },
      {
        id: "p2",
        driveFileId: "d2",
        link: "",
        thumbUrl: "",
        fileName: "02_PM_Shri_Padri.jpg",
        category: "extra",
        uploadedAt: 2,
        uploadedBy: "Anirudh",
      },
    ]);
    expect(nextIdx).toBe(3);

    expect(
      buildDriveHierarchyPreview({
        state: "Goa",
        trainerName: "Rohan Desai",
        date: "2026-12-23",
        fileName: "EntryImage_St_Xaviers.jpg",
      })
    ).toBe("Trainer Scheduler Portal Datahouse / Goa / Rohan Desai / 23/12/2026 / EntryImage_St_Xaviers.jpg");
  });

  it("provisions State -> Trainer Drive folders ONLY after Approval and NEVER creates empty date folders on savePlan", async () => {
    const fetchCalls: { url: string; body?: any }[] = [];
    (globalThis as any).fetch = vi.fn().mockImplementation(async (url: string, init?: any) => {
      const parsedBody = init?.body ? JSON.parse(init.body) : undefined;
      fetchCalls.push({ url, body: parsedBody });

      if (url === "/api/store-visits") {
        return { ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ visits: {}, deletedVisitIds: [] }) };
      }
      if (url === "/api/weekly-audits") {
        return { ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ audits: {}, deletedWeekKeys: [] }) };
      }
      if (url === "/api/store-settings") {
        return { ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => ({}) };
      }
      if (url === "/api/provision-drive-folder") {
        return {
          ok: true,
          headers: new Headers({ "content-type": "application/json" }),
          json: async () => ({
            ok: true,
            stateName: parsedBody.state,
            stateFolderId: "sf_rajasthan",
            stateFolderUrl: "https://drive.google.com/drive/folders/sf_rajasthan",
            trainerFolderId: "tf_meera",
            trainerFolderUrl: "https://drive.google.com/drive/folders/tf_meera",
            hierarchy: `Trainer Scheduler Portal Datahouse > ${parsedBody.state} > ${parsedBody.trainerName}`,
          }),
        };
      }
      return { ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => [] };
    });

    const { addNewStateToSettings, adminCreateUserCallable, adminUpdateUserCallable } = await import(
      "../../services/adminApi"
    );
    const { savePlan } = await import("../../services/visitsApi");
    const { mockStore } = await import("../mockStore");
    await mockStore.ready();

    // 1. Admin adds a brand-new state ("Rajasthan")
    const addedState = await addNewStateToSettings("rajasthan");
    expect(addedState).toBe("Rajasthan");
    expect(mockStore.getSettings().states).toContain("Rajasthan");

    // 2. Admin creates a Pending trainer in Rajasthan — Drive folder MUST NOT be created yet!
    const created = await adminCreateUserCallable({
      name: "Meera Nair",
      email: "meera@aeskills.org",
      password: "meera123",
      state: "Rajasthan",
      role: "trainer",
      status: "Pending",
    });

    const provisionCallsBeforeApproval = fetchCalls.filter((c) => c.url === "/api/provision-drive-folder");
    expect(provisionCallsBeforeApproval).toHaveLength(0);

    // 3. Admin approves Meera — State Folder ("Rajasthan") -> Trainer Folder ("Meera Nair") auto-created!
    const approved = await adminUpdateUserCallable({
      uid: created.uid,
      status: "Approved",
    });

    const provisionCallsAfterApproval = fetchCalls.filter((c) => c.url === "/api/provision-drive-folder");
    expect(provisionCallsAfterApproval).toHaveLength(1);
    expect(provisionCallsAfterApproval[0].body).toMatchObject({
      action: "provisionTrainer",
      rootFolderId: DATAHOUSE_ROOT_FOLDER_ID,
      state: "Rajasthan",
      trainerName: "Meera Nair",
    });
    // Zero-garbage rule: provisioning MUST NOT include a date folder
    expect(provisionCallsAfterApproval[0].body.date).toBeUndefined();
    expect(approved.driveResult?.ok).toBe(true);

    const savedTrainer = mockStore.getTrainers().find((t) => t.uid === created.uid);
    expect(savedTrainer?.driveFolderUrl).toBe("https://drive.google.com/drive/folders/tf_meera");
    expect(mockStore.getSettings().driveLinks?.["Rajasthan"]).toBe(
      "https://drive.google.com/drive/folders/sf_rajasthan"
    );

    // 4. Trainer saves morning plan with NO photos uploaded — ZERO Drive upload calls (no empty date folder!)
    await savePlan({
      trainerId: created.uid,
      trainerName: "Meera Nair",
      state: "Rajasthan",
      date: "2026-12-28",
      dateKey: 20261228,
      schools: [{ id: "s1", name: "Jaipur Public School", targetStudents: 60, trainedStudents: null }],
    });

    const uploadCalls = fetchCalls.filter((c) => c.url === "/api/upload-live-drive");
    expect(uploadCalls).toHaveLength(0);
  });
});
