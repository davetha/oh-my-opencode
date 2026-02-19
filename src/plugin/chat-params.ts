import type { FallbackModelEntry } from "../config/schema/fallback-model-entry"

type ChatParamsInput = {
  sessionID: string
  agent: { name?: string }
  model: { providerID: string; modelID: string }
  provider: { id: string }
  message: { variant?: string }
}

type ChatParamsOutput = {
  temperature?: number
  topP?: number
  topK?: number
  options: Record<string, unknown>
}

type ProviderFailoverHookRef = {
  getActiveModelIndex: (sessionID: string) => number
} | null

type SessionModelsRef = {
  getModels: (sessionID: string) => FallbackModelEntry[] | undefined
} | null

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function buildChatParamsInput(raw: unknown): ChatParamsInput | null {
  if (!isRecord(raw)) return null

  const sessionID = raw.sessionID
  const agent = raw.agent
  const model = raw.model
  const provider = raw.provider
  const message = raw.message

  if (typeof sessionID !== "string") return null
  if (typeof agent !== "string") return null
  if (!isRecord(model)) return null
  if (!isRecord(provider)) return null
  if (!isRecord(message)) return null

  const providerID = model.providerID
  const modelID = model.modelID
  const providerId = provider.id
  const variant = message.variant

  if (typeof providerID !== "string") return null
  if (typeof modelID !== "string") return null
  if (typeof providerId !== "string") return null

  return {
    sessionID,
    agent: { name: agent },
    model: { providerID, modelID },
    provider: { id: providerId },
    message: typeof variant === "string" ? { variant } : {},
  }
}

function isChatParamsOutput(raw: unknown): raw is ChatParamsOutput {
  if (!isRecord(raw)) return false
  if (!isRecord(raw.options)) {
    raw.options = {}
  }
  return isRecord(raw.options)
}

function applyFailoverModelOptions(
  sessionID: string,
  output: ChatParamsOutput,
  failoverHook: ProviderFailoverHookRef,
  sessionModels: SessionModelsRef,
): void {
  if (!failoverHook || !sessionModels) return
  const models = sessionModels.getModels(sessionID)
  if (!models || models.length <= 1) return
  const activeIndex = failoverHook.getActiveModelIndex(sessionID)
  const activeEntry = models[activeIndex]
  if (!activeEntry) return

  if (activeEntry.thinking != null) output.options.thinking = activeEntry.thinking
  if (activeEntry.reasoningEffort != null) output.options.reasoningEffort = activeEntry.reasoningEffort
  if (activeEntry.textVerbosity != null) output.options.textVerbosity = activeEntry.textVerbosity
  if (activeEntry.maxTokens != null) output.options.maxTokens = activeEntry.maxTokens
  if (activeEntry.temperature != null) output.temperature = activeEntry.temperature
  if (activeEntry.top_p != null) output.topP = activeEntry.top_p
  if (activeEntry.providerOptions != null) {
    for (const [k, v] of Object.entries(activeEntry.providerOptions)) {
      output.options[k] = v
    }
  }
}

export function createChatParamsHandler(args: {
  anthropicEffort: { "chat.params"?: (input: ChatParamsInput, output: ChatParamsOutput) => Promise<void> } | null
  failoverHook?: ProviderFailoverHookRef
  sessionModels?: SessionModelsRef
}): (input: unknown, output: unknown) => Promise<void> {
  return async (input, output): Promise<void> => {
    const normalizedInput = buildChatParamsInput(input)
    if (!normalizedInput) return
    if (!isChatParamsOutput(output)) return

    await args.anthropicEffort?.["chat.params"]?.(normalizedInput, output)
    applyFailoverModelOptions(
      normalizedInput.sessionID,
      output,
      args.failoverHook ?? null,
      args.sessionModels ?? null,
    )
  }
}
