import Link from "next/link";
import { publicPartner } from "@/lib/partners/load";
import { ascendWhatsApp } from "@/lib/billing/load";
import { currentPersonId } from "@/lib/auth/session";
import { ReportPartner } from "@/components/partners/ReportPartner";

export const dynamic = "force-dynamic";

// What a merchant sees when they scan a partner's code (round 7, F1): the
// partner's photo, the name they go by, where they work, and whether
// Ascend has them active right now. Always the payment rule: never pay a
// partner personally. A report form (F5) goes to Ascend; a serious report
// from a signed-in owner pauses the partner at once.

function PayRule() {
  return (
    <section className="mt-4 rounded-[20px] border border-gold/50 bg-gold-light px-[18px] py-4">
      <h2 className="font-heading text-[16px] font-bold text-ink-heading">Never pay a partner personally</h2>
      <p className="mt-1 text-[14px] leading-relaxed text-ink">
        Pay Ascend only: in the Ascend app, by your Ascend Balance, or by MoMo, card or transfer to Ascend with your order reference. A partner never asks for your
        WhatsApp code or your password, and only works in your business when you approve it in the app.
      </p>
    </section>
  );
}

export default async function VerifyPartner({ params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code).toUpperCase();
  const p = await publicPartner(code);
  const report = ascendWhatsApp(null, `Hello Ascend. I want to report a partner: ${code}.`);
  const reportLink = report && (
    <a href={report} target="_blank" rel="noopener noreferrer" className="tap mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] border border-line-brand bg-white px-4 text-[14.5px] font-bold text-teal-800">
      Report this partner to Ascend
    </a>
  );

  if (p === "unavailable") {
    return (
      <>
      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
        <h1 className="font-heading text-[20px] font-extrabold text-ink-heading">We could not check this just now</h1>
        <p className="mt-2 text-[14px] text-ink">Try again in a moment. Until you can check them, do not pay anyone or let them into your business.</p>
      </section>
      <PayRule />
      </>
    );
  }
  if (!p) {
    return (
      <>
        <section className="rounded-[20px] border border-danger-ink/30 bg-danger-tint px-[18px] py-5">
          <h1 className="font-heading text-[20px] font-extrabold text-danger-ink">No Ascend partner has this Agent ID</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-ink">
            {code} is not an Ascend partner. Do not pay them or let them into your business. Check the ID again, or tell Ascend.
          </p>
          {reportLink}
          <Link href="/verify" className="tap mt-2 inline-flex min-h-[44px] items-center text-[14px] font-semibold text-teal-700">
            Check another Agent ID
          </Link>
        </section>
        <PayRule />
      </>
    );
  }

  const active = p.status === "active";
  return (
    <>
      <section className="rounded-[20px] border border-line-brand bg-white px-[18px] py-5">
        <div className="flex items-start gap-4">
          <div className="flex h-[120px] w-[96px] flex-none items-center justify-center overflow-hidden rounded-[14px] bg-neutral-100">
            {p.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.photoUrl} alt={`Photo of ${p.displayName}`} width={96} height={120} className="h-full w-full object-cover" />
            ) : (
              <span className="px-2 text-center text-[12px] text-neutral-500">No photo</span>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-eyebrow text-neutral-500">Ascend field partner</span>
            <h1 className="font-heading text-[22px] font-extrabold leading-tight text-ink-heading">{p.displayName}</h1>
            <span className="num font-mono text-[15px] text-ink">{p.agentCode}</span>
            <span className="text-[13.5px] text-neutral-600">Works in {p.territory}</span>
          </div>
        </div>
        <div className={`mt-4 rounded-[14px] px-3.5 py-3 ${active ? "bg-success-tint" : "bg-danger-tint"}`}>
          <p className={`text-[15px] font-bold ${active ? "text-success-ink" : "text-danger-ink"}`}>
            {active ? "Active with Ascend today" : p.status === "paused" ? "Not working for Ascend right now" : "Not an active Ascend partner"}
          </p>
          <p className="mt-0.5 text-[13.5px] text-ink">
            {active
              ? "Ascend checked their ID in person and trained them. Make sure the photo matches the person in front of you."
              : "Do not pay them or let them into your business. Tell Ascend if they are asking to."}
          </p>
        </div>
        <ReportPartner agentCode={p.agentCode} name={p.displayName} signedIn={!!(await currentPersonId())} whatsapp={report} />
      </section>
      <PayRule />
    </>
  );
}
