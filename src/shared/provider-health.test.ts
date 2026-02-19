import { describe, it, expect, beforeEach } from "bun:test"
import { ProviderHealthManager } from "./provider-health"

describe("ProviderHealthManager", () => {
  let manager: ProviderHealthManager

  beforeEach(() => {
    manager = new ProviderHealthManager()
  })

  it("isHealthy returns true for unknown provider", () => {
    // #given a fresh manager with no state
    // #when checking a provider that has never been marked
    // #then it should be considered healthy
    expect(manager.isHealthy("anthropic/claude-3-5-sonnet")).toBe(true)
  })

  it("markUnhealthy marks provider as unhealthy", () => {
    // #given a fresh manager
    // #when marking a provider as unhealthy
    manager.markUnhealthy("openai/gpt-4o", "rate limit exceeded")
    // #then isHealthy returns false
    expect(manager.isHealthy("openai/gpt-4o")).toBe(false)
  })

  it("isHealthy returns false for unhealthy provider without cooldown", () => {
    // #given a provider marked unhealthy with no cooldown
    manager.markUnhealthy("anthropic/claude-3-haiku", "context window exceeded")
    // #when checking health
    // #then it remains unhealthy permanently until reset
    expect(manager.isHealthy("anthropic/claude-3-haiku")).toBe(false)
    expect(manager.isHealthy("anthropic/claude-3-haiku")).toBe(false)
  })

  it("markUnhealthy with cooldownMs 0 still marks unhealthy until reset", () => {
    // #given a provider marked unhealthy with cooldownMs = 0
    manager.markUnhealthy("openai/gpt-4-turbo", "server error", 0)
    // #when resetting all state
    manager.resetAll()
    // #then the provider is healthy again
    expect(manager.isHealthy("openai/gpt-4-turbo")).toBe(true)
  })

  it("isHealthy returns true after cooldown expires", () => {
    // #given a provider marked unhealthy with an active cooldown
    manager.markUnhealthy("anthropic/claude-3-opus", "overloaded", 5000)
    // #when still within cooldown
    // #then it's unhealthy
    expect(manager.isHealthy("anthropic/claude-3-opus")).toBe(false)

    const managerWithExpired = new ProviderHealthManager()
    managerWithExpired.markUnhealthyAt(
      "anthropic/claude-3-opus",
      "overloaded",
      Date.now() - 10000,
      Date.now() - 1,
    )
    // #when cooldown has expired
    // #then it should be healthy again
    expect(managerWithExpired.isHealthy("anthropic/claude-3-opus")).toBe(true)
  })

  it("resetAll clears all health state", () => {
    // #given multiple providers marked unhealthy
    manager.markUnhealthy("openai/gpt-4o", "rate limit")
    manager.markUnhealthy("anthropic/claude-3-5-sonnet", "overloaded")
    manager.markUnhealthy("google/gemini-pro", "quota exceeded")
    // #when resetting all
    manager.resetAll()
    // #then all providers are healthy again
    expect(manager.isHealthy("openai/gpt-4o")).toBe(true)
    expect(manager.isHealthy("anthropic/claude-3-5-sonnet")).toBe(true)
    expect(manager.isHealthy("google/gemini-pro")).toBe(true)
  })

  it("getNextHealthy returns first healthy entry", () => {
    // #given entries A (unhealthy), B (healthy), C (healthy)
    manager.markUnhealthy("provider-a/model", "rate limit")
    const entries = [
      { model: "provider-a/model", priority: 1 },
      { model: "provider-b/model", priority: 2 },
      { model: "provider-c/model", priority: 3 },
    ]
    // #when getting next healthy
    const result = manager.getNextHealthy(entries)
    // #then returns B (first healthy)
    expect(result).toEqual({ model: "provider-b/model", priority: 2 })
  })

  it("getNextHealthy returns null when all entries unhealthy", () => {
    // #given all entries marked unhealthy
    manager.markUnhealthy("provider-a/model", "error")
    manager.markUnhealthy("provider-b/model", "error")
    manager.markUnhealthy("provider-c/model", "error")
    const entries = [
      { model: "provider-a/model" },
      { model: "provider-b/model" },
      { model: "provider-c/model" },
    ]
    // #when getting next healthy
    const result = manager.getNextHealthy(entries)
    // #then returns null
    expect(result).toBeNull()
  })
})
