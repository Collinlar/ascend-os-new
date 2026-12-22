import Link from "next/link";
import { currentPersonId } from "@/lib/auth/session";
import { activeMembership } from "@/lib/auth/active-business";
import { checkPageAccess } from "@/lib/authority/page";
import { loadOwnerVerification } from "@/lib/verification";
import VerifyBusiness from "@/components/readiness/VerifyBusiness";

export const dynamic = "force-dynamic";

// Get verified (0229, Collins 21 Dec 2026). Open to every business, with or
// without the Readiness product: verification is free and its mark shows on
// the shop and shared documents too. The owner sends their Ghana Card
// (front, back, a selfie holding it) and the business TIN once, free. A
// Registrar-General certificate is optional. Ascend checks them by hand.

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" });

export default async function VerifyPage() {
  await checkPageAccess("/settings/verification");
  const personId = await currentPersonId();
  const membership = personId
    ? await activeMembership<{ business_id: string; role: { key: string } | Array<{ key: string }> | null; business: { name: string } | Array<{ name: string }> | null }>(
        personId,
        "business_id, role:role_id(key), business:business_id(name)"
      )
    : null;
  const role = Array.isArray(membership?.role) ? membership?.role[0]?.key : membership?.role?.key;
  const businessName = (Array.isArray(membership?.business) ? membership?.business[0]?.name : membership?.business?.name) ?? "your business";
  const v = membership ? await loadOwnerVerification(membership.business_id).catch(() => null) : null;

  let body: React.ReactNode;
  if (!membership || !v) {
    body = <p className="mt-8 text-ink-muted">Verify your WhatsApp number to continue.</p>;
  } else if (!v.ready) {
    body = <p className="mt-8 text-ink-muted">Verification switches on after this week&apos;s update.</p>;
  } else if (v.identity === "verified") {
    body = (
      <div className="mt-8 border border-teal-200 bg-teal-light px-5 py-5">
        <p className="font-medium text-ink">{businessName} is verified{v.registration === "verified" ? " and registered" : ""}.</p>
        <p className="mt-1 text-sm text-ink-muted">
          Ascend checked the Ghana Card {v.latest?.card}{v.latest?.reviewedAt ? ` on ${when(v.latest.reviewedAt)}` : ""}.
          {" "}The verified mark now shows on your shop, your shared documents and your campaigns.
        </p>
      </div>
    );
  } else if (v.latest?.status === "submitted") {
    body = (
      <div className="mt-8 border border-line bg-light-grey px-5 py-5">
        <p className="font-medium text-ink">We have your documents.</p>
        <p className="mt-1 text-sm text-ink-muted">
          Sent on {when(v.latest.submittedAt)} with the Ghana Card {v.latest.card}
          {v.latest.registrationNumber ? ` and registration ${v.latest.registrationNumber}` : ""}. Ascend is checking them. You will see the answer here.
        </p>
      </div>
    );
  } else if (role !== "owner") {
    body = <p className="mt-8 text-ink-muted">Only the owner of {businessName} can send these documents. Ask them to open this page.</p>;
  } else {
    body = (
      <>
        {v.latest?.status === "sent_back" && (
          <div className="mt-8 border border-gold bg-gold-light px-5 py-4" role="status">
            <p className="font-medium text-gold-dark">Ascend could not verify the documents you sent.</p>
            {v.latest.reason && <p className="mt-1 text-sm text-ink">{v.latest.reason}</p>}
          </div>
        )}
        {v.latest?.status === "revoked" && (
          <div className="mt-8 border border-gold bg-gold-light px-5 py-4" role="status">
            <p className="font-medium text-gold-dark">Ascend took the verification away.</p>
            {v.latest.reason && <p className="mt-1 text-sm text-ink">{v.latest.reason}</p>}
          </div>
        )}
        <VerifyBusiness businessId={membership.business_id} />
      </>
    );
  }

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-2xl px-5 pb-24 pt-14">
        <Link href="/settings" className="tap inline-flex min-h-[44px] items-center text-sm font-medium text-teal-dark">Back to Settings</Link>
        <h1 className="mt-4 max-w-md text-3xl font-semibold leading-display text-ink">Get your business verified</h1>
        <p className="mt-3 max-w-lg text-ink-muted">
          Ascend checks who runs the business, once and free. A verified business gets a verified mark on its shop and documents, and 40 more Trust points,
          which lenders read alongside your Sustainability Score.
        </p>
        {body}
      </div>
    </main>
  );
}
