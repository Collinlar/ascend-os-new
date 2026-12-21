"use client";

// What the person reads while their code is on its way (Collins, 21 Dec).
// While Ascend sends codes by hand (0227), it says a person is sending it,
// so nobody waits on an automatic message that is not coming.

export interface CodeSent {
  delivery?: "whatsapp" | "manual" | "screen";
  minutes?: number;
  /** Ascend's WhatsApp number, digits only, when one is set. */
  help?: string | null;
}

export function codeSentFrom(data: unknown): CodeSent {
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    delivery: d.delivery === "manual" || d.delivery === "screen" || d.delivery === "whatsapp" ? d.delivery : undefined,
    minutes: typeof d.minutes === "number" ? d.minutes : undefined,
    help: typeof d.help === "string" ? d.help : null,
  };
}

export default function CodeOnItsWay({ phone, sent, className = "" }: { phone: string; sent: CodeSent | null; className?: string }) {
  const minutes = sent?.minutes ?? 10;
  if (sent?.delivery === "manual") {
    return (
      <div className={className}>
        <p className="text-ink-muted">
          Ascend&apos;s team is sending a 6 digit code to {phone} on WhatsApp. It usually arrives within a few minutes and works for {minutes} minutes.
        </p>
        {sent.help && (
          <p className="mt-2 text-[14px] text-ink-muted">
            Not arrived?{" "}
            <a
              href={`https://wa.me/${sent.help}?text=${encodeURIComponent(`Hello Ascend, I am waiting for my sign-in code for ${phone}.`)}`}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-teal-700 underline underline-offset-2"
            >
              Message Ascend on WhatsApp
            </a>
          </p>
        )}
      </div>
    );
  }
  return (
    <p className={`text-ink-muted ${className}`}>
      We sent a 6 digit code to {phone}. It expires in {minutes} minutes.
    </p>
  );
}
