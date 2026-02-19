import type { PluginContext, PluginInterface, ToolsRecord } from "./plugin/types"
import type { OhMyOpenCodeConfig } from "./config"

import { createChatParamsHandler } from "./plugin/chat-params"
import { createChatMessageHandler } from "./plugin/chat-message"
import { createMessagesTransformHandler } from "./plugin/messages-transform"
import { createEventHandler } from "./plugin/event"
import { createToolExecuteAfterHandler } from "./plugin/tool-execute-after"
import { createToolExecuteBeforeHandler } from "./plugin/tool-execute-before"

import type { CreatedHooks } from "./create-hooks"
import type { Managers } from "./create-managers"

export function createPluginInterface(args: {
  ctx: PluginContext
  pluginConfig: OhMyOpenCodeConfig
  firstMessageVariantGate: {
    shouldOverride: (sessionID: string) => boolean
    markApplied: (sessionID: string) => void
    markSessionCreated: (sessionInfo: { id?: string; title?: string; parentID?: string } | undefined) => void
    clear: (sessionID: string) => void
  }
  managers: Managers
  hooks: CreatedHooks
  tools: ToolsRecord
}): PluginInterface {
  const { ctx, pluginConfig, firstMessageVariantGate, managers, hooks, tools } =
    args

  return {
    tool: tools,

    "chat.params": async (input, output) => {
      if (hooks.providerFailover && input && typeof input === "object") {
        const inp = input as Record<string, unknown>
        const sessionID = typeof inp.sessionID === "string" ? inp.sessionID : undefined
        const agentName = typeof inp.agent === "string" ? inp.agent : undefined
        if (sessionID && agentName && !hooks.providerFailover.getModels(sessionID)) {
          const agentOverride = pluginConfig.agents?.[agentName as keyof typeof pluginConfig.agents]
          const models = (agentOverride as { models?: unknown } | undefined)?.models
          if (Array.isArray(models) && models.length > 0) {
            hooks.providerFailover.registerSession(sessionID, models)
          }
        }
      }
      const handler = createChatParamsHandler({
        anthropicEffort: hooks.anthropicEffort,
        failoverHook: hooks.providerFailover ?? null,
        sessionModels: hooks.providerFailover
          ? { getModels: (sessionID) => hooks.providerFailover!.getModels(sessionID) }
          : null,
      })
      await handler(input, output)
    },

    "chat.message": createChatMessageHandler({
      ctx,
      pluginConfig,
      firstMessageVariantGate,
      hooks,
    }),

    "experimental.chat.messages.transform": createMessagesTransformHandler({
      hooks,
    }),

    config: managers.configHandler,

    event: createEventHandler({
      ctx,
      pluginConfig,
      firstMessageVariantGate,
      managers,
      hooks,
    }),

    "tool.execute.before": createToolExecuteBeforeHandler({
      ctx,
      hooks,
    }),

    "tool.execute.after": createToolExecuteAfterHandler({
      hooks,
    }),
  }
}
