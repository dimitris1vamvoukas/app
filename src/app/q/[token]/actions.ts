"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { customerContext } from "@/lib/server/customer";
import * as flow from "@/lib/server/customer-flow";
import { storage } from "@/lib/storage";
import { env } from "@/lib/env";
import { sms } from "@/lib/services/sms";
import { email } from "@/lib/services/email";
import { respondToQuote } from "@/lib/server/customer-quote";
import {
  accessPairSchema,
  boxesSchema,
  itemAddSchema,
  itemEditSchema,
  moveSchema,
  roomNameSchema,
  specialsSchema,
  stepSchema,
} from "@/lib/validation/customer";

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

/** Every customer action re-validates the link token and runs under the customer's RLS context. */
async function open(token: string) {
  const c = await customerContext(token);
  if (c.status !== "ok") return null;
  if (c.quoteStatus !== "awaiting_customer") return null;
  return { quoteId: c.quoteId, database: await db() };
}

const bad = { ok: false as const, error: "invalid" };
const closed = { ok: false as const, error: "link_closed" };

export async function loadStateAction(token: string) {
  const c = await customerContext(token);
  if (c.status !== "ok") return null;
  return flow.loadCustomerState(await db(), storage(), c.quoteId);
}

export async function setStepAction(token: string, step: unknown): Promise<ActionResult> {
  const s = stepSchema.safeParse(step);
  if (!s.success || s.data === "done") return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.setStep(o.database, o.quoteId, s.data);
  return { ok: true };
}

export async function saveMoveAction(token: string, input: unknown): Promise<ActionResult> {
  const v = moveSchema.safeParse(input);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.saveMove(o.database, o.quoteId, v.data);
  return { ok: true };
}

export async function addRoomAction(token: string, name: unknown): Promise<ActionResult<{ id: string }>> {
  const v = roomNameSchema.safeParse(name);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  const id = await flow.addRoom(o.database, o.quoteId, v.data);
  return id ? { ok: true, data: { id } } : { ok: false, error: "too_many_rooms" };
}

export async function removeRoomAction(token: string, roomId: unknown): Promise<ActionResult> {
  const v = z.uuid().safeParse(roomId);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.removeRoom(o.database, storage(), o.quoteId, v.data);
  return { ok: true };
}

/** Called when the customer leaves the photo step: analyse rooms whose photos changed, in the background. */
export async function startDetectionAction(token: string): Promise<ActionResult> {
  const o = await open(token);
  if (!o) return closed;
  const rooms = await flow.roomsNeedingDetection(o.database, o.quoteId);
  for (const roomId of rooms)
    await enqueue({ name: "quote/room.detect", data: { quoteId: o.quoteId, roomId } });
  return { ok: true };
}

export async function saveAccessAction(token: string, input: unknown): Promise<ActionResult> {
  const v = accessPairSchema.safeParse(input);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.saveAccess(o.database, o.quoteId, v.data);
  return { ok: true };
}

export async function saveSpecialsAction(token: string, input: unknown): Promise<ActionResult> {
  const v = specialsSchema.safeParse(input);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.saveSpecials(o.database, o.quoteId, v.data);
  return { ok: true };
}

export async function saveBoxesAction(token: string, input: unknown): Promise<ActionResult> {
  const v = boxesSchema.safeParse(input);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.saveBoxes(o.database, o.quoteId, v.data);
  return { ok: true };
}

export async function updateItemAction(token: string, input: unknown): Promise<ActionResult> {
  const v = itemEditSchema.safeParse(input);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  await flow.updateItem(o.database, o.quoteId, v.data);
  return { ok: true };
}

export async function addItemAction(token: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const v = itemAddSchema.safeParse(input);
  if (!v.success) return bad;
  const o = await open(token);
  if (!o) return closed;
  const id = await flow.addItem(o.database, o.quoteId, v.data);
  return id ? { ok: true, data: { id } } : bad;
}

export async function submitAction(
  token: string,
  privacyAccepted: unknown,
): Promise<ActionResult | { ok: false; error: "missing"; missing: string[] }> {
  const o = await open(token);
  if (!o) return closed;
  const check = await flow.submitQuote(o.database, o.quoteId, privacyAccepted === true);
  if (!check.ok) return { ok: false, error: "missing", missing: check.missing };
  await enqueue({ name: "quote/submitted", data: { quoteId: o.quoteId } });
  return { ok: true };
}

/** Customer accepts or declines a sent quote. */
export async function respondAction(
  token: string,
  accept: unknown,
  note: unknown,
): Promise<{ ok: true; status: "accepted" | "rejected" } | { ok: false; error: string }> {
  const v = z.object({ accept: z.boolean(), note: z.string().trim().max(1000) }).safeParse({ accept, note });
  if (!v.success) return bad;
  const c = await customerContext(token);
  if (c.status !== "ok") return closed;
  const r = await respondToQuote(
    { db: await db(), sms: sms(), email: email(), appUrl: env().APP_URL },
    c.quoteId,
    v.data.accept,
    v.data.note,
  );
  return r.ok ? { ok: true, status: r.status } : { ok: false, error: r.error };
}
