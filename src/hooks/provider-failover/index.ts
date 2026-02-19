import type { PluginInput } from "@opencode-ai/plugin"
import { executeFailover } from "./executor"
import type { FailoverSessionState, FailoverConfig } from "./types"
import type { FallbackModelEntry } from "../../config/schema/fallback-model-entry"

export function createProviderFailoverHook(ctx: PluginInput) {
	const sessionStates = new Map<string, FailoverSessionState>()
	const sessionConfigs = new Map<string, FailoverConfig>()

	function getOrCreateState(sessionID: string): FailoverSessionState {
		let state = sessionStates.get(sessionID)
		if (!state) {
			state = { activeModelIndex: 0, retryCount: 0, isFailingOver: false }
			sessionStates.set(sessionID, state)
		}
		return state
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

			if (event.type !== "session.error") return

			const sessionID = props?.sessionID as string | undefined
			if (!sessionID) return

			const config = sessionConfigs.get(sessionID)
			if (!config || config.models.length <= 1) return

			const state = getOrCreateState(sessionID)
			await executeFailover(props?.error, config, state, ctx.client)
		},
	}
}
