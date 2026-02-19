import { resolveModelPipeline } from "../../shared"
import { resolveActiveModel } from "../../shared/failover-resolver"
import { providerHealthManager } from "../../plugin-state"
import { fuzzyMatchModel } from "../../shared/model-availability"
import { log } from "../../shared/logger"
import type { AgentOverrideConfig } from "../types"

const skippedModels: string[] = []

export function getAndClearSkippedModels(): string[] {
  return skippedModels.splice(0)
}

export function resolveModelFromOverride(
  override: AgentOverrideConfig | undefined,
  fallback?: string,
  availableModels?: Set<string>,
): string | undefined {
  if (!override) return fallback
  if (override.models && override.models.length > 0) {
    for (const entry of override.models) {
      if (!providerHealthManager.isHealthy(entry.model)) {
        skippedModels.push(entry.model)
        continue
      }
      if (availableModels && availableModels.size > 0) {
        const parts = entry.model.split("/")
        const providerHint = parts.length >= 2 ? [parts[0]] : undefined
        const match = fuzzyMatchModel(entry.model, availableModels, providerHint)
        if (!match) {
          log("[provider-failover] skipping unavailable model", { model: entry.model })
          skippedModels.push(entry.model)
          continue
        }
      }
      log("[provider-failover] resolved from models array", { model: entry.model })
      return entry.model
    }
    log("[provider-failover] no available model in models array, falling through", {
      models: override.models.map(e => e.model),
    })
    return override.model ?? fallback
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
