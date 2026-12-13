import Link from "next/link";
import type { ReactNode } from "react";
import { ModulePage, type ModuleSearch } from "@/components/shell/Module";
import { primaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { MODULES } from "@/lib/nav/modules";

// Documents' frame (Documents spec v1.0, 3.1): three destinations, Overview,
// All documents and Settings, and one New document action. A document, the
// editor and the customer's view open under these, never as tabs of their
// own. Settings shows only to people who can change it.

export type DocumentsTab = "overview" | "all" | "settings";

export const DOCUMENTS_SUBTITLE = "Quote professionally. Invoice easily. Get paid faster.";

export function DocumentsFrame({
  tab,
  canCreate,
  canSettings,
  title,
  search,
  children,
}: {
  tab: DocumentsTab;
  canCreate: boolean;
  canSettings: boolean;
  title?: string;
  search?: ModuleSearch;
  children: ReactNode;
}) {
  const tabs = [
    { label: "Overview", href: "/documents", current: tab === "overview" },
    { label: "All documents", href: "/documents/all", current: tab === "all" },
    ...(canSettings ? [{ label: "Settings", href: "/documents/settings", current: tab === "settings" }] : []),
  ];
  return (
    <ModulePage
      identity={{ ...MODULES.documents, tagline: DOCUMENTS_SUBTITLE }}
      title={title}
      tabs={tabs}
      search={search}
      action={
        canCreate ? (
          <Link href="/documents/new" className={primaryAction}>
            <Icon name="plus" size={16} />
            New document
          </Link>
        ) : undefined
      }
    >
      {children}
    </ModulePage>
  );
}
