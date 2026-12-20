import Link from "next/link";
import { EmptyState } from "@/components/shell/Page";
import { ModulePage } from "@/components/shell/Module";
import { Icon } from "@/components/shell/icons";
import ImportCustomers from "@/components/customers/ImportCustomers";
import { MODULES } from "@/lib/nav/modules";
import { checkPageAccess } from "@/lib/authority/page";
import { customersContext } from "@/lib/customers/context";

export const dynamic = "force-dynamic";

// Bring customers in from a spreadsheet (20 December 2026): free, no cap.
// For whoever manages customers (customers.manage).

export default async function ImportCustomersPage() {
  await checkPageAccess("/customers/import");
  const ctx = await customersContext().catch(() => null);
  return (
    <ModulePage identity={MODULES.customers} title="Bring in your customers">
      <Link href="/customers" className="tap mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-[13.5px] font-semibold text-teal-700 hover:text-teal-800">
        <Icon name="back" size={16} />
        Customers
      </Link>
      {!ctx ? (
        <EmptyState title="Sign in to bring your customers in." detail="We send a code to the WhatsApp number your business is set up with." />
      ) : !ctx.canManage ? (
        <EmptyState title="Bringing customers in is for whoever manages your customers." detail="Ask the owner or a manager to bring the list in." />
      ) : (
        <ImportCustomers />
      )}
    </ModulePage>
  );
}
