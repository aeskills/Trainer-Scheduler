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

describe("mockStore stability, recursion safety, and trainer lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
    const localStorageMock = createStorageMock();
    (globalThis as any).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: localStorageMock,
    };
    (globalThis as any).localStorage = localStorageMock;
    (globalThis as any).fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    });
  });

  it("never triggers recursive listener loops when listeners call getCurrentUser / getTrainers / getUsers", async () => {
    const { mockStore } = await import("../mockStore");

    let listenerCalls = 0;
    const unsub = mockStore.subscribe(() => {
      listenerCalls += 1;
      // Mirrors useAuth.tsx updateFromMock()
      mockStore.getCurrentUser();
      mockStore.getUsers();
      mockStore.getTrainers();
    });

    const start = performance.now();
    // 1. Read getters 1,000 times — must fire 0 listener notifications and run fast
    for (let i = 0; i < 1000; i++) {
      mockStore.getCurrentUser();
      mockStore.getTrainers();
      mockStore.getUsers();
    }
    expect(listenerCalls).toBe(0);

    // 2. Admin login -> add trainer -> logout -> trainer login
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

    // Logout
    mockStore.setCurrentUser(null);
    expect(listenerCalls).toBe(3);
    expect(mockStore.getCurrentUser()).toBeNull();

    // Login as new trainer
    mockStore.setCurrentUser("u_review_trainer");
    expect(listenerCalls).toBe(4);
    expect(mockStore.getCurrentUser()?.email).toBe("reviewtrainer@gmail.com");

    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(500);

    unsub();
  });

  it("batches mergeUsers into a single notification and preserves deletions", async () => {
    const { mockStore } = await import("../mockStore");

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

    // Delete trainer and ensure they stay removed
    mockStore.deleteUser("u_batch_2");
    expect(mockStore.getTrainers().some((t) => t.uid === "u_batch_2")).toBe(false);

    // Merging same list again must NOT resurrect deleted trainer
    mockStore.mergeUsers([
      { uid: "u_batch_2", name: "Batch Two", email: "batch2@gmail.com", state: "UK" },
    ]);
    expect(mockStore.getTrainers().some((t) => t.uid === "u_batch_2")).toBe(false);

    unsub();
  });

  it("revives timestamps with .toDate() cleanly across localStorage reloads", async () => {
    const mod1 = await import("../mockStore");
    mod1.mockStore.addActivityLog("Admin", "test.action", { ok: true });

    // Simulate page reload (re-import module with existing localStorage)
    vi.resetModules();
    const mod2 = await import("../mockStore");
    const logs = mod2.mockStore.getState().activityLogs;
    expect(logs[0].action).toBe("test.action");
    expect(typeof logs[0].timestamp?.toDate).toBe("function");
    expect(logs[0].timestamp.toDate()).toBeInstanceOf(Date);
  });
});
