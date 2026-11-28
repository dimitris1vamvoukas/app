import { z } from "zod";

export const CUSTOMER_STEPS = [
  "welcome",
  "move",
  "rooms",
  "photos",
  "access",
  "specials",
  "boxes",
  "review",
  "audio",
  "privacy",
  "done",
] as const;
export type CustomerStep = (typeof CUSTOMER_STEPS)[number];
export const stepSchema = z.enum(CUSTOMER_STEPS);

export const placeSchema = z.object({
  address: z.string().trim().min(5).max(200),
  placeId: z.string().max(300).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});
export type Place = z.infer<typeof placeSchema>;

export const moveSchema = z.object({
  origin: placeSchema,
  destination: placeSchema,
  moveDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
});

export const accessSchema = z.object({
  propertyType: z.enum(["house", "apartment", "townhouse", "storage", "office"]),
  floor: z.coerce.number().int().min(0).max(80),
  lift: z.boolean(),
  stairsFlights: z.coerce.number().int().min(0).max(20),
  parking: z.enum(["driveway", "street", "loading_dock", "none"]),
  carryMetres: z.coerce.number().int().min(0).max(500),
  notes: z.string().trim().max(500).optional().default(""),
});
export type Access = z.infer<typeof accessSchema>;

export const accessPairSchema = z.object({ origin: accessSchema, destination: accessSchema });

export const SPECIAL_TYPES = [
  "piano_upright",
  "piano_grand",
  "safe",
  "pool_table",
  "fragile",
  "disassembly",
] as const;
export const specialItemSchema = z.object({
  type: z.enum(SPECIAL_TYPES),
  notes: z.string().trim().max(300).optional().default(""),
});
export const specialsSchema = z.array(specialItemSchema).max(20);
export type SpecialItem = z.infer<typeof specialItemSchema>;

export const boxesSchema = z.coerce.number().int().min(0).max(2000);

export const roomNameSchema = z.string().trim().min(1).max(60);

export const itemEditSchema = z.object({
  itemId: z.uuid(),
  quantity: z.coerce.number().int().min(0).max(500).optional(),
  staying: z.boolean().optional(),
});

export const itemAddSchema = z.object({
  roomId: z.uuid(),
  label: z.string().trim().min(1).max(80),
  volumeKey: z
    .string()
    .regex(/^[a-z0-9_]{1,64}$/)
    .nullable(),
  quantity: z.coerce.number().int().min(1).max(500),
});
