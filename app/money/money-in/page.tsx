import Link from "next/link";
import { redirect } from "next/navigation";
import { ModulePage } from "@/components/shell/Module";
import { EmptyState } from "@/components/shell/Page";
import { MODULES } from "@/lib/nav/modules";
import { currentWorkspace } from "@/lib/nav/workspace";
import { currentPersonId } from "@/lib/auth/session";
import { resolveAuthority } from "@/lib/authority/context";
import { checkPageAccess } from "@/lib/authority/page";
import { supabaseServer } from "@/lib/supabase";
import { todayInAccra } from "@/lib/reporting/money-period";
import { canRecordExpense } from "@/components/money/MoneyFrame";
import RecordMoneyIn from "@/components/money/RecordMoneyIn";

export const dynamic = "force-dynamic";

// Record money in that is not a sale (Ascend Money spec v1.0, 7.1; 0216).
// A focused page, like Record expense. Owners, managers and accountants.

export default async function RecordMoneyInPage({ searchParams }: { searchParams: { from?: string } }) {
  await checkPageAccess("/money");
  const workspace = await currentWorkspace().catch(() => null);
  if (!workspace) redirect("/signin");
  const ctx = await resolveAuthority(await currentPersonId(), workspace.businessId).catch(() => null);
  const back = ["transactions", "owed", "bills"].includes(searchParams.from ?? "") ? `/money/${searchParams.from}` : "/money";

  if (!ctx || !canRecordExpense(ctx.permissions)) {
    return (
      <ModulePage identity={MODULES.money} title="Record money in">
        <EmptyState title="You do not have permission to record money in." detail="The owner, a manager or the business's accountant can record money that came into the business." />
      </ModulePage>
    );
  }

  const { data } = await supabaseServer()
    .from("financial_category")
    .select("key, label, sort_order")
    .eq("applies_to", "money_in")
    .eq("active", true)
    .or(`and(business_id.is.null,country_code.eq.GH),business_id.eq.${workspace.businessId}`)
    .order("sort_order");
  const categories = ((data ?? []) as Array<{ key: string; label: string }>).map((c) => ({ key: c.key, label: c.label }));
  const limited = !!ctx.locationScope && ctx.locationScope.length > 0;

  return (
    <ModulePage identity={MODULES.money} title="Record money in">
      <div className="mx-auto max-w-[620px]">
        <Link href={back} className="tap -mt-2 mb-2 inline-flex min-h-[44px] items-center text-[13.5px] font-semibold text-teal-800 hover:underline">
          Back to Money
        </Link>
        {categories.length === 0 ? (
          <EmptyState title="Recording money in switches on after this week's update." detail="Nothing is lost. Sales you record are already in your money in." />
        ) : (
          <RecordMoneyIn
            businessId={workspace.businessId}
            today={todayInAccra()}
            categories={categories}
            places={workspace.places}
            defaultPlace={workspace.placeFilter ?? (limited ? workspace.places[0]?.id ?? null : null)}
            allowBusinessWide={!limited}
            back={back}
          />
        )}
      </div>
    </ModulePage>
  );
}
