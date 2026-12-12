"use client";

import { useEffect, useState } from "react";

// Sharing the Shop (Shop spec v1.0, 7). WhatsApp first, because that is
// where a Ghanaian merchant sends things; copy for everywhere else; the
// phone's own share sheet where it has one; and a QR code to print and put
// at the counter. All free. Opening WhatsApp or copying is not a visit and
// is never counted as one.
//
// The QR code is drawn on the server (qrcode, as PartnerQr) and handed in,
// so the phone carries no QR library.

const action = "tap inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control px-4 text-[13.5px] font-bold";

export function ShareButtons({ url, businessName, compact }: { url: string; businessName: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), []);
  const text = `Shop with ${businessName}. Browse our products and place your order here: ${url}?via=wa`;

  return (
    <span className="flex flex-wrap gap-2">
      <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className={`${action} bg-teal text-white hover:bg-teal-hover`}>
        <span aria-hidden className="h-2 w-2 rounded-full bg-[#7CF2C9]" />
        Share my Shop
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
      {canShare && !compact && (
        <button
          type="button"
          onClick={() => navigator.share({ title: businessName, text: `Shop with ${businessName}.`, url }).catch(() => undefined)}
          className={`${action} border-[1.5px] border-line-brand bg-white text-teal-800 hover:border-teal-brand`}
        >
          More ways to share
        </button>
      )}
      <a href={url} target="_blank" rel="noopener noreferrer" className={`${action} text-teal-800 underline underline-offset-4`}>
        View my Shop
      </a>
    </span>
  );
}

/** The full sharing workspace: an editable message, the link and the QR code. */
export default function ShareShop({ url, businessName, qrSvg }: { url: string; businessName: string; qrSvg: string }) {
  const [message, setMessage] = useState(`Shop with ${businessName}. Browse our products and place your order here: ${url}?via=wa`);
  const [copied, setCopied] = useState(false);

  function downloadQr() {
    const blob = new Blob([qrSvg], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${businessName.replace(/[^\w]+/g, "-").toLowerCase() || "shop"}-qr-code.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        <label htmlFor="share-message" className="text-[13px] font-semibold text-ink">
          What your customers will read
        </label>
        <textarea
          id="share-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={4}
          maxLength={500}
          className="w-full rounded-control border border-neutral-200 px-3 py-2.5 text-base leading-relaxed text-ink focus:border-teal focus:outline-none sm:text-[14px]"
        />
        {!message.includes(url) && <p className="text-[12.5px] font-semibold text-gold-700">Your Shop link is no longer in the message. Customers will need it to order.</p>}
        <span className="flex flex-wrap gap-2">
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={`${action} bg-teal text-white hover:bg-teal-hover`}>
            Send on WhatsApp
          </a>
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(message).then(() => setCopied(true), () => setCopied(false))}
            className={`${action} border-[1.5px] border-line-brand bg-white text-teal-800`}
          >
            {copied ? "Message copied" : "Copy the message"}
          </button>
        </span>
        <p className="num break-all rounded-control bg-light-grey px-3 py-2 text-[13px] text-ink">{url}</p>
        <p className="text-[12.5px] leading-relaxed text-neutral-600">
          Sending this does not reach anyone automatically. Share it with people who know your business, in your WhatsApp status, groups you belong to, or on your page.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-neutral-100 pt-4">
        <span
          role="img"
          aria-label={`QR code that opens ${businessName}'s Shop`}
          className="block h-[150px] w-[150px] flex-none rounded-[12px] border border-neutral-200 bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
          // Drawn on the server by the qrcode library from our own URL.
          dangerouslySetInnerHTML={{ __html: qrSvg }}
        />
        <span className="flex min-w-[150px] flex-1 flex-col gap-2">
          <strong className="text-[14px] text-ink">Your Shop QR code</strong>
          <span className="text-[12.5px] leading-relaxed text-neutral-600">Print it for your counter, your bags or your receipts. It always opens your live Shop.</span>
          <button type="button" onClick={downloadQr} className={`${action} self-start border-[1.5px] border-line-brand bg-white text-teal-800`}>
            Download QR code
          </button>
        </span>
      </div>
    </div>
  );
}
