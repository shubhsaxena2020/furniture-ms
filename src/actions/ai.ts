"use server";

import { z } from "zod";
import { act } from "@/lib/act";
import type { ActionState } from "@/lib/action";
import { scopeBranch } from "@/lib/branch";
import { askData, priceAdvice } from "@/server/ai";

export async function priceAdviceAction(input: { productId: string; variantId?: string | null; specs?: { l?: number; w?: number; h?: number } }): Promise<ActionState> {
  return act("ai.price", async ({ db }) => {
    const v = z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullable().optional(), specs: z.object({ l: z.number().optional(), w: z.number().optional(), h: z.number().optional() }).optional() }).parse(input);
    const r = await priceAdvice(db, v);
    return { ok: true, data: { suggested: r.suggested, floor: r.floor, target: r.target, cost: r.cost, reasons: r.reasons, bestBand: r.bestBand, factor: r.factor } };
  });
}

export async function askAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("ai.ask", async ({ db, user }) => {
    const q = z.string().trim().min(3, "Type a question").max(200).parse(fd.get("q"));
    const r = await askData(db, q, await scopeBranch(user), user.id);
    return { ok: true, data: r };
  });
}
