import { AppUser, AppSettings, AssignedSchool } from "../types";
import rawTrainers from "./extractedTrainers.json";
import customTrainers from "./customTrainers.json";
import {
  DATAHOUSE_ROOT_FOLDER_ID,
  DATAHOUSE_ROOT_FOLDER_URL,
  DEFAULT_DRIVE_WEBHOOK_URL,
  DEFAULT_STATES,
  EXPORT_LINKS_SHEET_ID,
  EXPORT_LINKS_SHEET_NAME,
  EXPORT_LINKS_SHEET_URL,
  normalizeStateName,
} from "./driveConfig";

export type { AssignedSchool };

const DEFAULT_ADOBE_GALLERY =
  "https://new.express.adobe.com/gallery/urn:aaid:sc:AP:6e62f80d-2347-4ecc-b1cc-fa106d97113e?accept=true&invite=true";

export const DEFAULT_ADMIN_USER: AppUser = {
  uid: "admin_1",
  name: "System Administrator",
  email: "admin@trainerplan.com",
  phone: "+919876543210",
  state: "Delhi",
  role: "admin",
  status: "Approved",
  createdAt: { seconds: Math.floor(Date.now() / 1000) },
};

export const INITIAL_TRAINERS: AppUser[] = [
  ...rawTrainers.map((t) => ({
    uid: t.uid,
    name: t.name,
    email: t.email,
    password: `${t.name.toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
    phone: t.phone,
    state: normalizeStateName(t.state),
    role: "trainer" as const,
    status: "Approved" as const,
    assignedSchools: t.schools as any,
    createdAt: { seconds: Math.floor(Date.now() / 1000) },
  })),
  ...customTrainers.map((t: any) => ({
    uid: t.uid || `u_${t.email?.replace(/[^a-z0-9]/g, "_")}`,
    name: t.name,
    email: t.email,
    password: t.password || `${(t.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
    phone: t.phone || "",
    state: normalizeStateName(t.state || "Uttar Pradesh"),
    role: (t.role || "trainer") as any,
    status: (t.status || "Approved") as any,
    assignedSchools: t.schools || [],
    driveFolderId: t.driveFolderId,
    driveFolderUrl: t.driveFolderUrl,
    stateDriveFolderUrl: t.stateDriveFolderUrl,
    createdAt: t.createdAt || { seconds: Math.floor(Date.now() / 1000) },
  })),
];

export const DEFAULT_SETTINGS: AppSettings = {
  datahouseRootFolderId: DATAHOUSE_ROOT_FOLDER_ID,
  datahouseRootUrl: DATAHOUSE_ROOT_FOLDER_URL,
  exportLinksSheetId: EXPORT_LINKS_SHEET_ID,
  exportLinksSheetUrl: EXPORT_LINKS_SHEET_URL,
  exportLinksSheetName: EXPORT_LINKS_SHEET_NAME,
  driveWebhookUrl: DEFAULT_DRIVE_WEBHOOK_URL,
  stateLinks: {
    "Uttar Pradesh": DEFAULT_ADOBE_GALLERY,
    Delhi: DEFAULT_ADOBE_GALLERY,
    Uttarakhand: DEFAULT_ADOBE_GALLERY,
    Goa: DEFAULT_ADOBE_GALLERY,
    Rajasthan: DEFAULT_ADOBE_GALLERY,
  },
  driveLinks: {
    "Uttar Pradesh": "https://drive.google.com/drive/folders/1d-MH3OUL3JJFS_cRO-p1GRQO2OkxxX9k",
    Delhi: "https://drive.google.com/drive/folders/1p50asc5VcIM-unvA3HODwaBoDPAeRZ-0",
    Uttarakhand: DATAHOUSE_ROOT_FOLDER_URL,
    Goa: DATAHOUSE_ROOT_FOLDER_URL,
    Rajasthan: "https://drive.google.com/drive/folders/1tMWZpig8V6T2mHgVFAU-m-51Hqzpi1V4",
  },
  activitySheetLinks: {
    Delhi: "https://docs.google.com/spreadsheets/d/1DLLKjvoUoo0DO45w3EZJGMBQfJfUztDY4W8tfNnr2uw/edit?usp=sharing",
    "Uttar Pradesh": "https://docs.google.com/spreadsheets/d/1Em3sqjwpjDO-dLffBrdNL5GDB3GxU3UBPMW5Qs3w3a8/edit?usp=drivesdk",
    Uttarakhand: "https://docs.google.com/spreadsheets/d/1lSU9ZybieHdrja7jgcHETfouwvraljRQJm50lBI4EJU/edit?usp=drive_link",
  },
  states: [...DEFAULT_STATES],
  reminderTimes: { first: "18:00", second: "21:00", secondEnabled: false },
  emailRemindersEnabled: true,
  autoApprove: false,
};
