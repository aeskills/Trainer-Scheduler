import React, { useState, useEffect, useMemo } from "react";
import {
  Settings,
  Save,
  Clock,
  ShieldCheck,
  CheckCircle2,
  FolderOpen,
  FolderSync,
  ExternalLink,
  Plus,
  MapPin,
  PlugZap,
  AlertTriangle,
  FileSpreadsheet,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import {
  getAppSettings,
  updateAppSettings,
  addNewStateToSettings,
  fetchAllTrainers,
  fetchVisitsWithFilter,
  testDriveWebhookConnection,
  provisionAllApprovedTrainersToDrive,
  provisionExportLinksSheet,
  exportTrainerLinksWorkbook,
} from "../../services/adminApi";
import {
  buildSpreadsheetUrl,
  collectAvailableStates,
  DATAHOUSE_ROOT_FOLDER_ID,
  DATAHOUSE_ROOT_FOLDER_URL,
  DATAHOUSE_ROOT_NAME,
  EXPORT_LINKS_SHEET_NAME,
  extractSpreadsheetId,
  lookupStateMapValue,
} from "../../lib/driveConfig";
import { AppSettings, AppUser } from "../../types";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Skeleton } from "../../components/ui/Skeleton";

export const AdminSettings: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [trainers, setTrainers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  // New state inline adder
  const [newStateName, setNewStateName] = useState<string>("");

  // Live Drive Datahouse connection & batch sync states
  const [testingDrive, setTestingDrive] = useState<boolean>(false);
  const [syncingDrive, setSyncingDrive] = useState<boolean>(false);
  const [driveStatus, setDriveStatus] = useState<{
    ok: boolean;
    message: string;
    details?: string;
  } | null>(null);

  // Unified Export Links Google Sheet provisioning & Excel backup states
  const [provisioningSheet, setProvisioningSheet] = useState<boolean>(false);
  const [downloadingSheetExcel, setDownloadingSheetExcel] = useState<boolean>(false);
  const [sheetStatus, setSheetStatus] = useState<{
    ok: boolean;
    message: string;
    details?: string;
  } | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [s, t] = await Promise.all([getAppSettings(), fetchAllTrainers()]);
        setSettings(s);
        setTrainers(t);
      } catch (err) {
        console.error("Failed to load settings:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const allStates = useMemo(
    () =>
      collectAvailableStates(
        settings?.states,
        trainers.map((t) => t.state)
      ),
    [settings?.states, trainers]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;

    setSaving(true);
    setSaveSuccess(false);

    try {
      await updateAppSettings({
        ...settings,
        states: allStates,
        datahouseRootFolderId: settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID,
        datahouseRootUrl:
          settings.datahouseRootUrl ||
          `https://drive.google.com/drive/folders/${settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID}`,
      });
      setSaveSuccess(true);
      toast.success("System settings saved!");
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      toast.error("Failed to save settings: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddState = async () => {
    const trimmed = newStateName.trim();
    if (!trimmed) return;
    const canonical = await addNewStateToSettings(trimmed);
    const updated = await getAppSettings();
    setSettings(updated);
    setNewStateName("");
    toast.success(`Added state "${canonical}" — now available in Trainer dropdowns & Drive Datahouse.`);
  };

  const handleTestDrive = async () => {
    if (!settings) return;
    setTestingDrive(true);
    setDriveStatus(null);
    try {
      // Persist webhook URL first so proxy can use it
      await updateAppSettings(settings);
      const res = await testDriveWebhookConnection(
        settings.driveWebhookUrl,
        settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID
      );
      if (res.ok) {
        setDriveStatus({
          ok: true,
          message: `Connected to "${res.rootFolderName || DATAHOUSE_ROOT_NAME}" (${res.executingUser || "Google Drive"})`,
          details: res.existingStateFolders?.length
            ? `Existing State Folders: ${res.existingStateFolders.join(", ")}`
            : "Datahouse folder is ready — state & trainer folders will be created on sync or approval.",
        });
        toast.success("Google Drive Datahouse connection verified!");
      } else {
        setDriveStatus({
          ok: false,
          message: res.error || res.message || "Could not connect to Drive webhook.",
        });
      }
    } catch (err: any) {
      setDriveStatus({ ok: false, message: err.message || "Drive test failed" });
    } finally {
      setTestingDrive(false);
    }
  };

  const handleSyncAllFolders = async () => {
    if (!settings) return;
    setSyncingDrive(true);
    setDriveStatus(null);
    try {
      await updateAppSettings(settings);
      const res = await provisionAllApprovedTrainersToDrive(trainers, allStates);
      if (res.ok) {
        const refreshed = await getAppSettings();
        setSettings(refreshed);
        setDriveStatus({
          ok: true,
          message: `Provisioned ${res.statesProvisioned || allStates.length} state folders & ${res.trainersProvisioned || 0} approved trainer folders in "${res.rootFolderName || DATAHOUSE_ROOT_NAME}".`,
          details: "Zero date folders pre-created — date folders (DD/MM/YYYY) are created only when photos are uploaded.",
        });
        toast.success("Synced all approved State & Trainer folders to Google Drive Datahouse!");
      } else {
        setDriveStatus({
          ok: false,
          message: res.error || res.message || "Configure the Google Apps Script Webhook URL above to enable live Drive provisioning.",
        });
      }
    } catch (err: any) {
      setDriveStatus({ ok: false, message: err.message || "Folder sync failed" });
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleProvisionExportSheet = async () => {
    if (!settings) return;
    setProvisioningSheet(true);
    setSheetStatus(null);
    try {
      await updateAppSettings(settings);
      const res = await provisionExportLinksSheet(
        trainers,
        settings.exportLinksSheetId || settings.exportLinksSheetUrl
      );
      if (res.ok) {
        const refreshed = await getAppSettings();
        setSettings(refreshed);
        setSheetStatus({
          ok: true,
          message: `Synced "${res.sheetName || EXPORT_LINKS_SHEET_NAME}" with ${res.tabsProvisioned || res.tabs?.length || 0} trainer tabs!`,
          details: res.tabs?.length
            ? `Active Tabs: ${res.tabs.join(", ")} (Columns: Timestamp | Date | School Name | Export Link)`
            : undefined,
        });
        toast.success("Export Links Google Sheet & all trainer tabs provisioned!");
      } else {
        setSheetStatus({
          ok: false,
          message: res.error || res.message || "Could not provision Export Links Google Sheet.",
          details:
            "Open your Google Apps Script project, paste the updated scripts/google-drive-webhook.gs, run authorizeDriveAndSheets once, then Deploy → Manage deployments → Edit → New version → Deploy.",
        });
      }
    } catch (err: any) {
      setSheetStatus({ ok: false, message: err.message || "Export Sheet provisioning failed" });
    } finally {
      setProvisioningSheet(false);
    }
  };

  const handleDownloadLinksWorkbook = async () => {
    setDownloadingSheetExcel(true);
    try {
      const visits = await fetchVisitsWithFilter({ maxLimit: 1000 });
      await exportTrainerLinksWorkbook(trainers, visits);
      toast.success("Downloaded multi-tab Trainer Export Links Excel (.xlsx)!");
    } catch (err: any) {
      toast.error("Failed to download workbook: " + (err.message || "Error"));
    } finally {
      setDownloadingSheetExcel(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const rootUrl =
    settings.datahouseRootUrl ||
    `https://drive.google.com/drive/folders/${settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID}`;

  return (
    <div className="flex flex-col gap-6 max-w-4xl animate-fadeIn">
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300 flex items-center justify-center">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">System Settings &amp; Drive Datahouse</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Manage the Google Drive Datahouse hierarchy, active states, gallery links &amp; automated policies
            </p>
          </div>
        </div>

        {saveSuccess && (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 rounded-xl border border-emerald-200">
            <CheckCircle2 className="w-4 h-4" />
            <span>Saved</span>
          </span>
        )}
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-6">
        {/* Section 1: Enterprise Google Drive Datahouse Hub */}
        <div className="rounded-2xl border border-emerald-200/90 dark:border-emerald-900/70 bg-gradient-to-br from-white via-emerald-50/20 to-teal-50/20 dark:from-slate-900 dark:via-emerald-950/15 dark:to-slate-900 p-6 shadow-sm flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-emerald-100 dark:border-emerald-900/50">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                <FolderOpen className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {DATAHOUSE_ROOT_NAME} (Central Drive Hub)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Root Folder ID: <code className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID}</code>
                </p>
              </div>
            </div>

            <a
              href={rootUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors self-start sm:self-auto"
            >
              <span>Open Datahouse Folder</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Visual Hierarchy Blueprint */}
          <div className="rounded-xl bg-slate-950 text-slate-200 p-4 font-mono text-[11px] leading-relaxed overflow-x-auto border border-slate-800">
            <div className="text-emerald-400 font-bold">{DATAHOUSE_ROOT_NAME}</div>
            <div className="pl-3 text-violet-300">└── {"{State Name Folder}"}  <span className="text-slate-400">(Uttar Pradesh, Delhi, Uttarakhand, Goa, + Custom States)</span></div>
            <div className="pl-7 text-sky-300">└── {"{Trainer Name Folder}"}  <span className="text-slate-400">(auto-created ONLY after trainer Approval)</span></div>
            <div className="pl-11 text-amber-300">└── {"{DD/MM/YYYY}"}  <span className="text-slate-400">(e.g. 23/12/2026 — created LAZILY ONLY when photos are uploaded; zero empty folders)</span></div>
            <div className="pl-16 text-emerald-300">├── EntryImage_{"{SchoolName}"}.jpg</div>
            <div className="pl-16 text-indigo-300">├── ExitImage_{"{SchoolName}"}.jpg</div>
            <div className="pl-16 text-slate-300">└── 01_{"{SchoolName}"}.jpg, 02_{"{SchoolName}"}.jpg ...</div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <Input
              label="Datahouse Root Folder ID"
              value={settings.datahouseRootFolderId || DATAHOUSE_ROOT_FOLDER_ID}
              onChange={(e) => {
                const id = e.target.value.trim();
                setSettings({
                  ...settings,
                  datahouseRootFolderId: id,
                  datahouseRootUrl: id ? `https://drive.google.com/drive/folders/${id}` : DATAHOUSE_ROOT_FOLDER_URL,
                });
              }}
              helperText="Default points directly to your Trainer Scheduler Portal Datahouse folder."
            />

            <Input
              label="Google Apps Script Live Drive Webhook URL"
              type="url"
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              value={settings.driveWebhookUrl || ""}
              onChange={(e) => setSettings({ ...settings, driveWebhookUrl: e.target.value.trim() })}
              helperText="Deploy scripts/google-drive-webhook.gs as a Google Apps Script Web App (Execute as: Me, Access: Anyone) and paste the /exec URL here for instant automatic Drive folder & photo syncing."
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={testingDrive}
              onClick={handleTestDrive}
              icon={<PlugZap className="w-4 h-4 text-emerald-600" />}
              className="border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
            >
              Test Drive Connection
            </Button>

            <Button
              type="button"
              size="sm"
              loading={syncingDrive}
              onClick={handleSyncAllFolders}
              icon={<FolderSync className="w-4 h-4" />}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              Provision All Approved State &amp; Trainer Folders
            </Button>
          </div>

          {driveStatus && (
            <div
              className={`rounded-xl p-3.5 text-xs flex items-start gap-2.5 border ${
                driveStatus.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
              }`}
            >
              {driveStatus.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              )}
              <div>
                <p className="font-bold">{driveStatus.message}</p>
                {driveStatus.details && <p className="text-[11px] opacity-85 mt-0.5">{driveStatus.details}</p>}
              </div>
            </div>
          )}
        </div>

        {/* Section 1B: Unified School-Wise Export Links Google Sheet Hub */}
        <div className="rounded-2xl border border-indigo-200/90 dark:border-indigo-900/70 bg-gradient-to-br from-white via-indigo-50/20 to-violet-50/20 dark:from-slate-900 dark:via-indigo-950/15 dark:to-slate-900 p-6 shadow-sm flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-indigo-100 dark:border-indigo-900/50">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {settings.exportLinksSheetName || EXPORT_LINKS_SHEET_NAME} (Trainer Tabs Sheet)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  School-wise student Adobe Express export links saved row-by-row under each trainer&apos;s personal tab (NOT state-wise)
                </p>
              </div>
            </div>

            {settings.exportLinksSheetUrl && (
              <a
                href={settings.exportLinksSheetUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors self-start sm:self-auto"
              >
                <span>Open Export Links Sheet</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          {/* Visual Tab & Column Blueprint */}
          <div className="rounded-xl bg-slate-950 text-slate-200 p-4 font-mono text-[11px] leading-relaxed overflow-x-auto border border-slate-800">
            <div className="text-indigo-400 font-bold">
              {EXPORT_LINKS_SHEET_NAME} <span className="text-slate-400">(inside {DATAHOUSE_ROOT_NAME})</span>
            </div>
            {(trainers.filter((t) => t.role === "trainer").length > 0
              ? trainers.filter((t) => t.role === "trainer").map((t) => t.name)
              : ["Anirudh", "Ashish Dokwal", "Test", "Sumit"]
            ).map((tName, idx, arr) => (
              <div key={tName} className="pl-3 text-sky-300">
                {idx === arr.length - 1 ? "└──" : "├──"} Tab: <span className="text-emerald-300 font-bold">{tName}</span>{" "}
                <span className="text-slate-400">→ Timestamp | Date | School Name | Export Link (1 link per row)</span>
              </div>
            ))}
          </div>

          <Input
            label="Export Links Google Sheet URL or ID (Optional — leave blank to auto-create inside Datahouse)"
            placeholder="Paste existing Google Sheet URL/ID or leave blank to auto-create..."
            value={settings.exportLinksSheetUrl || settings.exportLinksSheetId || ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              const extractedId = extractSpreadsheetId(raw);
              setSettings({
                ...settings,
                exportLinksSheetId: extractedId,
                exportLinksSheetUrl: raw.startsWith("http")
                  ? raw
                  : buildSpreadsheetUrl(extractedId),
              });
            }}
            helperText="When blank, clicking 'Create / Sync Export Links Sheet' automatically creates 'Trainer Export Links - Adobe Express' inside your Datahouse Drive folder with tabs for every trainer."
          />

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              type="button"
              size="sm"
              loading={provisioningSheet}
              onClick={handleProvisionExportSheet}
              icon={<FileSpreadsheet className="w-4 h-4" />}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
            >
              Create / Sync Export Links Sheet &amp; All Trainer Tabs
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={downloadingSheetExcel}
              onClick={handleDownloadLinksWorkbook}
              icon={<Download className="w-4 h-4 text-indigo-600" />}
              className="border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300"
            >
              Download Multi-Tab Links Excel (.xlsx)
            </Button>
          </div>

          {sheetStatus && (
            <div
              className={`rounded-xl p-3.5 text-xs flex items-start gap-2.5 border ${
                sheetStatus.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
              }`}
            >
              {sheetStatus.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              )}
              <div>
                <p className="font-bold">{sheetStatus.message}</p>
                {sheetStatus.details && <p className="text-[11px] opacity-85 mt-0.5">{sheetStatus.details}</p>}
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Active States & Per-State Links (Dynamic) */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-violet-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Active States &amp; Regional Links ({allStates.length} States)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Add new states anytime here or directly from the Add Trainer dropdown
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Add new state (e.g. Rajasthan)..."
                value={newStateName}
                onChange={(e) => setNewStateName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddState();
                  }
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleAddState}
                icon={<Plus className="w-3.5 h-3.5" />}
                className="bg-violet-600 hover:bg-violet-700 text-white shrink-0"
              >
                Add State
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            {allStates.map((st) => {
              const trainerCount = trainers.filter((t) => t.state === st).length;
              return (
                <div
                  key={st}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-violet-500" />
                      {st}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {trainerCount} trainer{trainerCount !== 1 ? "s" : ""}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="State Google Drive Folder Link"
                      type="url"
                      placeholder={DATAHOUSE_ROOT_FOLDER_URL}
                      value={lookupStateMapValue(settings.driveLinks, st) || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          driveLinks: { ...(settings.driveLinks || {}), [st]: e.target.value },
                        })
                      }
                    />
                    <Input
                      label="Adobe Express Gallery URL"
                      type="url"
                      placeholder="https://new.express.adobe.com/..."
                      value={lookupStateMapValue(settings.stateLinks, st) || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          stateLinks: { ...(settings.stateLinks || {}), [st]: e.target.value },
                        })
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 3: Reminder Schedule & Automation */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col gap-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <Clock className="w-4 h-4 text-amber-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Reminder Schedule (IST)
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Primary Reminder Time"
              type="time"
              value={settings.reminderTimes?.first || "18:00"}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  reminderTimes: { ...settings.reminderTimes, first: e.target.value },
                })
              }
              helperText="Default: 6:00 PM IST (Sends email & push to unsubmitted trainers)"
            />

            <div className="flex flex-col gap-1.5">
              <Input
                label="Secondary Reminder Time"
                type="time"
                disabled={!settings.reminderTimes?.secondEnabled}
                value={settings.reminderTimes?.second || "21:00"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    reminderTimes: {
                      ...settings.reminderTimes,
                      second: e.target.value,
                    },
                  })
                }
                helperText="Optional final reminder (Default: 9:00 PM IST)"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={settings.reminderTimes?.secondEnabled || false}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      reminderTimes: {
                        ...settings.reminderTimes,
                        secondEnabled: e.target.checked,
                      },
                    })
                  }
                  className="rounded text-violet-600 focus:ring-violet-500"
                />
                <span>Enable second reminder at 9:00 PM</span>
              </label>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.emailRemindersEnabled}
                onChange={(e) =>
                  setSettings({ ...settings, emailRemindersEnabled: e.target.checked })
                }
                className="w-4 h-4 rounded text-violet-600 focus:ring-violet-500"
              />
              <span>Send automated No-Reply emails for daily reminders and missed visits</span>
            </label>
          </div>
        </div>

        {/* Section 4: Trainer Access Policy */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col gap-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Trainer Access Policy
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Trainers sign in using the Email / ID and Password issued manually by an administrator from{" "}
            <strong className="text-slate-800 dark:text-slate-200">Trainers Directory</strong>. Upon approval, their State &amp; Trainer folders are automatically organized inside{" "}
            <strong className="text-emerald-700 dark:text-emerald-400">{DATAHOUSE_ROOT_NAME}</strong>.
          </p>
        </div>

        {/* Submit Bar */}
        <div className="flex justify-end pt-2">
          <Button
            size="lg"
            type="submit"
            loading={saving}
            icon={<Save className="w-4 h-4" />}
          >
            Save All Settings
          </Button>
        </div>
      </form>
    </div>
  );
};
