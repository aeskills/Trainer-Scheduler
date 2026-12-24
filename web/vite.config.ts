import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";
import fs from "node:fs";
import path from "node:path";

function localDevApiPlugin() {
  const DATAHOUSE_ROOT_ID = "1Yup-XHNEFQ8k_1PMLJmj_qmckn27pI0a";
  const DEFAULT_WEBHOOK_URL =
    "https://script.google.com/macros/s/AKfycbwWuynLIUZThrjRtkf0dVR0SNRQKtIW3J1g6jweR5YTYGiUyBUWPQ1UnPX4AbNB4ckSAA/exec";

  const readSavedSettings = () => {
    try {
      const settingsPath = path.resolve(__dirname, ".data", "settings.json");
      if (fs.existsSync(settingsPath)) {
        return JSON.parse(fs.readFileSync(settingsPath, "utf-8") || "{}");
      }
    } catch {}
    return {};
  };

  const resolveWebhookUrl = (overrideUrl?: string) => {
    if (overrideUrl && overrideUrl.trim()) return overrideUrl.trim();
    const saved = readSavedSettings();
    if (saved?.driveWebhookUrl && String(saved.driveWebhookUrl).trim()) {
      return String(saved.driveWebhookUrl).trim();
    }
    let webhookUrl = process.env.GOOGLE_DRIVE_WEBHOOK_URL || "";
    if (!webhookUrl) {
      try {
        const envPath = path.resolve(__dirname, ".env.development.local");
        if (fs.existsSync(envPath)) {
          const content = fs.readFileSync(envPath, "utf-8");
          const match = content.match(/GOOGLE_DRIVE_WEBHOOK_URL\s*=\s*(.+)/);
          if (match) webhookUrl = match[1].trim().replace(/['"]/g, "");
        }
      } catch {}
    }
    return webhookUrl || DEFAULT_WEBHOOK_URL;
  };

  return {
    name: "local-dev-api",
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: any) => {
        if (req.url === "/api/upload-live-drive" && req.method === "POST") {
          let body = "";
          req.on("data", (chunk: any) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body || "{}");
              const {
                fileName,
                mimeType,
                base64,
                state,
                trainerName,
                date,
                schoolName,
                category,
                extraIndex,
                rootFolderId,
                webhookUrl: payloadWebhook,
              } = data;

              const webhookUrl = resolveWebhookUrl(payloadWebhook);
              const saved = readSavedSettings();
              const targetRootId = rootFolderId || saved?.datahouseRootFolderId || DATAHOUSE_ROOT_ID;

              if (webhookUrl) {
                const resp = await fetch(webhookUrl, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "uploadPhoto",
                    rootFolderId: targetRootId,
                    fileName,
                    mimeType,
                    base64,
                    state,
                    trainerName,
                    date,
                    schoolName,
                    category,
                    extraIndex,
                  }),
                  redirect: "follow",
                });
                const result = await resp.json();
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(result));
                return;
              }

              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  ok: false,
                  reason: "DRIVE_NOT_CONFIGURED",
                  rootFolderId: targetRootId,
                  message: "Configure Drive Webhook URL in Admin Settings or web/.env.development.local",
                })
              );
            } catch (err: any) {
              console.error("Local drive upload error:", err);
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
        } else if (req.url === "/api/provision-drive-folder" && req.method === "POST") {
          let body = "";
          req.on("data", (chunk: any) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body || "{}");
              const webhookUrl = resolveWebhookUrl(data.webhookUrl);
              const saved = readSavedSettings();
              const targetRootId = data.rootFolderId || saved?.datahouseRootFolderId || DATAHOUSE_ROOT_ID;

              if (!webhookUrl) {
                res.setHeader("Content-Type", "application/json");
                res.end(
                  JSON.stringify({
                    ok: false,
                    reason: "DRIVE_NOT_CONFIGURED",
                    rootFolderId: targetRootId,
                    message: "No Drive Webhook URL configured yet.",
                  })
                );
                return;
              }

              if (data.action === "testConnection") {
                const sep = webhookUrl.includes("?") ? "&" : "?";
                const resp = await fetch(`${webhookUrl}${sep}rootFolderId=${encodeURIComponent(targetRootId)}`, {
                  method: "GET",
                  redirect: "follow",
                });
                const result = await resp.json();
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(result));
                return;
              }

              const resp = await fetch(webhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  ...data,
                  action: data.action || "provisionTrainer",
                  rootFolderId: targetRootId,
                }),
                redirect: "follow",
              });
              const result = await resp.json();
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(result));
            } catch (err: any) {
              console.error("Drive folder provision error:", err);
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
        } else if (req.url === "/api/delete-live-drive" && req.method === "POST") {
          let body = "";
          req.on("data", (chunk: any) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body || "{}");
              const webhookUrl = resolveWebhookUrl(data.webhookUrl);
              if (!webhookUrl || !data.fileId) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true, skipped: true }));
                return;
              }
              const resp = await fetch(webhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "deletePhoto", fileId: data.fileId }),
                redirect: "follow",
              });
              const result = await resp.json();
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(result));
            } catch (err: any) {
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
        } else if (req.url === "/api/store-settings") {
          const dataDir = path.resolve(__dirname, ".data");
          const settingsFile = path.resolve(dataDir, "settings.json");

          if (req.method === "GET") {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(readSavedSettings()));
            return;
          }

          if (req.method === "POST") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const payload = JSON.parse(body || "{}");
                if (!fs.existsSync(dataDir)) {
                  fs.mkdirSync(dataDir, { recursive: true });
                }
                const merged = { ...readSavedSettings(), ...payload };
                fs.writeFileSync(settingsFile, JSON.stringify(merged, null, 2), "utf-8");
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          next();
        } else if (req.url === "/api/submit-sheet-links" && req.method === "POST") {
          let body = "";
          req.on("data", (chunk: any) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body || "{}");
              const {
                state,
                trainerId,
                trainerName,
                date,
                displayDate,
                timestamp,
                visitId,
                schoolId,
                schoolName,
                exportLinks,
                links,
                rawText,
                sheetId,
                rootFolderId,
                webhookUrl: payloadWebhook,
              } = data;

              const saved = readSavedSettings();
              const webhookUrl = resolveWebhookUrl(payloadWebhook);
              const targetRootId = rootFolderId || saved?.datahouseRootFolderId || DATAHOUSE_ROOT_ID;
              const targetSheetId = sheetId || saved?.exportLinksSheetId || "";

              // Bifurcate URLs server-side too so local log & Apps Script always receive single clean URLs
              const rawSource = [
                Array.isArray(exportLinks) ? exportLinks.join("\n") : "",
                Array.isArray(links) ? links.join("\n") : typeof links === "string" ? links : "",
                typeof rawText === "string" ? rawText : "",
              ]
                .filter(Boolean)
                .join("\n");

              const separated = rawSource
                .replace(/(https?:\/\/)/gi, " $1")
                .replace(/([,;)\]}])((?:www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/))/gi, "$1 $2");
              const matches =
                separated.match(
                  /(?:https?:\/\/|www\.|(?:new\.)?express\.adobe\.com\/|adobe\.ly\/)[^\s<>"'`,;|]+/gi
                ) || [];
              const seen = new Set<string>();
              const cleanLinks: string[] = [];
              for (const m of matches) {
                let u = m
                  .trim()
                  .replace(/^[([{"'<]+/, "")
                  .replace(/[)\]}"'>.,;:!?]+$/g, "");
                if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
                if (u.length < 10 || !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(u)) continue;
                const k = u.replace(/\/+$/, "");
                if (!seen.has(k)) {
                  seen.add(k);
                  cleanLinks.push(u);
                }
              }

              const now = new Date();
              const ist = new Date(now.getTime() + now.getTimezoneOffset() * 60000 + 330 * 60000);
              const dd = String(ist.getDate()).padStart(2, "0");
              const mm = String(ist.getMonth() + 1).padStart(2, "0");
              const yyyy = ist.getFullYear();
              const h24 = ist.getHours();
              const ampm = h24 >= 12 ? "PM" : "AM";
              const h12 = String(h24 % 12 || 12).padStart(2, "0");
              const min = String(ist.getMinutes()).padStart(2, "0");
              const sec = String(ist.getSeconds()).padStart(2, "0");
              const finalTimestamp =
                (timestamp || "").toString().trim() || `${dd}/${mm}/${yyyy}, ${h12}:${min}:${sec} ${ampm}`;

              let finalDate = (displayDate || date || "").toString().trim();
              const isoDate = finalDate.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
              if (isoDate) {
                finalDate = `${isoDate[3].padStart(2, "0")}/${isoDate[2].padStart(2, "0")}/${isoDate[1]}`;
              } else if (!finalDate) {
                finalDate = `${dd}/${mm}/${yyyy}`;
              }

              // Persist row-wise backup locally in .data/exportLinks.json
              try {
                const dataDir = path.resolve(__dirname, ".data");
                const linksLogFile = path.resolve(dataDir, "exportLinks.json");
                if (!fs.existsSync(dataDir)) {
                  fs.mkdirSync(dataDir, { recursive: true });
                }
                let existingRows: any[] = [];
                if (fs.existsSync(linksLogFile)) {
                  const parsedLog = JSON.parse(fs.readFileSync(linksLogFile, "utf-8") || "[]");
                  if (Array.isArray(parsedLog)) existingRows = parsedLog;
                }
                for (const lnk of cleanLinks) {
                  existingRows.push({
                    timestamp: finalTimestamp,
                    date: finalDate,
                    schoolName: schoolName || "School",
                    link: lnk,
                    trainerName: trainerName || "Trainer",
                    trainerId: trainerId || "",
                    visitId: visitId || "",
                    schoolId: schoolId || "",
                  });
                }
                fs.writeFileSync(linksLogFile, JSON.stringify(existingRows, null, 2), "utf-8");
              } catch (logErr) {
                console.warn("Local exportLinks.json write warning:", logErr);
              }

              // Forward live to Apps Script (uses `exportLinks` so older Apps Script never pollutes legacy state sheets)
              if (webhookUrl) {
                try {
                  const resp = await fetch(webhookUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "submitSchoolExportLinks",
                      rootFolderId: targetRootId,
                      sheetId: targetSheetId,
                      state,
                      trainerName,
                      date,
                      displayDate: finalDate,
                      timestamp: finalTimestamp,
                      schoolName,
                      exportLinks: cleanLinks,
                    }),
                    redirect: "follow",
                  });
                  const text = await resp.text();
                  try {
                    const parsed = JSON.parse(text);
                    if (parsed && parsed.ok && parsed.schemaVersion === 2) {
                      // Auto-cache newly created Export Links Google Sheet ID & URL into .data/settings.json
                      if (parsed.sheetId && parsed.sheetUrl) {
                        try {
                          const dataDir = path.resolve(__dirname, ".data");
                          const settingsFile = path.resolve(dataDir, "settings.json");
                          if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
                          const merged = {
                            ...readSavedSettings(),
                            exportLinksSheetId: parsed.sheetId,
                            exportLinksSheetUrl: parsed.sheetUrl,
                          };
                          fs.writeFileSync(settingsFile, JSON.stringify(merged, null, 2), "utf-8");
                        } catch {}
                      }
                      res.setHeader("Content-Type", "application/json");
                      res.end(JSON.stringify(parsed));
                      return;
                    }
                  } catch {
                    // Handled below
                  }
                } catch (fetchErr) {
                  console.warn("Apps Script export links fetch notice:", fetchErr);
                }
              }

              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  ok: true,
                  syncedToGoogleSheet: false,
                  sheetId: targetSheetId || undefined,
                  sheetUrl: saved?.exportLinksSheetUrl || undefined,
                  tabName: trainerName || "Trainer",
                  timestamp: finalTimestamp,
                  date: finalDate,
                  schoolName: schoolName || "School",
                  rowsAdded: cleanLinks.length,
                  links: cleanLinks,
                  warning:
                    "Saved locally. Redeploy updated scripts/google-drive-webhook.gs to sync live to the unified Export Links Google Sheet.",
                })
              );
            } catch (err: any) {
              console.error("Local sheet links submit error:", err);
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
        } else if (req.url === "/api/provision-export-sheet" && req.method === "POST") {
          let body = "";
          req.on("data", (chunk: any) => {
            body += chunk;
          });
          req.on("end", async () => {
            try {
              const data = JSON.parse(body || "{}");
              const saved = readSavedSettings();
              const webhookUrl = resolveWebhookUrl(data.webhookUrl);
              const targetRootId = data.rootFolderId || saved?.datahouseRootFolderId || DATAHOUSE_ROOT_ID;
              const targetSheetId = data.sheetId || saved?.exportLinksSheetId || "";

              if (!webhookUrl) {
                res.setHeader("Content-Type", "application/json");
                res.end(
                  JSON.stringify({
                    ok: false,
                    reason: "DRIVE_NOT_CONFIGURED",
                    message: "Configure the Google Apps Script Webhook URL in Admin Settings first.",
                  })
                );
                return;
              }

              const resp = await fetch(webhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "provisionExportLinksSheet",
                  rootFolderId: targetRootId,
                  sheetId: targetSheetId,
                  trainers: Array.isArray(data.trainers) ? data.trainers : [],
                }),
                redirect: "follow",
              });
              const text = await resp.text();
              let parsed: any = null;
              try {
                parsed = JSON.parse(text);
              } catch {
                parsed = { ok: false, error: "Invalid JSON response from Apps Script webhook." };
              }

              if (parsed?.ok && parsed?.schemaVersion === 2 && parsed.sheetId && parsed.sheetUrl) {
                try {
                  const dataDir = path.resolve(__dirname, ".data");
                  const settingsFile = path.resolve(dataDir, "settings.json");
                  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
                  const merged = {
                    ...readSavedSettings(),
                    exportLinksSheetId: parsed.sheetId,
                    exportLinksSheetUrl: parsed.sheetUrl,
                  };
                  fs.writeFileSync(settingsFile, JSON.stringify(merged, null, 2), "utf-8");
                } catch {}
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(parsed));
                return;
              }

              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  ok: false,
                  error:
                    parsed?.error ||
                    "Your deployed Google Apps Script needs to be updated with the latest scripts/google-drive-webhook.gs (and re-deployed as a New Version with Sheets access).",
                })
              );
            } catch (err: any) {
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
        } else if (req.url === "/api/export-links-log" && req.method === "GET") {
          const linksLogFile = path.resolve(__dirname, ".data", "exportLinks.json");
          let rows: any[] = [];
          try {
            if (fs.existsSync(linksLogFile)) {
              const parsed = JSON.parse(fs.readFileSync(linksLogFile, "utf-8") || "[]");
              if (Array.isArray(parsed)) rows = parsed;
            }
          } catch {}
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(rows));
          return;
        } else if (req.url === "/api/custom-trainers") {
          // Persist runtime custom trainers outside src/ so adding/editing trainers NEVER triggers a Vite HMR reload storm
          const dataDir = path.resolve(__dirname, ".data");
          const filePath = path.resolve(dataDir, "customTrainers.json");
          const seedPath = path.resolve(__dirname, "src/lib/customTrainers.json");

          const readCustomTrainers = () => {
            try {
              if (fs.existsSync(filePath)) {
                return JSON.parse(fs.readFileSync(filePath, "utf-8") || "[]");
              }
              if (fs.existsSync(seedPath)) {
                return JSON.parse(fs.readFileSync(seedPath, "utf-8") || "[]");
              }
            } catch {}
            return [];
          };

          const writeCustomTrainers = (data: any[]) => {
            try {
              if (!fs.existsSync(dataDir)) {
                fs.mkdirSync(dataDir, { recursive: true });
              }
              const json = JSON.stringify(data, null, 2);
              fs.writeFileSync(filePath, json, "utf-8");
              // Also keep src/lib/customTrainers.json synced (ignored by Vite HMR watcher) so localhost trainers deploy cleanly to GitHub Pages
              fs.writeFileSync(seedPath, json, "utf-8");
            } catch (err) {
              console.error("Failed to write customTrainers.json:", err);
            }
          };

          if (req.method === "GET") {
            const list = readCustomTrainers();
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(list));
            return;
          }

          if (req.method === "POST") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const newTrainer = JSON.parse(body || "{}");
                const current = readCustomTrainers();
                const normEmail = (newTrainer.email || "").trim().toLowerCase();
                const uid = newTrainer.uid || (normEmail ? `u_${normEmail.replace(/[^a-z0-9]/g, "_")}` : `u_${Date.now()}`);
                
                const finalTrainer = {
                  ...newTrainer,
                  uid,
                  email: normEmail,
                  password: newTrainer.password || `${(newTrainer.name || "trainer").toLowerCase().replace(/[^a-z0-9]/g, "")}123`,
                  role: newTrainer.role || "trainer",
                  status: newTrainer.status || "Approved",
                  state: newTrainer.state || "UP",
                  schools: newTrainer.schools || [],
                };

                const idx = current.findIndex(
                  (t: any) => t.uid === uid || (normEmail && t.email?.toLowerCase() === normEmail)
                );
                if (idx >= 0) {
                  current[idx] = { ...current[idx], ...finalTrainer };
                } else {
                  current.push(finalTrainer);
                }

                writeCustomTrainers(current);
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true, trainer: finalTrainer }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          if (req.method === "DELETE") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const { uid, email } = JSON.parse(body || "{}");
                const current = readCustomTrainers();
                const normEmail = (email || "").trim().toLowerCase();
                const filtered = current.filter(
                  (t: any) => t.uid !== uid && (!normEmail || t.email?.toLowerCase() !== normEmail)
                );
                writeCustomTrainers(filtered);
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          next();
        } else if (req.url === "/api/store-visits") {
          // Persist visits outside src/ (.data/visits.json) so visits survive restarts/browsers with ZERO HMR reloads
          const dataDir = path.resolve(__dirname, ".data");
          const visitsFile = path.resolve(dataDir, "visits.json");

          const readStore = () => {
            try {
              if (fs.existsSync(visitsFile)) {
                const parsed = JSON.parse(fs.readFileSync(visitsFile, "utf-8") || "{}");
                return {
                  visits: parsed && typeof parsed.visits === "object" && parsed.visits ? parsed.visits : {},
                  deletedVisitIds: Array.isArray(parsed?.deletedVisitIds) ? parsed.deletedVisitIds : [],
                };
              }
            } catch {}
            return { visits: {}, deletedVisitIds: [] as string[] };
          };

          const writeStore = (store: { visits: Record<string, any>; deletedVisitIds: string[] }) => {
            try {
              if (!fs.existsSync(dataDir)) {
                fs.mkdirSync(dataDir, { recursive: true });
              }
              fs.writeFileSync(visitsFile, JSON.stringify(store, null, 2), "utf-8");
            } catch (err) {
              console.error("Failed to write visits.json:", err);
            }
          };

          if (req.method === "GET") {
            const data = readStore();
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(data));
            return;
          }

          if (req.method === "POST") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const payload = JSON.parse(body || "{}");
                const store = readStore();

                if (payload.reset === true) {
                  const empty = { visits: {}, deletedVisitIds: [] as string[] };
                  writeStore(empty);
                  res.setHeader("Content-Type", "application/json");
                  res.end(JSON.stringify({ ok: true }));
                  return;
                }

                if (payload.visit && payload.visit.id) {
                  const v = payload.visit;
                  store.visits[v.id] = { ...(store.visits[v.id] || {}), ...v };
                  store.deletedVisitIds = store.deletedVisitIds.filter((id: string) => id !== v.id);
                } else if (payload.visits && typeof payload.visits === "object") {
                  for (const [id, v] of Object.entries<any>(payload.visits)) {
                    if (!v || !id) continue;
                    const existing = store.visits[id];
                    if (!existing || (v.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
                      store.visits[id] = v;
                    }
                  }
                  if (Array.isArray(payload.deletedVisitIds)) {
                    const delSet = new Set<string>([...store.deletedVisitIds, ...payload.deletedVisitIds]);
                    for (const id of delSet) {
                      if (!payload.visits[id]) delete store.visits[id];
                    }
                    store.deletedVisitIds = Array.from(delSet);
                  }
                }

                writeStore(store);
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          if (req.method === "DELETE") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const { id } = JSON.parse(body || "{}");
                const store = readStore();
                if (id) {
                  delete store.visits[id];
                  if (!store.deletedVisitIds.includes(id)) {
                    store.deletedVisitIds.push(id);
                  }
                  writeStore(store);
                }
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          next();
        } else if (req.url === "/api/weekly-audits") {
          // Persist weekly audited Excel uploads outside src/ (.data/weeklyAudits.json) with ZERO HMR reloads
          const dataDir = path.resolve(__dirname, ".data");
          const auditsFile = path.resolve(dataDir, "weeklyAudits.json");

          const readAudits = () => {
            try {
              if (fs.existsSync(auditsFile)) {
                const parsed = JSON.parse(fs.readFileSync(auditsFile, "utf-8") || "{}");
                return {
                  audits: parsed && typeof parsed.audits === "object" && parsed.audits ? parsed.audits : {},
                  deletedWeekKeys: Array.isArray(parsed?.deletedWeekKeys) ? parsed.deletedWeekKeys : [],
                };
              }
            } catch {}
            return { audits: {}, deletedWeekKeys: [] as string[] };
          };

          const writeAudits = (store: { audits: Record<string, any>; deletedWeekKeys: string[] }) => {
            try {
              if (!fs.existsSync(dataDir)) {
                fs.mkdirSync(dataDir, { recursive: true });
              }
              fs.writeFileSync(auditsFile, JSON.stringify(store, null, 2), "utf-8");
            } catch (err) {
              console.error("Failed to write weeklyAudits.json:", err);
            }
          };

          if (req.method === "GET") {
            const data = readAudits();
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(data));
            return;
          }

          if (req.method === "POST") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const payload = JSON.parse(body || "{}");
                const store = readAudits();

                if (payload.batch && payload.batch.weekKey) {
                  const key = payload.batch.weekKey;
                  store.audits[key] = payload.batch;
                  store.deletedWeekKeys = store.deletedWeekKeys.filter((k: string) => k !== key);
                } else if (payload.audits && typeof payload.audits === "object") {
                  for (const [k, b] of Object.entries<any>(payload.audits)) {
                    if (!b || !k) continue;
                    const existing = store.audits[k];
                    if (!existing || (b.uploadedAt || 0) >= (existing.uploadedAt || 0)) {
                      store.audits[k] = b;
                    }
                  }
                }

                writeAudits(store);
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          if (req.method === "DELETE") {
            let body = "";
            req.on("data", (chunk: any) => { body += chunk; });
            req.on("end", () => {
              try {
                const { weekKey } = JSON.parse(body || "{}");
                const store = readAudits();
                if (weekKey) {
                  delete store.audits[weekKey];
                  if (!store.deletedWeekKeys.includes(weekKey)) {
                    store.deletedWeekKeys.push(weekKey);
                  }
                  writeAudits(store);
                }
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify({ ok: false, error: err.message }));
              }
            });
            return;
          }

          next();
        } else {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || (process.env.NODE_ENV === "production" ? "/Trainer-Scheduler/" : "/"),
  plugins: [
    react(),
    tailwindcss(),
    localDevApiPlugin(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
      injectRegister: false,
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,webmanifest}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      manifest: {
        id: "./",
        name: "TrainerPlan – Field Trainer Scheduler",
        short_name: "TrainerPlan",
        description: "Plan school visits, submit your day's work with photos, and stay on track.",
        start_url: "./",
        scope: "./",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0F0B1E",
        theme_color: "#6D28D9",
        categories: ["productivity", "education"],
        icons: [
          { src: "./icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "./icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "./icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [
          { name: "Today's visit", short_name: "Today", url: "./today", icons: [{ src: "./icons/icon-192.png", sizes: "192x192" }] },
        ],
      },
      devOptions: { enabled: false, type: "module" },
    }),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: ["**/.data/**", "**/src/lib/customTrainers.json"],
    },
  },
  build: {
    target: "es2020",
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          firebase: ["firebase/app", "firebase/auth", "firebase/firestore", "firebase/functions"],
          motion: ["framer-motion"],
          charts: ["recharts"],
          xlsx: ["xlsx"],
        },
      },
    },
  },
});
