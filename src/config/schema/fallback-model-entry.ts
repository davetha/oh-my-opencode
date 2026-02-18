import { z } from "zod"

export const FallbackModelEntrySchema = z.object({
  model: z.string(),
  variant: z.string().optional(),
  thinking: z
    .object({
      type: z.enum(["enabled", "disabled"]),
      budgetTokens: z.number().optional(),
    })
    .optional(),
  reasoningEffort: z.enum(["low", "medium", "high", "xhigh"]).optional(),
  textVerbosity: z.enum(["low", "medium", "high"]).optional(),
  maxTokens: z.number().optional(),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  providerOptions: z.record(z.string(), z.unknown()).optional(),
})

export type FallbackModelEntry = z.infer<typeof FallbackModelEntrySchema>
