import { describe, it, expect, beforeEach } from "bun:test"
import { resolveModelFromOverride } from "./model-resolution"
import { providerHealthManager } from "../../plugin-state"
import type { AgentOverrideConfig } from "../types"

beforeEach(() => {
  providerHealthManager.resetAll()
})

describe("resolveModelFromOverride", () => {
  it("returns fallback when override is undefined", () => {
    expect(resolveModelFromOverride(undefined, "fallback/model")).toBe("fallback/model")
  })

  it("returns undefined when override is undefined and no fallback", () => {
    expect(resolveModelFromOverride(undefined)).toBeUndefined()
  })

  it("returns override.model when only model is set (backward compat)", () => {
    const override: AgentOverrideConfig = { model: "anthropic/claude-sonnet-4-20250514" }
    expect(resolveModelFromOverride(override)).toBe("anthropic/claude-sonnet-4-20250514")
  })

  it("returns override.model over fallback", () => {
    const override: AgentOverrideConfig = { model: "anthropic/claude-sonnet-4-20250514" }
    expect(resolveModelFromOverride(override, "fallback/model")).toBe("anthropic/claude-sonnet-4-20250514")
  })

  it("returns first entry from models array when all healthy", () => {
    const override: AgentOverrideConfig = {
      models: [
        { model: "anthropic/claude-sonnet-4-20250514" },
        { model: "openai/gpt-4o" },
      ],
    }
    expect(resolveModelFromOverride(override)).toBe("anthropic/claude-sonnet-4-20250514")
  })

  it("skips unhealthy first entry and returns second from models array", () => {
    providerHealthManager.markUnhealthy("anthropic/claude-sonnet-4-20250514", "rate-limited")
    const override: AgentOverrideConfig = {
      models: [
        { model: "anthropic/claude-sonnet-4-20250514" },
        { model: "openai/gpt-4o" },
      ],
    }
    expect(resolveModelFromOverride(override)).toBe("openai/gpt-4o")
  })

  it("falls back to override.model when all models entries are unhealthy", () => {
    providerHealthManager.markUnhealthy("anthropic/claude-sonnet-4-20250514", "rate-limited")
    providerHealthManager.markUnhealthy("openai/gpt-4o", "rate-limited")
    const override: AgentOverrideConfig = {
      model: "google/gemini-2.5-pro",
      models: [
        { model: "anthropic/claude-sonnet-4-20250514" },
        { model: "openai/gpt-4o" },
      ],
    }
    expect(resolveModelFromOverride(override)).toBe("google/gemini-2.5-pro")
  })

  it("falls back to fallback when all models unhealthy and no override.model", () => {
    providerHealthManager.markUnhealthy("anthropic/claude-sonnet-4-20250514", "rate-limited")
    providerHealthManager.markUnhealthy("openai/gpt-4o", "rate-limited")
    const override: AgentOverrideConfig = {
      models: [
        { model: "anthropic/claude-sonnet-4-20250514" },
        { model: "openai/gpt-4o" },
      ],
    }
    expect(resolveModelFromOverride(override, "fallback/model")).toBe("fallback/model")
  })

  it("models array takes precedence over model field", () => {
    const override: AgentOverrideConfig = {
      model: "google/gemini-2.5-pro",
      models: [
        { model: "anthropic/claude-sonnet-4-20250514" },
        { model: "openai/gpt-4o" },
      ],
    }
    expect(resolveModelFromOverride(override)).toBe("anthropic/claude-sonnet-4-20250514")
  })

  it("returns fallback when override has no model and no models", () => {
    const override: AgentOverrideConfig = { variant: "high" }
    expect(resolveModelFromOverride(override, "fallback/model")).toBe("fallback/model")
  })

  it("returns undefined when override has no model, no models, and no fallback", () => {
    const override: AgentOverrideConfig = { variant: "high" }
    expect(resolveModelFromOverride(override)).toBeUndefined()
  })
})
