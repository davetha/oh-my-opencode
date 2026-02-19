import type { FallbackModelEntry } from "../config/schema/fallback-model-entry"

export type ModelStringParts = {
	providerID: string
	modelID: string
}

export type HealthChecker = {
	isHealthy(model: string): boolean
}

export function parseModelString(modelStr: string): ModelStringParts {
	const slashIndex = modelStr.indexOf("/")
	if (slashIndex === -1) {
		return { providerID: modelStr, modelID: modelStr }
	}
	return {
		providerID: modelStr.slice(0, slashIndex),
		modelID: modelStr.slice(slashIndex + 1),
	}
}

export function resolveModelsArray(config: {
	model?: string
	models?: FallbackModelEntry[]
}): FallbackModelEntry[] {
	if (config.models && config.models.length > 0) {
		return config.models
	}
	if (config.model) {
		return [{ model: config.model }]
	}
	return []
}

export function resolveActiveModel(
	entries: FallbackModelEntry[],
	health: HealthChecker,
): FallbackModelEntry | null {
	return entries.find((entry) => health.isHealthy(entry.model)) ?? null
}

export function getFailoverTarget(
	currentModel: string,
	entries: FallbackModelEntry[],
	health: HealthChecker,
): FallbackModelEntry | null {
	const currentIndex = entries.findIndex((entry) => entry.model === currentModel)
	if (currentIndex === -1) {
		return null
	}
	const remaining = entries.slice(currentIndex + 1)
	return remaining.find((entry) => health.isHealthy(entry.model)) ?? null
}
