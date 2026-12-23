import React, { useMemo, useRef, useState } from "react";
import {
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Calendar,
  TrendingUp,
  Target,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Camera,
  Search,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { toast } from "sonner";
import { AppUser, TrainerWeeklyAudit, Visit, WeeklyAuditBatch } from "../../types";
import {
  buildTrainerWeeklyAudit,
  downloadWeeklyRealityTemplate,
  formatDmyDash,
  formatWeekRangeLabel,
  getMondayOfWeek,
  getMonToSatDates,
  getSaturdayOfWeek,
  parseWeeklyAuditWorkbook,
  shiftWeekKey,
} from "../../lib/weeklyAuditExcel";
import { collectAvailableStates, normalizeStateName } from "../../lib/driveConfig";
import { Button } from "../ui/Button";

interface WeeklyAuditSectionProps {
  trainers: AppUser[];
  visits: Visit[];
  audits: WeeklyAuditBatch[];
  onSaveAudit: (batch: WeeklyAuditBatch) => Promise<void>;
  onDeleteAudit: (weekKey: string) => Promise<void>;
  onSelectTrainer?: (uid: string) => void;
}

export const WeeklyAuditSection: React.FC<WeeklyAuditSectionProps> = ({
  trainers,
  visits,
  audits,
  onSaveAudit,
  onDeleteAudit,
  onSelectTrainer,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Selected Monday date for downloading template or overriding upload week
  const [targetWeekKey, setTargetWeekKey] = useState<string>(() => getMondayOfWeek());
  const [useAutoDetectWeek, setUseAutoDetectWeek] = useState<boolean>(true);
  const [downloadingTemplate, setDownloadingTemplate] = useState<boolean>(false);

  // Upload preview states
  const [parsing, setParsing] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [previewBatch, setPreviewBatch] = useState<WeeklyAuditBatch | null>(null);

  // Viewing states: "ALL" (cumulative across all uploaded weeks) or a specific weekKey
  const [selectedViewWeek, setSelectedViewWeek] = useState<string>(() =>
    audits.length > 0 ? audits[0].weekKey : "ALL"
  );
  const [stateFilter, setStateFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [expandedTrainerId, setExpandedTrainerId] = useState<string | null>(null);

  // Keep selectedViewWeek valid when audits list changes
  const activeViewWeek = useMemo(() => {
    if (selectedViewWeek === "ALL") return "ALL";
    if (audits.some((a) => a.weekKey === selectedViewWeek)) return selectedViewWeek;
    return audits.length > 0 ? audits[0].weekKey : "ALL";
  }, [selectedViewWeek, audits]);

  // Compute Mon–Sat day-by-day live progress for the selected Target Week (or current week)
  const currentMonday = useMemo(() => getMondayOfWeek(), []);
  const nextMonday = useMemo(() => shiftWeekKey(currentMonday, 1), [currentMonday]);

  const liveCurrentWeek = useMemo(() => {
    const activeMon = targetWeekKey || currentMonday;
    const dates = getMonToSatDates(activeMon);
    const dateSet = new Set(dates.map((d) => d.date));
    const weekVisits = visits.filter((v) => dateSet.has(v.date));
    const matchedBatch = audits.find((a) => a.weekKey === activeMon);

    let committed = 0;
    let claimed = 0;
    let verified = 0;
    let submittedVisits = 0;
    let plannedVisits = 0;

    if (matchedBatch) {
      for (const t of Object.values(matchedBatch.trainers)) {
        verified += t.verifiedTrained;
      }
    }

    const byDay = dates.map((d) => {
      const dayVisits = weekVisits.filter((v) => v.date === d.date);
      let dayCommitted = 0;
      let dayClaimed = 0;
      let dayVerified = 0;
      for (const v of dayVisits) {
        if (v.status === "SUBMITTED") submittedVisits += 1;
        else if (v.status === "PLANNED") plannedVisits += 1;
        for (const s of v.schools || []) {
          dayCommitted += s.targetStudents || 0;
          dayClaimed += s.trainedStudents || 0;
        }
      }
      if (matchedBatch) {
        for (const t of Object.values(matchedBatch.trainers)) {
          for (const row of t.rows || []) {
            if (row.date === d.date) {
              dayVerified += row.verifiedTrained;
            }
          }
        }
      }
      committed += dayCommitted;
      claimed += dayClaimed;
      return {
        ...d,
        visitsCount: dayVisits.length,
        submittedCount: dayVisits.filter((v) => v.status === "SUBMITTED").length,
        committed: dayCommitted,
        claimed: dayClaimed,
        verified: dayVerified,
      };
    });

    return {
      weekKey: activeMon,
      weekLabel: formatWeekRangeLabel(activeMon),
      committed,
      claimed,
      verified,
      submittedVisits,
      plannedVisits,
      totalVisits: weekVisits.length,
      byDay,
      isAlreadyAudited: Boolean(matchedBatch),
    };
  }, [visits, audits, targetWeekKey, currentMonday]);

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await downloadWeeklyRealityTemplate({
        weekKey: targetWeekKey,
        trainers,
        visits,
      });
      toast.success(`Downloaded weekly template for ${formatWeekRangeLabel(targetWeekKey)}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to generate Excel template");
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseWeeklyAuditWorkbook({
        buffer,
        fileName: file.name,
        trainers,
        liveVisits: visits,
        selectedWeekKey: targetWeekKey,
        useDetectedWeek: useAutoDetectWeek,
        uploadedBy: "Admin",
      });
      setPreviewBatch(parsed);
    } catch (err: any) {
      setPreviewBatch(null);
      setParseError(err.message || "Failed to parse Excel workbook.");
    } finally {
      setParsing(false);
      e.target.value = "";
    }
  };

  const handleConfirmUpload = async () => {
    if (!previewBatch) return;
    setSaving(true);
    try {
      await onSaveAudit(previewBatch);
      const isUpdate = audits.some((a) => a.weekKey === previewBatch.weekKey);
      toast.success(
        isUpdate
          ? `Updated audited performance for week ${previewBatch.weekLabel}`
          : `Saved audited performance for week ${previewBatch.weekLabel}`
      );
      setSelectedViewWeek(previewBatch.weekKey);
      setPreviewBatch(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to save weekly performance");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWeek = async (weekKey: string, label: string) => {
    if (!confirm(`Delete uploaded Excel audit for week "${label}"?`)) return;
    try {
      await onDeleteAudit(weekKey);
      toast.success(`Removed audit for week ${label}`);
      if (selectedViewWeek === weekKey) {
        setSelectedViewWeek("ALL");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to delete week");
    }
  };

  // Compute displayed trainer rows for either selected single week OR cumulative across all uploaded weeks
  const displayedAudits = useMemo(() => {
    const targetBatches =
      activeViewWeek === "ALL"
        ? audits
        : audits.filter((a) => a.weekKey === activeViewWeek);

    if (targetBatches.length === 0) return [] as TrainerWeeklyAudit[];

    if (targetBatches.length === 1) {
      return Object.values(targetBatches[0].trainers).sort(
        (a, b) => b.score - a.score || b.targetAchievedPct - a.targetAchievedPct || b.verifiedTrained - a.verifiedTrained
      );
    }

    // Cumulative rollup across all uploaded weeks (oldest -> newest) using buildTrainerWeeklyAudit
    const chrono = [...targetBatches].sort((a, b) => a.weekKey.localeCompare(b.weekKey));
    const grouped = new Map<string, { meta: Pick<AppUser, "uid" | "name" | "state" | "email">; rows: TrainerWeeklyAudit["rows"] }>();

    for (const batch of chrono) {
      for (const t of Object.values(batch.trainers)) {
        const bucket = grouped.get(t.trainerId) || {
          meta: {
            uid: t.trainerId,
            name: t.trainerName,
            state: t.state,
            email: t.email,
          },
          rows: [],
        };
        bucket.rows.push(...(t.rows || []));
        grouped.set(t.trainerId, bucket);
      }
    }

    return Array.from(grouped.values())
      .map(({ meta, rows }) => buildTrainerWeeklyAudit(meta, rows))
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.targetAchievedPct - a.targetAchievedPct ||
          b.verifiedTrained - a.verifiedTrained
      );
  }, [audits, activeViewWeek]);

  const availableStates = useMemo(
    () =>
      collectAvailableStates(
        undefined,
        [...trainers.map((t) => t.state), ...displayedAudits.map((a) => a.state)]
      ),
    [trainers, displayedAudits]
  );

  // Filtered trainer rows for table
  const filteredAudits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return displayedAudits.filter((t) => {
      const matchState =
        stateFilter === "ALL" || normalizeStateName(t.state) === normalizeStateName(stateFilter);
      const matchSearch =
        !q ||
        t.trainerName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q);
      return matchState && matchSearch;
    });
  }, [displayedAudits, stateFilter, searchQuery]);

  // Aggregate KPI totals for current view
  const totals = useMemo(() => {
    let committed = 0;
    let claimed = 0;
    let verified = 0;
    let flagged = 0;
    let links = 0;
    let proofRowsTotal = 0;
    let bothProofYes = 0;
    let entryYesTotal = 0;
    let exitYesTotal = 0;
    for (const t of displayedAudits) {
      committed += t.committedTarget;
      claimed += t.claimedTrained;
      verified += t.verifiedTrained;
      flagged += t.flaggedRows;
      links += t.studentLinksCount;
      entryYesTotal += t.entryPhotoYesCount || 0;
      exitYesTotal += t.exitPhotoYesCount || 0;
      for (const r of t.rows || []) {
        const hasActivity =
          r.schoolName.trim().length > 0 ||
          r.committedTarget > 0 ||
          r.claimedTrained > 0 ||
          r.verifiedTrained > 0;
        if (!hasActivity) continue;
        proofRowsTotal += 1;
        const eYes = (r.entryPhoto || "").trim().toLowerCase().startsWith("y");
        const xYes = (r.exitPhoto || "").trim().toLowerCase().startsWith("y");
        if (eYes && xYes) bothProofYes += 1;
      }
    }
    const targetAchievedPct = committed > 0 ? Math.round((verified / committed) * 100) : 0;
    const proofCompliancePct =
      proofRowsTotal > 0 ? Math.round((bothProofYes / proofRowsTotal) * 100) : 0;
    const claimVariance = verified - claimed;
    let accuracyPct = 100;
    if (claimed > 0) {
      const diffRatio = Math.abs(verified - claimed) / Math.max(claimed, verified);
      accuracyPct = Math.max(0, Math.min(100, Math.round((1 - diffRatio) * 100)));
    } else if (verified === 0 && committed === 0) {
      accuracyPct = 0;
    }
    return {
      committed,
      claimed,
      verified,
      targetGap: verified - committed,
      targetAchievedPct,
      claimVariance,
      accuracyPct,
      proofCompliancePct,
      entryYesTotal,
      exitYesTotal,
      proofRowsTotal,
      flagged,
      links,
    };
  }, [displayedAudits]);

  // Week-over-week progression chart data (all uploaded weeks chronologically + current live week if not yet audited)
  const weeklyTrendChart = useMemo(() => {
    const chrono = [...audits].sort((a, b) => a.weekKey.localeCompare(b.weekKey));
    const points = chrono.map((batch) => {
      let committed = 0;
      let claimed = 0;
      let verified = 0;
      for (const t of Object.values(batch.trainers)) {
        committed += t.committedTarget;
        claimed += t.claimedTrained;
        verified += t.verifiedTrained;
      }
      return {
        label: batch.weekKey.slice(5),
        fullLabel: `Audited: ${batch.weekLabel}`,
        Committed: committed,
        Claimed: claimed,
        Verified: verified,
      };
    });

    if (!liveCurrentWeek.isAlreadyAudited && (liveCurrentWeek.committed > 0 || liveCurrentWeek.claimed > 0)) {
      points.push({
        label: `${liveCurrentWeek.weekKey.slice(5)} (Live)`,
        fullLabel: `Live Week In Progress: ${liveCurrentWeek.weekLabel}`,
        Committed: liveCurrentWeek.committed,
        Claimed: liveCurrentWeek.claimed,
        Verified: 0,
      });
    }

    return points;
  }, [audits, liveCurrentWeek]);

  // Preview aggregate stats
  const previewSummary = useMemo(() => {
    if (!previewBatch) return null;
    const list = Object.values(previewBatch.trainers);
    let committed = 0;
    let claimed = 0;
    let verified = 0;
    let avgProofSum = 0;
    for (const t of list) {
      committed += t.committedTarget;
      claimed += t.claimedTrained;
      verified += t.verifiedTrained;
      avgProofSum += t.proofCompliancePct || 0;
    }
    const pct = committed > 0 ? Math.round((verified / committed) * 100) : 0;
    const avgProofPct = list.length > 0 ? Math.round(avgProofSum / list.length) : 0;
    const existing = audits.some((a) => a.weekKey === previewBatch.weekKey);
    return { trainersCount: list.length, committed, claimed, verified, pct, avgProofPct, existing };
  }, [previewBatch, audits]);

  return (
    <div className="flex flex-col gap-6">
      {/* 1. UPLOAD & TEMPLATE WORKFLOW CARD */}
      <div className="rounded-2xl border border-violet-200/90 dark:border-violet-900/70 bg-gradient-to-br from-white via-violet-50/30 to-indigo-50/40 dark:from-slate-900 dark:via-violet-950/20 dark:to-indigo-950/20 p-5 sm:p-6 shadow-sm flex flex-col gap-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 text-[11px] font-bold mb-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Sunday Reality-Check Excel Sync</span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              Upload Weekly Trainer Result Excel
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 max-w-2xl">
              Upload your weekly multi-tab Excel (one tab per trainer) with the week dates in the filename (e.g.{" "}
              <code className="px-1.5 py-0.5 rounded bg-violet-100/80 dark:bg-violet-950 text-violet-800 dark:text-violet-300 font-semibold">
                {formatDmyDash(targetWeekKey)}_to_{formatDmyDash(getSaturdayOfWeek(targetWeekKey))}.xlsx
              </code>
              ). Uploading updates <strong>that exact week across all dashboards</strong> while next Monday continues incrementing live day by day.
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mr-1">
                6-Column Format:
              </span>
              {[
                "Date",
                "School Name",
                "Target Given",
                "Target Achieved",
                "Entry Image (Yes/No)",
                "Exit Image (Yes/No)",
              ].map((col) => (
                <span
                  key={col}
                  className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-violet-200/80 dark:border-violet-800/60 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  {col}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="md"
              loading={downloadingTemplate}
              onClick={handleDownloadTemplate}
              icon={<Download className="w-4 h-4 text-emerald-600" />}
              className="border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50"
            >
              Download Week Template (.xlsx)
            </Button>

            <Button
              type="button"
              size="md"
              loading={parsing}
              onClick={() => fileInputRef.current?.click()}
              icon={<Upload className="w-4 h-4" />}
              className="bg-violet-600 hover:bg-violet-700 text-white font-bold shadow-md shadow-violet-600/25"
            >
              Upload Weekly Excel
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleFileSelected}
            />
          </div>
        </div>

        {/* Week Selector & Auto-Detect Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-violet-100 dark:border-violet-900/50 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-violet-600" />
              Target Week:
            </span>
            <button
              type="button"
              onClick={() => setTargetWeekKey((w) => shiftWeekKey(w, -1))}
              title="Previous Week"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-violet-50 hover:text-violet-700"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              value={targetWeekKey}
              onChange={(e) => {
                if (e.target.value) {
                  setTargetWeekKey(getMondayOfWeek(e.target.value));
                }
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <button
              type="button"
              onClick={() => setTargetWeekKey((w) => shiftWeekKey(w, 1))}
              title="Next Week"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-violet-50 hover:text-violet-700"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <span className="px-2.5 py-1 rounded-lg bg-violet-100/80 dark:bg-violet-950/70 text-violet-800 dark:text-violet-300 font-bold text-[11px]">
              {formatWeekRangeLabel(targetWeekKey)}
            </span>
            <button
              type="button"
              onClick={() => setTargetWeekKey(currentMonday)}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                targetWeekKey === currentMonday
                  ? "bg-violet-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              }`}
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => setTargetWeekKey(nextMonday)}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                targetWeekKey === nextMonday
                  ? "bg-violet-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              }`}
            >
              Next Week ({formatWeekRangeLabel(nextMonday).split(" – ")[0]})
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useAutoDetectWeek}
              onChange={(e) => setUseAutoDetectWeek(e.target.checked)}
              className="rounded text-violet-600 focus:ring-violet-500"
            />
            <span>Auto-detect week from filename or sheet dates</span>
          </label>
        </div>

        {/* Parse Error Alert */}
        {parseError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {/* LIVE UPLOAD PREVIEW & CONFIRM PANEL */}
        {previewBatch && previewSummary && (
          <div className="rounded-2xl border-2 border-emerald-400 dark:border-emerald-700 bg-white dark:bg-slate-900 p-5 shadow-lg flex flex-col gap-4 animate-fadeIn">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Excel Parsed Ready
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                    {previewSummary.existing ? "Updating Existing Week" : "Adding New Week"}: {previewBatch.weekLabel}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                    {previewBatch.detectedFrom === "filename"
                      ? "Week detected from filename"
                      : previewBatch.detectedFrom === "dates"
                      ? "Week detected from sheet dates"
                      : "Using selected Target Week"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  File: <strong className="text-slate-800 dark:text-slate-200">{previewBatch.fileName}</strong> •{" "}
                  <strong>{previewSummary.trainersCount}</strong> trainers matched
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setPreviewBatch(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="md"
                  loading={saving}
                  onClick={handleConfirmUpload}
                  icon={<CheckCircle2 className="w-4 h-4" />}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  Confirm &amp; Update Week
                </Button>
              </div>
            </div>

            {/* Preview KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 border border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-500 block">Target Given</span>
                <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {previewSummary.committed.toLocaleString()}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 border border-slate-200/70 dark:border-slate-700">
                <span className="text-slate-500 block">Claimed (App)</span>
                <span className="text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                  {previewSummary.claimed.toLocaleString()}
                </span>
              </div>
              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 p-3 border border-emerald-200 dark:border-emerald-800">
                <span className="text-emerald-700 dark:text-emerald-300 block font-semibold">
                  Target Achieved (Real)
                </span>
                <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                  {previewSummary.verified.toLocaleString()}
                </span>
              </div>
              <div className="rounded-xl bg-violet-50/70 dark:bg-violet-950/30 p-3 border border-violet-200 dark:border-violet-800">
                <span className="text-violet-700 dark:text-violet-300 block font-semibold">
                  Real Target %
                </span>
                <span className="text-lg font-extrabold text-violet-700 dark:text-violet-400">
                  {previewSummary.pct}%
                </span>
              </div>
              <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 p-3 border border-amber-200 dark:border-amber-800">
                <span className="text-amber-700 dark:text-amber-300 block font-semibold">
                  Entry/Exit Proof
                </span>
                <span className="text-lg font-extrabold text-amber-700 dark:text-amber-400">
                  {previewSummary.avgProofPct}%
                </span>
              </div>
            </div>

            {/* Allow tweaking target week before saving */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span>
                Only week <strong>{previewBatch.weekLabel}</strong> will be updated. All previous audited weeks and live daily increments remain untouched.
              </span>
              <div className="flex items-center gap-2">
                <span>Change week:</span>
                <input
                  type="date"
                  value={previewBatch.weekKey}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const mon = getMondayOfWeek(e.target.value);
                    setPreviewBatch({
                      ...previewBatch,
                      weekKey: mon,
                      weekEndDate: getSaturdayOfWeek(mon),
                      weekLabel: formatWeekRangeLabel(mon),
                    });
                  }}
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                />
              </div>
            </div>

            {previewBatch.unmatchedTabs && previewBatch.unmatchedTabs.length > 0 && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Skipped unmatched sheet tabs (check trainer spelling):{" "}
                  <strong>{previewBatch.unmatchedTabs.join(", ")}</strong>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. LIVE CURRENT-WEEK DAY-BY-DAY INCREMENT TRACKER (Mon–Sat) */}
      <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 shadow-sm flex flex-col gap-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Sparkles className="w-4 h-4" />
            </span>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Week Day-by-Day Tracker (Mon–Sat): {liveCurrentWeek.weekLabel}
            </h3>
            {liveCurrentWeek.isAlreadyAudited ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                Verified Excel Active ✓
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                Live App Tracking • Awaiting Sunday Excel
              </span>
            )}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 font-semibold">
            {liveCurrentWeek.isAlreadyAudited ? (
              <>
                Verified Real: <strong className="text-emerald-600 dark:text-emerald-400">{liveCurrentWeek.verified}</strong> •
                App Claimed: <strong className="text-violet-600 dark:text-violet-400">{liveCurrentWeek.claimed}</strong>
              </>
            ) : (
              <>
                Live Target: <strong className="text-slate-900 dark:text-white">{liveCurrentWeek.committed}</strong> •
                Live Trained: <strong className="text-violet-600 dark:text-violet-400">{liveCurrentWeek.claimed}</strong>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {liveCurrentWeek.byDay.map((d) => (
            <div
              key={d.date}
              className={`rounded-xl border p-2.5 text-center transition-all ${
                d.verified > 0 || d.submittedCount > 0
                  ? "border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/40 dark:bg-emerald-950/20"
                  : d.visitsCount > 0
                  ? "border-violet-200 dark:border-violet-800/80 bg-violet-50/40 dark:bg-violet-950/20"
                  : "border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40"
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                {d.day} • {d.date.slice(5)}
              </div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                {liveCurrentWeek.isAlreadyAudited && d.verified > 0
                  ? `${d.verified} real`
                  : d.claimed > 0
                  ? d.claimed
                  : d.committed > 0
                  ? `${d.committed} tgt`
                  : "—"}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {liveCurrentWeek.isAlreadyAudited
                  ? d.verified > 0
                    ? "Excel verified"
                    : "—"
                  : d.visitsCount > 0
                  ? `${d.submittedCount}/${d.visitsCount} sub`
                  : "No visits"}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. AUDITED WEEKS ANALYTICS (Empty state if none uploaded yet) */}
      {audits.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-violet-100 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            No Weekly Audited Excel Uploaded Yet
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
            When trainers complete Mon–Sat visits, click <strong>Download Week Template (.xlsx)</strong> on Sunday, enter each trainer&apos;s verified student counts, and click <strong>Upload Weekly Excel</strong> to generate verified reality-check analytics &amp; week-over-week history.
          </p>
        </div>
      ) : (
        <>
          {/* Week Selector Bar */}
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setSelectedViewWeek("ALL")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  activeViewWeek === "ALL"
                    ? "bg-violet-600 text-white shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                }`}
              >
                All Audited Weeks ({audits.length})
              </button>

              {audits.map((batch) => {
                const isActive = activeViewWeek === batch.weekKey;
                return (
                  <div key={batch.weekKey} className="inline-flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedViewWeek(batch.weekKey)}
                      className={`px-3 py-1.5 rounded-l-xl text-xs font-bold whitespace-nowrap transition-all ${
                        isActive
                          ? "bg-violet-600 text-white shadow-sm"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
                      }`}
                    >
                      Week: {batch.weekLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteWeek(batch.weekKey, batch.weekLabel)}
                      title={`Delete week ${batch.weekLabel}`}
                      className={`px-2 py-1.5 rounded-r-xl border-l transition-colors ${
                        isActive
                          ? "bg-violet-700 border-violet-500 text-violet-200 hover:text-white"
                          : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600"
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            {activeViewWeek !== "ALL" && (
              <button
                type="button"
                onClick={() => {
                  setTargetWeekKey(activeViewWeek);
                  fileInputRef.current?.click();
                }}
                className="text-xs font-bold text-violet-600 dark:text-violet-400 hover:underline inline-flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-upload / Update this week</span>
              </button>
            )}
          </div>

          {/* 4 Reality-Check KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Real Target Achieved
                </span>
                <Target className="w-4 h-4 text-emerald-500" />
              </div>
              <p className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
                {totals.targetAchievedPct}%
              </p>
              <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full mt-2 overflow-hidden">
                <div
                  className="bg-emerald-500 h-full rounded-full"
                  style={{ width: `${Math.min(100, totals.targetAchievedPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-2">
                Gap vs Target:{" "}
                <strong className={totals.targetGap >= 0 ? "text-emerald-600" : "text-rose-500"}>
                  {totals.targetGap >= 0 ? `+${totals.targetGap}` : totals.targetGap}
                </strong>{" "}
                students
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Verified Real Students
                </span>
                <TrendingUp className="w-4 h-4 text-violet-500" />
              </div>
              <p className="text-3xl font-extrabold text-violet-600 dark:text-violet-400 mt-2">
                {totals.verified.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3">
                Committed: <strong>{totals.committed.toLocaleString()}</strong> • Claimed:{" "}
                <strong>{totals.claimed.toLocaleString()}</strong>
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Reporting Accuracy
                </span>
                <ShieldCheck className="w-4 h-4 text-indigo-500" />
              </div>
              <p className="text-3xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-2">
                {totals.accuracyPct}%
              </p>
              <p className="text-[11px] text-slate-400 mt-3">
                Claim vs Real:{" "}
                <strong className={totals.claimVariance >= 0 ? "text-emerald-600" : "text-rose-500"}>
                  {totals.claimVariance >= 0 ? `+${totals.claimVariance}` : totals.claimVariance}
                </strong>
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Entry/Exit Proof Compliance
                </span>
                <Camera className="w-4 h-4 text-amber-500" />
              </div>
              <p className="text-3xl font-extrabold text-amber-600 dark:text-amber-400 mt-2">
                {totals.proofCompliancePct}%
              </p>
              <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full mt-2 overflow-hidden">
                <div
                  className="bg-amber-500 h-full rounded-full"
                  style={{ width: `${Math.min(100, totals.proofCompliancePct)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-2">
                Entry Yes: <strong>{totals.entryYesTotal}</strong> • Exit Yes:{" "}
                <strong>{totals.exitYesTotal}</strong> • {totals.flagged} flags
              </p>
            </div>
          </div>

          {/* Week-over-Week Progression Chart */}
          {weeklyTrendChart.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-0.5">
                Week-over-Week Reality Check Trend (Committed vs. Claimed vs. Verified Real)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Every Sunday Excel upload locks that week&apos;s verified performance while the current week increments live
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyTrendChart}>
                    <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#1e1b4b",
                        borderColor: "#4338ca",
                        borderRadius: "12px",
                        color: "#fff",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="Committed" name="Committed Target" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Claimed" name="Claimed (App)" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Verified" name="Verified (Real)" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Trainer-by-Trainer Reality-Check Table */}
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Trainer Reality-Check Scorecard{" "}
                  {activeViewWeek === "ALL"
                    ? "(All Audited Weeks Cumulative)"
                    : `(${audits.find((a) => a.weekKey === activeViewWeek)?.weekLabel || ""})`}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Score = 70% Real Target Achieved + 20% Entry/Exit Image Proof + 10% Reporting Accuracy • Click any trainer to inspect daily Mon–Sat rows
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search trainer..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>
                {["ALL", ...availableStates].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStateFilter(st)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                      stateFilter === st
                        ? "bg-violet-600 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase tracking-wider font-bold">
                  <tr>
                    <th className="p-3 rounded-l-xl">Rank</th>
                    <th className="p-3">Trainer</th>
                    <th className="p-3">Grade / Score</th>
                    <th className="p-3">Target Given</th>
                    <th className="p-3">Claimed</th>
                    <th className="p-3">Achieved (Real)</th>
                    <th className="p-3">Real Target %</th>
                    <th className="p-3">Entry/Exit Proof</th>
                    <th className="p-3">Accuracy</th>
                    <th className="p-3 rounded-r-xl text-right">Daily Rows</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                  {filteredAudits.map((t, idx) => {
                    const isExpanded = expandedTrainerId === t.trainerId;
                    return (
                      <React.Fragment key={t.trainerId}>
                        <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="p-3 font-extrabold text-slate-700 dark:text-slate-300">
                            #{idx + 1}
                          </td>
                          <td className="p-3">
                            <button
                              type="button"
                              onClick={() => onSelectTrainer?.(t.trainerId)}
                              className="text-left group"
                            >
                              <span className="font-bold text-slate-900 dark:text-white group-hover:text-violet-600 block">
                                {t.trainerName}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {t.state} • {t.daysActive} active days • {t.schoolsCount} schools
                              </span>
                            </button>
                          </td>
                          <td className="p-3">
                            <div className="flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                                {t.grade}
                              </span>
                              <span className="font-extrabold text-violet-600 dark:text-violet-400">
                                {t.score}/100
                              </span>
                            </div>
                          </td>
                          <td className="p-3 text-slate-600 dark:text-slate-400">
                            {t.committedTarget}
                          </td>
                          <td className="p-3 text-indigo-600 dark:text-indigo-400 font-semibold">
                            {t.claimedTrained}
                          </td>
                          <td className="p-3 font-extrabold text-emerald-600 dark:text-emerald-400">
                            {t.verifiedTrained}
                          </td>
                          <td className="p-3">
                            <span
                              className={`font-bold ${
                                t.targetAchievedPct >= 85
                                  ? "text-emerald-600"
                                  : t.targetAchievedPct >= 65
                                  ? "text-amber-600"
                                  : "text-rose-600"
                              }`}
                            >
                              {t.targetAchievedPct}%
                            </span>
                            <span className="text-[10px] text-slate-400 ml-1">
                              ({t.targetGap >= 0 ? `+${t.targetGap}` : t.targetGap})
                            </span>
                          </td>
                          <td className="p-3">
                            <span
                              className={`font-bold ${
                                (t.proofCompliancePct || 0) >= 85
                                  ? "text-emerald-600"
                                  : (t.proofCompliancePct || 0) >= 60
                                  ? "text-amber-600"
                                  : "text-rose-600"
                              }`}
                            >
                              {t.proofCompliancePct ?? 0}%
                            </span>
                            <span className="text-[10px] text-slate-400 ml-1">
                              ({t.entryPhotoYesCount ?? 0}E / {t.exitPhotoYesCount ?? 0}X)
                            </span>
                          </td>
                          <td className="p-3 font-bold text-slate-700 dark:text-slate-200">
                            {t.reportingAccuracyPct}%
                          </td>
                          <td className="p-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTrainerId(isExpanded ? null : t.trainerId)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-violet-100 dark:bg-slate-800 dark:hover:bg-violet-950/60 text-slate-700 dark:text-slate-200 font-semibold text-[11px]"
                            >
                              <span>{t.rows.length} rows</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr>
                            <td colSpan={10} className="p-3 bg-slate-50/80 dark:bg-slate-950/60">
                              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-500 uppercase font-bold">
                                    <tr>
                                      <th className="p-2.5">Date</th>
                                      <th className="p-2.5">School</th>
                                      <th className="p-2.5">Target Given</th>
                                      <th className="p-2.5">Claimed (App)</th>
                                      <th className="p-2.5">Target Achieved</th>
                                      <th className="p-2.5">Entry Image</th>
                                      <th className="p-2.5">Exit Image</th>
                                      <th className="p-2.5">Remark</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {t.rows.map((row, rIdx) => {
                                      const entryYes = (row.entryPhoto || "").trim().toLowerCase().startsWith("y");
                                      const exitYes = (row.exitPhoto || "").trim().toLowerCase().startsWith("y");
                                      return (
                                        <tr key={`${t.trainerId}_${row.date}_${rIdx}`}>
                                          <td className="p-2.5 whitespace-nowrap font-semibold text-slate-800 dark:text-slate-200">
                                            {row.date} {row.day ? `(${row.day})` : ""}
                                          </td>
                                          <td className="p-2.5 font-medium text-slate-800 dark:text-slate-200">
                                            {row.schoolName}
                                          </td>
                                          <td className="p-2.5">{row.committedTarget}</td>
                                          <td className="p-2.5 text-indigo-600 dark:text-indigo-400">
                                            {row.claimedTrained}
                                          </td>
                                          <td className="p-2.5 font-bold text-emerald-600 dark:text-emerald-400">
                                            {row.verifiedTrained}
                                          </td>
                                          <td className="p-2.5">
                                            <span
                                              className={`px-2 py-0.5 rounded font-bold ${
                                                entryYes
                                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                                  : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                              }`}
                                            >
                                              {entryYes ? "Yes" : "No"}
                                            </span>
                                          </td>
                                          <td className="p-2.5">
                                            <span
                                              className={`px-2 py-0.5 rounded font-bold ${
                                                exitYes
                                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                                                  : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                              }`}
                                            >
                                              {exitYes ? "Yes" : "No"}
                                            </span>
                                          </td>
                                          <td className="p-2.5 text-slate-600 dark:text-slate-400 max-w-xs">
                                            {row.remark || row.verificationFlag || "—"}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
