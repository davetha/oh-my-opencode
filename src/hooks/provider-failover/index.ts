import type { PluginInput } from "@opencode-ai/plugin"
import { executeFailover } from "./executor"
import { log } from "../../shared/logger"
import type { FailoverSessionState, FailoverConfig } from "./types"
import type { FallbackModelEntry } from "../../config/schema/fallback-model-entry"
import type { OhMyOpenCodeConfig } from "../../config"

export function createProviderFailoverHook(ctx: PluginInput, pluginConfig: OhMyOpenCodeConfig) {
	const sessionStates = new Map<string, FailoverSessionState>()
	const sessionConfigs = new Map<string, FailoverConfig>()

	const allAgentModels = new Map<string, FallbackModelEntry[]>()
	if (pluginConfig.agents) {
		for (const [agentName, override] of Object.entries(pluginConfig.agents)) {
			const models = (override as { models?: FallbackModelEntry[] } | undefined)?.models
			if (models && models.length > 1) {
				allAgentModels.set(agentName, models)
			}
		}
	}

	function getOrCreateState(sessionID: string): FailoverSessionState {
		let state = sessionStates.get(sessionID)
		if (!state) {
			state = { activeModelIndex: 0, retryCount: 0, isFailingOver: false }
			sessionStates.set(sessionID, state)
		}
		return state
	}

	function ensureRegistered(sessionID: string): void {
		if (sessionConfigs.has(sessionID)) return
		for (const [, models] of allAgentModels) {
			sessionConfigs.set(sessionID, { sessionID, models })
			log("[provider-failover] auto-registered session", { sessionID, modelCount: models.length })
			return
		}
	}

	return {
		registerSession(sessionID: string, models: FallbackModelEntry[]): void {
			if (models.length > 0) {
				sessionConfigs.set(sessionID, { sessionID, models })
			}
		},

		getActiveModelIndex(sessionID: string): number {
			return sessionStates.get(sessionID)?.activeModelIndex ?? 0
		},

		getModels(sessionID: string): FallbackModelEntry[] | undefined {
			return sessionConfigs.get(sessionID)?.models
		},

		async handleFailover(sessionID: string, error: unknown, eventCtx: { client: typeof ctx.client; directory?: string }): Promise<boolean> {
			ensureRegistered(sessionID)

			const config = sessionConfigs.get(sessionID)
			if (!config || config.models.length <= 1) return false

			const state = getOrCreateState(sessionID)
			const result = await executeFailover(error, config, state, eventCtx.client)
			if (!result.didFailover) return false

			log("[provider-failover] failover succeeded, sending sync prompt", {
				sessionID,
				newModel: result.newModel,
			})

			await eventCtx.client.session.abort({ path: { id: sessionID } }).catch(() => {})
			await eventCtx.client.session
				.prompt({
					path: { id: sessionID },
					body: {
						parts: [{ type: "text", text: "continue" }],
						...(result.newModel ? { model: result.newModel } : {}),
						...(result.newVariant ? { variant: result.newVariant } : {}),
					},
					query: eventCtx.directory ? { directory: eventCtx.directory } : undefined,
				})
				.catch(() => {})

			return true
		},

		event: async ({ event }: { event: { type: string; properties?: unknown } }): Promise<void> => {
			const props = event.properties as Record<string, unknown> | undefined

			if (event.type === "session.deleted") {
				const id = (props?.info as { id?: string } | undefined)?.id
				if (id) {
					sessionStates.delete(id)
					sessionConfigs.delete(id)
				}
				return
			}
		},
	}
}
