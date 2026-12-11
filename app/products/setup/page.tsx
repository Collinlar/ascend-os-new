import { redirect } from "next/navigation";
import { checkPageAccess } from "@/lib/authority/page";
import { currentWorkspace } from "@/lib/nav/workspace";
import { unfinishedJob } from "@/lib/setup/load";

export const dynamic = "force-dynamic";

// "Products and setup" is gone (Products, Catalogue & Setup spec v1.0,
// section 16). Its address stays for bookmarks, old links and WhatsApp
// messages: a file still waiting opens where it stopped, otherwise Add
// products, the three ways in that replaced its five cards.

export default async function OldSetupPage() {
  await checkPageAccess("/products/setup");
  const workspace = await currentWorkspace().catch(() => null);
  const pending = workspace ? await unfinishedJob(workspace.businessId).catch(() => null) : null;
  redirect(pending ? `/products/setup/${pending.id}` : "/products/add");
}
