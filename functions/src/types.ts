/** Domain types shared across Cloud Functions. Mirrors web/src/types. */

export type Role = "trainer" | "admin";
export type UserStatus = "Pending" | "Approved" | "Rejected" | "Deactivated";
export type VisitStatus = "PLANNED" | "SUBMITTED" | "MISSED";
export type PhotoCategory = "entry" | "exit" | "extra";

export interface AppUser {
  uid: string;
  name: string;
  email: string;
  phone: string;
  state: string;
  role: Role;
  status: UserStatus;
  fcmTokens?: string[];
  driveFolderId?: string;
  driveFolderUrl?: string;
  stateDriveFolderUrl?: string;
  createdAt?: FirebaseFirestore.Timestamp;
}

export interface School {
  id: string;
  name: string;
  targetStudents: number | null;
  trainedStudents: number | null;
  exportLinksText?: string;
  exportLinks?: string[];
  exportLinksSubmittedAt?: string;
  exportLinksSubmittedCount?: number;
  exportLinksSubmittedHash?: string;
  exportLinksTabName?: string;
  exportLinksSheetUrl?: string;
}

export interface Photo {
  id: string;
  driveFileId: string;
  link: string;
  thumbUrl: string;
  fileName: string;
  category?: PhotoCategory;
  uploadedAt: number;
  uploadedBy: string;
}

export interface ExportLinkEntry {
  id: string;
  schoolName: string;
  rawText?: string;
  links?: string[];
  submittedAt?: string;
  submittedCount?: number;
  submittedHash?: string;
  tabName?: string;
  sheetUrl?: string;
}

export interface Visit {
  id: string;
  trainerId: string;
  trainerName: string;
  state: string;
  date: string; // yyyy-MM-dd (IST)
  dateKey: number; // yyyymmdd
  status: VisitStatus;
  schools: School[];
  photos?: Record<string, Photo[]>;
  photoCounters?: Record<string, number>;
  photoCount?: number;
  adobeGalleryDone: boolean;
  exportLinkEntries?: ExportLinkEntry[];
  reminder1SentAt?: FirebaseFirestore.Timestamp;
  reminder2SentAt?: FirebaseFirestore.Timestamp;
  missedNotifiedAt?: FirebaseFirestore.Timestamp;
  submittedAt?: FirebaseFirestore.Timestamp;
  updatedAt?: FirebaseFirestore.Timestamp;
}

export interface AppSettings {
  stateLinks: Record<string, string>;
  driveLinks?: Record<string, string>;
  exportLinksSheetId?: string;
  exportLinksSheetUrl?: string;
  datahouseRootFolderId?: string;
  states: string[];
  reminderTimes: { first: string; second: string; secondEnabled: boolean };
  emailRemindersEnabled: boolean;
  autoApprove: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  stateLinks: { "Uttar Pradesh": "", Delhi: "", Uttarakhand: "", Goa: "" },
  driveLinks: {},
  datahouseRootFolderId: "1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a",
  states: ["Uttar Pradesh", "Delhi", "Uttarakhand", "Goa"],
  reminderTimes: { first: "18:00", second: "21:00", secondEnabled: false },
  emailRemindersEnabled: true,
  autoApprove: false,
};
