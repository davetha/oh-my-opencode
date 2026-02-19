import { describe, it, expect } from "bun:test"
import {
	parseModelString,
	resolveModelsArray,
	resolveActiveModel,
	getFailoverTarget,
} from "./failover-resolver"
import type { FallbackModelEntry } from "../config/schema/fallback-model-entry"

class MockHealthManager {
	private unhealthy = new Set<string>()

	markUnhealthy(model: string): void {
		this.unhealthy.add(model)
	}

	isHealthy(model: string): boolean {
		return !this.unhealthy.has(model)
	}

	getNextHealthy<T extends { model: string }>(entries: T[]): T | null {
		return entries.find((e) => this.isHealthy(e.model)) ?? null
	}
}

const entryA: FallbackModelEntry = { model: "provider-a/model-a" }
const entryB: FallbackModelEntry = { model: "provider-b/model-b" }
const entryC: FallbackModelEntry = { model: "provider-c/model-c" }

describe("parseModelString", () => {
	it("splits on first slash: opencode/claude-opus-4-6", () => {
		expect(parseModelString("opencode/claude-opus-4-6")).toEqual({
			providerID: "opencode",
			modelID: "claude-opus-4-6",
		})
	})

	it("splits on first slash: anthropic/claude-opus-4-6", () => {
		expect(parseModelString("anthropic/claude-opus-4-6")).toEqual({
			providerID: "anthropic",
			modelID: "claude-opus-4-6",
		})
	})

	it("handles model with multiple slashes — only splits on first", () => {
		expect(parseModelString("openai/gpt-4/turbo")).toEqual({
			providerID: "openai",
			modelID: "gpt-4/turbo",
		})
	})

	it("returns providerID === modelID === input when no slash", () => {
		expect(parseModelString("gpt-4o")).toEqual({
			providerID: "gpt-4o",
			modelID: "gpt-4o",
		})
	})
})

describe("resolveModelsArray", () => {
	it("returns models array when present and non-empty (takes precedence)", () => {
		expect(resolveModelsArray({ models: [entryA, entryB] })).toEqual([entryA, entryB])
	})

	it("returns single-element array from model string (backward compat)", () => {
		expect(resolveModelsArray({ model: "x/y" })).toEqual([{ model: "x/y" }])
	})

	it("models wins over model when both present", () => {
		expect(resolveModelsArray({ model: "x/y", models: [entryA] })).toEqual([entryA])
	})

	it("returns empty array when neither model nor models present", () => {
		expect(resolveModelsArray({})).toEqual([])
	})

	it("returns empty array when models is explicitly undefined", () => {
		expect(resolveModelsArray({ model: undefined, models: undefined })).toEqual([])
	})

	it("preserves all FallbackModelEntry fields in models array", () => {
		const richEntry: FallbackModelEntry = {
			model: "anthropic/claude-3-5-sonnet",
			variant: "max",
			maxTokens: 8192,
			temperature: 0.7,
		}
		expect(resolveModelsArray({ models: [richEntry] })).toEqual([richEntry])
	})
})

describe("resolveActiveModel", () => {
	it("returns first healthy entry when first is healthy", () => {
		const health = new MockHealthManager()
		expect(resolveActiveModel([entryA, entryB], health)).toEqual(entryA)
	})

	it("skips unhealthy first entry and returns second healthy entry", () => {
		const health = new MockHealthManager()
		health.markUnhealthy(entryA.model)
		expect(resolveActiveModel([entryA, entryB], health)).toEqual(entryB)
	})

	it("returns null when all entries are unhealthy", () => {
		const health = new MockHealthManager()
		health.markUnhealthy(entryA.model)
		health.markUnhealthy(entryB.model)
		expect(resolveActiveModel([entryA, entryB], health)).toBeNull()
	})

	it("returns null for empty entries array", () => {
		const health = new MockHealthManager()
		expect(resolveActiveModel([], health)).toBeNull()
	})

	it("returns third entry when first two are unhealthy", () => {
		const health = new MockHealthManager()
		health.markUnhealthy(entryA.model)
		health.markUnhealthy(entryB.model)
		expect(resolveActiveModel([entryA, entryB, entryC], health)).toEqual(entryC)
	})
})

describe("getFailoverTarget", () => {
	it("returns first healthy entry AFTER current model (B when A is current)", () => {
		const health = new MockHealthManager()
		expect(getFailoverTarget(entryA.model, [entryA, entryB, entryC], health)).toEqual(entryB)
	})

	it("returns first healthy entry after current (C when B is current)", () => {
		const health = new MockHealthManager()
		expect(getFailoverTarget(entryB.model, [entryA, entryB, entryC], health)).toEqual(entryC)
	})

	it("returns null when current is last entry (C is last)", () => {
		const health = new MockHealthManager()
		expect(getFailoverTarget(entryC.model, [entryA, entryB, entryC], health)).toBeNull()
	})

	it("skips unhealthy entries after current, returns first healthy one", () => {
		const health = new MockHealthManager()
		health.markUnhealthy(entryB.model)
		expect(getFailoverTarget(entryA.model, [entryA, entryB, entryC], health)).toEqual(entryC)
	})

	it("returns null when all entries after current are unhealthy", () => {
		const health = new MockHealthManager()
		health.markUnhealthy(entryB.model)
		health.markUnhealthy(entryC.model)
		expect(getFailoverTarget(entryA.model, [entryA, entryB, entryC], health)).toBeNull()
	})

	it("returns null when currentModel is not found in entries", () => {
		const health = new MockHealthManager()
		expect(getFailoverTarget("unknown/model", [entryA, entryB, entryC], health)).toBeNull()
	})

	it("returns null for empty entries array", () => {
		const health = new MockHealthManager()
		expect(getFailoverTarget(entryA.model, [], health)).toBeNull()
	})
})
