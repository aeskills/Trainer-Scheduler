import React, { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, Save, Building2, Calendar as CalendarIcon, CheckCircle2, Lock } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { useAutosaveDraft } from "../../hooks/useAutosaveDraft";
import { getVisit, savePlan, submitVisitCallable, submitSchoolExportLinks } from "../../services/visitsApi";
import { getAppSettings } from "../../services/adminApi";
import { getLocalDraft, clearLocalDraft } from "../../lib/idb";
import { validateForSubmit } from "../../lib/visitValidation";
import { displayDateWithDay, dateKeyFromStr, isPastIST, isTodayIST } from "../../lib/dates";
import {
  buildExportLinksFingerprint,
  formatSheetDateDmy,
  getEntryExportLinks,
  getVisitExportLinkEntries,
  MIN_EXPORT_LINKS_PER_SCHOOL,
} from "../../lib/exportLinks";
import { DATAHOUSE_ROOT_FOLDER_URL, lookupStateMapValue } from "../../lib/driveConfig";
import { ExportLinkEntry, Photo, School, Visit } from "../../types";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { SchoolCard } from "../../components/visit/SchoolCard";
import { SubmitChecklist } from "../../components/visit/SubmitChecklist";
import { SuccessCelebration } from "../../components/visit/SuccessCelebration";
import { Skeleton } from "../../components/ui/Skeleton";

function createEmptyLinkEntry(schoolName = ""): ExportLinkEntry {
  return {
    id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    schoolName,
    rawText: "",
    links: [],
  };
}

export const VisitPage: React.FC = () => {
  const { date: paramDate } = useParams<{ date: string }>();
  const navigate = useNavigate();
  const { appUser, role } = useAuth();
  const isAdmin = role === "admin";

  const dateStr = paramDate || "";
  const visitId = appUser?.uid ? `${appUser.uid}_${dateStr}` : "";

  const [visit, setVisit] = useState<Visit | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingPlan, setSavingPlan] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Form states
  const [schoolCount, setSchoolCount] = useState<number>(1);
  const [schools, setSchools] = useState<School[]>([
    { id: "s1", name: "", targetStudents: null, trainedStudents: null },
  ]);
  const [photosMap, setPhotosMap] = useState<Record<string, Photo[]>>({});
  const [adobeGalleryDone, setAdobeGalleryDone] = useState<boolean>(false);
  const [exportLinkEntries, setExportLinkEntries] = useState<ExportLinkEntry[]>([
    { id: "entry_1", schoolName: "", rawText: "", links: [] },
  ]);
  const [savingEntryId, setSavingEntryId] = useState<string | null>(null);

  const [adobeGalleryUrl, setAdobeGalleryUrl] = useState<string>("");
  const [driveFolderUrl, setDriveFolderUrl] = useState<string>("");
  const [exportLinksSheetUrl, setExportLinksSheetUrl] = useState<string>("");

  const isPast = isPastIST(dateStr);
  const isToday = isTodayIST(dateStr);
  const isSubmitted = visit?.status === "SUBMITTED";
  const isMissed = visit?.status === "MISSED";
  // Trainers can only edit PLANNED visits for today (or create today/future)
  const isReadOnly = isSubmitted || (isMissed && !isAdmin) || (isPast && !isAdmin);

  // Enable local IndexedDB autosave for drafts while editing
  useAutosaveDraft(appUser?.uid, dateStr, schools, adobeGalleryDone, !isReadOnly, exportLinkEntries);

  useEffect(() => {
    if (!appUser?.uid || !dateStr) return;

    let mounted = true;

    async function loadData() {
      setLoading(true);
      try {
        const settings = await getAppSettings();
        if (mounted) {
          if (appUser?.state) {
            setAdobeGalleryUrl(
              lookupStateMapValue(settings.stateLinks, appUser.state) ||
                Object.values(settings.stateLinks || {}).find(Boolean) ||
                ""
            );
            setDriveFolderUrl(
              appUser.driveFolderUrl ||
                lookupStateMapValue(settings.driveLinks, appUser.state) ||
                settings.datahouseRootUrl ||
                DATAHOUSE_ROOT_FOLDER_URL
            );
          }
          setExportLinksSheetUrl(settings.exportLinksSheetUrl || "");
        }

        // Fetch visit from store / Firestore
        const existing = await getVisit(visitId);

        if (mounted && existing) {
          setVisit(existing);
          if (existing.schools?.length) {
            setSchoolCount(existing.schools.length);
            setSchools(existing.schools);
          }
          setPhotosMap(existing.photos || {});
          setAdobeGalleryDone(existing.adobeGalleryDone || false);

          const existingEntries = getVisitExportLinkEntries(existing);
          if (existingEntries.length > 0) {
            setExportLinkEntries(existingEntries);
            const savedTabUrl = existingEntries.find((e) => e.sheetUrl)?.sheetUrl;
            if (savedTabUrl) {
              setExportLinksSheetUrl((prev) => prev || savedTabUrl);
            }
          } else {
            setExportLinkEntries([
              {
                id: "entry_1",
                schoolName: existing.schools?.[0]?.name || "",
                rawText: "",
                links: [],
              },
            ]);
          }
        } else if (mounted && appUser) {
          const localDraft = await getLocalDraft(appUser.uid, dateStr);
          if (localDraft && localDraft.schools?.length) {
            setSchools(localDraft.schools);
            setSchoolCount(localDraft.schools.length);
            setAdobeGalleryDone(localDraft.adobeGalleryDone);
            if (localDraft.exportLinkEntries?.length) {
              setExportLinkEntries(localDraft.exportLinkEntries);
            } else {
              setExportLinkEntries([
                {
                  id: "entry_1",
                  schoolName: localDraft.schools[0]?.name || "",
                  rawText: "",
                  links: [],
                },
              ]);
            }
          }
        }
      } catch (err) {
        console.error("Failed to load visit data:", err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadData();

    return () => {
      mounted = false;
    };
  }, [appUser?.uid, dateStr, visitId]);

  // Handle changing number of schools (1-10)
  const handleCountChange = (count: number) => {
    if (isReadOnly) return;
    setSchoolCount(count);

    setSchools((prev) => {
      const next: School[] = [];
      for (let i = 0; i < count; i++) {
        if (prev[i]) {
          next.push(prev[i]);
        } else {
          next.push({
            id: `s_${Date.now()}_${i}`,
            name: "",
            targetStudents: null,
            trainedStudents: null,
          });
        }
      }
      return next;
    });
  };

  const handleUpdateSchool = (idx: number, patch: Partial<School>) => {
    setSchools((prev) => {
      const prevName = (prev[idx]?.name || "").trim();
      const copy = [...prev];
      copy[idx] = { ...copy[idx], ...patch };

      // Keep the first Export Links entry's school name gently synced while it hasn't been customized yet
      if (idx === 0 && typeof patch.name === "string") {
        const nextName = patch.name;
        setExportLinkEntries((entries) => {
          if (entries.length === 0) return entries;
          const first = entries[0];
          const firstName = (first.schoolName || "").trim();
          if (!first.submittedAt && (firstName === "" || firstName === prevName)) {
            const nextEntries = [...entries];
            nextEntries[0] = { ...first, schoolName: nextName };
            return nextEntries;
          }
          return entries;
        });
      }

      return copy;
    });
  };

  const handlePhotoUploaded = (schoolId: string, photo: Photo) => {
    setPhotosMap((prev) => {
      const existing = prev[schoolId] || [];
      const filtered =
        photo.category === "entry" || photo.category === "exit"
          ? existing.filter((p) => p.category !== photo.category)
          : existing;
      return {
        ...prev,
        [schoolId]: [...filtered, photo],
      };
    });
  };

  const handlePhotoDeleted = (schoolId: string, photoId: string) => {
    setPhotosMap((prev) => ({
      ...prev,
      [schoolId]: (prev[schoolId] || []).filter((p) => p.id !== photoId),
    }));
  };

  // Export Link Entry handlers ('+' button to add another school's links)
  const handleAddExportLinkEntry = () => {
    if (isReadOnly) return;
    setExportLinkEntries((prev) => {
      const usedNames = new Set(prev.map((e) => (e.schoolName || "").trim().toLowerCase()).filter(Boolean));
      const nextUnusedSchool =
        schools.find((s) => s.name?.trim() && !usedNames.has(s.name.trim().toLowerCase()))?.name || "";
      return [...prev, createEmptyLinkEntry(nextUnusedSchool)];
    });
  };

  const handleUpdateExportLinkEntry = (entryId: string, patch: Partial<ExportLinkEntry>) => {
    if (isReadOnly) return;
    setExportLinkEntries((prev) =>
      prev.map((e) => (e.id === entryId ? { ...e, ...patch } : e))
    );
  };

  const handleRemoveExportLinkEntry = (entryId: string) => {
    if (isReadOnly) return;
    setExportLinkEntries((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((e) => e.id !== entryId);
    });
  };

  // Step 1: Save Morning Plan / Draft Visit Progress
  const handleSavePlan = async () => {
    if (!appUser?.uid) return;
    setSavingPlan(true);
    setSaveSuccessMsg(null);

    try {
      await savePlan({
        trainerId: appUser.uid,
        trainerName: appUser.name,
        state: appUser.state,
        date: dateStr,
        dateKey: dateKeyFromStr(dateStr),
        schools,
        adobeGalleryDone,
        exportLinkEntries,
      });

      setSaveSuccessMsg("Visit plan saved! Date is marked as Planned.");
      setTimeout(() => setSaveSuccessMsg(null), 4000);

      const updated = await getVisit(visitId);
      if (updated) setVisit(updated);
    } catch (err: any) {
      alert("Failed to save plan: " + (err.message || "Error"));
    } finally {
      setSavingPlan(false);
    }
  };

  // Save a single Export Links entry to Google Sheet (Timestamp • Auto-picked Date • School Name • Bifurcated Links → Trainer tab)
  const handleSaveExportLinkEntry = async (entryId: string) => {
    if (!appUser?.uid || !appUser?.name) return;
    const entry = exportLinkEntries.find((e) => e.id === entryId);
    if (!entry) return;

    const schoolName = (entry.schoolName || "").trim();
    if (!schoolName) {
      alert("Please enter or pick a School Name before saving export links.");
      return;
    }

    const cleanLinks = getEntryExportLinks(entry);
    if (cleanLinks.length < MIN_EXPORT_LINKS_PER_SCHOOL) {
      alert(
        `Please paste at least ${MIN_EXPORT_LINKS_PER_SCHOOL} unique valid Adobe Express export links for "${schoolName}" (${cleanLinks.length}/${MIN_EXPORT_LINKS_PER_SCHOOL} detected).`
      );
      return;
    }

    setSavingEntryId(entryId);
    setSaveSuccessMsg(null);
    try {
      const res = await submitSchoolExportLinks({
        visitId,
        trainerId: appUser.uid,
        trainerName: appUser.name,
        state: appUser.state || "Delhi",
        date: dateStr,
        displayDate: formatSheetDateDmy(dateStr),
        entryId: entry.id,
        schoolId: entry.id,
        schoolName,
        links: cleanLinks,
        rawText: entry.rawText,
      });

      const hash = buildExportLinksFingerprint(schoolName, res.links);
      const nextEntries = exportLinkEntries.map((e) =>
        e.id === entryId
          ? {
              ...e,
              schoolName,
              links: res.links,
              submittedAt: res.timestamp,
              submittedCount: res.rowsAdded,
              submittedHash: hash,
              tabName: res.tabName || appUser.name,
              sheetUrl: res.tabUrl || res.sheetUrl || e.sheetUrl,
            }
          : e
      );
      setExportLinkEntries(nextEntries);

      if (res.tabUrl || res.sheetUrl) {
        setExportLinksSheetUrl(res.tabUrl || res.sheetUrl || "");
      }

      // Persist updated entries to visit immediately
      await savePlan({
        trainerId: appUser.uid,
        trainerName: appUser.name,
        state: appUser.state,
        date: dateStr,
        dateKey: dateKeyFromStr(dateStr),
        schools,
        adobeGalleryDone,
        exportLinkEntries: nextEntries,
      });

      const updated = await getVisit(visitId);
      if (updated) setVisit(updated);

      setSaveSuccessMsg(
        res.syncedToGoogleSheet
          ? `Saved ${res.rowsAdded} bifurcated links for "${schoolName}" in Google Sheet tab "${res.tabName || appUser.name}" (${res.timestamp})!`
          : `Saved ${res.rowsAdded} bifurcated links for "${schoolName}" (${res.timestamp}). ${res.warning || ""}`.trim()
      );
      setTimeout(() => setSaveSuccessMsg(null), 6000);
    } catch (err: any) {
      alert("Error saving export links: " + (err.message || "Failed to save"));
    } finally {
      setSavingEntryId(null);
    }
  };

  // Step 2: Final Submit Day's Work (auto-saves any unsaved Export Links entries before locking)
  const handleSubmitDay = async () => {
    if (!visitId || !appUser) return;

    const preCheck = validateForSubmit({
      schools,
      photos: photosMap,
      adobeGalleryDone,
      exportLinkEntries,
    });
    if (!preCheck.ok) {
      alert("Still missing: " + preCheck.missing.join(", "));
      return;
    }

    setSubmitting(true);
    try {
      const finalizedEntries: ExportLinkEntry[] = [...exportLinkEntries];

      for (let i = 0; i < finalizedEntries.length; i++) {
        const entry = finalizedEntries[i];
        const schoolName = (entry.schoolName || "").trim();
        const cleanLinks = getEntryExportLinks(entry);
        const currentHash = buildExportLinksFingerprint(schoolName, cleanLinks);

        if (
          schoolName &&
          cleanLinks.length >= MIN_EXPORT_LINKS_PER_SCHOOL &&
          entry.submittedHash !== currentHash
        ) {
          const res = await submitSchoolExportLinks({
            visitId,
            trainerId: appUser.uid,
            trainerName: appUser.name,
            state: appUser.state || "Delhi",
            date: dateStr,
            displayDate: formatSheetDateDmy(dateStr),
            entryId: entry.id,
            schoolId: entry.id,
            schoolName,
            links: cleanLinks,
            rawText: entry.rawText,
          });

          finalizedEntries[i] = {
            ...entry,
            schoolName,
            links: res.links,
            submittedAt: res.timestamp,
            submittedCount: res.rowsAdded,
            submittedHash: buildExportLinksFingerprint(schoolName, res.links),
            tabName: res.tabName || appUser.name,
            sheetUrl: res.tabUrl || res.sheetUrl || entry.sheetUrl,
          };

          if (res.tabUrl || res.sheetUrl) {
            setExportLinksSheetUrl(res.tabUrl || res.sheetUrl || "");
          }
        }
      }

      setExportLinkEntries(finalizedEntries);

      await savePlan({
        trainerId: appUser.uid,
        trainerName: appUser.name,
        state: appUser.state,
        date: dateStr,
        dateKey: dateKeyFromStr(dateStr),
        schools,
        adobeGalleryDone,
        exportLinkEntries: finalizedEntries,
      });

      await submitVisitCallable(visitId);
      await clearLocalDraft(appUser.uid, dateStr);

      const refreshed = await getVisit(visitId);
      if (refreshed) setVisit(refreshed);

      setShowCelebration(true);
    } catch (err: any) {
      alert("Submission check: " + (err.message || "Failed to submit"));
    } finally {
      setSubmitting(false);
    }
  };

  // Validate for submission checklist
  const validation = validateForSubmit({
    schools,
    photos: photosMap,
    adobeGalleryDone,
    exportLinkEntries,
  });

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 animate-fadeIn">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-4 sm:p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                {displayDateWithDay(dateStr)}
              </h1>
              {visit?.status && <Badge status={visit.status} />}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>
                {isToday
                  ? "Today's visit"
                  : isPast
                  ? "Past visit date"
                  : "Upcoming visit date"}
              </span>
            </p>
          </div>
        </div>

        {/* Status Lock Warning or Save Plan Button */}
        <div className="flex items-center gap-2 self-end sm:self-auto">
          {isReadOnly ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>{isSubmitted ? "Day Submitted & Locked" : "Locked (Past Date)"}</span>
            </div>
          ) : (
            <Button
              variant="outline"
              size="md"
              loading={savingPlan}
              onClick={handleSavePlan}
              icon={<Save className="w-4 h-4 text-violet-600" />}
            >
              Save Plan
            </Button>
          )}
        </div>
      </div>

      {saveSuccessMsg && (
        <div className="p-3.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800 text-xs text-violet-800 dark:text-violet-300 font-medium flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-violet-600 shrink-0" />
          <span>{saveSuccessMsg}</span>
        </div>
      )}

      {/* STEP 1: Morning Plan – School Count Selector */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-4 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 text-[11px] font-bold mb-1">
            <Building2 className="w-3.5 h-3.5" />
            <span>Step 1: Morning Plan</span>
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Number of schools visiting today
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Select 1 to 10 schools to auto-generate containers for each visit.
          </p>
        </div>

        {/* Count Selector */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((num) => (
            <button
              key={num}
              type="button"
              disabled={isReadOnly}
              onClick={() => handleCountChange(num)}
              className={`w-9 h-9 rounded-xl font-bold text-xs transition-all ${
                schoolCount === num
                  ? "bg-violet-600 text-white shadow-md shadow-violet-600/30 scale-105"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              } disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              {num}
            </button>
          ))}
        </div>
      </div>

      {/* Generated School Cards */}
      <div className="flex flex-col gap-5">
        {schools.map((school, idx) => (
          <SchoolCard
            key={school.id || idx}
            index={idx}
            school={school}
            allSchools={schools}
            photos={photosMap[school.id] || []}
            visitId={visitId}
            trainerName={appUser?.name || "Trainer"}
            visitDate={dateStr}
            state={appUser?.state || "Delhi"}
            isReadOnly={isReadOnly}
            assignedSchools={appUser?.assignedSchools || []}
            driveFolderUrl={driveFolderUrl}
            onUpdateSchool={(patch) => handleUpdateSchool(idx, patch)}
            onPhotoUploaded={(photo) => handlePhotoUploaded(school.id, photo)}
            onPhotoDeleted={(photoId) => handlePhotoDeleted(school.id, photoId)}
          />
        ))}
      </div>

      {/* STEP 2: Submission Checklist, Adobe Gallery Checkbox & Export Links (+ button for additional schools) */}
      <SubmitChecklist
        adobeGalleryUrl={adobeGalleryUrl}
        exportLinksSheetUrl={exportLinksSheetUrl}
        trainerName={appUser?.name || "Trainer"}
        visitDate={dateStr}
        schools={schools}
        assignedSchools={appUser?.assignedSchools || []}
        adobeGalleryDone={adobeGalleryDone}
        onToggleAdobeGallery={setAdobeGalleryDone}
        exportLinkEntries={exportLinkEntries}
        onAddExportLinkEntry={handleAddExportLinkEntry}
        onUpdateExportLinkEntry={handleUpdateExportLinkEntry}
        onRemoveExportLinkEntry={handleRemoveExportLinkEntry}
        onSaveExportLinkEntry={handleSaveExportLinkEntry}
        savingEntryId={savingEntryId}
        missingItems={validation.missing}
        warnings={validation.warnings}
        onSubmit={handleSubmitDay}
        submitting={submitting}
        isReadOnly={isReadOnly}
        visitStatus={visit?.status}
      />

      {/* Celebration Modal on Successful Submit */}
      {showCelebration && (
        <SuccessCelebration
          dateDisplay={displayDateWithDay(dateStr)}
          onClose={() => {
            setShowCelebration(false);
            navigate("/");
          }}
        />
      )}
    </div>
  );
};
