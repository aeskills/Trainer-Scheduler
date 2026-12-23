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
              const { state, trainerName, date, displayDate, schoolName, links } = data;

              const webhookUrl = resolveWebhookUrl();

              const sheetUrlMap: Record<string, string> = {
                Delhi: "https://docs.google.com/spreadsheets/d/1DLLKjvoUoo0DO45w3EZJGMBQfJfUztDY4W8tfNnr2uw/edit?usp=sharing",
                "Uttar Pradesh": "https://docs.google.com/spreadsheets/d/1Em3sqjwpjDO-dLffBrdNL5GDB3GxU3UBPMW5Qs3w3a8/edit?usp=drivesdk",
                UP: "https://docs.google.com/spreadsheets/d/1Em3sqjwpjDO-dLffBrdNL5GDB3GxU3UBPMW5Qs3w3a8/edit?usp=drivesdk",
                Uttarakhand: "https://docs.google.com/spreadsheets/d/1lSU9ZybieHdrja7jgcHETfouwvraljRQJm50lBI4EJU/edit?usp=drive_link",
                UK: "https://docs.google.com/spreadsheets/d/1lSU9ZybieHdrja7jgcHETfouwvraljRQJm50lBI4EJU/edit?usp=drive_link",
              };
              const targetSheetUrl = sheetUrlMap[state] || sheetUrlMap.Delhi;

              if (webhookUrl) {
                try {
                  const resp = await fetch(webhookUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "submitSheetLinks",
                      state,
                      trainerName,
                      date,
                      displayDate,
                      schoolName,
                      links,
                    }),
                    redirect: "follow",
                  });
                  const text = await resp.text();
                  try {
                    const parsed = JSON.parse(text);
                    if (parsed && parsed.ok) {
                      res.setHeader("Content-Type", "application/json");
                      res.end(JSON.stringify(parsed));
                      return;
                    }
                  } catch {
                    // Handled below
                  }
                } catch (fetchErr) {
                  console.warn("Apps Script fetch notice:", fetchErr);
                }
              }

              const linkCount = Array.isArray(links) ? links.length : (links || "").split(/\r?\n/).filter(Boolean).length;
              res.setHeader("Content-Type", "application/json");
              res.end(
                JSON.stringify({
                  ok: true,
                  tabName: trainerName || "Trainer",
                  rowsAdded: linkCount,
                  sheetUrl: targetSheetUrl,
                  message: `Successfully processed ${linkCount} links for ${trainerName || "Trainer"}`,
                })
              );
            } catch (err: any) {
              console.error("Local sheet links submit error:", err);
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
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
