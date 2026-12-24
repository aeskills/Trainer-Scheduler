import { AppUser, Visit, AppSettings, AppNotification, ActivityLog, EmailLog, WeeklyAuditBatch } from "../types";
import { DEFAULT_ADMIN_USER, INITIAL_TRAINERS, DEFAULT_SETTINGS } from "./trainersData";
import {
  buildSpreadsheetUrl,
  collectAvailableStates,
  DATAHOUSE_ROOT_FOLDER_ID,
  DATAHOUSE_ROOT_FOLDER_URL,
  DEFAULT_DRIVE_WEBHOOK_URL,
  EXPORT_LINKS_SHEET_NAME,
  extractSpreadsheetId,
  normalizeStateName,
} from "./driveConfig";

// Bumped key so live browsers cleanly load the synced 4-trainer roster (purging deleted sample trainers)
const STORAGE_KEY = "tp_mock_store_v9_roster";
const LEGACY_KEYS = ["tp_mock_store_v8_fresh", "tp_mock_store_v7", "tp_mock_store_v6"];

interface MockState {
  users: AppUser[];
  deletedUids?: string[];
  visits: Record<string, Visit>;
  deletedVisitIds?: string[];
  weeklyAudits?: Record<string, WeeklyAuditBatch>;
  deletedAuditWeekKeys?: string[];
  settings: AppSettings;
  notifications: AppNotification[];
  activityLogs: ActivityLog[];
  emailLogs: EmailLog[];
  currentUserUid: string | null;
}

const defaultUsers: AppUser[] = [DEFAULT_ADMIN_USER, ...INITIAL_TRAINERS];

// Lookup map of bundled assignedSchools so we don't bloat localStorage with ~80 KB of static school data
const bundledSchoolsByUid = new Map<string, AppUser["assignedSchools"]>();
for (const u of defaultUsers) {
  if (u.assignedSchools?.length) {
    bundledSchoolsByUid.set(u.uid, u.assignedSchools);
  }
}

/** Create a JSON-safe timestamp object that also exposes Firestore-compatible .toDate() */
function makeTimestamp(date: Date = new Date()) {
  const iso = date.toISOString();
  return {
    _iso: iso,
    seconds: Math.floor(date.getTime() / 1000),
    toDate: () => new Date(iso),
  };
}

/** Revive or normalize timestamp objects so .toDate() always survives JSON serialization */
function reviveTimestamp(ts: any) {
  if (!ts) return ts;
  if (typeof ts.toDate === "function") {
    return ts._iso ? ts : makeTimestamp(ts.toDate());
  }
  if (typeof ts === "string") return makeTimestamp(new Date(ts));
  if (ts._iso) return makeTimestamp(new Date(ts._iso));
  if (typeof ts.seconds === "number") return makeTimestamp(new Date(ts.seconds * 1000));
  return ts;
}

function deduplicateUsers(users: AppUser[], deletedUids?: Set<string>): AppUser[] {
  const byId = new Map<string, AppUser>();
  const byEmail = new Map<string, string>();

  for (const u of users) {
    if (!u) continue;
    if (u.uid && deletedUids?.has(u.uid)) continue;

    const emailKey = u.email ? u.email.trim().toLowerCase() : "";

    const existingUid =
      u.uid && byId.has(u.uid)
        ? u.uid
        : emailKey && byEmail.has(emailKey)
        ? byEmail.get(emailKey)!
        : null;

    if (existingUid) {
      const existing = byId.get(existingUid)!;
      const hydratedSchools =
        u.assignedSchools?.length
          ? u.assignedSchools
          : existing.assignedSchools?.length
          ? existing.assignedSchools
          : bundledSchoolsByUid.get(existingUid);

      byId.set(existingUid, {
        ...existing,
        ...u,
        uid: existingUid,
        state: normalizeStateName(u.state || existing.state),
        assignedSchools: hydratedSchools,
        password:
          u.password ||
          existing.password ||
          `${(u.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
      });
    } else {
      const finalUid =
        u.uid || (emailKey ? `u_${emailKey.replace(/[^a-z0-9]/g, "_")}` : `u_${Date.now()}`);
      if (deletedUids?.has(finalUid)) continue;
      const hydratedSchools = u.assignedSchools?.length
        ? u.assignedSchools
        : bundledSchoolsByUid.get(finalUid);
      byId.set(finalUid, {
        ...u,
        uid: finalUid,
        state: normalizeStateName(u.state),
        assignedSchools: hydratedSchools,
        password:
          u.password ||
          `${(u.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
      });
      if (emailKey) byEmail.set(emailKey, finalUid);
    }
  }

  return Array.from(byId.values());
}

function reviveVisit(v: Visit): Visit {
  if (!v) return v;
  if (v.state) v.state = normalizeStateName(v.state);
  if (v.submittedAt) v.submittedAt = reviveTimestamp(v.submittedAt);
  if (v.createdAt) v.createdAt = reviveTimestamp(v.createdAt);
  if (v.updatedAt) v.updatedAt = reviveTimestamp(v.updatedAt);
  return v;
}

function normalizeSettings(raw?: Partial<AppSettings>): AppSettings {
  const mergedStates = collectAvailableStates(raw?.states);
  const stateLinks: Record<string, string> = { ...DEFAULT_SETTINGS.stateLinks };
  for (const [k, v] of Object.entries(raw?.stateLinks || {})) {
    if (v) stateLinks[normalizeStateName(k)] = v;
  }
  const driveLinks: Record<string, string> = { ...(DEFAULT_SETTINGS.driveLinks || {}) };
  for (const [k, v] of Object.entries(raw?.driveLinks || {})) {
    if (v) {
      // Migrate old pre-Datahouse state folders automatically to the new Datahouse unless already customized
      const isLegacyOldDrive =
        v.includes("1XISxYlTtcbOOtL3zMM27BsVZFv0zZ9Zt") ||
        v.includes("1tLXE5QQ-OMbW0GovbGnFDQf7iNswNiz3") ||
        v.includes("1Ef6U5bfCbJw5Vw7uZB4Vu8VxopOpR_ks");
      if (!isLegacyOldDrive) {
        driveLinks[normalizeStateName(k)] = v;
      }
    }
  }
  const activitySheetLinks: Record<string, string> = { ...(DEFAULT_SETTINGS.activitySheetLinks || {}) };
  for (const [k, v] of Object.entries(raw?.activitySheetLinks || {})) {
    if (v) activitySheetLinks[normalizeStateName(k)] = v;
  }

  const exportLinksSheetId =
    extractSpreadsheetId(raw?.exportLinksSheetId || raw?.exportLinksSheetUrl) ||
    extractSpreadsheetId(DEFAULT_SETTINGS.exportLinksSheetId || DEFAULT_SETTINGS.exportLinksSheetUrl) ||
    "";
  const exportLinksSheetUrl =
    (raw?.exportLinksSheetUrl && raw.exportLinksSheetUrl.trim()) ||
    buildSpreadsheetUrl(exportLinksSheetId) ||
    DEFAULT_SETTINGS.exportLinksSheetUrl ||
    "";

  return {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    datahouseRootFolderId: raw?.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID,
    datahouseRootUrl: raw?.datahouseRootUrl || DATAHOUSE_ROOT_FOLDER_URL,
    exportLinksSheetId,
    exportLinksSheetUrl,
    exportLinksSheetName: raw?.exportLinksSheetName || EXPORT_LINKS_SHEET_NAME,
    driveWebhookUrl:
      (raw?.driveWebhookUrl && raw.driveWebhookUrl.trim()) ||
      DEFAULT_SETTINGS.driveWebhookUrl ||
      DEFAULT_DRIVE_WEBHOOK_URL,
    states: mergedStates,
    stateLinks,
    driveLinks,
    activitySheetLinks,
    reminderTimes: { ...DEFAULT_SETTINGS.reminderTimes, ...(raw?.reminderTimes || {}) },
  };
}

function reviveState(state: MockState): MockState {
  if (state.visits) {
    for (const v of Object.values(state.visits)) {
      reviveVisit(v);
    }
  }
  if (Array.isArray(state.notifications)) {
    state.notifications.forEach((n) => {
      if (n.createdAt) n.createdAt = reviveTimestamp(n.createdAt);
    });
  }
  if (Array.isArray(state.activityLogs)) {
    state.activityLogs.forEach((l) => {
      if (l.timestamp) l.timestamp = reviveTimestamp(l.timestamp);
    });
  }
  if (Array.isArray(state.emailLogs)) {
    state.emailLogs.forEach((e) => {
      if (e.sentAt) e.sentAt = reviveTimestamp(e.sentAt);
    });
  }
  return state;
}

/** Produce a compact JSON string for localStorage (strips static bundled assignedSchools to stay well under 5 MB quota) */
function serializeForLocalStorage(state: MockState): string {
  const compactUsers = state.users.map((u) => {
    if (bundledSchoolsByUid.has(u.uid)) {
      const { assignedSchools: _omit, ...rest } = u;
      return rest;
    }
    return u;
  });
  return JSON.stringify({ ...state, users: compactUsers });
}

class MockStore {
  private state: MockState;
  private listeners: Set<() => void> = new Set();
  private isNotifying = false;
  private lastSavedJson = "";
  private readyPromise: Promise<void>;

  constructor() {
    this.state = this.load();

    if (typeof window !== "undefined") {
      // Remove legacy store keys so stale pre-Dec-23 fake data cannot bleed back
      for (const oldKey of LEGACY_KEYS) {
        try {
          localStorage.removeItem(oldKey);
        } catch {}
      }

      // Cross-tab synchronization: ONLY sync when another tab updates localStorage
      window.addEventListener("storage", (e) => {
        if (e.key === STORAGE_KEY) {
          this.syncWithStorage();
        }
      });

      // Hydrate server-persisted custom trainers, visits, weekly audits & settings once on startup
      const hydrate = Promise.all([
        this.hydrateCustomTrainersFromServer(),
        this.hydrateVisitsFromServer(),
        this.hydrateWeeklyAuditsFromServer(),
        this.hydrateSettingsFromServer(),
      ]).then(() => undefined);

      const timeout = new Promise<void>((resolve) => setTimeout(resolve, 1500));
      this.readyPromise = Promise.race([hydrate, timeout]);
    } else {
      this.readyPromise = Promise.resolve();
    }
  }

  /** Wait for initial disk/server hydration before reading on fresh page loads */
  public ready(): Promise<void> {
    return this.readyPromise;
  }

  private async hydrateCustomTrainersFromServer() {
    try {
      const res = await fetch("/api/custom-trainers");
      if (!res.ok) return;
      const list = await res.json();
      if (Array.isArray(list) && list.length > 0) {
        this.mergeUsers(list);
      }
    } catch {}
  }

  private async hydrateVisitsFromServer() {
    try {
      const res = await fetch("/api/store-visits");
      if (!res.ok) return;
      const data = await res.json();
      if (!data || typeof data !== "object") return;

      const serverVisits: Record<string, Visit> =
        data.visits && typeof data.visits === "object" ? data.visits : {};
      const serverDeleted: string[] = Array.isArray(data.deletedVisitIds)
        ? data.deletedVisitIds
        : [];

      const localDeletedSet = new Set<string>(this.state.deletedVisitIds || []);
      const combinedDeleted = new Set<string>([...localDeletedSet, ...serverDeleted]);
      let changed = false;
      let needsPushToServer = false;

      // Apply server deletions locally (unless local visit was recreated newer)
      for (const id of serverDeleted) {
        if (this.state.visits[id] && !serverVisits[id]) {
          delete this.state.visits[id];
          changed = true;
        }
      }

      // Merge server visits into local state (newest updatedAtMs wins)
      for (const [id, sv] of Object.entries(serverVisits)) {
        if (!sv || !id || localDeletedSet.has(id)) continue;
        const lv = this.state.visits[id];
        if (!lv || (sv.updatedAtMs || 0) > (lv.updatedAtMs || 0)) {
          this.state.visits[id] = reviveVisit({ ...sv, id });
          combinedDeleted.delete(id);
          changed = true;
        }
      }

      // Check if localStorage has any newer/extra visits to back up onto disk
      for (const [id, lv] of Object.entries(this.state.visits)) {
        const sv = serverVisits[id];
        if (!sv || (lv.updatedAtMs || 0) > (sv.updatedAtMs || 0)) {
          needsPushToServer = true;
          break;
        }
      }

      this.state.deletedVisitIds = Array.from(combinedDeleted);

      if (changed) {
        this.save();
      }

      if (needsPushToServer) {
        fetch("/api/store-visits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visits: this.state.visits,
            deletedVisitIds: this.state.deletedVisitIds,
          }),
        }).catch(() => {});
      }
    } catch {}
  }

  private async hydrateWeeklyAuditsFromServer() {
    try {
      const res = await fetch("/api/weekly-audits");
      if (!res.ok) return;
      const data = await res.json();
      if (!data || typeof data !== "object") return;

      const serverAudits: Record<string, WeeklyAuditBatch> =
        data.audits && typeof data.audits === "object" ? data.audits : {};
      const serverDeleted: string[] = Array.isArray(data.deletedWeekKeys)
        ? data.deletedWeekKeys
        : [];

      if (!this.state.weeklyAudits) this.state.weeklyAudits = {};
      const localDeletedSet = new Set<string>(this.state.deletedAuditWeekKeys || []);
      const combinedDeleted = new Set<string>([...localDeletedSet, ...serverDeleted]);
      let changed = false;
      let needsPushToServer = false;

      for (const k of serverDeleted) {
        if (this.state.weeklyAudits[k] && !serverAudits[k]) {
          delete this.state.weeklyAudits[k];
          changed = true;
        }
      }

      for (const [k, sb] of Object.entries(serverAudits)) {
        if (!sb || !k || localDeletedSet.has(k)) continue;
        const lb = this.state.weeklyAudits[k];
        if (!lb || (sb.uploadedAt || 0) > (lb.uploadedAt || 0)) {
          this.state.weeklyAudits[k] = sb;
          combinedDeleted.delete(k);
          changed = true;
        }
      }

      for (const [k, lb] of Object.entries(this.state.weeklyAudits)) {
        const sb = serverAudits[k];
        if (!sb || (lb.uploadedAt || 0) > (sb.uploadedAt || 0)) {
          needsPushToServer = true;
          break;
        }
      }

      this.state.deletedAuditWeekKeys = Array.from(combinedDeleted);
      if (changed) this.save();

      if (needsPushToServer) {
        fetch("/api/weekly-audits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audits: this.state.weeklyAudits }),
        }).catch(() => {});
      }
    } catch {}
  }

  private async hydrateSettingsFromServer() {
    try {
      const res = await fetch("/api/store-settings");
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data === "object" && Object.keys(data).length > 0) {
        this.state.settings = normalizeSettings({
          ...this.state.settings,
          ...data,
          states: collectAvailableStates(this.state.settings.states, data.states),
          driveLinks: { ...(this.state.settings.driveLinks || {}), ...(data.driveLinks || {}) },
          stateLinks: { ...(this.state.settings.stateLinks || {}), ...(data.stateLinks || {}) },
          activitySheetLinks: {
            ...(this.state.settings.activitySheetLinks || {}),
            ...(data.activitySheetLinks || {}),
          },
        });
        this.save();
      }
    } catch {}
  }

  private persistSettingsToServer(settings: AppSettings) {
    if (typeof window === "undefined") return;
    fetch("/api/store-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    }).catch(() => {});
  }

  private persistWeeklyAuditToServer(batch: WeeklyAuditBatch) {
    if (typeof window === "undefined") return;
    fetch("/api/weekly-audits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ batch }),
    }).catch(() => {});
  }

  private deleteWeeklyAuditOnServer(weekKey: string) {
    if (typeof window === "undefined") return;
    fetch("/api/weekly-audits", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weekKey }),
    }).catch(() => {});
  }

  private persistVisitToServer(visit: Visit) {
    if (typeof window === "undefined") return;
    fetch("/api/store-visits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visit }),
    }).catch(() => {});
  }

  private deleteVisitOnServer(id: string) {
    if (typeof window === "undefined") return;
    fetch("/api/store-visits", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
  }

  private notify() {
    if (this.isNotifying) return;
    this.isNotifying = true;
    try {
      const snapshot = Array.from(this.listeners);
      for (const fn of snapshot) {
        try {
          fn();
        } catch (err) {
          console.error("MockStore listener error:", err);
        }
      }
    } finally {
      this.isNotifying = false;
    }
  }

  /** Called ONLY on external cross-tab storage events; never re-writes localStorage */
  public syncWithStorage() {
    try {
      if (typeof window === "undefined") return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw || raw === this.lastSavedJson) return;

      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        const deletedSet = new Set<string>(Array.isArray(parsed.deletedUids) ? parsed.deletedUids : []);
        this.state.deletedUids = Array.from(deletedSet);
        this.state.users = deduplicateUsers([...defaultUsers, ...parsed.users], deletedSet);
        if (parsed.visits && typeof parsed.visits === "object") {
          this.state.visits = { ...parsed.visits };
        }
        if (Array.isArray(parsed.deletedVisitIds)) {
          this.state.deletedVisitIds = parsed.deletedVisitIds;
        }
        if (parsed.weeklyAudits && typeof parsed.weeklyAudits === "object") {
          this.state.weeklyAudits = { ...parsed.weeklyAudits };
        }
        if (Array.isArray(parsed.deletedAuditWeekKeys)) {
          this.state.deletedAuditWeekKeys = parsed.deletedAuditWeekKeys;
        }
        if (parsed.settings) this.state.settings = normalizeSettings(parsed.settings);
        if (Array.isArray(parsed.notifications)) this.state.notifications = parsed.notifications;
        if (Array.isArray(parsed.activityLogs)) this.state.activityLogs = parsed.activityLogs;
        if (Array.isArray(parsed.emailLogs)) this.state.emailLogs = parsed.emailLogs;
        if (parsed.currentUserUid !== undefined) {
          this.state.currentUserUid =
            parsed.currentUserUid && this.state.users.some((u) => u.uid === parsed.currentUserUid)
              ? parsed.currentUserUid
              : null;
        }
        reviveState(this.state);
        this.lastSavedJson = raw;
        this.notify();
      }
    } catch {}
  }

  private load(): MockState {
    try {
      if (typeof window !== "undefined") {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const deletedSet = new Set<string>(Array.isArray(parsed.deletedUids) ? parsed.deletedUids : []);
          parsed.deletedUids = Array.from(deletedSet);
          parsed.users = deduplicateUsers(
            [...defaultUsers, ...(Array.isArray(parsed.users) ? parsed.users : [])],
            deletedSet
          );

          if (!parsed.visits || typeof parsed.visits !== "object") {
            parsed.visits = {};
          }
          if (!Array.isArray(parsed.deletedVisitIds)) {
            parsed.deletedVisitIds = [];
          }
          if (!parsed.weeklyAudits || typeof parsed.weeklyAudits !== "object") {
            parsed.weeklyAudits = {};
          }
          if (!Array.isArray(parsed.deletedAuditWeekKeys)) {
            parsed.deletedAuditWeekKeys = [];
          }
          parsed.settings = normalizeSettings(parsed.settings);

          if (
            !parsed.currentUserUid ||
            !parsed.users.some((u: AppUser) => u.uid === parsed.currentUserUid)
          ) {
            parsed.currentUserUid = null;
          }

          if (!Array.isArray(parsed.notifications)) parsed.notifications = [];
          if (!Array.isArray(parsed.activityLogs)) parsed.activityLogs = [];
          if (!Array.isArray(parsed.emailLogs)) parsed.emailLogs = [];

          reviveState(parsed);
          this.lastSavedJson = raw;
          return parsed;
        }
      }
    } catch {}

    // Completely clean fresh-start database (zero pre-seeded visits, starting fresh from Dec 23)
    const initial: MockState = {
      users: deduplicateUsers(defaultUsers),
      deletedUids: [],
      visits: {},
      deletedVisitIds: [],
      weeklyAudits: {},
      deletedAuditWeekKeys: [],
      settings: DEFAULT_SETTINGS,
      notifications: [],
      activityLogs: [],
      emailLogs: [],
      currentUserUid: null,
    };

    try {
      if (typeof window !== "undefined") {
        const serialized = serializeForLocalStorage(initial);
        localStorage.setItem(STORAGE_KEY, serialized);
        this.lastSavedJson = serialized;
      }
    } catch (err) {
      console.warn("MockStore initial localStorage write warning:", err);
    }

    return initial;
  }

  private save() {
    try {
      if (typeof window !== "undefined") {
        const deletedSet = new Set<string>(this.state.deletedUids || []);
        this.state.users = deduplicateUsers(this.state.users, deletedSet);
        const serialized = serializeForLocalStorage(this.state);
        if (serialized !== this.lastSavedJson) {
          localStorage.setItem(STORAGE_KEY, serialized);
          this.lastSavedJson = serialized;
        }
      }
    } catch (err) {
      console.warn("MockStore localStorage quota/save warning (visits remain backed up on server):", err);
    }
    this.notify();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getState() {
    return this.state;
  }

  setCurrentUser(uid: string | null) {
    if (this.state.currentUserUid === uid) return;
    this.state.currentUserUid = uid;
    this.save();
  }

  getCurrentUser(): AppUser | null {
    if (!this.state.currentUserUid) return null;
    return this.state.users.find((u) => u.uid === this.state.currentUserUid) || null;
  }

  getUsers(): AppUser[] {
    return this.state.users;
  }

  getTrainers(): AppUser[] {
    return this.state.users.filter((u) => u.role === "trainer");
  }

  /** Batch merge users (e.g. from /api/custom-trainers) with at most 1 save/notify */
  mergeUsers(list: Partial<AppUser>[]) {
    if (!Array.isArray(list) || list.length === 0) return;
    const deletedSet = new Set<string>(this.state.deletedUids || []);
    let changed = false;

    for (const raw of list) {
      if (!raw) continue;
      const emailLower = raw.email?.trim().toLowerCase() || "";
      const uid = raw.uid || (emailLower ? `u_${emailLower.replace(/[^a-z0-9]/g, "_")}` : "");
      if (!uid || deletedSet.has(uid)) continue;

      const idx = this.state.users.findIndex(
        (u) => u.uid === uid || (emailLower && u.email?.trim().toLowerCase() === emailLower)
      );
      if (idx >= 0) {
        const prev = this.state.users[idx];
        const next = {
          ...prev,
          ...raw,
          uid: prev.uid,
          assignedSchools:
            (raw as any).assignedSchools?.length
              ? (raw as any).assignedSchools
              : prev.assignedSchools || bundledSchoolsByUid.get(prev.uid),
        };
        if (
          prev.name !== next.name ||
          prev.email !== next.email ||
          prev.password !== next.password ||
          prev.state !== next.state ||
          prev.status !== next.status ||
          prev.phone !== next.phone ||
          prev.driveFolderUrl !== next.driveFolderUrl ||
          prev.driveFolderId !== next.driveFolderId
        ) {
          this.state.users[idx] = next;
          changed = true;
        }
      } else {
        this.state.users.push({
          ...raw,
          uid,
          email: emailLower,
          role: raw.role || "trainer",
          status: raw.status || "Approved",
          state: normalizeStateName(raw.state || "Uttar Pradesh"),
          phone: raw.phone || "",
        } as AppUser);
        changed = true;
      }
    }

    if (changed) {
      this.save();
    }
  }

  saveUser(user: Partial<AppUser> & { uid: string }) {
    if (this.state.deletedUids?.length) {
      this.state.deletedUids = this.state.deletedUids.filter((id) => id !== user.uid);
    }

    const normalizedUser = user.state
      ? { ...user, state: normalizeStateName(user.state) }
      : user;

    // Auto-register any newly added state in AppSettings
    if (normalizedUser.state) {
      const nextStates = collectAvailableStates(this.state.settings.states, [normalizedUser.state]);
      if (nextStates.length !== this.state.settings.states.length) {
        this.state.settings = {
          ...this.state.settings,
          states: nextStates,
          driveLinks: {
            ...(this.state.settings.driveLinks || {}),
            [normalizedUser.state]:
              this.state.settings.driveLinks?.[normalizedUser.state] || DATAHOUSE_ROOT_FOLDER_URL,
          },
        };
        this.persistSettingsToServer(this.state.settings);
      }
    }

    const emailLower = normalizedUser.email?.trim().toLowerCase() || "";
    const idx = this.state.users.findIndex(
      (u) => u.uid === normalizedUser.uid || (emailLower && u.email?.trim().toLowerCase() === emailLower)
    );
    if (idx >= 0) {
      this.state.users[idx] = { ...this.state.users[idx], ...normalizedUser };
    } else {
      this.state.users.push(normalizedUser as AppUser);
    }
    this.save();
  }

  deleteUser(uid: string) {
    const deletedSet = new Set<string>(this.state.deletedUids || []);
    deletedSet.add(uid);
    this.state.deletedUids = Array.from(deletedSet);
    this.state.users = this.state.users.filter((u) => u.uid !== uid);
    if (this.state.currentUserUid === uid) {
      this.state.currentUserUid = null;
    }
    this.save();
  }

  getVisit(id: string): Visit | null {
    return this.state.visits[id] || null;
  }

  getVisitsForTrainer(trainerId: string): Visit[] {
    return Object.values(this.state.visits).filter((v) => v.trainerId === trainerId);
  }

  getAllVisits(): Visit[] {
    return Object.values(this.state.visits);
  }

  saveVisit(v: Partial<Visit> & { id: string }) {
    const existing = this.state.visits[v.id] || {};
    const merged: Visit = reviveVisit({
      ...existing,
      ...v,
      updatedAtMs: Date.now(),
    } as Visit);

    this.state.visits[v.id] = merged;
    if (this.state.deletedVisitIds?.length) {
      this.state.deletedVisitIds = this.state.deletedVisitIds.filter((id) => id !== v.id);
    }

    this.save();
    this.persistVisitToServer(merged);
  }

  deleteVisit(id: string) {
    delete this.state.visits[id];
    const delSet = new Set<string>(this.state.deletedVisitIds || []);
    delSet.add(id);
    this.state.deletedVisitIds = Array.from(delSet);

    this.save();
    this.deleteVisitOnServer(id);
  }

  getWeeklyAudits(): WeeklyAuditBatch[] {
    return Object.values(this.state.weeklyAudits || {}).sort((a, b) =>
      b.weekKey.localeCompare(a.weekKey)
    );
  }

  getWeeklyAudit(weekKey: string): WeeklyAuditBatch | null {
    return this.state.weeklyAudits?.[weekKey] || null;
  }

  saveWeeklyAudit(batch: WeeklyAuditBatch) {
    if (!this.state.weeklyAudits) this.state.weeklyAudits = {};
    this.state.weeklyAudits[batch.weekKey] = batch;
    if (this.state.deletedAuditWeekKeys?.length) {
      this.state.deletedAuditWeekKeys = this.state.deletedAuditWeekKeys.filter(
        (k) => k !== batch.weekKey
      );
    }
    this.save();
    this.persistWeeklyAuditToServer(batch);
  }

  deleteWeeklyAudit(weekKey: string) {
    if (this.state.weeklyAudits) {
      delete this.state.weeklyAudits[weekKey];
    }
    const delSet = new Set<string>(this.state.deletedAuditWeekKeys || []);
    delSet.add(weekKey);
    this.state.deletedAuditWeekKeys = Array.from(delSet);
    this.save();
    this.deleteWeeklyAuditOnServer(weekKey);
  }

  getSettings(): AppSettings {
    return this.state.settings;
  }

  saveSettings(s: Partial<AppSettings>) {
    this.state.settings = normalizeSettings({
      ...this.state.settings,
      ...s,
      states: collectAvailableStates(s.states || this.state.settings.states),
      driveLinks: { ...(this.state.settings.driveLinks || {}), ...(s.driveLinks || {}) },
      stateLinks: { ...(this.state.settings.stateLinks || {}), ...(s.stateLinks || {}) },
      activitySheetLinks: {
        ...(this.state.settings.activitySheetLinks || {}),
        ...(s.activitySheetLinks || {}),
      },
    });
    this.save();
    this.persistSettingsToServer(this.state.settings);
  }

  addState(stateName: string): string {
    const canonical = normalizeStateName(stateName);
    const states = collectAvailableStates(this.state.settings.states, [canonical]);
    this.saveSettings({
      states,
      driveLinks: {
        ...(this.state.settings.driveLinks || {}),
        [canonical]: this.state.settings.driveLinks?.[canonical] || DATAHOUSE_ROOT_FOLDER_URL,
      },
      stateLinks: {
        ...(this.state.settings.stateLinks || {}),
        [canonical]:
          this.state.settings.stateLinks?.[canonical] ||
          DEFAULT_SETTINGS.stateLinks["Uttar Pradesh"],
      },
    });
    return canonical;
  }

  getNotifications(userId: string): AppNotification[] {
    return this.state.notifications.filter((n) => n.userId === userId);
  }

  markNotificationRead(id: string) {
    const n = this.state.notifications.find((x) => x.id === id);
    if (n && !n.read) {
      n.read = true;
      this.save();
    }
  }

  addActivityLog(actorName: string, action: string, meta: any) {
    this.state.activityLogs.unshift({
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      actorId: "actor",
      actorName,
      action,
      meta,
      timestamp: makeTimestamp(),
    });
    if (this.state.activityLogs.length > 200) {
      this.state.activityLogs.length = 200;
    }
    this.save();
  }

  resetToDefault() {
    if (typeof window !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
      for (const oldKey of LEGACY_KEYS) {
        try {
          localStorage.removeItem(oldKey);
        } catch {}
      }
      fetch("/api/store-visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reset: true }),
      }).catch(() => {});
    }
    this.lastSavedJson = "";
    this.state = this.load();
    this.notify();
  }
}

export const mockStore = new MockStore();
