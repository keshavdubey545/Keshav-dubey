import type { IncomingMessage, ServerResponse } from "node:http";
import { DEFAULT_MODEL } from "../server/analyzeEngine.ts";

interface ServerlessResponse extends ServerResponse {
  status?: (code: number) => ServerlessResponse;
  json?: (body: unknown) => void;
}

export default function handler(_req: IncomingMessage, res: ServerlessResponse) {
  const payload = JSON.stringify({
    ok: true,
    model: DEFAULT_MODEL,
    hasApiKey: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"
    ),
  });
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(payload);
}
