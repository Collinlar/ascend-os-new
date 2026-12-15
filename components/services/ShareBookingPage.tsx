"use client";

import { useEffect, useState } from "react";

// Sharing the booking page (Services spec v1.0, 9.3). WhatsApp first, copy
// for everywhere else, the phone's own share sheet where it has one, and a
// QR code for the counter or a flyer. All free. Opening WhatsApp is the
// merchant's intent to share, never proof a message went anywhere.
//
// The QR code is drawn on the server (lib/shop/qr.ts) and handed in.

const action = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control px-4 text-[13.5px] font-bold";

export default function ShareBookingPage({
  url,
  businessName,
  qrSvg = null,
  serviceName = null,
}: {
  url: string;
  businessName: string;
  qrSvg?: string | null;
  /** Sharing one service's own link rather than the whole page. */
  serviceName?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), []);
  const text = serviceName
    ? `Book ${serviceName} with ${businessName}. Pick a time that suits you here: ${url}`
    : `Book ${businessName}. See what we offer and pick a time that suits you here: ${url}`;

  function downloadQr() {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${businessName.replace(/[^\w]+/g, "-").toLowerCase() || "booking"}-booking-qr.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="flex flex-col gap-3">
      <span className="flex flex-wrap gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className={`${action} bg-teal text-white hover:bg-teal-hover`}>
          <span aria-hidden className="h-2 w-2 rounded-full bg-[#7CF2C9]" />
          Share booking page
        </a>
        <button
          type="button"
          onClick={() =>
            navigator.clipboard?.writeText(url).then(
              () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2500);
              },
              () => setCopied(false)
            )
          }
          className={`${action} border-[1.5px] border-line-brand bg-white text-teal-800 hover:border-teal-brand`}
          aria-live="polite"
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
        {canShare && (
          <button
            type="button"
            onClick={() => navigator.share({ title: businessName, text, url }).catch(() => undefined)}
            className={`${action} border-[1.5px] border-line-brand bg-white text-teal-800 hover:border-teal-brand`}
          >
            More ways to share
          </button>
        )}
        {qrSvg && (
          <button
            type="button"
            aria-expanded={showQr}
            onClick={() => setShowQr((v) => !v)}
            className={`${action} border-[1.5px] border-line-brand bg-white text-teal-800 hover:border-teal-brand`}
          >
            {showQr ? "Hide QR code" : "QR code"}
          </button>
        )}
      </span>
      {showQr && qrSvg && (
        <div className="flex flex-wrap items-center gap-4 rounded-[16px] bg-neutral-100 p-3">
          <span
            role="img"
            aria-label={`QR code that opens ${businessName}'s booking page`}
            className="block h-[132px] w-[132px] flex-none rounded-[12px] bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
            // Drawn on the server by the qrcode library from our own URL.
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <span className="flex min-w-[160px] flex-1 flex-col gap-2">
            <span className="text-[13px] leading-relaxed text-neutral-700">Print it for your counter, a flyer or your receipts. It always opens your booking page.</span>
            <button type="button" onClick={downloadQr} className={`${action} self-start border-[1.5px] border-line-brand bg-white text-teal-800`}>
              Download QR code
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
