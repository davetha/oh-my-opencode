/**
 * Test fixtures for provider error shapes.
 *
 * Based on investigation of existing error parsing patterns in oh-my-opencode.
 * See: src/hooks/anthropic-context-window-limit-recovery/parser.ts — error object walking
 * See: src/hooks/session-recovery/resume.ts — re-prompt API usage
 * See: src/features/background-agent/manager.ts:330 — variant must be top-level
 *
 * The error object arrives via `event.properties.error` in session.error events.
 * It follows a loose structure that the parser walks via multiple possible paths.
 */

// ---------------------------------------------------------------------------
// Base error object shape (what arrives via session.error event.properties)
// ---------------------------------------------------------------------------

export interface ProviderErrorShape {
  // HTTP-level fields (may or may not be present)
  status?: number
  statusCode?: number
  message?: string
  body?: string
  details?: string
  reason?: string
  description?: string

  // Anthropic streaming response body
  data?: {
    responseBody?: string
    message?: string
    error?: string
  }

  // Nested error object
  error?: {
    message?: string
    error?: {
      message?: string
    }
  }

  // Retry-After for rate limits (seconds)
  retryAfter?: number
  headers?: Record<string, string>
}

// ---------------------------------------------------------------------------
// Quota exhaustion errors — action: "failover" (immediate)
// ---------------------------------------------------------------------------

/** Anthropic quota/credit exhausted */
export const anthropicQuotaError: ProviderErrorShape = {
  status: 429,
  message: "Your credit balance is too low to access the Anthropic API.",
  error: {
    message: "Your credit balance is too low to access the Anthropic API.",
  },
}

/** OpenAI quota exhausted */
export const openAIQuotaError: ProviderErrorShape = {
  status: 429,
  message: "You exceeded your current quota, please check your plan and billing details.",
  error: {
    message: "You exceeded your current quota, please check your plan and billing details.",
  },
}

/** Google/Vertex RESOURCE_EXHAUSTED */
export const googleQuotaError: ProviderErrorShape = {
  status: 429,
  message: "RESOURCE_EXHAUSTED: Quota exceeded for aiplatform.googleapis.com",
  details: "RESOURCE_EXHAUSTED",
}

/** OpenAI insufficient_quota error code */
export const openAIInsufficientQuotaError: ProviderErrorShape = {
  status: 429,
  body: JSON.stringify({
    error: {
      message: "You exceeded your current quota",
      type: "insufficient_quota",
      code: "insufficient_quota",
    },
  }),
}

// ---------------------------------------------------------------------------
// Temporary rate limit errors — action: "retry" with backoff
// ---------------------------------------------------------------------------

/** Rate limit with Retry-After header — retry after N seconds */
export const rateLimitWithRetryAfter: ProviderErrorShape = {
  status: 429,
  message: "Rate limit exceeded. Please retry after 30 seconds.",
  headers: {
    "retry-after": "30",
  },
  retryAfter: 30,
}

/** Rate limit without Retry-After — use default backoff */
export const rateLimitWithoutRetryAfter: ProviderErrorShape = {
  status: 429,
  message: "Rate limit exceeded for requests",
  error: {
    message: "Rate limit exceeded for requests",
  },
}

// ---------------------------------------------------------------------------
// Context window errors — action: "skip" (existing hook handles these)
// ---------------------------------------------------------------------------

/** Anthropic context window exceeded — must NOT be treated as failover */
export const anthropicContextWindowError: ProviderErrorShape = {
  message: "This model's maximum context length is 200000 tokens",
  data: {
    responseBody:
      'data: {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 205000 tokens > 200000 maximum"}}',
  },
}

/** OpenAI context length exceeded — must NOT be treated as failover */
export const openAIContextWindowError: ProviderErrorShape = {
  status: 400,
  message: "This model's maximum context length is 128000 tokens",
  error: {
    message:
      "This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens.",
  },
}

// ---------------------------------------------------------------------------
// Auth errors — action: "skip" (won't resolve by switching model)
// ---------------------------------------------------------------------------

/** Invalid API key */
export const authError: ProviderErrorShape = {
  status: 401,
  message: "Invalid authentication credentials",
  error: {
    message: "Invalid authentication credentials",
  },
}

/** Forbidden */
export const forbiddenError: ProviderErrorShape = {
  status: 403,
  message: "Access denied",
  error: {
    message: "Access denied to this model",
  },
}

// ---------------------------------------------------------------------------
// Server errors — action: "retry"
// ---------------------------------------------------------------------------

/** 500 Internal server error */
export const serverError: ProviderErrorShape = {
  status: 500,
  message: "Internal server error",
}

/** 503 Service unavailable */
export const serviceUnavailableError: ProviderErrorShape = {
  status: 503,
  message: "Service temporarily unavailable",
}

// ---------------------------------------------------------------------------
// Abort error — action: "skip" (user cancelled)
// ---------------------------------------------------------------------------

/** User-cancelled request — must NOT trigger failover */
export const abortError = new Error("AbortError") as Error & { name: "AbortError" }
abortError.name = "AbortError"

// ---------------------------------------------------------------------------
// Unknown / unclassified errors — action: "skip"
// ---------------------------------------------------------------------------

export const unknownError: ProviderErrorShape = {
  message: "Something went wrong",
}

// ---------------------------------------------------------------------------
// Confirmed API shape for re-prompting with different model
// (from src/features/background-agent/manager.ts:330-333)
// ---------------------------------------------------------------------------

/**
 * Example promptAsync call for failover.
 * IMPORTANT: variant is top-level in body, NOT nested inside model.
 */
export const exampleFailoverPromptBody = {
  model: { providerID: "anthropic", modelID: "claude-opus-4-6" },
  variant: "max", // TOP-LEVEL — not inside model object!
  parts: [{ type: "text", text: "[provider failover - retrying with next model]" }],
}
