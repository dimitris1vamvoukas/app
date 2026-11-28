import { z } from "zod";

/**
 * Model output contracts. The model only IDENTIFIES and COUNTS items. It never returns volumes: m³ always comes
 * from the company's volume table (see src/lib/volume/calc.ts).
 */
export const sizeClass = z.enum(["small", "medium", "large"]);

export const detectedItemSchema = z.object({
  /** Catalog key from the volume table, or null if nothing in the catalog fits. */
  key: z.string().max(64).nullable(),
  label: z.string().trim().min(1).max(80),
  quantity: z.number().int().min(1).max(200),
  confidence: z.number().min(0).max(1),
  /** 1-based indexes of the photos where this item is visible. */
  photos: z.array(z.number().int().min(1).max(50)).max(50),
  /** Only used when key is null, to pick a generic volume. */
  size: sizeClass,
  notes: z.string().max(200).default(""),
});
export type DetectedItem = z.infer<typeof detectedItemSchema>;

export const detectionSchema = z.object({
  items: z.array(detectedItemSchema).max(150),
  room_notes: z.string().max(500).default(""),
});
export type Detection = z.infer<typeof detectionSchema>;

export const verificationSchema = z.object({
  items: z.array(detectedItemSchema).max(150),
  changes: z
    .array(
      z.object({
        type: z.enum(["duplicate_removed", "missing_added", "corrected", "quantity_changed"]),
        description: z.string().max(300),
      }),
    )
    .max(100)
    .default([]),
});
export type Verification = z.infer<typeof verificationSchema>;

export const audioAdjustmentSchema = z.object({
  adjustments: z
    .array(
      z.object({
        action: z.enum(["staying", "remove", "add", "set_quantity", "note"]),
        room: z.string().max(60).nullable(),
        key: z.string().max(64).nullable(),
        label: z.string().max(80),
        quantity: z.number().int().min(0).max(200).nullable(),
        quote: z.string().max(300).default(""),
      }),
    )
    .max(50),
});
export type AudioAdjustments = z.infer<typeof audioAdjustmentSchema>;

// Hand-written JSON Schemas for provider-side structured output. Kept to the widely supported subset
// (no numeric bounds); bounds are enforced by the Zod schemas above after the response arrives.
const itemJson = {
  type: "object",
  additionalProperties: false,
  required: ["key", "label", "quantity", "confidence", "photos", "size", "notes"],
  properties: {
    key: { type: ["string", "null"] },
    label: { type: "string" },
    quantity: { type: "integer" },
    confidence: { type: "number" },
    photos: { type: "array", items: { type: "integer" } },
    size: { type: "string", enum: ["small", "medium", "large"] },
    notes: { type: "string" },
  },
} as const;

export const detectionJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["items", "room_notes"],
  properties: { items: { type: "array", items: itemJson }, room_notes: { type: "string" } },
} as const;

export const verificationJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["items", "changes"],
  properties: {
    items: { type: "array", items: itemJson },
    changes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "description"],
        properties: {
          type: {
            type: "string",
            enum: ["duplicate_removed", "missing_added", "corrected", "quantity_changed"],
          },
          description: { type: "string" },
        },
      },
    },
  },
} as const;

export const audioJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["adjustments"],
  properties: {
    adjustments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["action", "room", "key", "label", "quantity", "quote"],
        properties: {
          action: { type: "string", enum: ["staying", "remove", "add", "set_quantity", "note"] },
          room: { type: ["string", "null"] },
          key: { type: ["string", "null"] },
          label: { type: "string" },
          quantity: { type: ["integer", "null"] },
          quote: { type: "string" },
        },
      },
    },
  },
} as const;
