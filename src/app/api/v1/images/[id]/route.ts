import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { files } from "@/db/schema";

/** Public product photos for the web store (only files of kind "product"). Long cache: ids never change. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [f] = await db.select().from(files).where(and(eq(files.id, id), eq(files.kind, "product")));
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.bytes), { headers: { "content-type": f.mime, "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
}
