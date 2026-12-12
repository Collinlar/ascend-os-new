import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import ApprovalsDesk from "@/components/office/ApprovalsDesk";
import { MODULES, officeTabs } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { decidersFor, loadApprovals, loadDeciders, loadMembers, officeContext } from "@/lib/office/load";

export const dynamic = "force-dynamic";

// Office, Approvals (Modules M2). Every request that waits on a yes: a
// refund from the till, money spent above the business's limit, something
// to buy, time off. One at a time, with what the decider needs beside it.
// Whoever runs the place sees them all; anyone else sees only their own.
//
// Office spec v1.0, 9.1: the personal count ("Needs my decision") and the
// business count ("All pending") come from the same requests with different
// tests, so the Overview and this page can never disagree about either.

export default async function Approvals({ searchParams }: { searchParams: { id?: string } }) {
  await checkPageAccess("/work/approvals");
  const ctx = await officeContext();
  if (ctx === "not_included") redirect("/grow");
  if (ctx === "signed_out" || ctx === "unreadable") {
    return (
      <ModulePage identity={MODULES.office} title="Approvals">
        <EmptyState
          title={ctx === "signed_out" ? "Sign in to see what is waiting." : "We could not open Approvals just now."}
          detail={ctx === "signed_out" ? "We send a code to the WhatsApp number your business is set up with." : "Refresh in a moment. Nothing has changed."}
        />
      </ModulePage>
    );
  }
  if (!ctx.modules.approvals) redirect("/work");

  const all = await loadApprovals(ctx).catch(() => null);
  const items = all ? (ctx.runsThePlace ? all : all.filter((a) => a.isOwnRequest)) : null;
  const waiting = items?.filter((a) => a.canDecide).length ?? 0;
  // For what waits on somebody else: who that could be, by name, or that
  // nobody can yet (9.2, "When no eligible approver exists, identify it").
  const elsewhere = items?.filter((a) => a.status === "requested" && !a.canDecide) ?? [];
  const deciders = elsewhere.length > 0 ? await loadDeciders(await loadMembers(ctx.businessId)).catch(() => []) : [];
  const whoCanDecide: Record<string, string[]> = {};
  for (const a of elsewhere) whoCanDecide[a.id] = decidersFor(a, deciders);

  return (
    <ModulePage
      identity={MODULES.office}
      title="Approvals"
      tabs={officeTabs(ctx.capabilities, "/work/approvals", { runsThePlace: ctx.runsThePlace, waiting })}
    >
      {items === null ? (
        <EmptyState title="We could not load the requests just now." detail="Refresh in a moment. Nothing has been decided." />
      ) : (
        <ApprovalsDesk items={items} whoCanDecide={whoCanDecide} decider={ctx.runsThePlace} startWith={/^[0-9a-f-]{36}$/i.test(searchParams.id ?? "") ? searchParams.id : null} />
      )}
    </ModulePage>
  );
}
