import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MODEL,
  formatApiError,
  LayerName,
  runAnalysisLayer,
} from "./server/analyzeEngine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Never collide with nginx's proxy port (8080); default to 3000 behind nginx
const PORT =
  process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || Number(process.env.DEFAULT_APP_PORT) || 3000;

async function handleLayerRoute(layer: LayerName, req: Request, res: Response) {
  try {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<
      string,
      unknown
    >;
    const result = await runAnalysisLayer(layer, body);
    res.json({ data: result.data, modelVersion: result.modelVersion });
  } catch (err) {
    const { status, error } = formatApiError(err);
    res.status(status).json({ error });
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, model: DEFAULT_MODEL });
  });

  app.post("/api/analyze/layer1", (req, res) => void handleLayerRoute("layer1", req, res));
  app.post("/api/analyze/layer2", (req, res) => void handleLayerRoute("layer2", req, res));
  app.post("/api/analyze/layer3", (req, res) => void handleLayerRoute("layer3", req, res));
  app.post("/api/analyze/layer4", (req, res) => void handleLayerRoute("layer4", req, res));

  // Never let unknown /api/* calls fall through to SPA HTML
  app.all("/api/*", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API route not found." });
  });

  if (process.env.NODE_ENV !== "production") {
    // Keep HMR and file watching disabled in dev behind the preview proxy
    process.env.DISABLE_HMR = "true";
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });

    // Vite 8 @vite/client unconditionally attempts a WebSocket connection unless
    // its transport is replaced; serve a no-op transport so HMR stays silent.
    app.get("/@vite/client", async (req, res, next) => {
      try {
        const result = await vite.transformRequest(req.originalUrl || "/@vite/client");
        if (!result?.code) {
          return next();
        }
        const patched = result.code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          "const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });"
        );
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AI Ethics Case Analyzer server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
