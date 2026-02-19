import { describe, it, expect, mock, beforeEach } from "bun:test"
import type { PluginInput } from "@opencode-ai/plugin"
import type { ErrorClassification } from "../../shared/error-classifier"
import type { FailoverSessionState, FailoverConfig } from "./types"

const classifyErrorMock = mock<(err: unknown) => ErrorClassification>(() => ({
	action: "skip",
	reason: "unknown",
}))

const parseModelStringMock = mock((s: string) => {
	const idx = s.indexOf("/")
	if (idx === -1) return { providerID: s, modelID: s }
	return { providerID: s.slice(0, idx), modelID: s.slice(idx + 1) }
})

const getFailoverTargetMock = mock(
	(_current: string, entries: Array<{ model: string }>, _health: unknown) => {
		return entries[1] ?? null
	},
)

const mockHealthManager = {
	markUnhealthy: mock((_model: string, _reason: string) => {}),
	isHealthy: mock((_model: string) => true),
	getHealthStatus: mock(() => ({ healthy: true })),
	getNextHealthy: mock(() => null),
	resetAll: mock(() => {}),
}

mock.module("../../shared/error-classifier", () => ({
	classifyError: classifyErrorMock,
}))

mock.module("../../shared/failover-resolver", () => ({
	parseModelString: parseModelStringMock,
	getFailoverTarget: getFailoverTargetMock,
}))

mock.module("../../plugin-state", () => ({
	providerHealthManager: mockHealthManager,
}))

const { executeFailover } = await import("./executor")
const { createProviderFailoverHook } = await import("./index")

function createMockClient() {
	return {
		session: {
			promptAsync: mock(() => Promise.resolve()),
		},
		tui: {
			showToast: mock(() => Promise.resolve()),
		},
	}
}

function createMockCtx(client?: ReturnType<typeof createMockClient>) {
	return {
		client: client ?? createMockClient(),
		directory: "/tmp",
	} as unknown as PluginInput
}

function makeConfig(models: Array<{ model: string; variant?: string }>): FailoverConfig {
	return {
		sessionID: "ses_test",
		models,
	}
}

function makeState(overrides?: Partial<FailoverSessionState>): FailoverSessionState {
	return {
		activeModelIndex: 0,
		retryCount: 0,
		isFailingOver: false,
		...overrides,
	}
}

beforeEach(() => {
	classifyErrorMock.mockReset()
	parseModelStringMock.mockReset()
	getFailoverTargetMock.mockReset()
	mockHealthManager.markUnhealthy.mockReset()
	mockHealthManager.isHealthy.mockReset()

	parseModelStringMock.mockImplementation((s: string) => {
		const idx = s.indexOf("/")
		if (idx === -1) return { providerID: s, modelID: s }
		return { providerID: s.slice(0, idx), modelID: s.slice(idx + 1) }
	})
})

describe("executeFailover", () => {
	it("quota error marks provider unhealthy and calls promptAsync with next model", async () => {
		classifyErrorMock.mockReturnValue({ action: "failover", reason: "quota_exhausted" })
		const nextEntry = { model: "google/gemini-2.5-pro" }
		getFailoverTargetMock.mockReturnValue(nextEntry)

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])
		const state = makeState()
		const client = createMockClient()

		const result = await executeFailover({ status: 429 }, config, state, client as any)

		expect(result).toBe(true)
		expect(mockHealthManager.markUnhealthy).toHaveBeenCalledWith(
			"anthropic/claude-sonnet-4-6",
			"quota_exhausted",
		)
		expect(client.session.promptAsync).toHaveBeenCalledTimes(1)
		const callArgs = client.session.promptAsync.mock.calls[0][0] as any
		expect(callArgs.body.model).toEqual({ providerID: "google", modelID: "gemini-2.5-pro" })
		expect(state.activeModelIndex).toBe(1)
		expect(state.retryCount).toBe(0)
	})

	it("rate limit error retries same model after delay and increments retryCount", async () => {
		classifyErrorMock.mockReturnValue({ action: "retry", reason: "rate_limit", retryAfterMs: 10 })

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])
		const state = makeState()
		const client = createMockClient()

		const result = await executeFailover({ status: 429 }, config, state, client as any)

		expect(result).toBe(true)
		expect(state.retryCount).toBe(1)
		expect(client.session.promptAsync).toHaveBeenCalledTimes(1)
		const callArgs = client.session.promptAsync.mock.calls[0][0] as any
		expect(callArgs.body.model).toEqual({ providerID: "anthropic", modelID: "claude-sonnet-4-6" })
	})

	it("rate limit after MAX_RETRIES fails over to next model", async () => {
		classifyErrorMock.mockReturnValue({ action: "retry", reason: "rate_limit", retryAfterMs: 10 })
		const nextEntry = { model: "google/gemini-2.5-pro" }
		getFailoverTargetMock.mockReturnValue(nextEntry)

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])
		const state = makeState({ retryCount: 3 })
		const client = createMockClient()

		const result = await executeFailover({ status: 429 }, config, state, client as any)

		expect(result).toBe(true)
		expect(mockHealthManager.markUnhealthy).toHaveBeenCalledWith(
			"anthropic/claude-sonnet-4-6",
			"rate_limit_max_retries",
		)
		expect(state.activeModelIndex).toBe(1)
		expect(state.retryCount).toBe(0)
		const callArgs = client.session.promptAsync.mock.calls[0][0] as any
		expect(callArgs.body.model).toEqual({ providerID: "google", modelID: "gemini-2.5-pro" })
	})

	it("context window error does nothing (action: skip)", async () => {
		classifyErrorMock.mockReturnValue({ action: "skip", reason: "context_window" })

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])
		const state = makeState()
		const client = createMockClient()

		const result = await executeFailover({ message: "prompt is too long" }, config, state, client as any)

		expect(result).toBe(false)
		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})

	it("auth error does nothing (action: skip)", async () => {
		classifyErrorMock.mockReturnValue({ action: "skip", reason: "auth_error" })

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])
		const state = makeState()
		const client = createMockClient()

		const result = await executeFailover({ status: 401 }, config, state, client as any)

		expect(result).toBe(false)
		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})

	it("all providers exhausted returns false, no promptAsync call", async () => {
		classifyErrorMock.mockReturnValue({ action: "failover", reason: "quota_exhausted" })
		getFailoverTargetMock.mockReturnValue(null)

		const config = makeConfig([{ model: "anthropic/claude-sonnet-4-6" }])
		const state = makeState()
		const client = createMockClient()

		const result = await executeFailover({ status: 429 }, config, state, client as any)

		expect(result).toBe(false)
		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})

	it("re-entrant guard: second call while isFailingOver returns false", async () => {
		classifyErrorMock.mockReturnValue({ action: "failover", reason: "quota_exhausted" })

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])
		const state = makeState({ isFailingOver: true })
		const client = createMockClient()

		const result = await executeFailover({ status: 429 }, config, state, client as any)

		expect(result).toBe(false)
		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})

	it("failover passes variant as top-level body field", async () => {
		classifyErrorMock.mockReturnValue({ action: "failover", reason: "quota_exhausted" })
		const nextEntry = { model: "anthropic/claude-opus-4-6", variant: "max" }
		getFailoverTargetMock.mockReturnValue(nextEntry)

		const config = makeConfig([
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "anthropic/claude-opus-4-6", variant: "max" },
		])
		const state = makeState()
		const client = createMockClient()

		await executeFailover({ status: 429 }, config, state, client as any)

		const callArgs = client.session.promptAsync.mock.calls[0][0] as any
		expect(callArgs.body.variant).toBe("max")
		expect(callArgs.body.model).toEqual({ providerID: "anthropic", modelID: "claude-opus-4-6" })
	})
})

describe("createProviderFailoverHook", () => {
	it("session with only 1 model does nothing on session.error", async () => {
		const client = createMockClient()
		const ctx = createMockCtx(client)
		const hook = createProviderFailoverHook(ctx)

		hook.registerSession("ses_1", [{ model: "anthropic/claude-sonnet-4-6" }])

		classifyErrorMock.mockReturnValue({ action: "failover", reason: "quota_exhausted" })

		await hook.event({
			event: {
				type: "session.error",
				properties: { sessionID: "ses_1", error: { status: 429 } },
			},
		})

		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})

	it("session.deleted cleans up state", async () => {
		const ctx = createMockCtx()
		const hook = createProviderFailoverHook(ctx)

		hook.registerSession("ses_del", [
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])

		await hook.event({
			event: {
				type: "session.deleted",
				properties: { info: { id: "ses_del" } },
			},
		})

		expect(hook.getActiveModelIndex("ses_del")).toBe(0)
	})

	it("ignores non-error events", async () => {
		const client = createMockClient()
		const ctx = createMockCtx(client)
		const hook = createProviderFailoverHook(ctx)

		hook.registerSession("ses_2", [
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])

		await hook.event({
			event: {
				type: "session.idle",
				properties: { sessionID: "ses_2" },
			},
		})

		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})

	it("ignores session.error without sessionID in properties", async () => {
		const client = createMockClient()
		const ctx = createMockCtx(client)
		const hook = createProviderFailoverHook(ctx)

		hook.registerSession("ses_3", [
			{ model: "anthropic/claude-sonnet-4-6" },
			{ model: "google/gemini-2.5-pro" },
		])

		await hook.event({
			event: {
				type: "session.error",
				properties: { error: { status: 429 } },
			},
		})

		expect(client.session.promptAsync).not.toHaveBeenCalled()
	})
})
