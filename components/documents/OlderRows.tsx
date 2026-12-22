import Link from "next/link";
import { formatGHS } from "@/lib/money";
import { Panel } from "@/components/shell/Page";
import { StatusPill } from "@/components/shell/Parts";
import { OLDER_KIND, olderDay, olderMonth, olderState, type OlderRow } from "@/lib/documents/older";

// Records from the older Ascend, in the same shape as the document list so
// an owner reads both the same way.

export default function OlderRows({ rows, back, showParty = true }: { rows: OlderRow[]; back?: string; showParty?: boolean }) {
  return (
    <Panel>
      {rows.map((r, i) => {
        const st = olderState(r);
        return (
          <Link
            key={r.id}
            href={back ? `/documents/older/${r.id}?back=${encodeURIComponent(back)}` : `/documents/older/${r.id}`}
            className={`tap flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[14px] hover:bg-teal-50 lg:grid lg:grid-cols-[210px_minmax(0,1fr)_130px_150px] ${i > 0 ? "border-t border-neutral-100" : ""}`}
          >
            <span className="order-1 flex min-w-0 flex-1 flex-col lg:order-none lg:flex-none">
              <span className={`truncate font-semibold text-ink ${r.number ? "mono text-[13px]" : ""}`}>{r.number ?? OLDER_KIND[r.kind]}</span>
              <span className="text-xs text-neutral-600">
                {r.number ? `${OLDER_KIND[r.kind]} · ` : ""}
                {olderDay(r.on)}
              </span>
            </span>
            <span className="order-3 min-w-0 flex-1 truncate text-neutral-700 lg:order-none">
              {showParty ? r.party ?? (r.kind === "expense" ? "Paid out" : "No name given") : null}
              {r.period ? <span className="text-neutral-600">{showParty ? ", " : ""}for {olderMonth(r.period)}</span> : null}
            </span>
            <span className="num order-2 text-right font-bold text-ink lg:order-none">{r.total === null ? "" : formatGHS(r.total)}</span>
            {/* Starts the second line on a phone, so a long number is not cut. */}
            <span aria-hidden className="order-2 h-0 basis-full lg:hidden" />
            <span className="order-3 lg:order-none">
              <StatusPill tone={st.tone}>{st.text}</StatusPill>
            </span>
          </Link>
        );
      })}
    </Panel>
  );
}
