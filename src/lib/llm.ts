import { createHash } from "node:crypto";
import { ApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { ConnectorError } from "@/lib/connectors/http";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
const MAX_RETRIES = 2;
const MAX_TRANSIENT_RETRIES = 3;

/** generateContent with backoff on rate limits (429) and overload (503); honours "retry in Ns" hints. */
async function callModel(params: Parameters<typeof ai.models.generateContent>[0]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (e) {
      if (!(e instanceof ApiError) || ![429, 503].includes(e.status) || attempt >= MAX_TRANSIENT_RETRIES) throw e;
      const hint = Number(/retry in ([\d.]+)s/i.exec(e.message)?.[1]);
      const waitMs = Math.min(Number.isFinite(hint) ? hint * 1000 + 500 : 2000 * 2 ** attempt, 60_000);
      console.warn(`[llm] ${e.status}, retrying in ${Math.round(waitMs / 1000)}s (${attempt + 1}/${MAX_TRANSIENT_RETRIES})`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

let cacheDisabled = false;

async function cacheGet(key: string): Promise<unknown | undefined> {
  if (cacheDisabled) return undefined;
  const { data, error } = await createAdminClient()
    .from("llm_cache")
    .select("response")
    .eq("key", key)
    .maybeSingle();
  if (error) {
    // Table missing before Phase 1 migrations, or DB unreachable — fail soft.
    cacheDisabled = true;
    console.warn(`[llm] cache disabled: ${error.message}`);
    return undefined;
  }
  return data?.response;
}

async function cacheSet(key: string, response: unknown) {
  if (cacheDisabled) return;
  const { error } = await createAdminClient()
    .from("llm_cache")
    .upsert({ key, response });
  if (error) console.warn(`[llm] cache write failed: ${error.message}`);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type GenerateJSONOpts<S extends z.ZodType> = {
  system: string;
  prompt: string;
  schema: S;
  cacheKey?: string;
  temperature?: number;
  /** Sent along with the prompt, for PDFs whose text can't be extracted here (scans, unusual fonts). */
  pdf?: Uint8Array;
  /** Count a real model call (not a cache hit) against this bucket; over budget → 429 (AppError). */
  rateLimit?: { bucket: import("@/lib/accounts").Bucket; who: string };
};

export async function generateJSON<S extends z.ZodType>(opts: GenerateJSONOpts<S>): Promise<z.infer<S>> {
  return (await generateJSONWithMeta(opts)).data;
}

/** Same as generateJSON, plus whether the cache was hit and total latency. */
export async function generateJSONWithMeta<S extends z.ZodType>(
  opts: GenerateJSONOpts<S>,
): Promise<{ data: z.infer<S>; cached: boolean; latencyMs: number }> {
  const { system, prompt, schema, temperature = 0.2 } = opts;
  const model = env.GEMINI_MODEL;
  const key = opts.cacheKey ?? sha256(`${model}\n${system}\n${prompt}`);
  const t0 = Date.now();

  const cached = await cacheGet(key);
  if (cached !== undefined) {
    const hit = schema.safeParse(cached);
    if (hit.success) {
      const latencyMs = Date.now() - t0;
      console.info(`[llm] model=${model} cache=hit latency=${latencyMs}ms`);
      return { data: hit.data, cached: true, latencyMs };
    }
  }

  if (opts.rateLimit) await (await import("@/lib/accounts")).limitBucket(opts.rateLimit.bucket, opts.rateLimit.who); // lazy: no api/auth deps at load

  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
  let currentPrompt = prompt;
  let lastError = "";

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const res = await callModel({
      model,
      contents: opts.pdf ? [{ inlineData: { mimeType: "application/pdf", data: Buffer.from(opts.pdf).toString("base64") } }, { text: currentPrompt }] : currentPrompt,
      config: {
        systemInstruction: system,
        temperature,
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema,
      },
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(res.text ?? "");
    } catch {
      lastError = "Response was not valid JSON.";
      currentPrompt = `${prompt}\n\nYour previous response was not valid JSON. Return only JSON matching the schema.`;
      continue;
    }

    const result = schema.safeParse(parsed);
    if (result.success) {
      const latencyMs = Date.now() - t0;
      console.info(`[llm] model=${model} cache=miss attempts=${attempt + 1} latency=${latencyMs}ms`);
      await cacheSet(key, result.data);
      return { data: result.data, cached: false, latencyMs };
    }
    lastError = z.prettifyError(result.error);
    currentPrompt = `${prompt}\n\nYour previous response failed validation:\n${lastError}\nFix these issues and return only valid JSON.`;
  }

  console.info(`[llm] model=${model} cache=miss failed latency=${Date.now() - t0}ms`);
  console.error(`[llm] output failed validation after ${MAX_RETRIES + 1} attempts: ${lastError}`);
  throw new ConnectorError(502, "The AI's answer couldn't be used. Please try again.");
}

export async function generateText(opts: { system: string; prompt: string }): Promise<string> {
  const t0 = Date.now();
  const res = await callModel({
    model: env.GEMINI_MODEL,
    contents: opts.prompt,
    config: { systemInstruction: opts.system },
  });
  console.info(`[llm] model=${env.GEMINI_MODEL} text latency=${Date.now() - t0}ms`);
  return res.text ?? "";
}
