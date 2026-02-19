import { describe, it, expect } from "bun:test"
import { classifyError } from "./error-classifier"
import {
  anthropicQuotaError,
  openAIQuotaError,
  googleQuotaError,
  rateLimitWithRetryAfter,
  rateLimitWithoutRetryAfter,
  anthropicContextWindowError,
  openAIContextWindowError,
  authError,
  abortError,
  serverError,
  unknownError,
  forbiddenError,
  serviceUnavailableError,
  openAIInsufficientQuotaError,
} from "../hooks/provider-failover/__fixtures__/error-shapes"

describe("classifyError", () => {
  it("classifies anthropic quota error as failover/quota_exhausted", () => {
    expect(classifyError(anthropicQuotaError)).toEqual({
      action: "failover",
      reason: "quota_exhausted",
    })
  })

  it("classifies openAI quota error as failover/quota_exhausted", () => {
    expect(classifyError(openAIQuotaError)).toEqual({
      action: "failover",
      reason: "quota_exhausted",
    })
  })

  it("classifies google RESOURCE_EXHAUSTED as failover/quota_exhausted", () => {
    expect(classifyError(googleQuotaError)).toEqual({
      action: "failover",
      reason: "quota_exhausted",
    })
  })

  it("classifies openAI insufficient_quota body as failover/quota_exhausted", () => {
    expect(classifyError(openAIInsufficientQuotaError)).toEqual({
      action: "failover",
      reason: "quota_exhausted",
    })
  })

  it("classifies rate limit with retry-after header as retry/rate_limit with correct ms", () => {
    expect(classifyError(rateLimitWithRetryAfter)).toEqual({
      action: "retry",
      reason: "rate_limit",
      retryAfterMs: 30000,
    })
  })

  it("classifies rate limit without retry-after as retry/rate_limit with default 1000ms", () => {
    expect(classifyError(rateLimitWithoutRetryAfter)).toEqual({
      action: "retry",
      reason: "rate_limit",
      retryAfterMs: 1000,
    })
  })

  it("classifies anthropic context window error as skip/context_window", () => {
    expect(classifyError(anthropicContextWindowError)).toEqual({
      action: "skip",
      reason: "context_window",
    })
  })

  it("classifies openAI context window error as skip/context_window", () => {
    expect(classifyError(openAIContextWindowError)).toEqual({
      action: "skip",
      reason: "context_window",
    })
  })

  it("classifies 401 auth error as failover/provider_error", () => {
    expect(classifyError(authError)).toEqual({
      action: "failover",
      reason: "provider_error",
    })
  })

  it("classifies 403 forbidden error as failover/provider_error", () => {
    expect(classifyError(forbiddenError)).toEqual({
      action: "failover",
      reason: "provider_error",
    })
  })

  it("classifies AbortError as skip/abort", () => {
    expect(classifyError(abortError)).toEqual({
      action: "skip",
      reason: "abort",
    })
  })

  it("classifies DOMException as skip/abort", () => {
    const domEx = new DOMException("The operation was aborted", "AbortError")
    expect(classifyError(domEx)).toEqual({
      action: "skip",
      reason: "abort",
    })
  })

  it("classifies 500 server error as retry/server_error with 2000ms", () => {
    expect(classifyError(serverError)).toEqual({
      action: "retry",
      reason: "server_error",
      retryAfterMs: 2000,
    })
  })

  it("classifies 503 service unavailable as retry/server_error with 2000ms", () => {
    expect(classifyError(serviceUnavailableError)).toEqual({
      action: "retry",
      reason: "server_error",
      retryAfterMs: 2000,
    })
  })

  it("classifies unknown error as failover/provider_error", () => {
    expect(classifyError(unknownError)).toEqual({
      action: "failover",
      reason: "provider_error",
    })
  })

  it("classifies plain string AbortError as skip/abort", () => {
    const err = new Error("Request aborted")
    err.name = "AbortError"
    expect(classifyError(err)).toEqual({
      action: "skip",
      reason: "abort",
    })
  })

  it("classifies null as failover/provider_error", () => {
    expect(classifyError(null)).toEqual({
      action: "failover",
      reason: "provider_error",
    })
  })

  it("classifies 502 bad gateway as retry/server_error", () => {
    expect(classifyError({ status: 502, message: "Bad Gateway" })).toEqual({
      action: "retry",
      reason: "server_error",
      retryAfterMs: 2000,
    })
  })
})
