import type { JsonValue } from "@earendil-works/chord/json";

export const DEFAULT_CLAWCALL_API_URL = "https://api.clawcall.dev";

export interface ClawCallClientConfig {
  readonly apiKey?: string;
  readonly accessToken?: string;
  readonly baseUrl?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}

export class ClawCallApiError extends Error {
  readonly status: number;
  readonly body: JsonValue | string;

  constructor(status: number, message: string, body: JsonValue | string) {
    super(message);
    this.name = "ClawCallApiError";
    this.status = status;
    this.body = body;
  }
}

export function assertSafeCallId(callId: string): string {
  const trimmed = callId.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || /[/\\?#%\s]/.test(trimmed)) {
    throw new Error("call_id must be a non-empty identifier without path separators or whitespace.");
  }
  return encodeURIComponent(trimmed);
}

export class ClawCallClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly accessToken?: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  constructor(config: ClawCallClientConfig) {
    const rawBase = (config.baseUrl ?? DEFAULT_CLAWCALL_API_URL).replace(/\/+$/, "");
    let parsed: URL;
    try {
      parsed = new URL(rawBase);
    } catch {
      throw new Error(`Invalid ClawCall baseUrl: ${rawBase}`);
    }
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      throw new Error("ClawCall baseUrl must use HTTPS.");
    }
    this.baseUrl = rawBase;
    this.apiKey = config.apiKey;
    this.accessToken = config.accessToken;
    this.fetchImpl = config.fetch ?? globalThis.fetch;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  private buildHeaders(hasBody: boolean): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (hasBody) {
      headers["Content-Type"] = "application/json";
    }
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    } else if (this.apiKey) {
      headers["X-Api-Key"] = this.apiKey;
    } else {
      throw new Error("ClawCall requires apiKey or accessToken.");
    }
    return headers;
  }

  async request<T extends JsonValue = JsonValue>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: this.buildHeaders(body !== undefined),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: controller.signal,
      });

      const text = await response.text();
      let parsed: JsonValue | string = text;
      if (text.length > 0) {
        try {
          parsed = JSON.parse(text) as JsonValue;
        } catch {
          parsed = text;
        }
      } else {
        parsed = {};
      }

      if (!response.ok) {
        const errorMessage =
          typeof parsed === "object" &&
          parsed !== null &&
          !Array.isArray(parsed) &&
          typeof (parsed as Record<string, unknown>).error === "object" &&
          (parsed as Record<string, unknown>).error !== null &&
          typeof ((parsed as Record<string, unknown>).error as Record<string, unknown>).message === "string"
            ? (((parsed as Record<string, unknown>).error as Record<string, unknown>).message as string)
            : `ClawCall API ${method} ${path} failed with HTTP ${response.status}`;
        throw new ClawCallApiError(response.status, errorMessage, parsed);
      }

      return (typeof parsed === "string" ? { raw: parsed } : parsed) as T;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  getBalance(signal?: AbortSignal): Promise<JsonValue> {
    return this.request("GET", "/balance", undefined, signal);
  }

  placeCall(payload: Record<string, unknown>, signal?: AbortSignal): Promise<JsonValue> {
    return this.request("POST", "/call", payload, signal);
  }

  getCall(callId: string, signal?: AbortSignal): Promise<JsonValue> {
    return this.request("GET", `/call/${assertSafeCallId(callId)}`, undefined, signal);
  }

  hangupCall(callId: string, signal?: AbortSignal): Promise<JsonValue> {
    return this.request("POST", `/call/${assertSafeCallId(callId)}/hangup`, {}, signal);
  }

  replyOnCall(callId: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<JsonValue> {
    return this.request("POST", `/call/${assertSafeCallId(callId)}/reply`, payload, signal);
  }

  listCalls(limit?: number, signal?: AbortSignal): Promise<JsonValue> {
    const query = limit !== undefined ? `?limit=${Math.max(1, Math.min(100, Math.floor(limit)))}` : "";
    return this.request("GET", `/me/calls${query}`, undefined, signal);
  }

  getCallSettings(signal?: AbortSignal): Promise<JsonValue> {
    return this.request("GET", "/me/call-preferences", undefined, signal);
  }

  updateCallSettings(payload: Record<string, unknown>, signal?: AbortSignal): Promise<JsonValue> {
    return this.request("PUT", "/me/call-preferences", payload, signal);
  }
}
