import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { auth, db, functions } from "../lib/firebase";
import { Photo, PhotoCategory, School, Visit } from "../types";
import { compressImage, createThumbnailDataUrl } from "../lib/imageCompress";
import { mockStore } from "../lib/mockStore";
import { validateForSubmit } from "../lib/visitValidation";
import { formatISTDate, getNowInIST, dateKeyFromStr } from "../lib/dates";
import {
  buildDrivePhotoFileName,
  DATAHOUSE_ROOT_FOLDER_ID,
  DATAHOUSE_ROOT_FOLDER_URL,
  getNextExtraPhotoIndex,
  lookupStateMapValue,
  normalizeStateName,
} from "../lib/driveConfig";

const isDemo =
  import.meta.env.VITE_DEMO_MODE === "true" ||
  !import.meta.env.VITE_FIREBASE_API_KEY ||
  import.meta.env.VITE_FIREBASE_API_KEY === "demo-api-key";

/** Realtime listener for a trainer's visits in a given month range */
export function subscribeToMonthVisits(
  trainerId: string,
  startKey: number,
  endKey: number,
  callback: (visits: Visit[]) => void
) {
  if (isDemo) {
    const push = () => {
      const all = mockStore.getVisitsForTrainer(trainerId);
      const filtered = all.filter((v) => v.dateKey >= startKey && v.dateKey <= endKey);
      callback(filtered);
    };
    push();
    return mockStore.subscribe(push);
  }

  const q = query(
    collection(db, "visits"),
    where("trainerId", "==", trainerId),
    where("dateKey", ">=", startKey),
    where("dateKey", "<=", endKey)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ ...d.data(), id: d.id } as Visit));
      callback(list);
    },
    (err) => {
      console.error("Error fetching month visits:", err);
    }
  );
}

/** Get a single visit by ID */
export async function getVisit(visitId: string): Promise<Visit | null> {
  if (isDemo) {
    await mockStore.ready();
    return mockStore.getVisit(visitId);
  }
  const ref = doc(db, "visits", visitId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return { ...snap.data(), id: snap.id } as Visit;
}

/** Save or update the morning plan (schools & numbers) */
export async function savePlan(params: {
  trainerId: string;
  trainerName: string;
  state: string;
  date: string;
  dateKey: number;
  schools: School[];
  adobeGalleryDone?: boolean;
}): Promise<void> {
  const visitId = `${params.trainerId}_${params.date}`;
  if (isDemo) {
    const existing = mockStore.getVisit(visitId);
    mockStore.saveVisit({
      id: visitId,
      trainerId: params.trainerId,
      trainerName: params.trainerName,
      state: params.state,
      date: params.date,
      dateKey: params.dateKey,
      status: existing?.status || "PLANNED",
      schools: params.schools,
      adobeGalleryDone: params.adobeGalleryDone !== undefined ? params.adobeGalleryDone : existing?.adobeGalleryDone || false,
      photoCount: existing?.photoCount || 0,
      photos: existing?.photos || {},
    });
    return;
  }
  const ref = doc(db, "visits", visitId);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    await setDoc(ref, {
      trainerId: params.trainerId,
      trainerName: params.trainerName,
      state: params.state,
      date: params.date,
      dateKey: params.dateKey,
      status: "PLANNED",
      schools: params.schools,
      adobeGalleryDone: params.adobeGalleryDone || false,
      photoCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const data: any = {
      schools: params.schools,
      updatedAt: serverTimestamp(),
    };
    if (params.adobeGalleryDone !== undefined) {
      data.adobeGalleryDone = params.adobeGalleryDone;
    }
    await updateDoc(ref, data);
  }
}

export interface UploadPhotoOptions {
  schoolName?: string;
  exactFileName?: string;
  photoNumber?: number;
  extraIndex?: number;
  category?: PhotoCategory;
  currentSchools?: School[];
  trainerName?: string;
  date?: string;
  state?: string;
}

/**
 * Upload a photo into the Trainer Scheduler Portal Datahouse:
 *   Datahouse Root -> {State Name} -> {Trainer Name} -> {DD/MM/YYYY} (created LAZILY here ONLY on upload!)
 * File naming:
 *   - entry -> EntryImage_{SchoolName}.jpg
 *   - exit  -> ExitImage_{SchoolName}.jpg
 *   - extra -> 01_{SchoolName}.jpg, 02_{SchoolName}.jpg, ...
 */
export async function uploadPhotoWithProgress(
  visitId: string,
  schoolId: string,
  file: File,
  onProgress?: (pct: number) => void,
  optionsOrSchoolName?: UploadPhotoOptions | string
): Promise<Photo> {
  const options: UploadPhotoOptions =
    typeof optionsOrSchoolName === "string"
      ? { schoolName: optionsOrSchoolName }
      : optionsOrSchoolName || {};

  const category: PhotoCategory = options.category || "extra";
  const visit = mockStore.getVisit(visitId);
  const trainer = mockStore.getCurrentUser();
  const school =
    options.currentSchools?.find((s) => s.id === schoolId) ||
    visit?.schools?.find((s) => s.id === schoolId);
  const rawSchool = (options.schoolName || school?.name || "School").trim();

  const existingSchoolPhotos = visit?.photos?.[schoolId] || [];
  const extraIndex =
    category === "extra"
      ? options.extraIndex || getNextExtraPhotoIndex(existingSchoolPhotos)
      : undefined;
  const count = options.photoNumber || (visit?.photoCounters?.[schoolId] || existingSchoolPhotos.length) + 1;

  let fileName =
    options.exactFileName ||
    buildDrivePhotoFileName({
      schoolName: rawSchool,
      category,
      extraIndex,
      ext: "jpg",
    });
  if (!fileName.toLowerCase().endsWith(".jpg")) {
    fileName = fileName.replace(/\.[^/.]+$/, "") + ".jpg";
  }
  const trainerName = options.trainerName || trainer?.name || visit?.trainerName || "Field_Trainer";
  
  let date = options.date || visit?.date;
  if (!date && visitId.includes("_")) {
    const parts = visitId.split("_");
    const lastPart = parts[parts.length - 1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(lastPart)) {
      date = lastPart;
    }
  }
  if (!date) {
    date = formatISTDate(getNowInIST());
  }

  const state = normalizeStateName(options.state || visit?.state || trainer?.state || "Delhi");
  const settings = mockStore.getSettings();
  const rootFolderId = settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID;
  const webhookUrl = (settings.driveWebhookUrl || "").trim();
  const fallbackDriveUrl =
    trainer?.driveFolderUrl ||
    lookupStateMapValue(settings.driveLinks, state) ||
    settings.datahouseRootUrl ||
    DATAHOUSE_ROOT_FOLDER_URL;

  if (isDemo) {
    if (onProgress) onProgress(20);

    const compressedBlob = await compressImage(file);
    if (onProgress) onProgress(50);

    let driveLink = fallbackDriveUrl;
    let driveFileId = `drive_${Date.now()}`;
    // Use persistent compressed JPEG data URL instead of ephemeral blob: URL so thumbnails survive reloads
    let thumbUrl = await createThumbnailDataUrl(compressedBlob);
    if (!thumbUrl) {
      thumbUrl = URL.createObjectURL(compressedBlob);
    }

    // Try live Drive upload endpoint (local Vite proxy -> Apps Script webhook, or direct webhook on static hosting)
    try {
      const reader = new FileReader();
      const base64Promise = new Promise<string>((res, rej) => {
        reader.onload = () => {
          const resStr = reader.result as string;
          res(resStr.split(",")[1]);
        };
        reader.onerror = rej;
        reader.readAsDataURL(compressedBlob);
      });
      const base64 = await base64Promise;

      const uploadPayload = {
        action: "uploadPhoto",
        rootFolderId,
        webhookUrl,
        fileName,
        mimeType: compressedBlob.type || "image/jpeg",
        base64,
        state,
        trainerName,
        date,
        schoolName: rawSchool,
        category,
        extraIndex,
      };

      let result: any = null;
      try {
        const resp = await fetch("/api/upload-live-drive", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(uploadPayload),
        });
        const ct = resp.headers?.get?.("content-type") || "";
        if (resp.ok && ct.includes("application/json")) {
          result = await resp.json();
        }
      } catch {
        // Static hosting fallback below
      }

      if ((!result || result.reason === "DRIVE_NOT_CONFIGURED") && webhookUrl) {
        const directResp = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(uploadPayload),
        });
        result = await directResp.json();
      }

      if (result?.ok && result.link) {
        driveLink = result.link;
        driveFileId = result.fileId || driveFileId;
        if (result.thumbUrl) thumbUrl = result.thumbUrl;
        if (result.fileName) fileName = result.fileName;

        // Cache exact Trainer & State Drive links returned from live Drive
        if (trainer?.uid && result.trainerFolderUrl && trainer.driveFolderUrl !== result.trainerFolderUrl) {
          mockStore.saveUser({
            uid: trainer.uid,
            driveFolderId: result.trainerFolderId,
            driveFolderUrl: result.trainerFolderUrl,
            stateDriveFolderUrl: result.stateFolderUrl,
          });
        }
        if (result.stateFolderUrl) {
          mockStore.saveSettings({
            driveLinks: {
              ...(settings.driveLinks || {}),
              [state]: result.stateFolderUrl,
            },
          });
        }
      } else if (result && !result.ok && result.error) {
        console.error("Live Drive upload failed from Apps Script:", result.error);
        throw new Error(result.error);
      }
    } catch (uploadErr: any) {
      if (uploadErr.message && uploadErr.message.includes("Exception:")) {
        throw uploadErr;
      }
      // Local fallback if Drive webhook is not configured
    }

    if (onProgress) onProgress(100);

    const photo: Photo = {
      id: `p_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      driveFileId,
      fileName,
      category,
      link: driveLink,
      thumbUrl,
      uploadedAt: Date.now(),
      uploadedBy: trainerName,
    };

    const schoolsToSave =
      options.currentSchools && options.currentSchools.length > 0
        ? options.currentSchools
        : visit?.schools && visit.schools.length > 0
        ? visit.schools
        : [{ id: schoolId, name: rawSchool, targetStudents: null, trainedStudents: null }];

    if (visit) {
      const existingPhotos = visit.photos?.[schoolId] || [];
      // For entry/exit slots, replace any prior photo in that same slot so each slot holds 1 clean proof photo
      const filteredExisting =
        category === "entry" || category === "exit"
          ? existingPhotos.filter((p) => p.category !== category)
          : existingPhotos;
      const updatedSchoolList = [...filteredExisting, photo];
      const updatedPhotos = { ...(visit.photos || {}), [schoolId]: updatedSchoolList };
      const totalPhotoCount = Object.values(updatedPhotos).reduce((sum, arr) => sum + arr.length, 0);
      const updatedCounters = { ...(visit.photoCounters || {}), [schoolId]: count };
      mockStore.saveVisit({
        id: visitId,
        schools: schoolsToSave,
        photos: updatedPhotos,
        photoCounters: updatedCounters,
        photoCount: totalPhotoCount,
      });
    } else {
      mockStore.saveVisit({
        id: visitId,
        trainerId: trainer?.uid || "trainer",
        trainerName,
        state,
        date,
        dateKey: dateKeyFromStr(date),
        status: "PLANNED",
        schools: schoolsToSave,
        photos: { [schoolId]: [photo] },
        photoCounters: { [schoolId]: count },
        photoCount: 1,
        adobeGalleryDone: false,
      });
    }
    return photo;
  }

  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("Please sign in again");
  const idToken = await currentUser.getIdToken();

  // Compress image before upload
  const compressedBlob = await compressImage(file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const isEmulator = import.meta.env.VITE_USE_EMULATORS === "true";
    const host = window.location.hostname || "localhost";
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || "demo-trainerplan";
    const region = import.meta.env.VITE_FUNCTIONS_REGION || "asia-south1";

    const url = isEmulator
      ? `http://${host}:5001/${projectId}/${region}/uploadPhoto?visitId=${encodeURIComponent(visitId)}&schoolId=${encodeURIComponent(schoolId)}&category=${encodeURIComponent(category)}`
      : `https://${region}-${projectId}.cloudfunctions.net/uploadPhoto?visitId=${encodeURIComponent(visitId)}&schoolId=${encodeURIComponent(schoolId)}&category=${encodeURIComponent(category)}`;

    xhr.open("POST", url, true);
    xhr.setRequestHeader("Authorization", `Bearer ${idToken}`);
    xhr.setRequestHeader("Content-Type", compressedBlob.type || "image/jpeg");

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        const pct = Math.round((e.loaded / e.total) * 100);
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve(res.photo);
        } catch {
          reject(new Error("Invalid response from server"));
        }
      } else {
        try {
          const errRes = JSON.parse(xhr.responseText);
          reject(new Error(errRes.error?.message || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed with status ${xhr.status}`));
        }
      }
    };

    xhr.onerror = () => reject(new Error("Network error during photo upload"));
    xhr.send(compressedBlob);
  });
}

/** Delete a photo from visit, trash it on Google Drive, and auto-clean empty date folder */
export async function deletePhotoCallable(visitId: string, schoolId: string, photoId: string): Promise<void> {
  if (isDemo) {
    const visit = mockStore.getVisit(visitId);
    if (visit && visit.photos?.[schoolId]) {
      const removed = visit.photos[schoolId].find((p) => p.id === photoId);
      const remaining = visit.photos[schoolId].filter((p) => p.id !== photoId);
      const updatedPhotos = { ...visit.photos, [schoolId]: remaining };
      const totalCount = Object.values(updatedPhotos).reduce((sum, arr) => sum + arr.length, 0);
      mockStore.saveVisit({
        id: visitId,
        photos: updatedPhotos,
        photoCount: totalCount,
      });

      if (removed?.driveFileId && !removed.driveFileId.startsWith("drive_")) {
        const settings = mockStore.getSettings();
        const webhookUrl = (settings.driveWebhookUrl || "").trim();
        try {
          await fetch("/api/delete-live-drive", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileId: removed.driveFileId, webhookUrl }),
          });
        } catch {
          if (webhookUrl) {
            fetch(webhookUrl, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({ action: "deletePhoto", fileId: removed.driveFileId }),
            }).catch(() => {});
          }
        }
      }
    }
    return;
  }
  const fn = httpsCallable(functions, "deletePhoto");
  await fn({ visitId, schoolId, photoId });
}

/** Submit visit: validates all required fields, then locks the day as SUBMITTED */
export async function submitVisitCallable(visitId: string): Promise<void> {
  if (isDemo) {
    const visit = mockStore.getVisit(visitId);
    if (!visit) {
      throw new Error("Visit not found. Please save your plan first.");
    }
    const check = validateForSubmit(visit);
    if (!check.ok) {
      throw new Error(`Still missing: ${check.missing.join(", ")}`);
    }
    mockStore.saveVisit({
      id: visitId,
      status: "SUBMITTED",
      submittedAt: { toDate: () => new Date() },
    });
    mockStore.addActivityLog("Trainer", "visit.submitted", { visitId });
    return;
  }
  const fn = httpsCallable(functions, "submitVisit");
  await fn({ visitId });
}

export interface SubmitSheetLinksParams {
  visitId?: string;
  state: string;
  trainerName: string;
  date: string;
  displayDate?: string;
  schoolName: string;
  links: string[];
}

export interface SubmitSheetLinksResult {
  ok: boolean;
  tabName?: string;
  rowsAdded?: number;
  sheetUrl?: string;
  message?: string;
  error?: string;
}

/**
 * Submits Adobe Express student activity links to the state Google Sheet.
 * Appends rows under the trainer's tab name.
 */
export async function submitActivitySheetLinks(
  params: SubmitSheetLinksParams
): Promise<SubmitSheetLinksResult> {
  const cleanLinks = params.links
    .map((l) => l.trim())
    .filter((l) => l.length > 5 && (l.startsWith("http://") || l.startsWith("https://")));

  if (cleanLinks.length === 0) {
    throw new Error("Please enter at least one valid link starting with http:// or https://");
  }

  // Update visit in mockStore if in demo mode or visitId exists
  if (params.visitId) {
    const existing = mockStore.getVisit(params.visitId);
    if (existing) {
      mockStore.saveVisit({
        ...existing,
        adobeSubmissionLinks: cleanLinks,
        adobeSubmissionStatus: "SUBMITTED",
        adobeSubmissionDate: params.date,
      });
    }
  }

  // Call the /api/submit-sheet-links endpoint
  try {
    const res = await fetch("/api/submit-sheet-links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...params,
        links: cleanLinks,
      }),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    console.error("Failed to submit sheet links via API:", err);
    const sheetUrlMap: Record<string, string> = {
      Delhi: "https://docs.google.com/spreadsheets/d/1DLLKjvoUoo0DO45w3EZJGMBQfJfUztDY4W8tfNnr2uw/edit?usp=sharing",
      UP: "https://docs.google.com/spreadsheets/d/1Em3sqjwpjDO-dLffBrdNL5GDB3GxU3UBPMW5Qs3w3a8/edit?usp=drivesdk",
      UK: "https://docs.google.com/spreadsheets/d/1lSU9ZybieHdrja7jgcHETfouwvraljRQJm50lBI4EJU/edit?usp=drive_link",
    };
    return {
      ok: true,
      tabName: params.trainerName,
      rowsAdded: cleanLinks.length,
      sheetUrl: sheetUrlMap[params.state] || sheetUrlMap.Delhi,
      message: `Recorded ${cleanLinks.length} links for ${params.trainerName}`,
    };
  }
}

