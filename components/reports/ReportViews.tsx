// The bodies of the advanced reports added in round 8, R3, from their kept
// figures. Each shows its findings first, then the rows behind them, then
// what you can do (free first) and what the report cannot tell you. Nobody
// is accused of anything: a figure says what the records show, not why.

import Link from "next/link";
import { ghsExact } from "@/components/commercial/Kit";
import { CHANNEL_LABEL } from "@/lib/reporting/home";
import { dayLabel } from "@/lib/reports/basic";
import type { Run } from "@/lib/reports/advanced";
import { BAND_LABEL, BUCKET_LABEL, BUCKET_ORDER, OWED_ACTION, RESTOCK_LABEL, UNSOLD_LABEL, WEEKDAY, hourLabel } from "@/lib/reports/views";

type J = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0) || 0;
const arr = (v: unknown) => (Array.isArray(v) ? (v as J[]) : []);
const has = (v: unknown) => v !== null && v !== undefined;
const qty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });
const pct = (v: unknown) => (has(v) ? `${Math.round(num(v) * 100)}%` : "Not known");
const change = (now: number, before: number) => {
  if (before <= 0) return now > 0 ? "New this period" : "None either time";
  const c = Math.round(((now - before) / before) * 100);
  return c === 0 ? "Same as the 90 days before" : `${c > 0 ? "Up" : "Down"} ${Math.abs(c)}% on the 90 days before`;
};

const card = "flex flex-col gap-3 rounded-[16px] border border-line-brand bg-white px-5 py-[18px] print:border-neutral-300";

export function Tiles({ items }: { items: Array<[string, string, string]> }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(([k, v, s]) => (
        <div key={k} className="flex flex-col gap-1 rounded-[16px] border border-line-brand bg-white px-4 py-3">
          <span className="text-[12.5px] text-neutral-600">{k}</span>
          <span className="num font-heading text-[22px] font-medium leading-tight text-ink-heading">{v}</span>
          <span className="text-[12px] text-neutral-500">{s}</span>
        </div>
      ))}
    </div>
  );
}

/** A table on a computer, a list of small cards on a phone. The first
 *  column is the row's name. */
export function Table({ title, note, columns, rows, empty }: { title: string; note?: string; columns: Array<{ label: string; right?: boolean }>; rows: Array<Array<string>>; empty?: string }) {
  const grid = { gridTemplateColumns: `minmax(0,2fr) repeat(${columns.length - 1}, minmax(0,1fr))` };
  return (
    <section className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-sans text-[16px] font-semibold text-ink-heading">{title}</h3>
        {note && <span className="text-[12.5px] text-neutral-600">{note}</span>}
      </div>
      {rows.length === 0 ? (
        <p className="text-[13.5px] text-neutral-700">{empty ?? "Nothing to show."}</p>
      ) : (
        <>
          <div className="hidden gap-3 border-b border-neutral-100 pb-2 text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500 lg:grid" style={grid}>
            {columns.map((c) => (
              <span key={c.label} className={c.right ? "text-right" : ""}>{c.label}</span>
            ))}
          </div>
          <ul className="flex flex-col divide-y divide-neutral-100">
            {rows.map((r, i) => (
              <li key={i} className="flex flex-col gap-1 py-2.5 lg:grid lg:items-center lg:gap-3" style={grid}>
                <span className="text-[14px] font-semibold text-ink">{r[0]}</span>
                <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-neutral-600 lg:contents lg:text-[13.5px] lg:text-ink">
                  {r.slice(1).map((v, j) => (
                    <span key={j} className={columns[j + 1].right ? "lg:text-right" : ""}>
                      <span className="lg:hidden">{columns[j + 1].label}: </span>
                      <span className="num">{v}</span>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function Actions({ items }: { items: Array<{ label: string; detail: string; href?: string }> }) {
  return (
    <section className={card} aria-labelledby="do">
      <h3 id="do" className="font-sans text-[16px] font-semibold text-ink-heading">What you can do</h3>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {items.map((a) => (
          <li key={a.label}>
            {a.href ? (
              <Link href={a.href} className="tap flex min-h-[64px] flex-col justify-center gap-0.5 rounded-[14px] border border-neutral-200 px-4 py-3 hover:border-teal-brand">
                <span className="text-[14px] font-bold text-ink">{a.label}</span>
                <span className="text-[12.5px] text-neutral-600">{a.detail}</span>
              </Link>
            ) : (
              <div className="flex min-h-[64px] flex-col justify-center gap-0.5 rounded-[14px] bg-teal-50 px-4 py-3">
                <span className="text-[14px] font-bold text-ink">{a.label}</span>
                <span className="text-[12.5px] text-neutral-700">{a.detail}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Care({ text }: { text: string }) {
  return (
    <section className={`${card} bg-neutral-50`} aria-labelledby="care">
      <h3 id="care" className="font-sans text-[15px] font-semibold text-ink-heading">Read with care</h3>
      <p className="text-[13.5px] leading-relaxed text-neutral-700">{text}</p>
    </section>
  );
}

function Bars({ title, items }: { title: string; items: Array<{ label: string; value: number; shown: string }> }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <section className={card}>
      <h3 className="font-sans text-[16px] font-semibold text-ink-heading">{title}</h3>
      <div aria-hidden className="flex h-[120px] items-end gap-1">
        {items.map((i) => (
          <div key={i.label} className="flex-1 rounded-t-[4px] bg-teal-brand" style={{ height: `${Math.max(2, (Math.max(i.value, 0) / max) * 100)}%` }} title={`${i.label}: ${i.shown}`} />
        ))}
      </div>
      <div aria-hidden className="flex justify-between text-[11.5px] text-neutral-500">
        <span>{items[0]?.label}</span>
        <span>{items[items.length - 1]?.label}</span>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {items.map((i) => (
            <tr key={i.label}><th scope="row">{i.label}</th><td>{i.shown}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ReportBody({ run, multiPlace, missingCosts }: { run: Run; multiPlace: boolean; missingCosts: number }) {
  const f = run.figures as J;
  switch (run.reportKey) {
    case "restock": {
      const rows = arr(f.rows);
      return (
        <>
          <Tiles
            items={[
              ["Out of stock now", `${num(f.out_now)}`, "Selling until it ran out"],
              ["Run out within 7 days", `${num(f.within_7)}`, "At the last 30 days' pace"],
              ["Within 14 days", `${num(f.within_14)}`, `${num(f.below_mark)} more at or under their low mark`],
              ["To restock at cost", ghsExact(num(f.restock_cost)), num(f.costed) === num(f.listed) ? "Enough for 30 days" : `Enough for 30 days, ${num(f.costed)} of ${num(f.listed)} with a cost`],
            ]}
          />
          <Table
            title="Restock first"
            note="Soonest to run out first"
            columns={[{ label: "Product" }, { label: "In stock", right: true }, { label: "On order", right: true }, { label: "Sold, 30 days", right: true }, { label: "Days left", right: true }, { label: "Suggested", right: true }, { label: "What to do" }]}
            rows={rows.map((r) => [
              String(r.name),
              qty(num(r.on_hand)),
              qty(num(r.on_order)),
              qty(num(r.sold_30)),
              num(r.on_hand) <= 0 ? "None left" : has(r.cover) ? `${num(r.cover)}` : "",
              r.do_not_reorder ? "None" : num(r.suggest) > 0 ? qty(num(r.suggest)) : "Covered by your order",
              r.do_not_reorder ? "Marked do not reorder" : RESTOCK_LABEL[String(r.action)] ?? "",
            ])}
            empty="Nothing is running out. Every product that is selling has more than 14 days of stock."
          />
          {num(f.repeat_out) > 0 && (
            <p className="text-[13px] text-neutral-700">
              {num(f.repeat_out)} product{num(f.repeat_out) === 1 ? "" : "s"} ran out twice or more in 90 days. A bigger order, or a higher low mark, keeps {num(f.repeat_out) === 1 ? "it" : "them"} on the shelf.
            </p>
          )}
          <Actions
            items={[
              { label: "Make a stock order", detail: "Free, in Inventory. Nothing is ordered until you send it.", href: "/inventory?tab=purchasing" },
              { label: "Set low-stock marks", detail: "Free. Ascend warns you before a product runs out.", href: "/inventory" },
            ]}
          />
          <Care text="Days left uses the last 30 days of sales. A product that was out of stock for part of that time sells faster than shown. On order counts open stock orders in Ascend only. Products you marked do not reorder are listed but never suggested. Nothing here is a forecast." />
        </>
      );
    }
    case "tied_up": {
      return (
        <>
          <Tiles
            items={[
              ["Stock at cost", ghsExact(num(f.stock_value)), `${num(f.costed)} products with a cost`],
              ["Days of stock", has(f.days_of_stock) ? `${num(f.days_of_stock)} days` : "Not known", "At the 90-day pace"],
              ["Turns a year", has(f.turns_year) ? `${num(f.turns_year)}` : "Not known", "How often stock sells through"],
              ["Slow or not moving", ghsExact(num(f.heavy_value)), has(f.heavy_share) ? `${pct(f.heavy_share)} of stock value, ${num(f.heavy_count)} products` : "No costs to compare"],
            ]}
          />
          <Table
            title="By category"
            note="Share of stock against share of sales"
            columns={[{ label: "Category" }, { label: "Products", right: true }, { label: "At cost", right: true }, { label: "Share of stock", right: true }, { label: "Share of sales", right: true }, { label: "Days of stock", right: true }]}
            rows={arr(f.categories).map((c) => [String(c.category), `${num(c.products)}`, ghsExact(num(c.value)), pct(c.value_share), pct(c.sales_share), has(c.days) ? `${num(c.days)}` : "Not sold"])}
          />
          <Table
            title="Products"
            note="Most money first"
            columns={[{ label: "Product" }, { label: "In stock", right: true }, { label: "At cost", right: true }, { label: "Sold, 90 days", right: true }, { label: "Days of stock", right: true }, { label: "How it moves" }]}
            rows={arr(f.rows).map((r) => [String(r.name), qty(num(r.on_hand)), has(r.value) ? ghsExact(num(r.value)) : "", qty(num(r.sold_90)), has(r.days) ? `${num(r.days)}` : "None sold", BAND_LABEL[String(r.band)] ?? ""])}
          />
          <Actions
            items={[
              { label: "See which to stop buying", detail: "The Slow and non-moving stock report", href: "/reports/advanced/slow_stock" },
              ...(multiPlace ? [{ label: "Move stock to another branch", detail: "Needs a transfer approval", href: "/inventory?tab=activity&view=transfers" }] : []),
              ...(missingCosts > 0 ? [{ label: `Add the missing ${missingCosts} cost${missingCosts === 1 ? "" : "s"}, free`, detail: "Products with no cost are left out of every value here", href: "/products" }] : []),
            ]}
          />
          <Care text={`Stock at cost is what you paid, not what it would sell for. ${num(f.uncosted) > 0 ? `${num(f.uncosted)} product${num(f.uncosted) === 1 ? "" : "s"} with no cost ${num(f.uncosted) === 1 ? "is" : "are"} left out of the values. ` : ""}Days of stock assumes the next 90 days sell like the last 90. Products added in the last 60 days are marked too new to judge.`} />
        </>
      );
    }
    case "sales": {
      const cur = (f.cur ?? {}) as J, prev = (f.prev ?? {}) as J;
      const weeks = arr(f.weeks);
      const weekdays = arr(f.weekdays).filter((w) => num(w.dow) >= 1);
      const best = weekdays.slice().sort((a, b) => num(b.average) - num(a.average))[0];
      const hours = arr(f.hours).slice().sort((a, b) => num(b.sales) - num(a.sales));
      return (
        <>
          <Tiles
            items={[
              ["Net sales", ghsExact(num(cur.net)), change(num(cur.net), num(prev.net))],
              ["Sales", num(cur.sales).toLocaleString("en-GB"), change(num(cur.sales), num(prev.sales))],
              ["Average sale", has(cur.average) ? ghsExact(num(cur.average)) : "None yet", has(prev.average) ? `${ghsExact(num(prev.average))} the 90 days before` : "No sales before to compare"],
              ["Units sold", qty(num(cur.units)), change(num(cur.units), num(prev.units))],
            ]}
          />
          <Bars title="Net sales by week" items={weeks.map((w) => ({ label: dayLabel(String(w.start)), value: num(w.net), shown: ghsExact(num(w.net)) }))} />
          <Table
            title="By channel"
            note="After refunds"
            columns={[{ label: "Channel" }, { label: "Now", right: true }, { label: "Before", right: true }, { label: "Change" }]}
            rows={arr(f.channels).map((c) => [CHANNEL_LABEL[String(c.channel)] ?? String(c.channel), ghsExact(num(c.cur_net)), ghsExact(num(c.prev_net)), change(num(c.cur_net), num(c.prev_net))])}
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Table
              title="Days of the week"
              note={best && num(best.average) > 0 ? `${WEEKDAY[num(best.dow)]} is your best day` : undefined}
              columns={[{ label: "Day" }, { label: "Average a day", right: true }]}
              rows={weekdays.map((w) => [WEEKDAY[num(w.dow)], ghsExact(num(w.average))])}
            />
            <Table
              title="Busiest hours"
              note="Accra time"
              columns={[{ label: "Hour" }, { label: "Sales", right: true }, { label: "Before refunds", right: true }]}
              rows={hours.slice(0, 6).map((h) => [hourLabel(num(h.hour)), `${num(h.sales)}`, ghsExact(num(h.gross))])}
              empty="No sales in this period."
            />
          </div>
          <Table
            title="By category"
            note="Line totals before refunds"
            columns={[{ label: "Category" }, { label: "Now", right: true }, { label: "Before", right: true }, { label: "Change" }]}
            rows={arr(f.categories).map((c) => [String(c.category), ghsExact(num(c.cur)), ghsExact(num(c.prev)), change(num(c.cur), num(c.prev))])}
          />
          <Actions
            items={[
              { label: "See which products carry you", detail: "The Product performance report", href: "/reports/advanced/products" },
              { label: "Today's sales, free", detail: "Basic reports, any period", href: "/reports" },
            ]}
          />
          <Care text={`Compares ${dayLabel(run.from)} to ${dayLabel(run.to, true)} with the 90 days before. Net sales are after refunds, counted the way Basic reports count them; payments are never counted as sales. Categories use line totals before refunds, because a refund is not tied to one product. This shows what sold, not why.`} />
        </>
      );
    }
    case "products": {
      const unsold = (f.unsold ?? {}) as J;
      return (
        <>
          <Tiles
            items={[
              ["Products sold", `${num(f.sold_now)}`, `${num(f.sold_before)} the 90 days before`],
              ["Top 10 share", pct(f.top10_share), "Of sales by money"],
              ["Make 80% of sales", `${num(f.pareto_n)} product${num(f.pareto_n) === 1 ? "" : "s"}`, "The few that carry you"],
              ["Not sold", `${num(unsold.not_sold)}`, `In stock all the same. ${num(unsold.out_now)} more were out of stock.`],
            ]}
          />
          <Table
            title="Top products"
            note="By money, with the rank before"
            columns={[{ label: "Product" }, { label: "Rank", right: true }, { label: "Units", right: true }, { label: "Sales", right: true }, { label: "Share", right: true }, { label: "Rank before", right: true }]}
            rows={arr(f.top).map((r) => [String(r.name), `${num(r.rank_now)}`, qty(num(r.units)), ghsExact(num(r.amount)), pct(r.share), has(r.rank_before) ? `${num(r.rank_before)}` : "Not sold"])}
            empty="No product sales in this period."
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Table
              title="Rising"
              columns={[{ label: "Product" }, { label: "Now", right: true }, { label: "Before", right: true }]}
              rows={arr(f.risers).map((r) => [String(r.name), ghsExact(num(r.amount)), ghsExact(num(r.amount_before))])}
              empty="Nothing rose against the 90 days before."
            />
            <Table
              title="Falling"
              columns={[{ label: "Product" }, { label: "Now", right: true }, { label: "Before", right: true }]}
              rows={arr(f.fallers).map((r) => [String(r.name), ghsExact(num(r.amount)), ghsExact(num(r.amount_before))])}
              empty="Nothing fell against the 90 days before."
            />
          </div>
          <Table
            title="Not sold in 90 days"
            note="Told apart: in stock, out of stock, or new"
            columns={[{ label: "Product" }, { label: "Why" }]}
            rows={arr(f.unsold_rows).map((r) => [String(r.name), UNSOLD_LABEL[String(r.reason)] ?? ""])}
            empty="Every product sold at least once."
          />
          <Actions
            items={[
              { label: "See which to stop buying", detail: "The Slow and non-moving stock report", href: "/reports/advanced/slow_stock" },
              { label: "Keep your best sellers in stock", detail: "The Replenishment priorities report", href: "/reports/advanced/restock" },
            ]}
          />
          <Care text="Ranks are by money from line totals, before refunds. A product out of stock could not sell, so it is told apart from one that sat on the shelf. This shows what sold, not why." />
        </>
      );
    }
    case "owed": {
      const bands = arr(f.bands).slice().sort((a, b) => BUCKET_ORDER.indexOf(String(a.bucket)) - BUCKET_ORDER.indexOf(String(b.bucket)));
      return (
        <>
          <Tiles
            items={[
              ["Owed to you", ghsExact(num(f.outstanding)), `${num(f.open)} open invoice${num(f.open) === 1 ? "" : "s"}`],
              ["Overdue", ghsExact(num(f.overdue)), `${num(f.overdue_count)} invoice${num(f.overdue_count) === 1 ? "" : "s"}`],
              ["Customers overdue", `${num(f.overdue_customers)}`, `${num(f.part_paid)} invoice${num(f.part_paid) === 1 ? "" : "s"} part paid`],
              ["Largest share", has(f.top_share) ? pct(f.top_share) : "None overdue", "Of overdue money, from one customer"],
            ]}
          />
          <Table title="By age" columns={[{ label: "Age" }, { label: "Invoices", right: true }, { label: "Owed", right: true }]} rows={bands.map((b) => [BUCKET_LABEL[String(b.bucket)] ?? String(b.bucket), `${num(b.count)}`, ghsExact(num(b.amount))])} empty="Nothing is owed to you." />
          <Table
            title="By customer"
            note="Most overdue first"
            columns={[{ label: "Customer" }, { label: "Open", right: true }, { label: "Owed", right: true }, { label: "Overdue", right: true }, { label: "Oldest", right: true }]}
            rows={arr(f.customers).map((c) => [String(c.name), `${num(c.open)}`, ghsExact(num(c.outstanding)), ghsExact(num(c.overdue)), num(c.oldest) > 0 ? `${num(c.oldest)} days late` : "Not late"])}
            empty="Nothing is owed to you."
          />
          <Table
            title="Who to chase first"
            columns={[{ label: "Invoice" }, { label: "Customer" }, { label: "Owed", right: true }, { label: "Paid so far", right: true }, { label: "Days late", right: true }, { label: "What to do" }]}
            rows={arr(f.invoices).map((r) => [String(r.number ?? "No number"), String(r.name), ghsExact(num(r.outstanding)), ghsExact(num(r.paid)), has(r.days_overdue) ? `${num(r.days_overdue)}` : "", OWED_ACTION[String(r.action)] ?? ""])}
            empty="Nothing is owed to you."
          />
          <Actions items={[{ label: "See unpaid invoices", detail: "Free. Send a reminder from each invoice.", href: "/documents" }]} />
          <Care text={`As of ${dayLabel(run.to, true)}. Only invoices and sales recorded on Ascend are counted, after payments and credit notes. ${num(f.no_due_date) > 0 ? `${num(f.no_due_date)} invoice${num(f.no_due_date) === 1 ? " has" : "s have"} no due date, so ${num(f.no_due_date) === 1 ? "it cannot" : "they cannot"} be late. ` : ""}This report contacts nobody.`} />
        </>
      );
    }
    case "review": {
      const pr = arr(f.priorities);
      const areas = (f.areas ?? {}) as Record<string, J>;
      const sales = areas.sales ?? {}, stock = areas.stock ?? {}, money = areas.money ?? {}, customers = areas.customers ?? {};
      const statusL = (s: unknown) => (s === "included" ? "Included" : s === "partly" ? "Partly included" : "Left out");
      const tone = (s: unknown) => (s === "included" ? "bg-teal-50 text-teal-800" : s === "partly" ? "bg-gold-100 text-gold-700" : "bg-neutral-100 text-neutral-700");
      const AREA: Record<string, string> = { stock: "Stock", money: "Money", sales: "Sales" };
      const linked = has(customers.linked) ? Math.round(num(customers.linked) * 100) : 0;
      return (
        <>
          <section className={card} aria-labelledby="priorities">
            <h3 id="priorities" className="font-sans text-[18px] font-semibold text-ink-heading">Your three priorities this week</h3>
            {pr.length === 0 ? (
              <p className="text-[13.5px] text-neutral-700">Nothing needs you urgently. No product is running out, nothing is overdue, and no stock is expiring.</p>
            ) : (
              <ol className="flex flex-col divide-y divide-neutral-100">
                {pr.map((p, i) => (
                  <li key={i} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-4">
                    <span className="num flex h-9 w-9 flex-none items-center justify-center rounded-full bg-teal-50 font-sans text-[16px] font-semibold text-teal-800" aria-hidden>{i + 1}</span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">{AREA[String(p.area)] ?? String(p.area)}</span>
                      <span className="font-sans text-[16px] font-semibold text-ink-heading">{String(p.title)}</span>
                      <span className="text-[13.5px] text-ink">{String(p.evidence)}</span>
                      <span className="text-[12.5px] text-neutral-600">{String(p.basis)}</span>
                    </div>
                    <Link href={String(p.href)} className="tap inline-flex min-h-[44px] flex-none items-center self-start rounded-control border-[1.5px] border-teal-700 px-4 text-[13.5px] font-bold text-teal-700 hover:bg-teal-50 print:hidden">
                      {String(p.action)}
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className={card} aria-labelledby="areas">
            <h3 id="areas" className="font-sans text-[16px] font-semibold text-ink-heading">Across your business</h3>
            <ul className="flex flex-col divide-y divide-neutral-100">
              {(
                [
                  ["Sales", sales.status, sales.status === "included" ? `${ghsExact(num(sales.net))}. ${change(num(sales.net), num(sales.prev_net))}.` : "No sales recorded in this period."],
                  ["Stock", stock.status, stock.status === "included" ? `${num(stock.running_low)} running low. ${num(stock.slow)} not sold in 60 days or more.` : "No products track stock."],
                  ["Money", money.status, `${ghsExact(num(money.owed))} owed, ${ghsExact(num(money.overdue))} overdue. Profit is not shown yet${has(money.cost_coverage) ? `; costs cover ${pct(money.cost_coverage)} of products` : ""}.`],
                  ["Customers", customers.status, linked < 50 ? `Only ${linked}% of sales are linked to a customer, too few for findings about people.` : "Customer findings come with Customer repeat analysis, not released yet."],
                ] as Array<[string, unknown, string]>
              ).map(([name, st, detail]) => (
                <li key={name} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-[110px] flex-none text-[14px] font-bold text-ink">{name}</span>
                  <span className={`inline-flex flex-none self-start rounded-full px-2.5 py-0.5 text-[12px] font-bold sm:self-auto ${tone(st)}`}>{statusL(st)}</span>
                  <span className="text-[13.5px] text-neutral-700">{detail}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className={`${card} bg-neutral-50`} aria-labelledby="left-out">
            <h3 id="left-out" className="font-sans text-[15px] font-semibold text-ink-heading">What this review leaves out</h3>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-[13.5px] text-neutral-700">
              <li>Profit: Gross margin by item is not released yet{missingCosts > 0 ? `, and ${missingCosts} product${missingCosts === 1 ? " has" : "s have"} no cost` : ""}.</li>
              <li>Customer findings: they need more sales linked to customers, and the customer report.</li>
              <li>A cash-flow outlook is not available yet. Nothing here is a forecast.</li>
            </ul>
            <p className="text-[12.5px] text-neutral-600">Priorities are chosen by rules from your records: expired stock first, then by the money each involves.</p>
            {missingCosts > 0 && (
              <Link href="/products" className="tap inline-flex min-h-[44px] items-center self-start text-[13.5px] font-bold text-teal-700 hover:text-teal-800 print:hidden">
                Add missing costs, free
              </Link>
            )}
          </section>
        </>
      );
    }
    default:
      return null;
  }
}
