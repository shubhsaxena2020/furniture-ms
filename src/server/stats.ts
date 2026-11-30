import { sql, type SQL } from "drizzle-orm";
import { rowsOf, type Executor } from "@/db";
import { addDays, istDate, todayIST } from "@/lib/time";

/** Optional branch filter fragment for a table alias. */
const br = (alias: string, branchId: string | null) => (branchId ? sql.raw(`${alias}.branch_id = '${branchId.replace(/[^0-9a-f-]/g, "")}'`) : sql.raw("true"));

async function q<T>(db: Executor, query: SQL): Promise<T[]> {
  return rowsOf<T>(await db.execute(query));
}
const n = (x: unknown) => Number(x ?? 0);

export type Range = { from: string; to: string; branchId: string | null };

export async function salesSummary(db: Executor, r: Range) {
  const [o] = await q<{ orders: number; value: number; taxable: number; avg: number }>(
    db,
    sql`SELECT count(*)::int AS orders, coalesce(sum(total),0)::bigint AS value, coalesce(sum(taxable),0)::bigint AS taxable, coalesce(avg(total),0)::bigint AS avg
        FROM orders o WHERE o.status <> 'cancelled' AND o.order_date BETWEEN ${r.from} AND ${r.to} AND ${br("o", r.branchId)}`,
  );
  const [p] = await q<{ received: number; refunds: number }>(
    db,
    sql`SELECT coalesce(sum(amount) FILTER (WHERE kind <> 'refund'),0)::bigint AS received, coalesce(sum(amount) FILTER (WHERE kind = 'refund'),0)::bigint AS refunds
        FROM payments p WHERE (p.at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${r.from} AND ${r.to} AND ${br("p", r.branchId)}`,
  );
  const [due] = await q<{ due: number; count: number }>(db, sql`SELECT coalesce(sum(total - paid),0)::bigint AS due, count(*) FILTER (WHERE total > paid)::int AS count FROM orders o WHERE o.status <> 'cancelled' AND ${br("o", r.branchId)}`);
  return { orders: n(o.orders), value: n(o.value), taxable: n(o.taxable), avg: n(o.avg), received: n(p.received), refunds: n(p.refunds), outstanding: n(due.due), outstandingCount: n(due.count) };
}

export async function dailySales(db: Executor, r: Range) {
  const rows = await q<{ d: string; value: number; orders: number }>(
    db,
    sql`SELECT o.order_date::text AS d, sum(total)::bigint AS value, count(*)::int AS orders FROM orders o
        WHERE o.status <> 'cancelled' AND o.order_date BETWEEN ${r.from} AND ${r.to} AND ${br("o", r.branchId)} GROUP BY 1 ORDER BY 1`,
  );
  const out: { label: string; value: number; orders: number }[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
    const x = rows.find((y) => y.d === d);
    out.push({ label: d.slice(5), value: n(x?.value), orders: n(x?.orders) });
  }
  return out;
}

/**
 * Margin by category. Revenue = taxable value of order lines (non-cancelled orders in range).
 * Cost = stock lines: moving-average cost at sale; custom lines: actual job-card cost (issued
 * materials + labour + overhead) once done, else the estimate. Finance subvention is a cost too.
 */
export async function marginByCategory(db: Executor, r: Range, overheadPct: number) {
  const rows = await q<{ category: string; slug: string; units: number; revenue: number; cost: number }>(
    db,
    sql`WITH jc AS (
          SELECT j.id, coalesce((SELECT sum(jm.issued * m.avg_cost) FROM job_materials jm JOIN materials m ON m.id = jm.material_id WHERE jm.job_card_id = j.id),0)
               + coalesce((SELECT sum(amount) FROM job_labour jl WHERE jl.job_card_id = j.id),0) AS actual, j.status
          FROM job_cards j)
        SELECT coalesce(c.name,'Services') AS category, coalesce(c.slug,'services') AS slug, sum(l.qty)::int AS units, sum(l.taxable)::bigint AS revenue,
          sum(CASE WHEN l.kind = 'custom' AND jc.status = 'done' THEN jc.actual * (1 + ${overheadPct}::numeric / 100) ELSE l.unit_cost * l.qty END)::bigint AS cost
        FROM order_lines l JOIN orders o ON o.id = l.order_id
        LEFT JOIN products p ON p.id = l.product_id LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN jc ON jc.id = l.job_card_id
        WHERE o.status <> 'cancelled' AND o.order_date BETWEEN ${r.from} AND ${r.to} AND ${br("o", r.branchId)}
        GROUP BY 1,2 ORDER BY revenue DESC`,
  );
  return rows.map((x) => ({ ...x, units: n(x.units), revenue: n(x.revenue), cost: n(x.cost), margin: n(x.revenue) - n(x.cost), marginPct: n(x.revenue) > 0 ? Math.round(((n(x.revenue) - n(x.cost)) / n(x.revenue)) * 1000) / 10 : 0 }));
}

export async function topProducts(db: Executor, r: Range, limit = 10) {
  return (
    await q<{ name: string; code: string; units: number; revenue: number }>(
      db,
      sql`SELECT p.name, p.code, sum(l.qty)::int AS units, sum(l.taxable)::bigint AS revenue FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN products p ON p.id = l.product_id
          WHERE o.status <> 'cancelled' AND o.order_date BETWEEN ${r.from} AND ${r.to} AND ${br("o", r.branchId)} GROUP BY 1,2 ORDER BY units DESC, revenue DESC LIMIT ${limit}`,
    )
  ).map((x) => ({ ...x, units: n(x.units), revenue: n(x.revenue) }));
}

export async function bySalesperson(db: Executor, r: Range) {
  return (
    await q<{ id: string; name: string; orders: number; value: number; delivered_taxable: number; commission_bp: number }>(
      db,
      sql`SELECT u.id, u.name, count(o.id) FILTER (WHERE o.order_date BETWEEN ${r.from} AND ${r.to})::int AS orders,
            coalesce(sum(o.total) FILTER (WHERE o.order_date BETWEEN ${r.from} AND ${r.to}),0)::bigint AS value,
            coalesce(sum(o.taxable) FILTER (WHERE o.status IN ('delivered','closed') AND (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${r.from} AND ${r.to}),0)::bigint AS delivered_taxable,
            u.commission_bp
          FROM users u LEFT JOIN orders o ON o.salesperson_id = u.id AND o.status <> 'cancelled' AND ${br("o", r.branchId)}
          WHERE u.role IN ('sales','owner') GROUP BY u.id ORDER BY value DESC`,
    )
  ).map((x) => ({ ...x, orders: n(x.orders), value: n(x.value), deliveredTaxable: n(x.delivered_taxable), commission: Math.round((n(x.delivered_taxable) * n(x.commission_bp)) / 10000) }));
}

/** Commission per salesperson per month (delivered basis or fully-paid basis). */
export async function commissionByMonth(db: Executor, basis: "delivered" | "paid", months = 4) {
  const since = addDays(todayIST(), -months * 31).slice(0, 7) + "-01";
  const rows = await q<{ user_id: string; name: string; month: string; taxable: number; bp: number }>(
    db,
    basis === "delivered"
      ? sql`SELECT u.id AS user_id, u.name, to_char(o.delivered_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS month, sum(o.taxable)::bigint AS taxable, u.commission_bp AS bp
            FROM orders o JOIN users u ON u.id = o.salesperson_id WHERE o.status IN ('delivered','closed') AND o.delivered_at >= ${since}::date AND u.commission_bp > 0 GROUP BY 1,2,3,5 ORDER BY 3 DESC, 2`
      : sql`SELECT u.id AS user_id, u.name, to_char(o.order_date,'YYYY-MM') AS month, sum(o.taxable)::bigint AS taxable, u.commission_bp AS bp
            FROM orders o JOIN users u ON u.id = o.salesperson_id WHERE o.status <> 'cancelled' AND o.paid >= o.total AND o.order_date >= ${since}::date AND u.commission_bp > 0 GROUP BY 1,2,3,5 ORDER BY 3 DESC, 2`,
  );
  return rows.map((x) => ({ userId: x.user_id, name: x.name, month: x.month, taxable: n(x.taxable), commission: Math.round((n(x.taxable) * n(x.bp)) / 10000) }));
}

/**
 * Stock ageing (FIFO): current units are assumed to be the most recent receipts, so each unit's
 * age = days since the inbound move it came from. Returns per variant/location rows and buckets.
 */
export async function stockAgeing(db: Executor) {
  const stockRows = await q<{ location_id: string; location: string; variant_id: string; sku: string; name: string; product: string; category: string; slug: string; on_hand: number; reserved: number; display: number; avg_cost: number; price: number; rate: number }>(
    db,
    sql`SELECT s.location_id, l.name AS location, s.variant_id, v.sku, v.name, p.name AS product, c.name AS category, c.slug, s.on_hand, s.reserved, s.display, v.avg_cost, v.price, p.tax_rate_bp AS rate
        FROM stock s JOIN locations l ON l.id = s.location_id JOIN product_variants v ON v.id = s.variant_id JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id WHERE s.on_hand > 0`,
  );
  const ins = await q<{ location_id: string; variant_id: string; qty: number; at: string }>(
    db,
    sql`SELECT location_id, variant_id, qty, at::text FROM stock_moves WHERE qty > 0 AND kind IN ('opening','purchase','production','transfer_in','return','exchange_in') ORDER BY at DESC`,
  );
  const lastSale = await q<{ variant_id: string; at: string; sold90: number }>(
    db,
    sql`SELECT variant_id, max(at)::text AS at, coalesce(-sum(qty) FILTER (WHERE at > now() - interval '90 days'),0)::int AS sold90 FROM stock_moves WHERE kind = 'sale' GROUP BY 1`,
  );
  const today = todayIST();
  const byKey = new Map<string, { qty: number; at: string }[]>();
  for (const m of ins) {
    const k = `${m.location_id}|${m.variant_id}`;
    byKey.set(k, [...(byKey.get(k) ?? []), { qty: n(m.qty), at: m.at }]);
  }
  return stockRows.map((s) => {
    let left = n(s.on_hand);
    let oldest = today;
    let weighted = 0;
    for (const m of byKey.get(`${s.location_id}|${s.variant_id}`) ?? []) {
      if (left <= 0) break;
      const take = Math.min(left, m.qty);
      const d = istDate(new Date(m.at));
      oldest = d;
      weighted += take * daysBetweenStr(d, today);
      left -= take;
    }
    const age = daysBetweenStr(oldest, today);
    const ls = lastSale.find((x) => x.variant_id === s.variant_id);
    return {
      locationId: s.location_id,
      location: s.location,
      variantId: s.variant_id,
      sku: s.sku,
      name: `${s.product} (${s.name})`,
      category: s.category,
      slug: s.slug,
      onHand: n(s.on_hand),
      reserved: n(s.reserved),
      display: n(s.display),
      avgCost: n(s.avg_cost),
      price: n(s.price),
      rateBp: n(s.rate),
      ageDays: age,
      avgAgeDays: n(s.on_hand) ? Math.round(weighted / n(s.on_hand)) : 0,
      daysSinceSale: ls ? daysBetweenStr(istDate(new Date(ls.at)), today) : null,
      sold90: n(ls?.sold90),
      value: n(s.on_hand) * n(s.avg_cost),
    };
  });
}

export function ageBuckets(rows: { ageDays: number; value: number; onHand: number }[]) {
  const b = [
    { label: "0-30 days", max: 30, units: 0, value: 0 },
    { label: "31-90 days", max: 90, units: 0, value: 0 },
    { label: "91-180 days", max: 180, units: 0, value: 0 },
    { label: "180+ days", max: Infinity, units: 0, value: 0 },
  ];
  for (const r of rows) {
    const x = b.find((y) => r.ageDays <= y.max)!;
    x.units += r.onHand;
    x.value += r.value;
  }
  return b;
}

function daysBetweenStr(a: string, b: string) {
  return Math.max(0, Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400_000));
}

export async function workshopThroughput(db: Executor, weeks = 12) {
  const since = addDays(todayIST(), -weeks * 7);
  const rows = await q<{ week: string; done: number; on_time: number; avg_days: number }>(
    db,
    sql`SELECT to_char(date_trunc('week', completed_at AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM-DD') AS week, count(*)::int AS done,
          count(*) FILTER (WHERE promised_date IS NULL OR (completed_at AT TIME ZONE 'Asia/Kolkata')::date <= promised_date)::int AS on_time,
          avg(extract(epoch FROM completed_at - created_at) / 86400)::numeric(6,1) AS avg_days
        FROM job_cards WHERE status = 'done' AND completed_at >= ${since}::date GROUP BY 1 ORDER BY 1`,
  );
  return rows.map((x) => ({ week: x.week, done: n(x.done), onTime: n(x.on_time), avgDays: n(x.avg_days) }));
}

/** Historical stage durations (days) per stage id, for delay prediction and reports. */
export async function stageDurations(db: Executor) {
  const rows = await q<{ stage: string; days: number }>(db, sql`SELECT stage, extract(epoch FROM left_at - entered_at) / 86400 AS days FROM job_stage_log WHERE left_at IS NOT NULL AND entered_at > now() - interval '180 days'`);
  const m = new Map<string, number[]>();
  for (const r of rows) m.set(r.stage, [...(m.get(r.stage) ?? []), n(r.days)]);
  return m;
}

export async function deliveriesOnTime(db: Executor, r: Range) {
  const [x] = await q<{ total: number; on_slot: number; on_promise: number; failed: number }>(
    db,
    sql`SELECT count(*) FILTER (WHERE d.status = 'delivered')::int AS total,
          count(*) FILTER (WHERE d.status = 'delivered' AND (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date <= d.scheduled_date)::int AS on_slot,
          count(*) FILTER (WHERE d.status = 'delivered' AND (o.promised_date IS NULL OR (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date <= o.promised_date))::int AS on_promise,
          count(*) FILTER (WHERE d.status = 'failed')::int AS failed
        FROM deliveries d LEFT JOIN orders o ON o.id = d.order_id WHERE d.scheduled_date BETWEEN ${addDays(r.from, -10)} AND ${r.to} AND (d.delivered_at IS NULL OR (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${r.from} AND ${r.to}) AND ${br("d", r.branchId)}`,
  );
  const total = n(x.total);
  return { total, onSchedule: n(x.on_slot), onPromise: n(x.on_promise), failed: n(x.failed), onSchedulePct: total ? Math.round((n(x.on_slot) / total) * 100) : 0, onPromisePct: total ? Math.round((n(x.on_promise) / total) * 100) : 0 };
}

export async function leadsBySource(db: Executor, r: Range) {
  return (
    await q<{ source: string; leads: number; won: number; lost: number; open: number }>(
      db,
      sql`SELECT source, count(*)::int AS leads, count(*) FILTER (WHERE stage = 'won')::int AS won, count(*) FILTER (WHERE stage = 'lost')::int AS lost,
            count(*) FILTER (WHERE stage NOT IN ('won','lost'))::int AS open
          FROM leads l WHERE (l.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${r.from} AND ${r.to} AND ${br("l", r.branchId)} GROUP BY 1 ORDER BY leads DESC`,
    )
  ).map((x) => ({ ...x, leads: n(x.leads), won: n(x.won), lost: n(x.lost), open: n(x.open), conversion: n(x.won) + n(x.lost) > 0 ? Math.round((n(x.won) / (n(x.won) + n(x.lost))) * 100) : 0 }));
}

/** Win rate per source over all decided leads (for lead scoring). */
export async function sourceWinRates(db: Executor) {
  const rows = await q<{ source: string; won: number; decided: number }>(db, sql`SELECT source, count(*) FILTER (WHERE stage = 'won')::int AS won, count(*) FILTER (WHERE stage IN ('won','lost'))::int AS decided FROM leads GROUP BY 1`);
  return Object.fromEntries(rows.map((x) => [x.source, (n(x.won) + 1) / (n(x.decided) + 4)]));
}

export async function quoteConversion(db: Executor, r: Range) {
  const [x] = await q<{ total: number; converted: number; lost: number; open: number; value: number; won_value: number }>(
    db,
    sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'converted')::int AS converted, count(*) FILTER (WHERE status IN ('rejected','expired'))::int AS lost,
          count(*) FILTER (WHERE status IN ('draft','sent','accepted'))::int AS open, coalesce(sum(total),0)::bigint AS value, coalesce(sum(total) FILTER (WHERE status = 'converted'),0)::bigint AS won_value
        FROM quotes qt WHERE qt.status <> 'superseded' AND (qt.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${r.from} AND ${r.to} AND ${br("qt", r.branchId)}`,
  );
  const decided = n(x.converted) + n(x.lost);
  return { total: n(x.total), converted: n(x.converted), lost: n(x.lost), open: n(x.open), value: n(x.value), wonValue: n(x.won_value), rate: decided ? Math.round((n(x.converted) / decided) * 100) : 0 };
}

export async function quoteHistory(db: Executor) {
  const rows = await q<{ pct: number; won: boolean }>(db, sql`SELECT CASE WHEN subtotal > 0 THEN discount * 100.0 / subtotal ELSE 0 END AS pct, status = 'converted' AS won FROM quotes WHERE status IN ('converted','rejected','expired')`);
  return rows.map((x) => ({ discountPct: n(x.pct), won: Boolean(x.won) }));
}

export async function gstSummary(db: Executor, r: Range) {
  const rows = await q<{ hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number; qty: number }>(
    db,
    sql`SELECT h->>'hsn' AS hsn, (h->>'rateBp')::int AS rate, sum((h->>'qty')::numeric)::int AS qty, sum((h->>'taxable')::bigint)::bigint AS taxable,
          sum((h->>'cgst')::bigint)::bigint AS cgst, sum((h->>'sgst')::bigint)::bigint AS sgst, sum((h->>'igst')::bigint)::bigint AS igst
        FROM invoices i, jsonb_array_elements(i.hsn_summary) h WHERE i.status = 'issued' AND i.invoice_date BETWEEN ${r.from} AND ${r.to} AND ${br("i", r.branchId)} GROUP BY 1,2 ORDER BY 1,2`,
  );
  return rows.map((x) => ({ hsn: x.hsn, rateBp: n(x.rate), qty: n(x.qty), taxable: n(x.taxable), cgst: n(x.cgst), sgst: n(x.sgst), igst: n(x.igst) }));
}

export async function monthlyCategoryUnits(db: Executor, months = 18) {
  const since = addDays(todayIST(), -months * 31);
  const rows = await q<{ slug: string; name: string; month: string; units: number; value: number }>(
    db,
    sql`SELECT c.slug, c.name, to_char(o.order_date,'YYYY-MM') AS month, sum(l.qty)::int AS units, sum(l.amount)::bigint AS value
        FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN products p ON p.id = l.product_id JOIN categories c ON c.id = p.category_id
        WHERE o.status <> 'cancelled' AND o.order_date >= ${since} GROUP BY 1,2,3 ORDER BY 3`,
  );
  return rows.map((x) => ({ ...x, units: n(x.units), value: n(x.value) }));
}

export async function lowMaterials(db: Executor) {
  return (
    await q<{ id: string; code: string; name: string; unit: string; qty: number; reorder: number }>(
      db,
      sql`SELECT m.id, m.code, m.name, m.unit, coalesce(sum(ms.qty),0)::float AS qty, m.reorder_level::float AS reorder FROM materials m LEFT JOIN material_stock ms ON ms.material_id = m.id
          WHERE m.active GROUP BY m.id HAVING coalesce(sum(ms.qty),0) < m.reorder_level ORDER BY (coalesce(sum(ms.qty),0) / nullif(m.reorder_level,0)) NULLS FIRST`,
    )
  ).map((x) => ({ ...x, qty: n(x.qty), reorder: n(x.reorder) }));
}
