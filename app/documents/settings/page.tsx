import Link from "next/link";
import { EmptyState } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { checkPageAccess } from "@/lib/authority/page";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import { documentsAccess } from "@/lib/documents/access";
import { loadLook, NUMBERED_KINDS, type LookData } from "@/lib/documents/look";
import { SETTINGS_SECTIONS, type SettingsSection } from "@/lib/documents/settings-sections";

export const dynamic = "force-dynamic";

// Documents · Settings (Documents spec v1.0, section 11): an index of five
// focused sections in place of one long form, each saying what is set now.

function summary(key: SettingsSection, d: LookData): string {
  const L = d.look;
  switch (key) {
    case "appearance":
      return `${L.template.charAt(0).toUpperCase()}${L.template.slice(1)} template, ${L.logoUrl ? "your logo" : "no logo"}${L.accentColour ? ", your colour" : ""}`;
    case "business":
      return [L.tradingName || d.businessName, L.tin ? "TIN added" : "No TIN"].join(" · ");
    case "numbering": {
      const inv = NUMBERED_KINDS[0];
      const prefix = (d.plus ? (L.numberPrefixes[inv.type] ?? "").trim() : "") || inv.standard;
      return `Next invoice ${prefix}-${L.numberYear || !d.plus ? `${new Date().getFullYear()}-` : ""}${String(d.next[inv.type] ?? 1).padStart(4, "0")}`;
    }
    case "terms":
      return L.footerNote ? `“${L.footerNote.length > 70 ? `${L.footerNote.slice(0, 70)}…` : L.footerNote}”` : "No default terms yet";
    default:
      return "WhatsApp and email through Ascend, or your own WhatsApp";
  }
}

export default async function DocumentSettings() {
  await checkPageAccess("/documents");
  const access = await documentsAccess();
  const data = access?.canSettings ? await loadLook(access.workspace.businessId).catch(() => null) : null;

  return (
    <DocumentsFrame tab="settings" canCreate={access?.canCreate ?? false} canSettings={access?.canSettings ?? false}>
      {!access ? (
        <EmptyState title="Sign in to change document settings." detail="We send a code to the WhatsApp number your business is set up with." />
      ) : !access.canSettings ? (
        <EmptyState title="Document settings are for the owner." detail="Ask the owner to change how documents look, their numbering or their terms." />
      ) : data === null ? (
        <EmptyState title="We could not load your settings just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <div className="flex max-w-[760px] flex-col gap-3">
          <p className="text-[13.5px] leading-relaxed text-neutral-600">
            Changes here apply to future documents. Documents already issued keep the look, details and terms they were issued with.
          </p>
          <nav aria-label="Document settings" className="flex flex-col overflow-hidden rounded-panel border border-line-brand bg-white">
            {SETTINGS_SECTIONS.map((s, i) => (
              <Link
                key={s.key}
                href={`/documents/settings/${s.key}`}
                className={`tap flex min-h-[64px] items-center gap-3 px-4 py-3 hover:bg-teal-50 ${i > 0 ? "border-t border-neutral-100" : ""}`}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-sans text-[15px] font-semibold text-ink-heading">{s.title}</span>
                  <span className="text-[13px] text-neutral-600">{s.what}</span>
                  <span className="truncate text-xs text-teal-800">{summary(s.key, data)}</span>
                </span>
                <Icon name="chev" size={16} />
              </Link>
            ))}
          </nav>
        </div>
      )}
    </DocumentsFrame>
  );
}
