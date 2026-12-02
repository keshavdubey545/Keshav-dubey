import type { IncomingMessage, ServerResponse } from "node:http";
import {
  formatApiError,
  LayerName,
  runAnalysisLayer,
} from "../../server/analyzeEngine.ts";

interface VercelRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

const VALID_LAYERS = new Set<LayerName>(["layer1", "layer2", "layer3", "layer4"]);

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object") {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === "string" && req.body.trim()) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 1024 * 1024;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw Object.assign(new Error("Request payload exceeds 1MB limit."), { statusCode: 413 });
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function resolveLayer(req: VercelRequest): LayerName | null {
  const queryLayer = Array.isArray(req.query?.layer) ? req.query?.layer[0] : req.query?.layer;
  if (queryLayer && VALID_LAYERS.has(queryLayer as LayerName)) {
    return queryLayer as LayerName;
  }
  const urlPath = (req.url || "").split("?")[0];
  const segment = urlPath.split("/").filter(Boolean).pop();
  if (segment && VALID_LAYERS.has(segment as LayerName)) {
    return segment as LayerName;
  }
  return null;
}

export default async function handler(req: VercelRequest, res: ServerResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    sendJson(res, 405, { error: "Method not allowed. Use POST." });
    return;
  }

  const layer = resolveLayer(req);
  if (!layer) {
    sendJson(res, 404, { error: "Unknown analysis layer." });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const result = await runAnalysisLayer(layer, body);
    sendJson(res, 200, { data: result.data, modelVersion: result.modelVersion });
  } catch (err) {
    const { status, error } = formatApiError(err);
    sendJson(res, status, { error });
  }
}
