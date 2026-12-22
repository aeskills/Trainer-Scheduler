import { AppUser, Visit, AppSettings, AppNotification, ActivityLog, EmailLog, Photo } from "../types";
import { formatISTDate, getNowInIST } from "./dates";
import { DEFAULT_ADMIN_USER, INITIAL_TRAINERS, DEFAULT_SETTINGS } from "./trainersData";

const STORAGE_KEY = "tp_mock_store_v7";

interface MockState {
  users: AppUser[];
  deletedUids?: string[];
  visits: Record<string, Visit>;
  settings: AppSettings;
  notifications: AppNotification[];
  activityLogs: ActivityLog[];
  emailLogs: EmailLog[];
  currentUserUid: string | null;
}

const todayStr = formatISTDate(getNowInIST());

const defaultUsers: AppUser[] = [DEFAULT_ADMIN_USER, ...INITIAL_TRAINERS];

/** Create a JSON-safe timestamp object that also exposes Firestore-compatible .toDate() */
function makeTimestamp(date: Date = new Date()) {
  const iso = date.toISOString();
  return {
    _iso: iso,
    seconds: Math.floor(date.getTime() / 1000),
    toDate: () => new Date(iso),
  };
}

/** Revive deserialized timestamp objects so .toDate() always works after localStorage reload */
function reviveTimestamp(ts: any) {
  if (!ts) return ts;
  if (typeof ts.toDate === "function") return ts;
  if (typeof ts === "string") return makeTimestamp(new Date(ts));
  if (ts._iso) return makeTimestamp(new Date(ts._iso));
  if (typeof ts.seconds === "number") return makeTimestamp(new Date(ts.seconds * 1000));
  return ts;
}

// Helper to compute date string offsets
function offsetDate(days: number): string {
  const d = getNowInIST();
  d.setDate(d.getDate() + days);
  return formatISTDate(d);
}

// Sample school photos with realistic thumbnails
const samplePhotoThumbs = [
  "https://images.unsplash.com/photo-1577896851231-70ef18881754?w=480&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1509062522246-3755977927d7?w=480&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1580582932707-520aed937b7b?w=480&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1427504494785-3a9ca7044f45?w=480&auto=format&fit=crop&q=80",
];

function buildSamplePhoto(trainerId: string, schoolName: string, idx: number, daysAgo: number): Photo {
  const thumb = samplePhotoThumbs[(idx + daysAgo) % samplePhotoThumbs.length];
  return {
    id: `photo_${trainerId}_${daysAgo}_${idx}`,
    driveFileId: `drive_f_${trainerId}_${daysAgo}_${idx}`,
    fileName: `${schoolName.replace(/\s+/g, "_")}_${idx + 1}.jpg`,
    link: "https://drive.google.com",
    thumbUrl: thumb,
    uploadedAt: Date.now() - daysAgo * 86400000,
    uploadedBy: trainerId,
  };
}

function generateRichSeedVisits(): Record<string, Visit> {
  const visits: Record<string, Visit> = {};

  const trainerConfigs = INITIAL_TRAINERS.map((t, idx) => ({
    id: t.uid,
    name: t.name,
    state: t.state,
    schoolsPool:
      t.assignedSchools && t.assignedSchools.length > 0
        ? t.assignedSchools.map((s) => s.name)
        : ["Govt Composite School", "PM Shri Primary School"],
    missedDays: idx % 3 === 1 ? [2] : idx % 3 === 2 ? [3, 7] : [],
  }));

  // Generate 12 days of history for each initial trainer
  for (let daysAgo = 0; daysAgo <= 11; daysAgo++) {
    const dateStr = offsetDate(-daysAgo);
    const dateKey = Number(dateStr.replace(/-/g, ""));

    trainerConfigs.forEach((t) => {
      const visitId = `${t.id}_${dateStr}`;
      const schoolName = t.schoolsPool[daysAgo % t.schoolsPool.length];

      let status: "PLANNED" | "SUBMITTED" | "MISSED" = "SUBMITTED";
      if (daysAgo === 0) {
        status =
          t.id === "trainer_anirudh" || t.id === "trainer_sachin" || t.id === "trainer_ritika"
            ? "SUBMITTED"
            : "PLANNED";
      } else if (t.missedDays.includes(daysAgo)) {
        status = "MISSED";
      }

      const target = 40 + ((daysAgo * 7 + t.id.length * 3) % 35);
      const trained =
        status === "SUBMITTED" ? Math.max(30, target - 5 + ((daysAgo + 2) % 10)) : null;

      const photosCount = status === "SUBMITTED" ? 2 + (daysAgo % 2) : 0;
      const photosList: Photo[] = [];
      for (let p = 0; p < photosCount; p++) {
        photosList.push(buildSamplePhoto(t.id, schoolName, p, daysAgo));
      }

      const schoolId = `s_${daysAgo}`;
      visits[visitId] = {
        id: visitId,
        trainerId: t.id,
        trainerName: t.name,
        state: t.state,
        date: dateStr,
        dateKey,
        status,
        schools: [
          {
            id: schoolId,
            name: schoolName,
            targetStudents: target,
            trainedStudents: trained,
          },
        ],
        photos: photosCount > 0 ? { [schoolId]: photosList } : {},
        photoCounters: { [schoolId]: photosCount },
        photoCount: photosCount,
        adobeGalleryDone: status === "SUBMITTED",
        submittedAt:
          status === "SUBMITTED"
            ? makeTimestamp(new Date(Date.now() - daysAgo * 86400000 + 17 * 3600000))
            : undefined,
      };
    });
  }

  return visits;
}

const defaultVisits = generateRichSeedVisits();

function deduplicateUsers(users: AppUser[], deletedUids?: Set<string>): AppUser[] {
  const byId = new Map<string, AppUser>();
  const byEmail = new Map<string, string>(); // normalized email -> uid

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
      byId.set(existingUid, {
        ...existing,
        ...u,
        uid: existingUid,
        assignedSchools: u.assignedSchools?.length ? u.assignedSchools : existing.assignedSchools,
        password:
          u.password ||
          existing.password ||
          `${(u.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
      });
    } else {
      const finalUid =
        u.uid || (emailKey ? `u_${emailKey.replace(/[^a-z0-9]/g, "_")}` : `u_${Date.now()}`);
      if (deletedUids?.has(finalUid)) continue;
      byId.set(finalUid, {
        ...u,
        uid: finalUid,
        password:
          u.password ||
          `${(u.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
      });
      if (emailKey) byEmail.set(emailKey, finalUid);
    }
  }

  return Array.from(byId.values());
}

function reviveState(state: MockState): MockState {
  if (state.visits) {
    for (const v of Object.values(state.visits)) {
      if (v.submittedAt) v.submittedAt = reviveTimestamp(v.submittedAt);
      if (v.createdAt) v.createdAt = reviveTimestamp(v.createdAt);
      if (v.updatedAt) v.updatedAt = reviveTimestamp(v.updatedAt);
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

class MockStore {
  private state: MockState;
  private listeners: Set<() => void> = new Set();
  private isNotifying = false;
  private lastSavedJson = "";

  constructor() {
    this.state = this.load();

    if (typeof window !== "undefined") {
      // Cross-tab synchronization: ONLY sync when another tab updates localStorage
      window.addEventListener("storage", (e) => {
        if (e.key === STORAGE_KEY || e.key === "tp_mock_store_v6") {
          this.syncWithStorage();
        }
      });

      // Proactively fetch server-persisted custom trainers once on startup
      fetch("/api/custom-trainers")
        .then((res) => (res.ok ? res.json() : []))
        .then((list) => {
          if (Array.isArray(list) && list.length > 0) {
            this.mergeUsers(list);
          }
        })
        .catch(() => {});
    }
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
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("tp_mock_store_v6");
      if (!raw || raw === this.lastSavedJson) return;

      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        const deletedSet = new Set<string>(Array.isArray(parsed.deletedUids) ? parsed.deletedUids : []);
        this.state.deletedUids = Array.from(deletedSet);
        this.state.users = deduplicateUsers([...defaultUsers, ...parsed.users], deletedSet);
        if (parsed.visits) this.state.visits = { ...this.state.visits, ...parsed.visits };
        if (parsed.settings) this.state.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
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
        const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("tp_mock_store_v6");
        if (raw) {
          const parsed = JSON.parse(raw);
          const deletedSet = new Set<string>(Array.isArray(parsed.deletedUids) ? parsed.deletedUids : []);
          parsed.deletedUids = Array.from(deletedSet);
          parsed.users = deduplicateUsers(
            [...defaultUsers, ...(Array.isArray(parsed.users) ? parsed.users : [])],
            deletedSet
          );

          if (!parsed.visits || Object.keys(parsed.visits).length < 20) {
            parsed.visits = { ...defaultVisits, ...(parsed.visits || {}) };
          }
          parsed.settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };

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

    const initial: MockState = {
      users: deduplicateUsers(defaultUsers),
      deletedUids: [],
      visits: defaultVisits,
      settings: DEFAULT_SETTINGS,
      notifications: [
        {
          id: "n1",
          userId: "trainer_anirudh",
          title: "Submit your day's work",
          body: "Reminder: You planned school visits for today. Submit before 11:59 PM.",
          link: `/visit/${todayStr}`,
          read: false,
          createdAt: makeTimestamp(),
        },
      ],
      activityLogs: [
        {
          id: "act_1",
          actorId: "admin_1",
          actorName: "System Administrator",
          action: "system.init",
          timestamp: makeTimestamp(),
          meta: { message: "System initialized with trainers" },
        },
      ],
      emailLogs: [
        {
          id: "em_1",
          to: "sb19991319@gmail.com",
          type: "otp_login",
          subject: "Your TrainerPlan verification code",
          status: "sent",
          provider: "gmail-smtp (aeskills2026@gmail.com)",
          sentAt: makeTimestamp(),
        },
      ],
      currentUserUid: null,
    };

    try {
      if (typeof window !== "undefined") {
        const serialized = JSON.stringify(initial);
        localStorage.setItem(STORAGE_KEY, serialized);
        this.lastSavedJson = serialized;
      }
    } catch {}

    return initial;
  }

  private save() {
    try {
      if (typeof window !== "undefined") {
        const deletedSet = new Set<string>(this.state.deletedUids || []);
        this.state.users = deduplicateUsers(this.state.users, deletedSet);
        const serialized = JSON.stringify(this.state);
        if (serialized !== this.lastSavedJson) {
          localStorage.setItem(STORAGE_KEY, serialized);
          this.lastSavedJson = serialized;
        }
      }
    } catch {}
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
              : prev.assignedSchools,
        };
        if (
          prev.name !== next.name ||
          prev.email !== next.email ||
          prev.password !== next.password ||
          prev.state !== next.state ||
          prev.status !== next.status ||
          prev.phone !== next.phone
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
          state: raw.state || "UP",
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
    // If re-adding a previously deleted user, remove from deletedUids
    if (this.state.deletedUids?.length) {
      this.state.deletedUids = this.state.deletedUids.filter((id) => id !== user.uid);
    }

    const emailLower = user.email?.trim().toLowerCase() || "";
    const idx = this.state.users.findIndex(
      (u) => u.uid === user.uid || (emailLower && u.email?.trim().toLowerCase() === emailLower)
    );
    if (idx >= 0) {
      this.state.users[idx] = { ...this.state.users[idx], ...user };
    } else {
      this.state.users.push(user as AppUser);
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
    const merged = { ...existing, ...v } as Visit;
    if (merged.submittedAt) merged.submittedAt = reviveTimestamp(merged.submittedAt);
    this.state.visits[v.id] = merged;
    this.save();
  }

  deleteVisit(id: string) {
    delete this.state.visits[id];
    this.save();
  }

  getSettings(): AppSettings {
    return this.state.settings;
  }

  saveSettings(s: Partial<AppSettings>) {
    this.state.settings = { ...this.state.settings, ...s };
    this.save();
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
    localStorage.removeItem(STORAGE_KEY);
    this.lastSavedJson = "";
    this.state = this.load();
    this.notify();
  }
}

export const mockStore = new MockStore();
