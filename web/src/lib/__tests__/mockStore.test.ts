import { describe, it, expect, beforeEach, vi } from "vitest";

// Minimal localStorage mock for Node test environment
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

describe("mockStore stability, fresh start, and visit persistence", () => {
  let localStorageMock: ReturnType<typeof createStorageMock>;

  beforeEach(() => {
    vi.resetModules();
    localStorageMock = createStorageMock();
    (globalThis as any).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: localStorageMock,
    };
    (globalThis as any).localStorage = localStorageMock;
    (globalThis as any).fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url === "/api/store-visits") {
        return { ok: true, json: async () => ({ visits: {}, deletedVisitIds: [] }) };
      }
      return { ok: true, json: async () => [] };
    });
  });

  it("starts with a completely clean database (0 pre-seeded visits)", async () => {
    const { mockStore } = await import("../mockStore");
    await mockStore.ready();
    expect(mockStore.getAllVisits()).toHaveLength(0);
    expect(mockStore.getVisitsForTrainer("trainer_anirudh")).toHaveLength(0);
    const trainerNames = mockStore.getTrainers().map((t) => t.name);
    expect(trainerNames).toEqual(expect.arrayContaining(["Anirudh", "Ashish Dokwal", "Test", "Sumit"]));
    expect(mockStore.getTrainers()).toHaveLength(4);
  });

  it("never triggers recursive listener loops when listeners call getCurrentUser / getTrainers / getUsers", async () => {
    const { mockStore } = await import("../mockStore");
    await mockStore.ready();

    let listenerCalls = 0;
    const unsub = mockStore.subscribe(() => {
      listenerCalls += 1;
      mockStore.getCurrentUser();
      mockStore.getUsers();
      mockStore.getTrainers();
    });

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      mockStore.getCurrentUser();
      mockStore.getTrainers();
      mockStore.getUsers();
    }
    expect(listenerCalls).toBe(0);

    mockStore.setCurrentUser("admin_1");
    expect(listenerCalls).toBe(1);
    expect(mockStore.getCurrentUser()?.role).toBe("admin");

    mockStore.saveUser({
      uid: "u_review_trainer",
      name: "Review Trainer",
      email: "reviewtrainer@gmail.com",
      password: "reviewtrainer123",
      phone: "9999999999",
      state: "Delhi",
      role: "trainer",
      status: "Approved",
    });
    expect(listenerCalls).toBe(2);

    mockStore.setCurrentUser(null);
    expect(listenerCalls).toBe(3);
    expect(mockStore.getCurrentUser()).toBeNull();

    mockStore.setCurrentUser("u_review_trainer");
    expect(listenerCalls).toBe(4);
    expect(mockStore.getCurrentUser()?.email).toBe("reviewtrainer@gmail.com");

    expect(performance.now() - start).toBeLessThan(500);
    unsub();
  });

  it("persists a submitted visit across full reloads and hydrates from /api/store-visits even if localStorage is cleared", async () => {
    const mod1 = await import("../mockStore");
    await mod1.mockStore.ready();

    const savedVisit = {
      id: "trainer_anirudh_2026-12-23",
      trainerId: "trainer_anirudh",
      trainerName: "Anirudh",
      state: "UP",
      date: "2026-12-23",
      dateKey: 20261223,
      status: "SUBMITTED" as const,
      schools: [{ id: "s1", name: "Govt Inter College", targetStudents: 50, trainedStudents: 48 }],
      photos: {
        s1: [
          {
            id: "p1",
            driveFileId: "d1",
            fileName: "Govt_Inter_College_Entry.jpg",
            category: "entry" as const,
            link: "https://drive.google.com",
            thumbUrl: "data:image/jpeg;base64,entry",
            uploadedAt: Date.now(),
            uploadedBy: "Anirudh",
          },
          {
            id: "p2",
            driveFileId: "d2",
            fileName: "Govt_Inter_College_Exit.jpg",
            category: "exit" as const,
            link: "https://drive.google.com",
            thumbUrl: "data:image/jpeg;base64,exit",
            uploadedAt: Date.now(),
            uploadedBy: "Anirudh",
          },
        ],
      },
      photoCount: 2,
      adobeGalleryDone: true,
      submittedAt: { toDate: () => new Date() },
    };

    mod1.mockStore.saveVisit(savedVisit);
    const persistedCopy = mod1.mockStore.getVisit(savedVisit.id)!;

    // 1. Simulate reload with localStorage preserved
    vi.resetModules();
    const mod2 = await import("../mockStore");
    await mod2.mockStore.ready();
    const reloaded = mod2.mockStore.getVisit("trainer_anirudh_2026-12-23");
    expect(reloaded?.status).toBe("SUBMITTED");
    expect(reloaded?.photos?.s1?.some((p) => p.category === "entry")).toBe(true);
    expect(reloaded?.photos?.s1?.some((p) => p.category === "exit")).toBe(true);
    expect(typeof reloaded?.submittedAt?.toDate).toBe("function");

    // 2. Simulate brand-new browser / cleared localStorage hydrated from /api/store-visits
    localStorageMock.clear();
    (globalThis as any).fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url === "/api/store-visits") {
        return {
          ok: true,
          json: async () => ({
            visits: { [savedVisit.id]: JSON.parse(JSON.stringify(persistedCopy)) },
            deletedVisitIds: [],
          }),
        };
      }
      return { ok: true, json: async () => [] };
    });

    vi.resetModules();
    const mod3 = await import("../mockStore");
    await mod3.mockStore.ready();
    const fromServer = mod3.mockStore.getVisit("trainer_anirudh_2026-12-23");
    expect(fromServer?.status).toBe("SUBMITTED");
    expect(fromServer?.schools[0].trainedStudents).toBe(48);
  });

  it("batches mergeUsers into a single notification and preserves deletions", async () => {
    const { mockStore } = await import("../mockStore");
    await mockStore.ready();

    let calls = 0;
    const unsub = mockStore.subscribe(() => {
      calls += 1;
    });

    mockStore.mergeUsers([
      { uid: "u_batch_1", name: "Batch One", email: "batch1@gmail.com", state: "UP" },
      { uid: "u_batch_2", name: "Batch Two", email: "batch2@gmail.com", state: "UK" },
      { uid: "u_batch_3", name: "Batch Three", email: "batch3@gmail.com", state: "Delhi" },
    ]);

    expect(calls).toBe(1);
    expect(mockStore.getTrainers().some((t) => t.uid === "u_batch_2")).toBe(true);

    mockStore.deleteUser("u_batch_2");
    expect(mockStore.getTrainers().some((t) => t.uid === "u_batch_2")).toBe(false);

    mockStore.mergeUsers([
      { uid: "u_batch_2", name: "Batch Two", email: "batch2@gmail.com", state: "UK" },
    ]);
    expect(mockStore.getTrainers().some((t) => t.uid === "u_batch_2")).toBe(false);

    unsub();
  });

  it("revives timestamps with .toDate() cleanly across localStorage reloads", async () => {
    const mod1 = await import("../mockStore");
    await mod1.mockStore.ready();
    mod1.mockStore.addActivityLog("Admin", "test.action", { ok: true });

    vi.resetModules();
    const mod2 = await import("../mockStore");
    await mod2.mockStore.ready();
    const logs = mod2.mockStore.getState().activityLogs;
    expect(logs[0].action).toBe("test.action");
    expect(typeof logs[0].timestamp?.toDate).toBe("function");
    expect(logs[0].timestamp.toDate()).toBeInstanceOf(Date);
  });
});
