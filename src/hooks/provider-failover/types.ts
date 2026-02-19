import type { FallbackModelEntry } from "../../config/schema/fallback-model-entry"

export interface FailoverSessionState {
	activeModelIndex: number
	retryCount: number
	isFailingOver: boolean
}

export interface FailoverConfig {
	sessionID: string
	models: FallbackModelEntry[]
}
