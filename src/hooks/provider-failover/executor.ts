import type { PluginInput } from "@opencode-ai/plugin"
import { classifyError } from "../../shared/error-classifier"
import { getFailoverTarget, parseModelString } from "../../shared/failover-resolver"
import { providerHealthManager } from "../../plugin-state"
import type { FailoverSessionState, FailoverConfig } from "./types"

type OpencodeClient = PluginInput["client"]

const MAX_RETRIES_PER_PROVIDER = 3

function showFailoverToast(
	client: OpencodeClient,
	fromModel: string,
	toModel: string,
	reason: string,
): void {
	client.tui
		.showToast({
			body: {
				title: "Provider Failover",
				message: `${fromModel} → ${toModel} (${reason})`,
				variant: "warning" as const,
				duration: 5000,
			},
		})
		.catch(() => {})
}

function showRetryToast(
	client: OpencodeClient,
	model: string,
	attempt: number,
): void {
	client.tui
		.showToast({
			body: {
				title: "Rate Limited",
				message: `Retrying ${model} (attempt ${attempt}/${MAX_RETRIES_PER_PROVIDER})`,
				variant: "info" as const,
				duration: 3000,
			},
		})
		.catch(() => {})
}

function showExhaustedToast(client: OpencodeClient): void {
	client.tui
		.showToast({
			body: {
				title: "All Providers Exhausted",
				message: "No more fallback models available",
				variant: "error" as const,
				duration: 8000,
			},
		})
		.catch(() => {})
}

export async function executeFailover(
	error: unknown,
	config: FailoverConfig,
	state: FailoverSessionState,
	client: OpencodeClient,
): Promise<boolean> {
	if (state.isFailingOver) return false

	const classification = classifyError(error)

	if (classification.action === "skip") return false

	if (classification.action === "retry") {
		if (state.retryCount >= MAX_RETRIES_PER_PROVIDER) {
			const currentModel = config.models[state.activeModelIndex]?.model
			if (currentModel) providerHealthManager.markUnhealthy(currentModel, "rate_limit_max_retries")
		} else {
			state.retryCount++
			const currentEntry = config.models[state.activeModelIndex]
			if (!currentEntry) return false

			showRetryToast(client, currentEntry.model, state.retryCount)

			const delayMs = classification.retryAfterMs ?? 1000
			await new Promise((resolve) => setTimeout(resolve, delayMs))

			const { providerID, modelID } = parseModelString(currentEntry.model)
			state.isFailingOver = true
			try {
				await client.session.promptAsync({
					path: { id: config.sessionID },
					body: {
						model: { providerID, modelID },
						...(currentEntry.variant ? { variant: currentEntry.variant } : {}),
						parts: [{ type: "text" as const, text: "[retrying after rate limit]" }],
					},
				})
			} finally {
				state.isFailingOver = false
			}
			return true
		}
	}

	const fromModel = config.models[state.activeModelIndex]?.model ?? "unknown"

	if (classification.action === "failover") {
		const currentModel = config.models[state.activeModelIndex]?.model
		if (currentModel) providerHealthManager.markUnhealthy(currentModel, "quota_exhausted")
	}

	const currentModel = config.models[state.activeModelIndex]?.model ?? ""
	const nextEntry = getFailoverTarget(currentModel, config.models, providerHealthManager)

	if (!nextEntry) {
		showExhaustedToast(client)
		return false
	}

	const nextIndex = config.models.findIndex((e) => e.model === nextEntry.model)
	state.activeModelIndex = nextIndex
	state.retryCount = 0

	const reason = classification.action === "failover" ? "quota exhausted" : "rate limit exceeded"
	showFailoverToast(client, fromModel, nextEntry.model, reason)

	const { providerID, modelID } = parseModelString(nextEntry.model)
	state.isFailingOver = true
	try {
		await client.session.promptAsync({
			path: { id: config.sessionID },
			body: {
				model: { providerID, modelID },
				...(nextEntry.variant ? { variant: nextEntry.variant } : {}),
				parts: [{ type: "text" as const, text: "[provider failover - retrying with next model]" }],
			},
		})
	} finally {
		state.isFailingOver = false
	}
	return true
}
