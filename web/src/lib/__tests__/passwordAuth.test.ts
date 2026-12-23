import { describe, it, expect, beforeEach, vi } from "vitest";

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

describe("Admin-issued trainer credentials & password login", () => {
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
      return { ok: true, json: async () => [] };
    });
  });

  it("allows admin to create a trainer with custom ID/password and lets that trainer sign in", async () => {
    const { loginAdmin, loginTrainerWithPassword } = await import("../../services/authApi");
    const { adminCreateUserCallable } = await import("../../services/adminApi");
    const { mockStore } = await import("../mockStore");

    const adminRes = await loginAdmin("admin", "7777");
    expect(adminRes.status).toBe("ok");
    expect(adminRes.role).toBe("admin");

    await adminCreateUserCallable({
      name: "Priya Verma",
      email: "priya.verma@aeskills.org",
      password: "priya2026",
      phone: "9876543210",
      state: "UP",
      role: "trainer",
      status: "Approved",
    });

    // Logout admin
    mockStore.setCurrentUser(null);

    // Wrong password rejected
    await expect(loginTrainerWithPassword("priya.verma@aeskills.org", "wrongpass")).rejects.toThrow(
      /Incorrect password/
    );

    // Correct password succeeds
    const trainerRes = await loginTrainerWithPassword("priya.verma@aeskills.org", "priya2026");
    expect(trainerRes.status).toBe("ok");
    expect(trainerRes.role).toBe("trainer");
    expect(trainerRes.name).toBe("Priya Verma");
  });

  it("lets bundled trainers Ashish Dokwal and Sumit log in directly on fresh live browsers", async () => {
    const { loginTrainerWithPassword } = await import("../../services/authApi");
    const ashish = await loginTrainerWithPassword("ashishdokwal2001@gmail.com", "ashish777");
    expect(ashish.status).toBe("ok");
    expect(ashish.name).toBe("Ashish Dokwal");

    const sumit = await loginTrainerWithPassword("sumit2000@gmail.com", "trainer123");
    expect(sumit.status).toBe("ok");
    expect(sumit.name).toBe("Sumit");
  });

  it("rejects deactivated or pending trainers cleanly", async () => {
    const { loginTrainerWithPassword } = await import("../../services/authApi");
    const { adminCreateUserCallable } = await import("../../services/adminApi");

    await adminCreateUserCallable({
      name: "Paused Trainer",
      email: "paused@aeskills.org",
      password: "paused123",
      phone: "",
      state: "Delhi",
      role: "trainer",
      status: "Deactivated",
    });

    await expect(loginTrainerWithPassword("paused@aeskills.org", "paused123")).rejects.toThrow(
      /Deactivated/
    );
  });
});
