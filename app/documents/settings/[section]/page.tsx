import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, secondaryAction } from "@/components/shell/Page";
import { Icon } from "@/components/shell/icons";
import { checkPageAccess } from "@/lib/authority/page";
import { DocumentsFrame } from "@/components/documents/DocumentsFrame";
import LookEditor from "@/components/documents/LookEditor";
import { documentsAccess } from "@/lib/documents/access";
import { loadLook } from "@/lib/documents/look";
import { SETTINGS_SECTIONS } from "@/lib/documents/settings-sections";

export const dynamic = "force-dynamic";

// One Documents Settings section (Documents spec v1.0, section 11). Four of
// them edit the saved look; Delivery preferences says how documents reach
// customers today and where reminders are set, without pretending to switches
// that do not exist yet.

export default async function DocumentSettingsSection({ params }: { params: { section: string } }) {
  await checkPageAccess("/documents");
  const section = SETTINGS_SECTIONS.find((s) => s.key === params.section);
  if (!section) notFound();
  const access = await documentsAccess();
  const data = access?.canSettings && section.key !== "delivery" ? await loadLook(access.workspace.businessId).catch(() => null) : null;

  return (
    <DocumentsFrame tab="settings" title={section.title} canCreate={access?.canCreate ?? false} canSettings={access?.canSettings ?? false}>
      <Link href="/documents/settings" className={`${secondaryAction} mb-4 min-h-[44px]`}>
        <Icon name="back" size={15} />
        All settings
      </Link>
      {!access ? (
        <EmptyState title="Sign in to change document settings." detail="We send a code to the WhatsApp number your business is set up with." />
      ) : !access.canSettings ? (
        <EmptyState title="Document settings are for the owner." detail="Ask the owner to change how documents look, their numbering or their terms." />
      ) : section.key === "delivery" ? (
        <Delivery />
      ) : data === null ? (
        <EmptyState title="We could not load your settings just now." detail="Nothing is lost. Refresh in a moment." />
      ) : (
        <LookEditor data={data} section={section.key} />
      )}
    </DocumentsFrame>
  );
}

function Delivery() {
  return (
    <div className="flex max-w-[760px] flex-col gap-3">
      <section className="flex flex-col gap-2 rounded-panel border border-line-brand bg-white p-4 sm:p-[18px]">
        <h2 className="font-sans text-[16px] font-semibold text-ink-heading">How a document reaches the customer</h2>
        <ul className="flex flex-col gap-2 text-[13.5px] leading-relaxed text-ink">
          <li>
            <strong>Through Ascend.</strong> When you issue a quotation, invoice, proforma or receipt, you choose WhatsApp, email or both. Ascend sends a secure link, and the document shows Sent, Delivered or Read only when WhatsApp or the email service confirms it. Each WhatsApp message uses your Ascend Balance.
          </li>
          <li>
            <strong>From your own WhatsApp.</strong> On any issued document, Share on WhatsApp opens your WhatsApp with the link and the words ready. Ascend records that you opened it, not that it arrived.
          </li>
          <li>
            <strong>As a PDF.</strong> Download it to print or attach yourself. Downloading again never makes a new document.
          </li>
        </ul>
      </section>
      <section className="flex flex-col gap-2 rounded-panel border border-line-brand bg-white p-4 sm:p-[18px]">
        <h2 className="font-sans text-[16px] font-semibold text-ink-heading">Payment reminders</h2>
        <p className="text-[13.5px] leading-relaxed text-ink">
          While an invoice is overdue, Ascend reminds the customer once a week, six times at most, and stops as soon as it is paid or credited. It is on for every invoice, and each WhatsApp reminder uses your Ascend Balance like any message. You can change the timing in Automation.
        </p>
        <Link href="/automation" className={`${secondaryAction} min-h-[44px] self-start`}>
          Open reminders in Automation
        </Link>
      </section>
      <p className="text-xs leading-relaxed text-neutral-600">
        A customer who asked not to be messaged is never sent a document or a reminder through Ascend. You can still share it with them yourself.
      </p>
    </div>
  );
}
