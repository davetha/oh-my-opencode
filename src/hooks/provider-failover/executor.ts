import type { PluginInput } from "@opencode-ai/plugin"
import { classifyError } from "../../shared/error-classifier"
import { getFailoverTarget, parseModelString } from "../../shared/failover-resolver"
import { providerHealthManager } from "../../plugin-state"
import { log } from "../../shared/logger"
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

export type FailoverResult = {
	didFailover: boolean
	newModel?: { providerID: string; modelID: string }
	newVariant?: string
}

export function executeFailover(
	error: unknown,
	config: FailoverConfig,
	state: FailoverSessionState,
	client: OpencodeClient,
): FailoverResult {
	if (state.isFailingOver) {
		log("[provider-failover] skipping — already failing over")
		return { didFailover: false }
	}

	const classification = classifyError(error)
	log("[provider-failover] classified error", { action: classification.action, reason: (classification as { reason?: string }).reason })

	if (classification.action === "skip") return { didFailover: false }

	if (classification.action === "retry") {
		if (state.retryCount < MAX_RETRIES_PER_PROVIDER) {
			state.retryCount++
			const currentEntry = config.models[state.activeModelIndex]
			if (!currentEntry) return { didFailover: false }
			showRetryToast(client, currentEntry.model, state.retryCount)
			const { providerID, modelID } = parseModelString(currentEntry.model)
			return { didFailover: true, newModel: { providerID, modelID }, newVariant: currentEntry.variant }
		}
		const currentModel = config.models[state.activeModelIndex]?.model
		if (currentModel) providerHealthManager.markUnhealthy(currentModel, "rate_limit_max_retries")
	}

	const fromModel = config.models[state.activeModelIndex]?.model ?? "unknown"
	log("[provider-failover] current model", { fromModel, activeIndex: state.activeModelIndex })

	const currentModel = config.models[state.activeModelIndex]?.model
	if (currentModel) {
		providerHealthManager.markUnhealthy(currentModel, classification.action === "failover" ? "quota_exhausted" : "provider_error")
		log("[provider-failover] marked unhealthy", { model: currentModel })
	}

	const nextEntry = getFailoverTarget(currentModel ?? "", config.models, providerHealthManager)
	log("[provider-failover] next target", { nextModel: nextEntry?.model ?? "NONE" })

	if (!nextEntry) {
		showExhaustedToast(client)
		return { didFailover: false }
	}

	const nextIndex = config.models.findIndex((e) => e.model === nextEntry.model)
	state.activeModelIndex = nextIndex
	state.retryCount = 0

	const reason = classification.action === "failover" ? "quota exhausted" : "provider error"
	showFailoverToast(client, fromModel, nextEntry.model, reason)

	const { providerID, modelID } = parseModelString(nextEntry.model)
	log("[provider-failover] resolved failover", { providerID, modelID })
	return { didFailover: true, newModel: { providerID, modelID }, newVariant: nextEntry.variant }
}
