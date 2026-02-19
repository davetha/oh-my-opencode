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

export async function executeFailover(
	error: unknown,
	config: FailoverConfig,
	state: FailoverSessionState,
	client: OpencodeClient,
): Promise<boolean> {
	if (state.isFailingOver) {
		log("[provider-failover] skipping — already failing over")
		return false
	}

	const classification = classifyError(error)
	log("[provider-failover] classified error", { action: classification.action, reason: (classification as { reason?: string }).reason })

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

			await client.session.abort({ path: { id: config.sessionID } }).catch(() => {})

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
	log("[provider-failover] current model", { fromModel, activeIndex: state.activeModelIndex })

	if (classification.action === "failover") {
		const currentModel = config.models[state.activeModelIndex]?.model
		if (currentModel) {
			providerHealthManager.markUnhealthy(currentModel, "quota_exhausted")
			log("[provider-failover] marked unhealthy", { model: currentModel })
		}
	}

	const currentModel = config.models[state.activeModelIndex]?.model ?? ""
	const nextEntry = getFailoverTarget(currentModel, config.models, providerHealthManager)
	log("[provider-failover] next target", { nextModel: nextEntry?.model ?? "NONE" })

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
	log("[provider-failover] aborting current session before failover", { sessionID: config.sessionID })
	await client.session.abort({ path: { id: config.sessionID } }).catch(() => {})

	log("[provider-failover] prompting with next model", { providerID, modelID, sessionID: config.sessionID })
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
		log("[provider-failover] promptAsync succeeded")
	} catch (promptErr) {
		log("[provider-failover] promptAsync FAILED", { error: String(promptErr) })
		throw promptErr
	} finally {
		state.isFailingOver = false
	}
	return true
}
