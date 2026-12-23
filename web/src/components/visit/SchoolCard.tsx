import React, { useRef, useState, useMemo } from "react";
import {
  Camera,
  Trash2,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  Building,
  CheckCircle2,
  ChevronDown,
  LogIn,
  LogOut,
  Plus,
} from "lucide-react";
import { Photo, PhotoCategory, School } from "../../types";
import { AssignedSchool } from "../../lib/trainersData";
import { Input } from "../ui/Input";
import { uploadPhotoWithProgress, deletePhotoCallable } from "../../services/visitsApi";
import {
  buildDriveHierarchyPreview,
  buildDrivePhotoFileName,
  getNextExtraPhotoIndex,
} from "../../lib/driveConfig";

interface SchoolCardProps {
  index: number;
  school: School;
  allSchools?: School[];
  photos: Photo[];
  visitId: string;
  trainerName?: string;
  visitDate?: string;
  state?: string;
  isReadOnly: boolean;
  assignedSchools?: AssignedSchool[];
  driveFolderUrl?: string;
  onUpdateSchool: (updated: Partial<School>) => void;
  onPhotoUploaded: (photo: Photo) => void;
  onPhotoDeleted: (photoId: string) => void;
}

export const SchoolCard: React.FC<SchoolCardProps> = ({
  index,
  school,
  allSchools,
  photos,
  visitId,
  trainerName,
  visitDate,
  state,
  isReadOnly,
  assignedSchools = [],
  driveFolderUrl,
  onUpdateSchool,
  onPhotoUploaded,
  onPhotoDeleted,
}) => {
  const entryInputRef = useRef<HTMLInputElement | null>(null);
  const exitInputRef = useRef<HTMLInputElement | null>(null);
  const extraInputRef = useRef<HTMLInputElement | null>(null);

  const [uploadingSlot, setUploadingSlot] = useState<PhotoCategory | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [currentUploadingIndex, setCurrentUploadingIndex] = useState<number>(0);
  const [totalUploadingFiles, setTotalUploadingFiles] = useState<number>(0);
  const [currentUploadingFileName, setCurrentUploadingFileName] = useState<string>("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState<boolean>(false);

  // Split photos into Entry (mandatory), Exit (mandatory), and Extra (optional)
  const entryPhoto = useMemo(
    () => photos.find((p) => p.category === "entry") || null,
    [photos]
  );
  const exitPhoto = useMemo(
    () => photos.find((p) => p.category === "exit") || null,
    [photos]
  );
  const extraPhotos = useMemo(
    () => photos.filter((p) => p.category !== "entry" && p.category !== "exit"),
    [photos]
  );

  // Find if current entered school name matches any assigned school
  const matchedAssigned = useMemo(() => {
    if (!school.name) return null;
    const nameLower = school.name.trim().toLowerCase();
    return assignedSchools.find((s) => s.name.trim().toLowerCase() === nameLower) || null;
  }, [school.name, assignedSchools]);

  const handleSchoolNameChange = (val: string) => {
    const found = assignedSchools.find(
      (s) => s.name.trim().toLowerCase() === val.trim().toLowerCase()
    );
    if (found) {
      onUpdateSchool({
        name: found.name,
        targetStudents: found.targetStudents ?? school.targetStudents,
      });
    } else {
      onUpdateSchool({ name: val });
    }
  };

  const handleSelectAssignedSchool = (asSchool: AssignedSchool) => {
    onUpdateSchool({
      name: asSchool.name,
      targetStudents: asSchool.targetStudents,
    });
    setShowPicker(false);
  };

  const handleFileChange = async (
    category: PhotoCategory,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    if (!school.name?.trim()) {
      setUploadError("Please enter the school name first before uploading photos.");
      e.target.value = "";
      return;
    }

    const files = category === "extra" ? Array.from(fileList) : [fileList[0]];
    setUploadError(null);
    setUploadingSlot(category);
    setTotalUploadingFiles(files.length);

    let nextExtraIdx = getNextExtraPhotoIndex(photos);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setCurrentUploadingIndex(i + 1);
        setUploadProgress(0);

        const currentExtraIdx = category === "extra" ? nextExtraIdx++ : undefined;
        const exactFileName = buildDrivePhotoFileName({
          schoolName: school.name,
          category,
          extraIndex: currentExtraIdx,
          ext: "jpg",
        });

        setCurrentUploadingFileName(exactFileName);

        const newPhoto = await uploadPhotoWithProgress(
          visitId,
          school.id,
          file,
          (pct) => setUploadProgress(pct),
          {
            schoolName: school.name,
            exactFileName,
            category,
            extraIndex: currentExtraIdx,
            currentSchools: allSchools && allSchools.length > 0 ? allSchools : [school],
            photoNumber: photos.length + i + 1,
            trainerName,
            date: visitDate,
            state,
          }
        );
        onPhotoUploaded(newPhoto);
      }
    } catch (err: any) {
      setUploadError(err.message || "Failed to upload photo to Drive");
    } finally {
      setUploadingSlot(null);
      setUploadProgress(0);
      setCurrentUploadingIndex(0);
      setTotalUploadingFiles(0);
      setCurrentUploadingFileName("");
      e.target.value = "";
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (isReadOnly) return;
    setDeletingId(photoId);
    try {
      await deletePhotoCallable(visitId, school.id, photoId);
      onPhotoDeleted(photoId);
    } catch (err: any) {
      alert("Failed to delete photo: " + (err.message || "Error"));
    } finally {
      setDeletingId(null);
    }
  };

  const isTrainedExceedingTarget =
    school.targetStudents !== null &&
    school.trainedStudents !== null &&
    school.trainedStudents > school.targetStudents;

  const isUploading = uploadingSlot !== null;

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-slate-900 p-4 sm:p-6 shadow-sm flex flex-col gap-5">
      {/* Card Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300 text-xs font-bold flex items-center justify-center">
            {index + 1}
          </span>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {school.name?.trim() ? school.name : `School ${index + 1}`}
          </h3>
          {matchedAssigned && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-200/60">
              <CheckCircle2 className="w-3 h-3" />
              Assigned School
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!isReadOnly && assignedSchools.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPicker(!showPicker)}
              className="text-[11px] font-bold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/60 hover:bg-violet-100 dark:hover:bg-violet-900/60 px-2.5 py-1 rounded-lg border border-violet-200/70 dark:border-violet-800 transition-colors flex items-center gap-1"
            >
              <Building className="w-3 h-3" />
              <span>Choose Assigned ({assignedSchools.length})</span>
              <ChevronDown className="w-3 h-3" />
            </button>
          )}
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            {photos.length} photo{photos.length !== 1 ? "s" : ""}
          </span>
        </div>
      </div>

      {/* Quick Assigned School Picker Drawer/Dropdown */}
      {showPicker && !isReadOnly && assignedSchools.length > 0 && (
        <div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/40 p-3 max-h-56 overflow-y-auto flex flex-col gap-1.5 animate-fadeIn">
          <div className="flex items-center justify-between pb-1.5 mb-1 border-b border-violet-100 dark:border-violet-900 text-xs font-bold text-violet-900 dark:text-violet-200">
            <span>Select from your assigned schools list:</span>
            <button
              type="button"
              onClick={() => setShowPicker(false)}
              className="text-[11px] text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {assignedSchools.map((asSchool) => (
              <button
                key={asSchool.id}
                type="button"
                onClick={() => handleSelectAssignedSchool(asSchool)}
                className={`text-left p-2 rounded-lg text-xs font-medium transition-colors border ${
                  school.name === asSchool.name
                    ? "bg-violet-600 text-white border-violet-600 font-bold"
                    : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200/60 dark:border-slate-700 hover:border-violet-300"
                }`}
              >
                <div className="truncate font-semibold">{asSchool.name}</div>
                <div className="text-[10px] opacity-80 flex items-center gap-2 mt-0.5">
                  {asSchool.district && <span>📍 {asSchool.district}</span>}
                  <span>🎯 Target: {asSchool.targetStudents}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Inputs: School Name, Target, Trained */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="sm:col-span-1">
          <Input
            label="School Name"
            placeholder="Type or pick assigned school..."
            disabled={isReadOnly}
            value={school.name}
            list={`assigned-schools-${index}`}
            onChange={(e) => handleSchoolNameChange(e.target.value)}
          />
          <datalist id={`assigned-schools-${index}`}>
            {assignedSchools.map((asSchool) => (
              <option key={asSchool.id} value={asSchool.name}>
                {asSchool.district
                  ? `${asSchool.district} - Target: ${asSchool.targetStudents}`
                  : `Target: ${asSchool.targetStudents}`}
              </option>
            ))}
          </datalist>

          {matchedAssigned && (
            <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-200/60 dark:border-slate-700/60 flex flex-wrap gap-x-3 gap-y-0.5">
              {matchedAssigned.district && (
                <span>
                  📍 District: <strong>{matchedAssigned.district}</strong>
                </span>
              )}
              {matchedAssigned.principalContact && (
                <span>
                  📞 Principal:{" "}
                  {matchedAssigned.principalName
                    ? `${matchedAssigned.principalName} (${matchedAssigned.principalContact})`
                    : matchedAssigned.principalContact}
                </span>
              )}
              {matchedAssigned.spocContact && (
                <span>
                  👤 SPOC:{" "}
                  {matchedAssigned.spocName
                    ? `${matchedAssigned.spocName} (${matchedAssigned.spocContact})`
                    : matchedAssigned.spocContact}
                </span>
              )}
            </div>
          )}
        </div>

        <div>
          <Input
            label="Target Students"
            type="number"
            min={1}
            placeholder="e.g. 50"
            disabled={isReadOnly}
            value={
              school.targetStudents === null || Number.isNaN(school.targetStudents)
                ? ""
                : school.targetStudents
            }
            onChange={(e) => {
              const raw = e.target.value;
              const parsed = raw === "" ? null : parseInt(raw, 10);
              onUpdateSchool({
                targetStudents: parsed !== null && Number.isFinite(parsed) ? parsed : null,
              });
            }}
          />
        </div>

        <div>
          <Input
            label="Students Trained Today"
            type="number"
            min={1}
            placeholder="Filled after visit (≥ 1)"
            disabled={isReadOnly}
            value={
              school.trainedStudents === null || Number.isNaN(school.trainedStudents)
                ? ""
                : school.trainedStudents
            }
            onChange={(e) => {
              const raw = e.target.value;
              const parsed = raw === "" ? null : parseInt(raw, 10);
              onUpdateSchool({
                trainedStudents: parsed !== null && Number.isFinite(parsed) ? parsed : null,
              });
            }}
            error={
              !isReadOnly && school.trainedStudents !== null && school.trainedStudents <= 0
                ? "Must be at least 1 trained student to submit day's work"
                : undefined
            }
            helperText={
              isTrainedExceedingTarget ? "⚠️ Trained exceeds target students" : undefined
            }
          />
        </div>
      </div>

      {/* Photo Upload Section: Entry (Mandatory), Exit (Mandatory), Extra (Optional) */}
      <div className="flex flex-col gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
              Visit Photos
            </label>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              (Entry & Exit photos required • Extra photos optional)
            </span>
          </div>

          {driveFolderUrl && (
            <a
              href={driveFolderUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
              title={`Open Datahouse Folder: ${buildDriveHierarchyPreview({
                state: state || "Uttar Pradesh",
                trainerName: trainerName || "Trainer",
                date: visitDate,
              })}`}
            >
              <span>Drive Folder</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        {/* Standardized Datahouse Naming Preview */}
        {school.name?.trim() && (
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-3 py-1.5 text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-bold text-slate-700 dark:text-slate-300">Auto Drive Path:</span>
            <span className="font-mono truncate">
              {buildDriveHierarchyPreview({
                state: state || "Uttar Pradesh",
                trainerName: trainerName || "Trainer",
                date: visitDate,
              })}
            </span>
            <span className="text-slate-400">•</span>
            <span className="font-mono text-violet-600 dark:text-violet-400">
              {buildDrivePhotoFileName({ schoolName: school.name, category: "entry" })}
            </span>
            <span className="text-slate-400">/</span>
            <span className="font-mono text-indigo-600 dark:text-indigo-400">
              {buildDrivePhotoFileName({ schoolName: school.name, category: "exit" })}
            </span>
            <span className="text-slate-400">/</span>
            <span className="font-mono text-slate-600 dark:text-slate-300">
              {buildDrivePhotoFileName({ schoolName: school.name, category: "extra", extraIndex: 1 })}
            </span>
          </div>
        )}

        {/* Hidden file inputs for each category */}
        <input
          ref={entryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFileChange("entry", e)}
        />
        <input
          ref={exitInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFileChange("exit", e)}
        />
        <input
          ref={extraInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => handleFileChange("extra", e)}
        />

        {/* Upload Progress Bar */}
        {isUploading && (
          <div className="rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-100 dark:border-violet-900 p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-violet-700 dark:text-violet-300 font-medium">
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {totalUploadingFiles > 1
                  ? `Uploading ${currentUploadingIndex} of ${totalUploadingFiles}: ${currentUploadingFileName || "photo"}...`
                  : `Uploading ${currentUploadingFileName || "photo"}...`}
              </span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="w-full bg-violet-200 dark:bg-violet-900 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-violet-600 h-full transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Upload Error */}
        {uploadError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Mandatory Row: Entry Photo & Exit Photo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* 1. ENTRY PHOTO (Mandatory) */}
          <div
            className={`rounded-xl border p-3.5 flex flex-col gap-2.5 transition-colors ${
              entryPhoto
                ? "border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/30 dark:bg-emerald-950/15"
                : "border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/60"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <LogIn className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Entry Photo
                </span>
                <span className="text-rose-500 font-bold text-xs">*</span>
              </div>
              {entryPhoto ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  Uploaded
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                  Required
                </span>
              )}
            </div>

            {entryPhoto ? (
              <div className="group relative aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
                {entryPhoto.thumbUrl ? (
                  <img
                    src={entryPhoto.thumbUrl}
                    alt={entryPhoto.fileName}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 p-2 text-center">
                    {entryPhoto.fileName}
                  </div>
                )}

                <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <a
                    href={entryPhoto.link}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-white/20 hover:bg-white/40 text-white transition-colors"
                    title="View on Google Drive"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                  {!isReadOnly && (
                    <>
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => entryInputRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold transition-colors"
                        title="Replace Entry Photo"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === entryPhoto.id}
                        onClick={() => handleDeletePhoto(entryPhoto.id)}
                        className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition-colors"
                        title="Delete Entry Photo"
                      >
                        {deletingId === entryPhoto.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </>
                  )}
                </div>

                <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 text-[10px] text-white truncate">
                  {entryPhoto.fileName}
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isReadOnly || isUploading}
                onClick={() => entryInputRef.current?.click()}
                className={`rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 flex flex-col items-center justify-center text-center gap-1.5 transition-colors ${
                  !isReadOnly
                    ? "cursor-pointer hover:border-violet-400 hover:bg-violet-50/40 dark:hover:bg-violet-950/20"
                    : "opacity-60 cursor-not-allowed"
                }`}
              >
                <div className="w-9 h-9 rounded-full bg-violet-100 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center">
                  <Camera className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isReadOnly ? "No entry photo" : "Upload Entry Photo"}
                </p>
                {!isReadOnly && (
                  <p className="text-[11px] text-slate-400">
                    Arrival / morning check-in photo at school
                  </p>
                )}
              </button>
            )}
          </div>

          {/* 2. EXIT PHOTO (Mandatory) */}
          <div
            className={`rounded-xl border p-3.5 flex flex-col gap-2.5 transition-colors ${
              exitPhoto
                ? "border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/30 dark:bg-emerald-950/15"
                : "border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/60"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <LogOut className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Exit Photo
                </span>
                <span className="text-rose-500 font-bold text-xs">*</span>
              </div>
              {exitPhoto ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  Uploaded
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                  Required
                </span>
              )}
            </div>

            {exitPhoto ? (
              <div className="group relative aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
                {exitPhoto.thumbUrl ? (
                  <img
                    src={exitPhoto.thumbUrl}
                    alt={exitPhoto.fileName}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 p-2 text-center">
                    {exitPhoto.fileName}
                  </div>
                )}

                <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                  <a
                    href={exitPhoto.link}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-white/20 hover:bg-white/40 text-white transition-colors"
                    title="View on Google Drive"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                  {!isReadOnly && (
                    <>
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => exitInputRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition-colors"
                        title="Replace Exit Photo"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === exitPhoto.id}
                        onClick={() => handleDeletePhoto(exitPhoto.id)}
                        className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition-colors"
                        title="Delete Exit Photo"
                      >
                        {deletingId === exitPhoto.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </>
                  )}
                </div>

                <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 text-[10px] text-white truncate">
                  {exitPhoto.fileName}
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isReadOnly || isUploading}
                onClick={() => exitInputRef.current?.click()}
                className={`rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 flex flex-col items-center justify-center text-center gap-1.5 transition-colors ${
                  !isReadOnly
                    ? "cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20"
                    : "opacity-60 cursor-not-allowed"
                }`}
              >
                <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Camera className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isReadOnly ? "No exit photo" : "Upload Exit Photo"}
                </p>
                {!isReadOnly && (
                  <p className="text-[11px] text-slate-400">
                    Departure / session completion photo at school
                  </p>
                )}
              </button>
            )}
          </div>
        </div>

        {/* 3. EXTRA PHOTOS (Optional) */}
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Extra Photos
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                Optional
              </span>
              {extraPhotos.length > 0 && (
                <span className="text-[11px] font-medium text-slate-500">
                  ({extraPhotos.length})
                </span>
              )}
            </div>

            {!isReadOnly && (
              <button
                type="button"
                disabled={isUploading}
                onClick={() => extraInputRef.current?.click()}
                className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:text-violet-700 flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Extra Photos</span>
              </button>
            )}
          </div>

          {extraPhotos.length === 0 ? (
            <div
              onClick={!isReadOnly && !isUploading ? () => extraInputRef.current?.click() : undefined}
              className={`rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-4 px-4 flex items-center justify-center text-center gap-2 ${
                !isReadOnly
                  ? "cursor-pointer hover:bg-white dark:hover:bg-slate-800/40 transition-colors"
                  : ""
              }`}
            >
              <p className="text-[11px] text-slate-400">
                {isReadOnly
                  ? "No extra photos uploaded"
                  : "Optional — tap to upload additional classroom, student, or activity photos (multiple allowed)"}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {extraPhotos.map((p) => (
                <div
                  key={p.id}
                  className="group relative aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800"
                >
                  {p.thumbUrl ? (
                    <img
                      src={p.thumbUrl}
                      alt={p.fileName}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400 p-2 text-center">
                      {p.fileName}
                    </div>
                  )}

                  <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 rounded-lg bg-white/20 hover:bg-white/40 text-white transition-colors"
                      title="View on Google Drive"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    {!isReadOnly && (
                      <button
                        type="button"
                        disabled={deletingId === p.id}
                        onClick={() => handleDeletePhoto(p.id)}
                        className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition-colors"
                        title="Delete photo"
                      >
                        {deletingId === p.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 text-[10px] text-white truncate">
                    {p.fileName}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
