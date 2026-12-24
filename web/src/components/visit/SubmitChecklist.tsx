import React, { useState } from "react";
import {
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Lock,
  Plus,
  Trash2,
  Send,
  Check,
  Clock,
  Calendar,
  Link2,
  ChevronDown,
  ChevronUp,
  Building2,
} from "lucide-react";
import { Button } from "../ui/Button";
import { AssignedSchool, ExportLinkEntry, School, VisitStatus } from "../../types";
import {
  buildExportLinksFingerprint,
  extractExportLinks,
  formatSheetDateDmy,
  getEntryExportLinks,
  MIN_EXPORT_LINKS_PER_SCHOOL,
} from "../../lib/exportLinks";

interface SubmitChecklistProps {
  adobeGalleryUrl?: string;
  exportLinksSheetUrl?: string;
  trainerName?: string;
  visitDate: string;
  schools: School[];
  assignedSchools?: AssignedSchool[];
  adobeGalleryDone: boolean;
  onToggleAdobeGallery: (done: boolean) => void;
  exportLinkEntries: ExportLinkEntry[];
  onAddExportLinkEntry: () => void;
  onUpdateExportLinkEntry: (entryId: string, patch: Partial<ExportLinkEntry>) => void;
  onRemoveExportLinkEntry: (entryId: string) => void;
  onSaveExportLinkEntry: (entryId: string) => Promise<void>;
  savingEntryId?: string | null;
  missingItems: string[];
  warnings: string[];
  onSubmit: () => void;
  submitting: boolean;
  isReadOnly: boolean;
  visitStatus?: VisitStatus;
}

export const SubmitChecklist: React.FC<SubmitChecklistProps> = ({
  adobeGalleryUrl,
  exportLinksSheetUrl,
  trainerName = "Trainer",
  visitDate,
  schools,
  assignedSchools = [],
  adobeGalleryDone,
  onToggleAdobeGallery,
  exportLinkEntries,
  onAddExportLinkEntry,
  onUpdateExportLinkEntry,
  onRemoveExportLinkEntry,
  onSaveExportLinkEntry,
  savingEntryId = null,
  missingItems,
  warnings,
  onSubmit,
  submitting,
  isReadOnly,
  visitStatus,
}) => {
  const [collapsedPreviews, setCollapsedPreviews] = useState<Record<string, boolean>>({});
  const isValid = missingItems.length === 0;
  const autoPickedDate = formatSheetDateDmy(visitDate);
  const totalExportLinks = exportLinkEntries.reduce(
    (sum, e) => sum + getEntryExportLinks(e).length,
    0
  );

  // Deduplicated quick-pick school suggestions (today's schools first, then assigned schools)
  const todaySchoolNames = Array.from(
    new Set(schools.map((s) => (s.name || "").trim()).filter(Boolean))
  );
  const allSchoolSuggestions = Array.from(
    new Set([
      ...todaySchoolNames,
      ...assignedSchools.map((s) => (s.name || "").trim()).filter(Boolean),
    ])
  );

  const togglePreview = (id: string) => {
    setCollapsedPreviews((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (isReadOnly) {
    if (visitStatus !== "SUBMITTED") {
      return (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20 p-5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-900/60 flex items-center justify-center text-rose-600 dark:text-rose-300 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-rose-900 dark:text-rose-100">
              {visitStatus === "MISSED" ? "Visit Missed & Locked" : "Past Date Locked"}
            </h4>
            <p className="text-xs text-rose-700 dark:text-rose-300">
              This date was not submitted before midnight. Contact an administrator if an override is needed.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-900 flex items-center justify-center text-emerald-600 dark:text-emerald-300 shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
                Day&apos;s Work Submitted &amp; Locked
              </h4>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                All school visit details, photos, and student export links are safely recorded.
                {totalExportLinks > 0 &&
                  ` (${totalExportLinks} export link${totalExportLinks !== 1 ? "s" : ""} across ${exportLinkEntries.length} school batch${exportLinkEntries.length !== 1 ? "es" : ""})`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {exportLinksSheetUrl && (
              <a
                href={exportLinksSheetUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>Export Links Sheet ({trainerName})</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {adobeGalleryUrl && (
              <a
                href={adobeGalleryUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900 transition-colors"
              >
                <span>Adobe Express Gallery</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        {/* Read-only Recorded Export Links Log */}
        {exportLinkEntries.length > 0 && (
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Recorded Student Export Links (Tab: {trainerName})
                </h4>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                Date: {autoPickedDate}
              </span>
            </div>

            <div className="flex flex-col gap-3">
              {exportLinkEntries.map((entry, idx) => {
                const links = getEntryExportLinks(entry);
                return (
                  <div
                    key={entry.id || idx}
                    className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3.5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {idx + 1}. {entry.schoolName || `School Entry ${idx + 1}`}
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                          {links.length} links
                        </span>
                        {entry.submittedAt && (
                          <span className="text-slate-400">Saved: {entry.submittedAt}</span>
                        )}
                      </div>
                    </div>
                    {links.length > 0 && (
                      <div className="rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto">
                        {links.map((lnk, lIdx) => (
                          <div key={`${lnk}_${lIdx}`} className="px-3 py-1.5 flex items-center gap-2 text-[11px]">
                            <span className="w-5 h-5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-[10px] flex items-center justify-center shrink-0">
                              {lIdx + 1}
                            </span>
                            <a
                              href={lnk}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-indigo-600 dark:text-indigo-400 hover:underline truncate flex-1"
                            >
                              {lnk}
                            </a>
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm flex flex-col gap-5">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Submission Verification</h3>
        <span className="text-xs text-slate-400 font-medium">Step 2 of 2</span>
      </div>

      {/* 1. FIRST BOX: State Adobe Express Gallery + Checkbox */}
      <div className="rounded-xl border border-violet-100 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20 p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-violet-950 dark:text-violet-200">
              State Adobe Express Gallery
            </p>
            <p className="text-xs text-violet-700 dark:text-violet-400 mt-0.5">
              Upload the best/top photos of today&apos;s training to the state gallery.
            </p>
          </div>

          <a
            href={adobeGalleryUrl || "https://new.express.adobe.com"}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-xl bg-violet-600 hover:bg-violet-700 text-white shadow-sm shadow-violet-600/30 transition-colors shrink-0"
          >
            <span>Open Adobe Express Gallery</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Checkbox */}
        <label className="flex items-center gap-3 pt-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={adobeGalleryDone}
            onChange={(e) => onToggleAdobeGallery(e.target.checked)}
            className="w-4 h-4 rounded text-violet-600 focus:ring-violet-500 border-slate-300 dark:border-slate-700 dark:bg-slate-800"
          />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            I have uploaded top pictures to the Adobe Express gallery
          </span>
        </label>
      </div>

      {/* 2. JUST BELOW THE CHECKBOX: Student Adobe Express Export Links (School Name + Paste Links + '+' Button) */}
      <div className="rounded-xl border border-indigo-200/90 dark:border-indigo-900/70 bg-indigo-50/25 dark:bg-indigo-950/20 p-4 sm:p-5 flex flex-col gap-4">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                <FileSpreadsheet className="w-4 h-4" />
              </span>
              <p className="text-xs sm:text-sm font-bold text-indigo-950 dark:text-indigo-100">
                Student Adobe Express Export Links
              </p>
              <span className="text-rose-500 font-bold text-xs">*</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                <Calendar className="w-3 h-3" />
                Date Auto-picked: {autoPickedDate}
              </span>
            </div>
            <p className="text-xs text-indigo-800/80 dark:text-indigo-300/80 mt-1">
              Enter the school name &amp; paste minimum <strong>{MIN_EXPORT_LINKS_PER_SCHOOL}</strong> student published/export links (paragraph or one per line). Each link is bifurcated into its own row with{" "}
              <strong>Timestamp • Date • School Name • Link</strong> under your{" "}
              <strong className="text-indigo-950 dark:text-white">{trainerName}</strong> tab. Use{" "}
              <strong>+</strong> to store another school&apos;s links.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {exportLinksSheetUrl && (
              <a
                href={exportLinksSheetUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-700 transition-colors"
              >
                <span>Open Export Sheet</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onAddExportLinkEntry}
              title="Add another school's export links"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm shadow-indigo-600/25 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Add School</span>
            </button>
          </div>
        </div>

        {/* School Link Entries List */}
        <div className="flex flex-col gap-4">
          {exportLinkEntries.map((entry, idx) => {
            const rawText =
              typeof entry.rawText === "string"
                ? entry.rawText
                : (entry.links || []).join("\n");
            const parsed = extractExportLinks(rawText);
            const detectedLinks = parsed.links;
            const meetsMin = detectedLinks.length >= MIN_EXPORT_LINKS_PER_SCHOOL;
            const currentHash = buildExportLinksFingerprint(entry.schoolName || "", detectedLinks);
            const isSavedUpToDate =
              Boolean(entry.submittedHash) && entry.submittedHash === currentHash && meetsMin;
            const isSavingThis = savingEntryId === entry.id;
            const isPreviewOpen = !collapsedPreviews[entry.id];

            return (
              <div
                key={entry.id}
                className={`rounded-xl border p-4 flex flex-col gap-3.5 bg-white dark:bg-slate-900 shadow-xs transition-colors ${
                  isSavedUpToDate
                    ? "border-emerald-300/90 dark:border-emerald-800"
                    : meetsMin && entry.schoolName?.trim()
                    ? "border-indigo-200 dark:border-indigo-800"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                {/* Entry Header Bar */}
                <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="w-6 h-6 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {entry.schoolName?.trim() ? entry.schoolName.trim() : `School Links #${idx + 1}`}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        meetsMin
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"
                          : "bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300"
                      }`}
                    >
                      {meetsMin ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          {detectedLinks.length} links ready
                        </>
                      ) : (
                        <>
                          {detectedLinks.length} / {MIN_EXPORT_LINKS_PER_SCHOOL} required
                        </>
                      )}
                    </span>
                    {parsed.duplicateCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        {parsed.duplicateCount} duplicate{parsed.duplicateCount > 1 ? "s" : ""} ignored
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                      {autoPickedDate} • Tab: {trainerName}
                    </span>
                    {exportLinkEntries.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveExportLinkEntry(entry.id)}
                        title="Remove this school links block"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* School Name Input + Quick-Pick Chips from Today's Schools */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>School Name</span>
                      <span className="text-rose-500">*</span>
                    </label>
                    {todaySchoolNames.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[10px] text-slate-400 mr-0.5">Quick pick:</span>
                        {todaySchoolNames.map((sName) => (
                          <button
                            key={sName}
                            type="button"
                            onClick={() => onUpdateExportLinkEntry(entry.id, { schoolName: sName })}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                              entry.schoolName?.trim().toLowerCase() === sName.toLowerCase()
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
                            }`}
                          >
                            {sName}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <input
                    type="text"
                    value={entry.schoolName}
                    list={`export-links-schools-${entry.id}`}
                    onChange={(e) =>
                      onUpdateExportLinkEntry(entry.id, { schoolName: e.target.value })
                    }
                    placeholder="Enter or pick School Name (e.g. DPS Rohini)..."
                    className="w-full text-xs font-medium px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <datalist id={`export-links-schools-${entry.id}`}>
                    {allSchoolSuggestions.map((sName) => (
                      <option key={sName} value={sName} />
                    ))}
                  </datalist>
                </div>

                {/* Export Links Textarea */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>
                      Paste Published Adobe Express Links (min. {MIN_EXPORT_LINKS_PER_SCHOOL} unique links — paragraph or one per line):
                    </span>
                  </label>
                  <textarea
                    rows={4}
                    value={rawText}
                    onChange={(e) => {
                      const nextText = e.target.value;
                      const nextParsed = extractExportLinks(nextText);
                      onUpdateExportLinkEntry(entry.id, {
                        rawText: nextText,
                        links: nextParsed.links,
                      });
                    }}
                    placeholder={`Paste at least ${MIN_EXPORT_LINKS_PER_SCHOOL} student links together here (paragraph or one per line):\nhttps://new.express.adobe.com/published/v2/urn:aaid:sc:AP:...\nhttps://new.express.adobe.com/published/v2/urn:aaid:sc:AP:...`}
                    className="w-full text-xs font-mono p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all leading-relaxed"
                  />
                </div>

                {/* Live Row-Wise Bifurcated Preview */}
                {detectedLinks.length > 0 && (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => togglePreview(entry.id)}
                      className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <span>
                        Bifurcated Sheet Rows Preview ({detectedLinks.length} row
                        {detectedLinks.length !== 1 ? "s" : ""} → Tab: &ldquo;{trainerName}&rdquo;)
                      </span>
                      {isPreviewOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                    {isPreviewOpen && (
                      <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 text-[11px]">
                        {detectedLinks.map((lnk, lIdx) => (
                          <div
                            key={`${lnk}_${lIdx}`}
                            className="px-3 py-1.5 flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                          >
                            <span className="w-5 h-5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold text-[10px] flex items-center justify-center shrink-0">
                              {lIdx + 1}
                            </span>
                            <span className="text-[10px] text-slate-400 shrink-0 w-[68px] hidden sm:inline">
                              {lIdx === 0 ? autoPickedDate : ""}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0 w-[130px] truncate hidden md:inline">
                              {lIdx === 0 ? entry.schoolName?.trim() || "School" : ""}
                            </span>
                            <a
                              href={lnk}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-indigo-600 dark:text-indigo-400 hover:underline truncate flex-1"
                              title={lnk}
                            >
                              {lnk}
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Per-Entry Save Action Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {isSavedUpToDate ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          Saved {entry.submittedCount || detectedLinks.length} links to &ldquo;
                          {entry.tabName || trainerName}&rdquo; tab
                          {entry.submittedAt ? ` at ${entry.submittedAt}` : ""}
                        </span>
                      </span>
                    ) : entry.submittedAt ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Updated since last save — click Save Links to record new rows</span>
                      </span>
                    ) : !entry.schoolName?.trim() ? (
                      <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                        Enter or pick School Name above.
                      </span>
                    ) : !meetsMin ? (
                      <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                        Add {MIN_EXPORT_LINKS_PER_SCHOOL - detectedLinks.length} more unique link
                        {MIN_EXPORT_LINKS_PER_SCHOOL - detectedLinks.length === 1 ? "" : "s"} (min.{" "}
                        {MIN_EXPORT_LINKS_PER_SCHOOL} required).
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Saves as Timestamp • {autoPickedDate} • {entry.schoolName.trim()} • Link (auto-saved on Submit too).
                      </span>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant={isSavedUpToDate ? "outline" : "primary"}
                    size="sm"
                    disabled={
                      !entry.schoolName?.trim() ||
                      !meetsMin ||
                      isSavingThis ||
                      isSavedUpToDate
                    }
                    loading={isSavingThis}
                    onClick={() => onSaveExportLinkEntry(entry.id)}
                    icon={
                      isSavedUpToDate ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )
                    }
                    className="shrink-0"
                  >
                    {isSavedUpToDate ? "Saved to Sheet" : "Save Links to Google Sheet"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom '+' Button to Store Another School's Links */}
        <button
          type="button"
          onClick={onAddExportLinkEntry}
          className="w-full py-2.5 px-4 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-800 bg-white/70 dark:bg-slate-900/50 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:border-indigo-500 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center">
            <Plus className="w-3.5 h-3.5" />
          </span>
          <span>Add Another School Links</span>
        </button>
      </div>

      {/* Warnings (e.g. trained > target) */}
      {warnings.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3.5 flex flex-col gap-1 text-xs text-amber-800 dark:text-amber-300">
          <div className="flex items-center gap-1.5 font-bold">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <span>Notice:</span>
          </div>
          {warnings.map((w, i) => (
            <p key={i} className="pl-5 text-[11px]">
              • {w}
            </p>
          ))}
        </div>
      )}

      {/* Missing items helper text */}
      {!isValid && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col gap-1.5">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
            Required before submission:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {missingItems.map((item, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-900 text-[11px] font-medium"
              >
                ✕ {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Final Submit Button */}
      <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Once submitted, the day is locked and can only be amended by an administrator.
        </p>

        <Button
          size="lg"
          disabled={!isValid || submitting}
          loading={submitting}
          onClick={onSubmit}
          className="w-full sm:w-auto"
        >
          Submit Day&apos;s Work
        </Button>
      </div>
    </div>
  );
};
