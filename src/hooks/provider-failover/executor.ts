import type { PluginInput } from "@opencode-ai/plugin"
import { classifyError } from "../../shared/error-classifier"
import { getFailoverTarget, parseModelString } from "../../shared/failover-resolver"
import { providerHealthManager } from "../../plugin-state"
import type { FailoverSessionState, FailoverConfig } from "./types"

type OpencodeClient = PluginInput["client"]

const MAX_RETRIES_PER_PROVIDER = 3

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
			// Exhausted retries on current provider — mark unhealthy and fall through to failover
			const currentModel = config.models[state.activeModelIndex]?.model
			if (currentModel) providerHealthManager.markUnhealthy(currentModel, "rate_limit_max_retries")
		} else {
			state.retryCount++
			const delayMs = classification.retryAfterMs ?? 1000
			await new Promise((resolve) => setTimeout(resolve, delayMs))

			const currentEntry = config.models[state.activeModelIndex]
			if (!currentEntry) return false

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

	if (classification.action === "failover") {
		const currentModel = config.models[state.activeModelIndex]?.model
		if (currentModel) providerHealthManager.markUnhealthy(currentModel, "quota_exhausted")
	}

	// Find next healthy model
	const currentModel = config.models[state.activeModelIndex]?.model ?? ""
	const nextEntry = getFailoverTarget(currentModel, config.models, providerHealthManager)

	if (!nextEntry) {
		return false
	}

	const nextIndex = config.models.findIndex((e) => e.model === nextEntry.model)
	state.activeModelIndex = nextIndex
	state.retryCount = 0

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
