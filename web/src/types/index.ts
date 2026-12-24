export type Role = "trainer" | "admin";
export type UserStatus = "Pending" | "Approved" | "Rejected" | "Deactivated";
export type VisitStatus = "PLANNED" | "SUBMITTED" | "MISSED";
export type PhotoCategory = "entry" | "exit" | "extra";

export interface AssignedSchool {
  id: string;
  name: string;
  district?: string;
  targetStudents?: number;
  principalName?: string;
  principalContact?: string;
  spocName?: string;
  spocContact?: string;
}

export interface AppUser {
  uid: string;
  name: string;
  email: string;
  password?: string;
  phone: string;
  state: string;
  role: Role;
  status: UserStatus;
  fcmTokens?: string[];
  theme?: "light" | "dark" | "system";
  pushPrompted?: boolean;
  assignedSchools?: AssignedSchool[];
  driveFolderId?: string;
  driveFolderUrl?: string;
  stateDriveFolderUrl?: string;
  createdAt?: { seconds: number; nanoseconds: number } | any;
  lastLoginAt?: { seconds: number; nanoseconds: number } | any;
}


export interface School {
  id: string;
  name: string;
  targetStudents: number | null;
  trainedStudents: number | null;
  /** @deprecated Legacy field kept for backward compatibility with existing stored visits */
  exportLinksText?: string;
  /** @deprecated Legacy field kept for backward compatibility with existing stored visits */
  exportLinks?: string[];
  exportLinksSubmittedAt?: string;
  exportLinksSubmittedCount?: number;
  exportLinksSubmittedHash?: string;
  exportLinksTabName?: string;
  exportLinksSheetUrl?: string;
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

export interface ExportLinkRow {
  timestamp: string;
  date: string; // DD/MM/YYYY
  schoolName: string;
  link: string;
  trainerName: string;
  trainerId?: string;
  visitId?: string;
  schoolId?: string;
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

export interface Visit {
  id: string; // {trainerId}_{date}
  trainerId: string;
  trainerName: string;
  state: string;
  date: string; // yyyy-MM-dd
  dateKey: number; // yyyymmdd
  status: VisitStatus;
  schools: School[];
  photos?: Record<string, Photo[]>;
  photoCounters?: Record<string, number>;
  photoCount?: number;
  adobeGalleryDone: boolean;
  exportLinkEntries?: ExportLinkEntry[];
  adobeSubmissionLinks?: string[];
  adobeSubmissionStatus?: "PENDING" | "SUBMITTED";
  adobeSubmissionDate?: string;
  reminder1SentAt?: any;
  reminder2SentAt?: any;
  missedNotifiedAt?: any;
  submittedAt?: any;
  submittedBy?: string;
  updatedAt?: any;
  updatedAtMs?: number;
  createdAt?: any;
}

export interface AppSettings {
  stateLinks: Record<string, string>;
  driveLinks?: Record<string, string>;
  activitySheetLinks?: Record<string, string>;
  exportLinksSheetId?: string;
  exportLinksSheetUrl?: string;
  exportLinksSheetName?: string;
  datahouseRootFolderId?: string;
  datahouseRootUrl?: string;
  driveWebhookUrl?: string;
  states: string[];
  reminderTimes: {
    first: string; // "18:00"
    second: string; // "21:00"
    secondEnabled: boolean;
  };
  emailRemindersEnabled: boolean;
  autoApprove: boolean;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  body: string;
  link?: string;
  kind?: string;
  read: boolean;
  createdAt: any;
}

export interface ActivityLog {
  id: string;
  actorId: string;
  actorName?: string;
  action: string;
  targetId?: string;
  meta?: Record<string, any>;
  timestamp: any;
}

export interface EmailLog {
  id: string;
  to: string;
  type: string;
  subject: string;
  status: "sent" | "failed";
  provider: string;
  messageId?: string;
  error?: string;
  meta?: any;
  sentAt: any;
}

export interface DayStatusInfo {
  status: "EMPTY" | "PLANNED" | "SUBMITTED" | "REMINDER" | "MISSED";
  label: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
}

export interface WeeklyAuditRow {
  date: string; // yyyy-MM-dd
  day?: string; // Mon..Sat
  visitStatus?: string;
  schoolName: string;
  district?: string;
  committedTarget: number;
  claimedTrained: number;
  verifiedTrained: number;
  entryPhoto?: string;
  exitPhoto?: string;
  extraPhotos?: number;
  adobeGalleryDone?: boolean;
  studentLinksCount?: number;
  submissionTime?: string;
  verificationFlag?: string;
  remark?: string;
}

export interface TrainerWeeklyAudit {
  trainerId: string;
  trainerName: string;
  state: string;
  email: string;
  daysActive: number;
  schoolsCount: number;
  committedTarget: number;
  claimedTrained: number;
  verifiedTrained: number;
  targetGap: number; // verifiedTrained - committedTarget
  targetAchievedPct: number; // verifiedTrained / committedTarget * 100
  claimVariance: number; // verifiedTrained - claimedTrained
  reportingAccuracyPct: number; // 0..100 accuracy of claimed vs verified
  entryPhotoYesCount?: number;
  exitPhotoYesCount?: number;
  proofCompliancePct?: number; // % of rows with both Entry=Yes & Exit=Yes
  studentLinksCount: number;
  flaggedRows: number;
  score: number; // 0..100 composite reality score
  grade: "A+" | "A" | "B" | "C";
  rows: WeeklyAuditRow[];
}

export interface WeeklyAuditBatch {
  weekKey: string; // Monday yyyy-MM-dd, e.g. "2026-12-28"
  weekEndDate: string; // Saturday yyyy-MM-dd, e.g. "2027-01-02"
  weekLabel: string; // e.g. "28 Dec 2026 – 02 Jan 2027"
  detectedFrom?: "filename" | "dates" | "selected";
  uploadedAt: number;
  uploadedBy: string;
  fileName: string;
  trainers: Record<string, TrainerWeeklyAudit>;
  unmatchedTabs?: string[];
}
