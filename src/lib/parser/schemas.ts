import { z } from "zod";

/**
 * The session format is not documented and changes between releases. These schemas describe only the fields the
 * viewer reads, accept any extra field, and treat a field of the wrong type as missing instead of failing the line.
 */
const optionalString = z.string().optional().catch(undefined);
const optionalNumber = z.number().optional().catch(undefined);
const optionalBoolean = z.boolean().optional().catch(undefined);

export const usageSchema = z.looseObject({
  input_tokens: optionalNumber,
  output_tokens: optionalNumber,
  cache_read_input_tokens: optionalNumber,
  cache_creation_input_tokens: optionalNumber,
  cache_creation: z
    .looseObject({ ephemeral_5m_input_tokens: optionalNumber, ephemeral_1h_input_tokens: optionalNumber })
    .optional()
    .catch(undefined),
  speed: optionalString,
  inference_geo: optionalString,
});

export const messageSchema = z.looseObject({
  id: optionalString,
  model: optionalString,
  content: z.union([z.string(), z.array(z.unknown())]).optional().catch(undefined),
  usage: usageSchema.optional().catch(undefined),
});

export const lineSchema = z.looseObject({
  type: z.string(),
  subtype: optionalString,
  timestamp: optionalString,
  isSidechain: optionalBoolean,
  isMeta: optionalBoolean,
  isCompactSummary: optionalBoolean,
  isVisibleInTranscriptOnly: optionalBoolean,
  isApiErrorMessage: optionalBoolean,
  apiErrorStatus: optionalNumber,
  error: optionalString,
  toolDenialKind: optionalString,
  content: z.unknown().optional(),
  durationMs: optionalNumber,
  thinkingDurationMs: optionalNumber,
  origin: z.looseObject({ kind: optionalString }).optional().catch(undefined),
  attachment: z.looseObject({ type: optionalString }).optional().catch(undefined),
  compactMetadata: z.looseObject({ preTokens: optionalNumber, postTokens: optionalNumber }).optional().catch(undefined),
  message: messageSchema.optional().catch(undefined),
  toolUseResult: z.unknown().optional(),
  aiTitle: optionalString,
  customTitle: optionalString,
});

export const blockSchema = z.looseObject({
  type: z.string(),
  text: optionalString,
  thinking: optionalString,
  id: optionalString,
  name: optionalString,
  input: z.unknown().optional(),
  tool_use_id: optionalString,
  is_error: optionalBoolean,
  content: z.unknown().optional(),
});

export const laneMetaSchema = z.looseObject({
  agentType: optionalString,
  description: optionalString,
  toolUseId: optionalString,
  model: optionalString,
});

export const journalLineSchema = z.looseObject({
  type: z.string(),
  agentId: optionalString,
  label: optionalString,
  phase: optionalString,
});

export const patchHunkSchema = z.looseObject({
  oldStart: z.number(),
  newStart: z.number(),
  lines: z.array(z.string()),
});

export const editResultSchema = z.looseObject({
  filePath: optionalString,
  structuredPatch: z.array(patchHunkSchema).optional().catch(undefined),
});

export type SessionLine = z.infer<typeof lineSchema>;
export type SessionBlock = z.infer<typeof blockSchema>;
export type RawUsage = z.infer<typeof usageSchema>;
