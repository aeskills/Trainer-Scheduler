import React, { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Search,
  Plus,
  Check,
  X,
  Edit,
  Trash2,
  MapPin,
  Calendar,
  Download,
  KeyRound,
  Copy,
  RefreshCw,
  FolderOpen,
  FolderPlus,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchAllTrainers,
  getAppSettings,
  addNewStateToSettings,
  adminCreateUserCallable,
  adminUpdateUserCallable,
  adminDeleteUserCallable,
} from "../../services/adminApi";
import { AppSettings, AppUser } from "../../types";
import {
  buildDriveHierarchyPreview,
  collectAvailableStates,
  DATAHOUSE_ROOT_FOLDER_URL,
  lookupStateMapValue,
  normalizeStateName,
} from "../../lib/driveConfig";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { Skeleton } from "../../components/ui/Skeleton";

const ADD_NEW_STATE_SENTINEL = "__ADD_NEW_STATE__";

export const AdminTrainers: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialStatusFilter = searchParams.get("status") || "ALL";

  const [trainers, setTrainers] = useState<AppUser[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter);
  const [stateFilter, setStateFilter] = useState<string>("ALL");
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  // Modals
  const [isAddOpen, setIsAddOpen] = useState<boolean>(false);
  const [isEditOpen, setIsEditOpen] = useState<boolean>(false);
  const [editingTrainer, setEditingTrainer] = useState<AppUser | null>(null);

  // Form states
  const [formName, setFormName] = useState<string>("");
  const [formEmail, setFormEmail] = useState<string>("");
  const [formPassword, setFormPassword] = useState<string>("");
  const [formPhone, setFormPhone] = useState<string>("");
  const [formState, setFormState] = useState<string>("Uttar Pradesh");
  const [isAddingNewState, setIsAddingNewState] = useState<boolean>(false);
  const [newStateInput, setNewStateInput] = useState<string>("");
  const [formRole, setFormRole] = useState<"trainer" | "admin">("trainer");
  const [formStatus, setFormStatus] = useState<any>("Approved");
  const [passwordTouched, setPasswordTouched] = useState<boolean>(false);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [list, appSettings] = await Promise.all([fetchAllTrainers(), getAppSettings()]);
      setTrainers(list);
      setSettings(appSettings);
    } catch (err) {
      console.error("Error loading trainers:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // All states from settings + existing trainers (Uttar Pradesh, Delhi, Uttarakhand, Goa + any custom states)
  const availableStates = useMemo(
    () =>
      collectAvailableStates(
        settings?.states,
        trainers.map((t) => t.state)
      ),
    [settings?.states, trainers]
  );

  // Effective state preview (either chosen existing state or the typed new state)
  const effectiveFormState = useMemo(() => {
    if (isAddingNewState && newStateInput.trim()) {
      return normalizeStateName(newStateInput);
    }
    return normalizeStateName(formState);
  }, [isAddingNewState, newStateInput, formState]);

  const handleStateSelectChange = (val: string) => {
    if (val === ADD_NEW_STATE_SENTINEL) {
      setIsAddingNewState(true);
      setNewStateInput("");
    } else {
      setIsAddingNewState(false);
      setNewStateInput("");
      setFormState(val);
    }
  };

  const handleConfirmInlineNewState = async () => {
    const trimmed = newStateInput.trim();
    if (!trimmed) {
      setFormError("Please enter a state name (e.g. Rajasthan, Maharashtra, Bihar).");
      return;
    }
    setFormError(null);
    const canonical = await addNewStateToSettings(trimmed);
    const updatedSettings = await getAppSettings();
    setSettings(updatedSettings);
    setFormState(canonical);
    setIsAddingNewState(false);
    setNewStateInput("");
    toast.success(`Added new state "${canonical}" — ready to assign & auto-create in Drive.`);
  };

  const handleApprove = async (trainer: AppUser) => {
    try {
      const res = await adminUpdateUserCallable({ uid: trainer.uid, status: "Approved" });
      await loadData(true);
      if (res.driveResult?.ok) {
        toast.success(
          `Approved ${trainer.name}! Auto-created Drive folder: ${res.driveResult.hierarchy || `${trainer.state} / ${trainer.name}`}`
        );
      } else {
        toast.success(
          `Approved ${trainer.name}! Folder path ready: ${buildDriveHierarchyPreview({
            state: trainer.state,
            trainerName: trainer.name,
          })}`
        );
      }
    } catch (err: any) {
      toast.error("Approve failed: " + err.message);
    }
  };

  const handleReject = async (trainer: AppUser) => {
    if (!confirm(`Are you sure you want to reject ${trainer.name}?`)) return;
    try {
      await adminUpdateUserCallable({ uid: trainer.uid, status: "Rejected" });
      setTrainers((prev) =>
        prev.map((t) => (t.uid === trainer.uid ? { ...t, status: "Rejected" } : t))
      );
    } catch (err: any) {
      toast.error("Reject failed: " + err.message);
    }
  };

  const handleDelete = async (trainer: AppUser) => {
    if (!confirm(`Are you sure you want to completely delete ${trainer.name} (${trainer.email})?`)) return;
    try {
      await adminDeleteUserCallable(trainer.uid, true);
      setTrainers((prev) => prev.filter((t) => t.uid !== trainer.uid));
    } catch (err: any) {
      toast.error("Delete failed: " + err.message);
    }
  };

  // Open Edit Modal
  const openEditModal = (t: AppUser) => {
    setEditingTrainer(t);
    setFormName(t.name);
    setFormEmail(t.email);
    setFormPassword(t.password || `${t.name.toLowerCase().replace(/[^a-z0-9]/g, "")}123`);
    setFormPhone(t.phone || "");
    setFormState(normalizeStateName(t.state || "Uttar Pradesh"));
    setIsAddingNewState(false);
    setNewStateInput("");
    setFormRole(t.role);
    setFormStatus(t.status);
    setFormError(null);
    setIsEditOpen(true);
  };

  // Resolve final state (saving new inline state if Admin typed one and clicked Submit directly)
  const resolveFinalFormState = async (): Promise<string> => {
    if (isAddingNewState) {
      const trimmed = newStateInput.trim();
      if (!trimmed) {
        throw new Error("Please enter the new state name before saving.");
      }
      return await addNewStateToSettings(trimmed);
    }
    return normalizeStateName(formState);
  };

  // Save Edit (including updating registered email, password, state & auto-provisioning Drive folder if Approved)
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrainer) return;

    setActionLoading(true);
    setFormError(null);

    try {
      const finalState = await resolveFinalFormState();
      const res = await adminUpdateUserCallable({
        uid: editingTrainer.uid,
        name: formName.trim(),
        email: formEmail.trim().toLowerCase(),
        password: formPassword.trim() || undefined,
        phone: formPhone.trim(),
        state: finalState,
        role: formRole,
        status: formStatus,
      });

      await loadData(true);
      setIsEditOpen(false);

      if (res.driveResult?.ok) {
        toast.success(`Updated ${formName.trim()} & synced Drive folder: ${res.driveResult.hierarchy}`);
      } else {
        toast.success(`Updated trainer ${formName.trim()} (${finalState})`);
      }
    } catch (err: any) {
      setFormError(err.message || "Failed to update trainer");
    } finally {
      setActionLoading(false);
    }
  };

  // Create New User (Trainer or Admin) with custom Password & State (including + Add New State)
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setFormError(null);

    const generatedPass =
      formPassword.trim() || `${formName.toLowerCase().replace(/[^a-z0-9]/g, "")}123`;

    try {
      const finalState = await resolveFinalFormState();
      const res = await adminCreateUserCallable({
        name: formName.trim(),
        email: formEmail.trim().toLowerCase(),
        password: generatedPass,
        phone: formPhone.trim(),
        state: finalState,
        role: formRole,
        status: formStatus,
      });

      await loadData(true);
      setIsAddOpen(false);

      if (formStatus === "Approved" && res.driveResult?.ok) {
        toast.success(
          `Trainer "${formName.trim()}" added (${finalState}) & Drive folder created: ${res.driveResult.hierarchy}`
        );
      } else if (formStatus === "Pending") {
        toast.success(
          `Trainer "${formName.trim()}" added as Pending (${finalState}). Drive folders will be created automatically once Approved.`
        );
      } else {
        toast.success(
          `Trainer "${formName.trim()}" added (${finalState})! Login ID: ${formEmail.trim().toLowerCase()} | Password: ${generatedPass}`
        );
      }
    } catch (err: any) {
      setFormError(err.message || "Failed to create user");
    } finally {
      setActionLoading(false);
    }
  };

  // Download all trainers credentials in one click
  const handleDownloadCredentials = () => {
    const headers = ["Trainer Name", "Email / Login ID", "Password", "State", "Phone", "Status", "Drive Folder"];
    const rows = trainers.map((t) => [
      `"${(t.name || "").replace(/"/g, '""')}"`,
      `"${(t.email || "").replace(/"/g, '""')}"`,
      `"${(t.password || `${(t.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`).replace(/"/g, '""')}"`,
      `"${normalizeStateName(t.state).replace(/"/g, '""')}"`,
      `"${(t.phone || "").replace(/"/g, '""')}"`,
      `"${(t.status || "").replace(/"/g, '""')}"`,
      `"${(t.driveFolderUrl || lookupStateMapValue(settings?.driveLinks, t.state) || DATAHOUSE_ROOT_FOLDER_URL).replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `TrainerPlan_Credentials_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const generateAutoPassword = (name: string) => {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    return clean ? `${clean}123` : "trainer123";
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trainers.filter((t) => {
      const matchesSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        normalizeStateName(t.state).toLowerCase().includes(q) ||
        (t.phone && t.phone.includes(q));

      const matchesStatus = statusFilter === "ALL" || t.status === statusFilter;
      const matchesState =
        stateFilter === "ALL" || normalizeStateName(t.state) === normalizeStateName(stateFilter);

      return matchesSearch && matchesStatus && matchesState;
    });
  }, [trainers, search, statusFilter, stateFilter]);

  /** Reusable State + Status paired row with "+ Add New State..." inline creation & live Drive preview */
  const renderStateAndStatusSection = (isAddMode: boolean) => (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Assigned State
          </label>
          <select
            value={isAddingNewState ? ADD_NEW_STATE_SENTINEL : formState}
            onChange={(e) => handleStateSelectChange(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
          >
            {availableStates.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
            <option value={ADD_NEW_STATE_SENTINEL}>+ Add New State...</option>
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Approval Status
          </label>
          <select
            value={formStatus}
            onChange={(e: any) => setFormStatus(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
          >
            <option value="Approved">Approved</option>
            <option value="Pending">Pending</option>
            {!isAddMode && <option value="Rejected">Rejected</option>}
            {!isAddMode && <option value="Deactivated">Deactivated</option>}
          </select>
        </div>
      </div>

      {isAddingNewState && (
        <div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/30 p-3 flex flex-col gap-2 animate-fadeIn">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-violet-800 dark:text-violet-300 flex items-center gap-1.5">
              <FolderPlus className="w-3.5 h-3.5" />
              New State Folder Name
            </span>
            <button
              type="button"
              onClick={() => {
                setIsAddingNewState(false);
                setNewStateInput("");
              }}
              className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="e.g. Rajasthan, Maharashtra, Bihar..."
              value={newStateInput}
              onChange={(e) => setNewStateInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleConfirmInlineNewState();
                }
              }}
              className="flex-1 rounded-lg border border-violet-300 dark:border-violet-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmInlineNewState}
              className="bg-violet-600 hover:bg-violet-700 text-white shrink-0"
            >
              Add State
            </Button>
          </div>
        </div>
      )}

      {/* Compact Drive Datahouse Auto-Provision Preview */}
      {formRole === "trainer" && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <FolderOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              {formStatus === "Approved"
                ? "Auto-Provisioned Drive Folder (on save):"
                : "Drive Folder (created automatically after Approval):"}
            </span>
          </div>
          <p className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5 break-all">
            {buildDriveHierarchyPreview({
              state: effectiveFormState,
              trainerName: formName.trim() || "{Trainer Name}",
            })}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Trainers Directory</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Create field trainers, add new states, issue credentials, and auto-provision Datahouse Drive folders upon approval
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <a
            href={settings?.datahouseRootUrl || DATAHOUSE_ROOT_FOLDER_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
          >
            <FolderOpen className="w-4 h-4 text-emerald-600" />
            <span>Open Datahouse Drive</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>

          <Button
            variant="outline"
            size="md"
            onClick={handleDownloadCredentials}
            icon={<Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
            className="border-emerald-200 text-emerald-700 bg-emerald-50/50 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 font-semibold"
          >
            Download ID/Pass (CSV)
          </Button>

          <Button
            size="md"
            onClick={() => {
              setFormName("");
              setFormEmail("");
              setFormPassword("");
              setFormPhone("");
              setFormState(availableStates[0] || "Uttar Pradesh");
              setIsAddingNewState(false);
              setNewStateInput("");
              setFormRole("trainer");
              setFormStatus("Approved");
              setPasswordTouched(false);
              setFormError(null);
              setIsAddOpen(true);
            }}
            icon={<Plus className="w-4 h-4" />}
            className="bg-violet-600 hover:bg-violet-700 text-white font-semibold shadow-sm"
          >
            Add New Trainer
          </Button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="w-full sm:w-80">
          <Input
            placeholder="Search by name, state, email, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search className="w-4 h-4" />}
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 shadow-sm"
          >
            <option value="ALL">All Statuses</option>
            <option value="Approved">Approved</option>
            <option value="Pending">Pending</option>
            <option value="Rejected">Rejected</option>
            <option value="Deactivated">Deactivated</option>
          </select>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 shadow-sm"
          >
            <option value="ALL">All States ({availableStates.length})</option>
            {availableStates.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Trainers Table */}
      {loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">
                  <th className="py-3.5 px-4">Trainer</th>
                  <th className="py-3.5 px-4">Login Password</th>
                  <th className="py-3.5 px-4">State</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No trainers found matching your filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((t) => {
                    const pass =
                      t.password ||
                      `${(t.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`;
                    const trainerState = normalizeStateName(t.state);
                    const folderUrl =
                      t.driveFolderUrl ||
                      lookupStateMapValue(settings?.driveLinks, trainerState) ||
                      settings?.datahouseRootUrl ||
                      DATAHOUSE_ROOT_FOLDER_URL;
                    return (
                      <tr key={t.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 dark:text-white text-sm">{t.name}</div>
                          <div className="text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                            <span className="font-mono text-[11px] text-violet-700 dark:text-violet-300 font-medium">
                              {t.email}
                            </span>
                            {t.phone && <span>• {t.phone}</span>}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="inline-flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200/60 dark:border-slate-700/60">
                            <KeyRound className="w-3 h-3 text-violet-500 shrink-0" />
                            <span className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                              {pass}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(`Login ID: ${t.email}\nPassword: ${pass}`);
                                setCopiedUid(t.uid);
                                toast.success(`Copied ID & password for ${t.name}`);
                                setTimeout(() => setCopiedUid(null), 2000);
                              }}
                              title="Copy ID & password"
                              className="text-slate-400 hover:text-violet-600 transition-colors ml-1 p-0.5"
                            >
                              {copiedUid === t.uid ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {trainerState}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <Badge status={t.status} size="sm" />
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {t.status === "Pending" && (
                              <>
                                <button
                                  onClick={() => handleApprove(t)}
                                  title="Approve trainer & auto-create Drive folders"
                                  className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-400 transition-colors"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleReject(t)}
                                  title="Reject registration"
                                  className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-400 transition-colors"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <a
                              href={folderUrl}
                              target="_blank"
                              rel="noreferrer"
                              title={
                                t.driveFolderUrl
                                  ? `Open ${t.name}'s Drive Folder (${trainerState} / ${t.name})`
                                  : `Open Datahouse Drive (${trainerState} / ${t.name})`
                              }
                              className={`p-1.5 rounded-lg transition-colors ${
                                t.driveFolderUrl
                                  ? "text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                  : "text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                              }`}
                            >
                              <FolderOpen className="w-4 h-4" />
                            </a>
                            <Link
                              to={`/admin/calendar?trainerId=${t.uid}`}
                              title="View Trainer Calendar"
                              className="p-1.5 rounded-lg text-violet-600 hover:text-violet-700 hover:bg-violet-50 dark:hover:bg-violet-950/40 transition-colors"
                            >
                              <Calendar className="w-4 h-4" />
                            </Link>
                            <button
                              onClick={() => openEditModal(t)}
                              title="Edit details & password"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDelete(t)}
                              title="Delete trainer"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title="Edit Trainer Details & Password"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveEdit} className="flex flex-col gap-3.5">
          {formError && (
            <p className="text-xs text-rose-600 bg-rose-50 p-2.5 rounded-xl font-medium">{formError}</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Full Name"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
            <Input
              label="Mobile Number"
              type="tel"
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Login Email / ID"
              type="email"
              required
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setFormPassword(generateAutoPassword(formName))}
                  className="text-[11px] font-bold text-violet-600 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Auto
                </button>
              </div>
              <Input
                required
                placeholder="e.g. sachin123"
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                icon={<KeyRound className="w-4 h-4 text-violet-400" />}
              />
            </div>
          </div>

          {renderStateAndStatusSection(false)}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="ghost" size="md" type="button" onClick={() => setIsEditOpen(false)}>
              Cancel
            </Button>
            <Button size="md" type="submit" loading={actionLoading}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Add New Trainer"
        maxWidth="lg"
      >
        <form onSubmit={handleCreateUser} className="flex flex-col gap-3.5">
          {formError && (
            <p className="text-xs text-rose-600 bg-rose-50 p-2.5 rounded-xl font-medium">{formError}</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Full Name"
              required
              placeholder="e.g. Varun Sharma"
              value={formName}
              onChange={(e) => {
                setFormName(e.target.value);
                if (!passwordTouched) {
                  setFormPassword(generateAutoPassword(e.target.value));
                }
              }}
            />
            <Input
              label="Mobile Number"
              type="tel"
              placeholder="9876543210"
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Login Email Address"
              type="email"
              required
              placeholder="trainer@gmail.com"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPasswordTouched(false);
                    setFormPassword(generateAutoPassword(formName));
                  }}
                  className="text-[11px] font-bold text-violet-600 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Auto
                </button>
              </div>
              <Input
                required
                placeholder="e.g. varun123"
                value={formPassword}
                onChange={(e) => {
                  setPasswordTouched(true);
                  setFormPassword(e.target.value);
                }}
                icon={<KeyRound className="w-4 h-4 text-violet-400" />}
              />
            </div>
          </div>

          {renderStateAndStatusSection(true)}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="ghost" size="md" type="button" onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button size="md" type="submit" loading={actionLoading} className="bg-violet-600 hover:bg-violet-700 text-white font-semibold">
              Create Trainer
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
