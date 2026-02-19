import { resolveModelPipeline } from "../../shared"
import { resolveActiveModel } from "../../shared/failover-resolver"
import { providerHealthManager } from "../../plugin-state"
import type { AgentOverrideConfig } from "../types"

/**
 * Resolves the effective model string from an agent override config.
 * When `models` array is present, uses the first healthy model from the array.
 * Falls back to `override.model`, then to the provided `fallback`.
 */
export function resolveModelFromOverride(
  override: AgentOverrideConfig | undefined,
  fallback?: string,
): string | undefined {
  if (!override) return fallback
  if (override.models && override.models.length > 0) {
    const entry = resolveActiveModel(override.models, providerHealthManager)
    return entry?.model ?? override.model ?? fallback
  }
  return override.model ?? fallback
}

export function applyModelResolution(input: {
  uiSelectedModel?: string
  userModel?: string
  requirement?: { fallbackChain?: { providers: string[]; model: string; variant?: string }[] }
  availableModels: Set<string>
  systemDefaultModel?: string
}) {
  const { uiSelectedModel, userModel, requirement, availableModels, systemDefaultModel } = input
  return resolveModelPipeline({
    intent: { uiSelectedModel, userModel },
    constraints: { availableModels },
    policy: { fallbackChain: requirement?.fallbackChain, systemDefaultModel },
  })
}

export function getFirstFallbackModel(requirement?: {
  fallbackChain?: { providers: string[]; model: string; variant?: string }[]
}) {
  const entry = requirement?.fallbackChain?.[0]
  if (!entry || entry.providers.length === 0) return undefined
  return {
    model: `${entry.providers[0]}/${entry.model}`,
    provenance: "provider-fallback" as const,
    variant: entry.variant,
  }
}
