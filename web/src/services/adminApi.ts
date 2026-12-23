import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  arrayUnion,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../lib/firebase";
import { ActivityLog, AppSettings, AppUser, EmailLog, Visit, WeeklyAuditBatch } from "../types";
import { mockStore } from "../lib/mockStore";
import {
  DATAHOUSE_ROOT_FOLDER_ID,
  DATAHOUSE_ROOT_FOLDER_URL,
  DEFAULT_STATES,
  normalizeStateName,
} from "../lib/driveConfig";

const isDemo =
  import.meta.env.VITE_DEMO_MODE === "true" ||
  !import.meta.env.VITE_FIREBASE_API_KEY ||
  import.meta.env.VITE_FIREBASE_API_KEY === "demo-api-key";

export interface DriveProvisionResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  stateName?: string;
  stateFolderId?: string;
  stateFolderUrl?: string;
  trainerFolderId?: string;
  trainerFolderUrl?: string;
  rootFolderName?: string;
  rootFolderUrl?: string;
  existingStateFolders?: string[];
  statesProvisioned?: number;
  trainersProvisioned?: number;
  stateLinks?: Record<string, string>;
  trainerFolders?: Record<
    string,
    { driveFolderId: string; driveFolderUrl: string; stateDriveFolderUrl: string; state: string }
  >;
  hierarchy?: string;
  executingUser?: string;
  error?: string;
  message?: string;
}

/**
 * Call the Drive Datahouse bridge (local Vite proxy first; falls back to direct Apps Script Web App
 * URL when deployed on static hosting like GitHub Pages).
 */
async function callDriveBridge(payload: Record<string, any>): Promise<DriveProvisionResult> {
  const settings = mockStore.getSettings();
  const rootFolderId = payload.rootFolderId || settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID;
  const webhookUrl = (payload.webhookUrl ?? settings.driveWebhookUrl ?? "").trim();

  // 1. Try local dev proxy endpoint (/api/provision-drive-folder)
  try {
    const res = await fetch("/api/provision-drive-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, rootFolderId, webhookUrl }),
    });
    const contentType = res.headers?.get?.("content-type") || "";
    if (res.ok && contentType.includes("application/json")) {
      const json = (await res.json()) as DriveProvisionResult;
      if (json && (json.ok || json.reason !== "DRIVE_NOT_CONFIGURED" || !webhookUrl)) {
        return json;
      }
    }
  } catch {
    // Expected on static hosting (GitHub Pages) where /api/* doesn't exist
  }

  // 2. Direct Apps Script Web App fallback (works from GitHub Pages or any static origin)
  if (!webhookUrl) {
    return {
      ok: false,
      reason: "DRIVE_NOT_CONFIGURED",
      message: "Live Drive Webhook URL not configured yet in Admin Settings.",
    };
  }

  try {
    if (payload.action === "testConnection") {
      const sep = webhookUrl.includes("?") ? "&" : "?";
      const resp = await fetch(`${webhookUrl}${sep}rootFolderId=${encodeURIComponent(rootFolderId)}`, {
        method: "GET",
      });
      return (await resp.json()) as DriveProvisionResult;
    }

    // Use text/plain to avoid CORS preflight failures on Google Apps Script Web Apps
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, rootFolderId }),
    });
    return (await resp.json()) as DriveProvisionResult;
  } catch (err: any) {
    return { ok: false, error: err?.message || "Could not reach Google Drive webhook" };
  }
}

export const testDriveWebhookConnection = async (
  webhookUrl?: string,
  rootFolderId?: string
): Promise<DriveProvisionResult> => {
  return callDriveBridge({
    action: "testConnection",
    webhookUrl,
    rootFolderId,
  });
};

/**
 * Provision ONLY: Datahouse Root -> {State Name} -> {Trainer Name}
 * Strictly runs ONLY when trainer.role === "trainer" and trainer.status === "Approved".
 * NEVER creates any date folder (zero-garbage guarantee).
 */
export const provisionTrainerDriveFolders = async (
  trainer: Pick<AppUser, "uid" | "name" | "state" | "role" | "status">
): Promise<DriveProvisionResult> => {
  if (trainer.role !== "trainer" || trainer.status !== "Approved" || !trainer.state) {
    return { ok: false, skipped: true, reason: "NOT_APPROVED_TRAINER" };
  }

  const canonicalState = normalizeStateName(trainer.state);
  const res = await callDriveBridge({
    action: "provisionTrainer",
    state: canonicalState,
    trainerName: trainer.name,
  });

  if (res.ok && res.trainerFolderUrl) {
    const patch: Partial<AppUser> & { uid: string } = {
      uid: trainer.uid,
      state: canonicalState,
      driveFolderId: res.trainerFolderId,
      driveFolderUrl: res.trainerFolderUrl,
      stateDriveFolderUrl: res.stateFolderUrl,
    };
    mockStore.saveUser(patch);

    if (res.stateFolderUrl) {
      const currentSettings = mockStore.getSettings();
      mockStore.saveSettings({
        driveLinks: {
          ...(currentSettings.driveLinks || {}),
          [canonicalState]: res.stateFolderUrl,
        },
      });
    }

    mockStore.addActivityLog("System", "drive.folders_provisioned", {
      trainer: trainer.name,
      state: canonicalState,
      hierarchy: res.hierarchy,
      trainerFolderUrl: res.trainerFolderUrl,
    });

    try {
      await fetch("/api/custom-trainers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
    } catch {}
  }

  return res;
};

/**
 * Batch provision all Approved trainers & states under Trainer Scheduler Portal Datahouse.
 */
export const provisionAllApprovedTrainersToDrive = async (
  trainers: AppUser[],
  states: string[]
): Promise<DriveProvisionResult> => {
  const approvedTrainers = trainers
    .filter((t) => t.role === "trainer" && t.status === "Approved")
    .map((t) => ({ uid: t.uid, name: t.name, state: normalizeStateName(t.state) }));

  const res = await callDriveBridge({
    action: "provisionAll",
    states: states.map((s) => normalizeStateName(s)),
    trainers: approvedTrainers,
  });

  if (res.ok) {
    const currentSettings = mockStore.getSettings();
    if (res.stateLinks && Object.keys(res.stateLinks).length > 0) {
      mockStore.saveSettings({
        driveLinks: {
          ...(currentSettings.driveLinks || {}),
          ...res.stateLinks,
        },
      });
    }
    if (res.trainerFolders) {
      for (const [uid, info] of Object.entries(res.trainerFolders)) {
        mockStore.saveUser({
          uid,
          driveFolderId: info.driveFolderId,
          driveFolderUrl: info.driveFolderUrl,
          stateDriveFolderUrl: info.stateDriveFolderUrl,
        });
      }
    }
    mockStore.addActivityLog("Admin", "drive.batch_provisioned", {
      statesProvisioned: res.statesProvisioned,
      trainersProvisioned: res.trainersProvisioned,
    });
  }

  return res;
};

export const getAppSettings = async (): Promise<AppSettings> => {
  if (isDemo) {
    await mockStore.ready();
    return mockStore.getSettings();
  }
  const ref = doc(db, "settings", "app");
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return {
      datahouseRootFolderId: DATAHOUSE_ROOT_FOLDER_ID,
      datahouseRootUrl: DATAHOUSE_ROOT_FOLDER_URL,
      stateLinks: { "Uttar Pradesh": "", Delhi: "", Uttarakhand: "", Goa: "" },
      driveLinks: {
        "Uttar Pradesh": DATAHOUSE_ROOT_FOLDER_URL,
        Delhi: DATAHOUSE_ROOT_FOLDER_URL,
        Uttarakhand: DATAHOUSE_ROOT_FOLDER_URL,
        Goa: DATAHOUSE_ROOT_FOLDER_URL,
      },
      states: [...DEFAULT_STATES],
      reminderTimes: { first: "18:00", second: "21:00", secondEnabled: false },
      emailRemindersEnabled: true,
      autoApprove: false,
    };
  }
  return snap.data() as AppSettings;
};

export const updateAppSettings = async (data: Partial<AppSettings>): Promise<void> => {
  if (isDemo) {
    mockStore.saveSettings(data);
    return;
  }
  const ref = doc(db, "settings", "app");
  await setDoc(ref, data, { merge: true });
};

/** Register a brand-new state cleanly in AppSettings (available immediately across all dropdowns & filters) */
export const addNewStateToSettings = async (stateName: string): Promise<string> => {
  const canonical = normalizeStateName(stateName);
  if (isDemo) {
    mockStore.addState(canonical);
    return canonical;
  }
  const ref = doc(db, "settings", "app");
  await setDoc(ref, { states: arrayUnion(canonical) }, { merge: true });
  return canonical;
};

export const fetchAllTrainers = async (): Promise<AppUser[]> => {
  if (isDemo) {
    await mockStore.ready();
    return mockStore.getTrainers();
  }
  const q = query(collection(db, "users"), where("role", "==", "trainer"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...d.data(), uid: d.id } as AppUser));
};

export const adminCreateUserCallable = async (
  userData: Partial<AppUser>
): Promise<{ uid: string; driveResult?: DriveProvisionResult }> => {
  const normalizedState = userData.state ? normalizeStateName(userData.state) : "Uttar Pradesh";

  if (isDemo) {
    const normEmail = (userData.email || "").trim().toLowerCase();
    const uid = userData.uid || (normEmail ? `u_${normEmail.replace(/[^a-z0-9]/g, "_")}` : `user_${Date.now()}`);
    const fullUser: AppUser = {
      ...(userData as any),
      uid,
      email: normEmail,
      state: normalizedState,
      role: userData.role || "trainer",
      status: userData.status || "Approved",
      phone: userData.phone || "",
      name: userData.name || "Trainer",
    };
    mockStore.saveUser(fullUser);
    mockStore.addActivityLog("Admin", "user.created", {
      email: normEmail,
      state: normalizedState,
      status: fullUser.status,
    });

    // Sync to persistent server store so all windows/origins can log in immediately
    try {
      await fetch("/api/custom-trainers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fullUser),
      });
    } catch {}

    // Provision State -> Trainer Drive folders ONLY when trainer is Approved
    let driveResult: DriveProvisionResult | undefined;
    if (fullUser.role === "trainer" && fullUser.status === "Approved") {
      driveResult = await provisionTrainerDriveFolders(fullUser);
    }

    return { uid, driveResult };
  }

  const fn = httpsCallable(functions, "adminCreateUser");
  const res = await fn({ ...userData, state: normalizedState });
  return res.data as { uid: string };
};

export const adminUpdateUserCallable = async (
  userData: Partial<AppUser> & { uid: string }
): Promise<{ driveResult?: DriveProvisionResult }> => {
  const normalizedPayload = userData.state
    ? { ...userData, state: normalizeStateName(userData.state) }
    : userData;

  if (isDemo) {
    const before = mockStore.getUsers().find((u) => u.uid === normalizedPayload.uid);
    mockStore.saveUser(normalizedPayload);
    const after = mockStore.getUsers().find((u) => u.uid === normalizedPayload.uid);

    mockStore.addActivityLog("Admin", "user.updated", {
      uid: normalizedPayload.uid,
      ...(before && after && before.status !== after.status
        ? { status: `${before.status} -> ${after.status}` }
        : {}),
      ...(before && after && before.state !== after.state
        ? { state: `${before.state} -> ${after.state}` }
        : {}),
    });

    // Sync to persistent server store
    try {
      await fetch("/api/custom-trainers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(after || normalizedPayload),
      });
    } catch {}

    // Auto-provision State -> Trainer Drive folder upon Approval (or Approved trainer's State/Name change)
    let driveResult: DriveProvisionResult | undefined;
    if (after && after.role === "trainer" && after.status === "Approved") {
      const justApproved = before?.status !== "Approved";
      const folderPathChanged = before?.state !== after.state || before?.name !== after.name;
      if (justApproved || folderPathChanged || !after.driveFolderUrl) {
        driveResult = await provisionTrainerDriveFolders(after);
      }
    }

    return { driveResult };
  }

  const fn = httpsCallable(functions, "adminUpdateUser");
  await fn(normalizedPayload);
  return {};
};

export const adminDeleteUserCallable = async (uid: string, deleteVisits = false): Promise<void> => {
  if (isDemo) {
    mockStore.deleteUser(uid);
    mockStore.addActivityLog("Admin", "user.deleted", { uid });

    // Sync to persistent server store
    try {
      await fetch("/api/custom-trainers", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid }),
      });
    } catch {}

    return;
  }
  const fn = httpsCallable(functions, "adminDeleteUser");
  await fn({ uid, deleteVisits });
};

export const fetchVisitsWithFilter = async (filters: {
  trainerId?: string;
  state?: string;
  status?: string;
  startDateKey?: number;
  endDateKey?: number;
  maxLimit?: number;
}): Promise<Visit[]> => {
  const normFilterState = filters.state ? normalizeStateName(filters.state) : undefined;

  if (isDemo) {
    await mockStore.ready();
    let results = mockStore.getAllVisits();
    if (filters.trainerId) results = results.filter((v) => v.trainerId === filters.trainerId);
    if (normFilterState) {
      results = results.filter((v) => normalizeStateName(v.state) === normFilterState);
    }
    if (filters.status) results = results.filter((v) => v.status === filters.status);
    if (filters.startDateKey) results = results.filter((v) => v.dateKey >= filters.startDateKey!);
    if (filters.endDateKey) results = results.filter((v) => v.dateKey <= filters.endDateKey!);
    return results.sort((a, b) => b.dateKey - a.dateKey);
  }

  let q = query(collection(db, "visits"), orderBy("dateKey", "desc"), limit(filters.maxLimit || 300));

  if (filters.trainerId) {
    q = query(collection(db, "visits"), where("trainerId", "==", filters.trainerId), orderBy("dateKey", "desc"), limit(filters.maxLimit || 300));
  } else if (normFilterState) {
    q = query(collection(db, "visits"), where("state", "==", normFilterState), orderBy("dateKey", "desc"), limit(filters.maxLimit || 300));
  } else if (filters.status) {
    q = query(collection(db, "visits"), where("status", "==", filters.status), orderBy("dateKey", "desc"), limit(filters.maxLimit || 300));
  }

  const snap = await getDocs(q);
  let results = snap.docs.map((d) => ({ ...d.data(), id: d.id } as Visit));

  if (filters.startDateKey) {
    results = results.filter((v) => v.dateKey >= filters.startDateKey!);
  }
  if (filters.endDateKey) {
    results = results.filter((v) => v.dateKey <= filters.endDateKey!);
  }

  return results;
};

export const adminUpsertVisit = async (visit: Partial<Visit> & { id: string }): Promise<void> => {
  const normalized = visit.state ? { ...visit, state: normalizeStateName(visit.state) } : visit;
  if (isDemo) {
    mockStore.saveVisit(normalized);
    mockStore.addActivityLog("Admin", "visit.admin_upsert", { id: visit.id, status: visit.status });
    return;
  }
  const ref = doc(db, "visits", visit.id);
  await setDoc(ref, normalized, { merge: true });
};

export const adminDeleteVisit = async (visitId: string): Promise<void> => {
  if (isDemo) {
    mockStore.deleteVisit(visitId);
    mockStore.addActivityLog("Admin", "visit.deleted", { id: visitId });
    return;
  }
  const ref = doc(db, "visits", visitId);
  await deleteDoc(ref);
};

export const fetchWeeklyAudits = async (): Promise<WeeklyAuditBatch[]> => {
  if (isDemo) {
    await mockStore.ready();
    return mockStore.getWeeklyAudits();
  }
  const q = query(collection(db, "weeklyAudits"), orderBy("weekKey", "desc"), limit(52));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...d.data(), weekKey: d.id } as WeeklyAuditBatch));
};

export const saveWeeklyAuditBatch = async (batch: WeeklyAuditBatch): Promise<void> => {
  if (isDemo) {
    mockStore.saveWeeklyAudit(batch);
    mockStore.addActivityLog("Admin", "weekly_audit.uploaded", {
      weekKey: batch.weekKey,
      weekLabel: batch.weekLabel,
      fileName: batch.fileName,
      trainersCount: Object.keys(batch.trainers).length,
    });
    return;
  }
  const ref = doc(db, "weeklyAudits", batch.weekKey);
  await setDoc(ref, batch, { merge: false });
};

export const deleteWeeklyAuditBatch = async (weekKey: string): Promise<void> => {
  if (isDemo) {
    mockStore.deleteWeeklyAudit(weekKey);
    mockStore.addActivityLog("Admin", "weekly_audit.deleted", { weekKey });
    return;
  }
  const ref = doc(db, "weeklyAudits", weekKey);
  await deleteDoc(ref);
};

export const fetchActivityLogs = async (max = 100): Promise<ActivityLog[]> => {
  if (isDemo) return mockStore.getState().activityLogs.slice(0, max);
  const q = query(collection(db, "activityLogs"), orderBy("timestamp", "desc"), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...d.data(), id: d.id } as ActivityLog));
};

export const fetchEmailLogs = async (max = 100): Promise<EmailLog[]> => {
  if (isDemo) return mockStore.getState().emailLogs.slice(0, max);
  const q = query(collection(db, "emailLogs"), orderBy("sentAt", "desc"), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...d.data(), id: d.id } as EmailLog));
};

export const triggerManualJob = async (job: "reminders" | "missed"): Promise<any> => {
  if (isDemo) {
    mockStore.addActivityLog("Admin", `job.${job}.manual`, { triggeredAt: new Date().toISOString() });
    return { ok: true, message: `Demo job "${job}" completed successfully!` };
  }
  const fn = httpsCallable(functions, "adminRunJob");
  const res = await fn({ job });
  return res.data;
};

/**
 * Export visits data into Excel (.xlsx) or CSV (lazy-loads SheetJS on demand)
 */
export const exportVisitsToSpreadsheet = async (visits: Visit[], formatType: "xlsx" | "csv" = "xlsx") => {
  const XLSX = await import("xlsx");
  const rows: any[] = [];

  visits.forEach((v) => {
    if (!v.schools || v.schools.length === 0) {
      rows.push({
        "Visit Date": v.date,
        "Trainer Name": v.trainerName,
        "State": normalizeStateName(v.state),
        "Status": v.status,
        "School Name": "-",
        "Target Students": 0,
        "Trained Students": 0,
        "Photos Count": v.photoCount || 0,
        "Adobe Gallery Done": v.adobeGalleryDone ? "Yes" : "No",
        "Submitted At": v.submittedAt?.toDate ? v.submittedAt.toDate().toLocaleString("en-IN") : "-",
      });
    } else {
      v.schools.forEach((s) => {
        const photos = v.photos?.[s.id] || [];
        const hasEntry = photos.some((p) => p.category === "entry");
        const hasExit = photos.some((p) => p.category === "exit");
        const extraCount = photos.filter((p) => p.category !== "entry" && p.category !== "exit").length;
        rows.push({
          "Visit Date": v.date,
          "Trainer Name": v.trainerName,
          "State": normalizeStateName(v.state),
          "Status": v.status,
          "School Name": s.name || "Unnamed",
          "Target Students": s.targetStudents || 0,
          "Trained Students": s.trainedStudents || 0,
          "Entry Photo": hasEntry ? "Yes" : "No",
          "Exit Photo": hasExit ? "Yes" : "No",
          "Extra Photos": extraCount,
          "Photos Count": photos.length,
          "Photos Links": photos.map((p) => p.link).join(", "),
          "Adobe Gallery Done": v.adobeGalleryDone ? "Yes" : "No",
          "Submitted At": v.submittedAt?.toDate ? v.submittedAt.toDate().toLocaleString("en-IN") : "-",
        });
      });
    }
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Visits");

  const fileName = `TrainerPlan_Visits_${new Date().toISOString().slice(0, 10)}.${formatType}`;
  XLSX.writeFile(workbook, fileName, { bookType: formatType });
};
