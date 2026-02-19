export type ErrorClassification =
  | { action: "failover"; reason: "quota_exhausted" }
  | { action: "retry"; reason: "rate_limit"; retryAfterMs: number }
  | { action: "retry"; reason: "server_error"; retryAfterMs: number }
  | { action: "skip"; reason: "context_window" | "auth_error" | "abort" | "unknown" }

const TOKEN_LIMIT_KEYWORDS = [
  "prompt is too long",
  "is too long",
  "context_length_exceeded",
  "max_tokens",
  "token limit",
  "context length",
  "too many tokens",
  "non-empty content",
]

const TOKEN_LIMIT_PATTERNS = [
  /(\d+)\s*tokens?\s*>\s*(\d+)\s*maximum/i,
  /prompt.*?(\d+).*?tokens.*?exceeds.*?(\d+)/i,
  /(\d+).*?tokens.*?limit.*?(\d+)/i,
  /context.*?length.*?(\d+).*?maximum.*?(\d+)/i,
  /max.*?context.*?(\d+).*?but.*?(\d+)/i,
]

const QUOTA_KEYWORDS = [
  "quota exceeded",
  "credit",
  "insufficient_quota",
  "resource_exhausted",
  "billing",
  "payment method",
  "no payment",
  "creditserror",
]

function isContextWindowText(text: string): boolean {
  const lower = text.toLowerCase()
  if (TOKEN_LIMIT_KEYWORDS.some((kw) => lower.includes(kw.toLowerCase()))) return true
  return TOKEN_LIMIT_PATTERNS.some((p) => p.test(text))
}

function isQuotaText(text: string): boolean {
  const lower = text.toLowerCase()
  return QUOTA_KEYWORDS.some((kw) => lower.includes(kw))
}

function extractTextSources(err: unknown): string[] {
  if (typeof err === "string") return [err]
  if (!err || typeof err !== "object") return []
  const e = err as Record<string, unknown>
  const sources: string[] = []

  const dataObj = e.data as Record<string, unknown> | undefined
  const errorObj = e.error as Record<string, unknown> | undefined
  const nestedError = errorObj?.error as Record<string, unknown> | undefined

  if (typeof dataObj?.responseBody === "string") sources.push(dataObj.responseBody as string)
  if (typeof e.message === "string") sources.push(e.message as string)
  if (typeof errorObj?.message === "string") sources.push(errorObj.message as string)
  if (typeof e.body === "string") sources.push(e.body as string)
  if (typeof e.details === "string") sources.push(e.details as string)
  if (typeof e.reason === "string") sources.push(e.reason as string)
  if (typeof e.description === "string") sources.push(e.description as string)
  if (typeof nestedError?.message === "string") sources.push(nestedError.message as string)
  if (typeof dataObj?.message === "string") sources.push(dataObj.message as string)
  if (typeof dataObj?.error === "string") sources.push(dataObj.error as string)

  return sources
}

function extractStatus(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined
  const e = err as Record<string, unknown>
  const status = e.status ?? e.statusCode
  if (typeof status === "number") return status
  const dataObj = e.data as Record<string, unknown> | undefined
  const dataStatus = dataObj?.statusCode ?? dataObj?.status
  if (typeof dataStatus === "number") return dataStatus
  return undefined
}

function extractRetryAfterMs(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined
  const e = err as Record<string, unknown>

  if (typeof e.retryAfter === "number") return e.retryAfter * 1000

  const headers = e.headers as Record<string, string> | undefined
  if (headers && typeof headers["retry-after"] === "string") {
    const parsed = parseInt(headers["retry-after"], 10)
    if (!isNaN(parsed)) return parsed * 1000
  }

  return undefined
}

export function classifyError(err: unknown): ErrorClassification {
  if (err instanceof DOMException || (err instanceof Error && err.name === "AbortError")) {
    return { action: "skip", reason: "abort" }
  }

  const textSources = extractTextSources(err)
  const combined = textSources.join(" ")

  if (combined && isContextWindowText(combined)) {
    return { action: "skip", reason: "context_window" }
  }

  // Check billing/quota text BEFORE status codes — a 401 "no payment method"
  // is a billing error (should failover), not a true auth error (should skip)
  if (combined && isQuotaText(combined)) {
    return { action: "failover", reason: "quota_exhausted" }
  }

  const status = extractStatus(err)

  if (status === 401 || status === 403) {
    return { action: "skip", reason: "auth_error" }
  }

  if (status === 429) {
    const retryAfterMs = extractRetryAfterMs(err) ?? 1000
    return { action: "retry", reason: "rate_limit", retryAfterMs }
  }

  if (status === 500 || status === 502 || status === 503) {
    return { action: "retry", reason: "server_error", retryAfterMs: 2000 }
  }

  return { action: "skip", reason: "unknown" }
}
