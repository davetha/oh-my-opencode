import { describe, it, expect } from "bun:test"
import { FallbackModelEntrySchema } from "./fallback-model-entry"

describe("FallbackModelEntrySchema", () => {
  it("accepts minimal entry with only model", () => {
    // #given
    const entry = { model: "opencode/claude-opus-4-6" }

    // #when
    const result = FallbackModelEntrySchema.safeParse(entry)

    // #then
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.model).toBe("opencode/claude-opus-4-6")
    }
  })

  it("accepts full entry with all options", () => {
    // #given
    const entry = {
      model: "openai/gpt-4o",
      variant: "high",
      thinking: { type: "enabled", budgetTokens: 8000 },
      reasoningEffort: "high",
      textVerbosity: "medium",
      maxTokens: 4096,
      temperature: 0.7,
      top_p: 0.9,
      providerOptions: { anthropic: { cacheControl: true } },
    }

    // #when
    const result = FallbackModelEntrySchema.safeParse(entry)

    // #then
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.model).toBe("openai/gpt-4o")
      expect(result.data.variant).toBe("high")
      expect(result.data.thinking).toEqual({ type: "enabled", budgetTokens: 8000 })
      expect(result.data.reasoningEffort).toBe("high")
      expect(result.data.textVerbosity).toBe("medium")
      expect(result.data.maxTokens).toBe(4096)
      expect(result.data.temperature).toBe(0.7)
      expect(result.data.top_p).toBe(0.9)
      expect(result.data.providerOptions).toEqual({ anthropic: { cacheControl: true } })
    }
  })

  it("rejects entry without model", () => {
    // #given
    const entry = {}

    // #when
    const result = FallbackModelEntrySchema.safeParse(entry)

    // #then
    expect(result.success).toBe(false)
  })

  it("rejects entry with invalid temperature (above max 2)", () => {
    // #given
    const entry = { model: "x/y", temperature: 3 }

    // #when
    const result = FallbackModelEntrySchema.safeParse(entry)

    // #then
    expect(result.success).toBe(false)
  })

  it("rejects entry with invalid reasoningEffort", () => {
    // #given
    const entry = { model: "x/y", reasoningEffort: "ultra" }

    // #when
    const result = FallbackModelEntrySchema.safeParse(entry)

    // #then
    expect(result.success).toBe(false)
  })

  it("accepts entry with thinking disabled", () => {
    // #given
    const entry = { model: "x/y", thinking: { type: "disabled" } }

    // #when
    const result = FallbackModelEntrySchema.safeParse(entry)

    // #then
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.thinking).toEqual({ type: "disabled" })
    }
  })
})
