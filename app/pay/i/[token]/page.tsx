import type { Metadata } from "next";
import Link from "next/link";
import { pill } from "@/components/website/pill";

// Pay links from the older Ascend (/pay/i/<token>). The older app took the
// payment, so the link cannot be honoured here, and a customer about to pay
// deserves to be told that rather than shown "not found". The token is not
// looked up: this page knows nothing about the invoice.

export const metadata: Metadata = {
  title: "This pay link has closed | AscendSME",
  robots: { index: false, follow: false },
};

export default function OldPayLink() {
  return (
    <main className="min-h-screen bg-site-bg px-5 py-8 text-site-ink md:px-12">
      <Link href="/" aria-label="AscendSME home" className="inline-flex min-h-11 items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/ascendsme-logo.webp" alt="AscendSME" width={128} height={26} className="h-[26px] w-auto" />
      </Link>
      <div className="mt-16 max-w-[34rem]">
        <h1 className="font-heading text-[34px] font-normal leading-[1.1] tracking-heading">This pay link has closed</h1>
        <p className="mt-5 text-[17px] leading-relaxed">
          This page has not charged you. The business that sent it has moved to a newer Ascend, and this link did not move with it.
        </p>
        <p className="mt-4 text-[17px] leading-relaxed">
          Message the business and ask for a new invoice before you pay. If you have paid already, send them your payment message so they can mark it.
        </p>
        <Link href="/discover?type=businesses" className={`${pill("teal")} mt-8`}>
          Find the business
        </Link>
      </div>
    </main>
  );
}
