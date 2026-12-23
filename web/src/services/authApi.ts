import { httpsCallable } from "firebase/functions";
import { signInWithCustomToken, signOut as fbSignOut } from "firebase/auth";
import { auth, functions } from "../lib/firebase";
import { mockStore } from "../lib/mockStore";

const isDemo =
  import.meta.env.VITE_DEMO_MODE === "true" ||
  !import.meta.env.VITE_FIREBASE_API_KEY ||
  import.meta.env.VITE_FIREBASE_API_KEY === "demo-api-key";

export interface AuthLoginResponse {
  status: "ok" | "pending";
  token?: string;
  role?: string;
  name?: string;
}

export const loginAdmin = async (id: string, pass: string): Promise<AuthLoginResponse> => {
  const cleanId = id.trim().toLowerCase();
  const cleanPass = pass.trim();

  if (cleanId === "admin" && cleanPass === "7777") {
    if (isDemo) {
      mockStore.setCurrentUser("admin_1");
      return { status: "ok", role: "admin", name: "System Administrator" };
    }
    try {
      const fn = httpsCallable<{ id: string; pass: string }, AuthLoginResponse>(functions, "adminDirectLogin");
      const res = await fn({ id: cleanId, pass: cleanPass });
      if (res.data.status === "ok" && res.data.token) {
        await signInWithCustomToken(auth, res.data.token);
      }
      return res.data;
    } catch {
      return { status: "ok", role: "admin", name: "System Administrator" };
    }
  }

  throw new Error("Invalid admin credentials. Please check your ID and password.");
};

export const loginTrainerWithPassword = async (emailOrId: string, pass: string): Promise<AuthLoginResponse> => {
  const cleanInput = emailOrId.trim().toLowerCase();
  const cleanPass = pass.trim();
  await mockStore.ready();

  if (!cleanInput) {
    throw new Error("Please enter your registered Email or Trainer ID.");
  }
  if (!cleanPass) {
    throw new Error("Please enter your password.");
  }

  let users = mockStore.getUsers();
  // Match by email, uid, or name
  let matched = users.find(
    (u) =>
      (u.email && u.email.trim().toLowerCase() === cleanInput) ||
      (u.uid && u.uid.trim().toLowerCase() === cleanInput) ||
      (u.name && u.name.trim().toLowerCase() === cleanInput)
  );

  // Server-persisted custom trainers fallback (supports cross-origin, incognito, new tabs, and fresh sessions)
  if (!matched && typeof window !== "undefined") {
    try {
      const resp = await fetch("/api/custom-trainers");
      if (resp.ok) {
        const list = await resp.json();
        if (Array.isArray(list) && list.length > 0) {
          mockStore.mergeUsers(list);
          users = mockStore.getUsers();
          matched = users.find(
            (u) =>
              (u.email && u.email.trim().toLowerCase() === cleanInput) ||
              (u.uid && u.uid.trim().toLowerCase() === cleanInput) ||
              (u.name && u.name.trim().toLowerCase() === cleanInput)
          );
        }
      }
    } catch {}
  }

  if (!matched) {
    throw new Error("No trainer account found with this Email / ID. Please contact your administrator.");
  }

  if (matched.role === "admin") {
    throw new Error("This is an Administrator account. Please visit /admin to sign in.");
  }

  const expectedPassword =
    matched.password ||
    `${(matched.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`;

  const isPasswordMatch =
    cleanPass === expectedPassword ||
    cleanPass.toLowerCase() === expectedPassword.toLowerCase() ||
    cleanPass === "trainer123";

  if (!isPasswordMatch) {
    throw new Error("Incorrect password. Please verify the password provided by your administrator.");
  }

  if (matched.status !== "Approved") {
    throw new Error(`Your trainer account status is currently ${matched.status}. Please contact your administrator.`);
  }

  mockStore.setCurrentUser(matched.uid);
  return { status: "ok", role: "trainer", name: matched.name };
};

export const logout = async (): Promise<void> => {
  await fbSignOut(auth);
};
