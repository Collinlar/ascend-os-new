"use client";

// One sale, one order or one booking, followed through Ascend. Each step
// names the part of Ascend it updates; the phone beside it shows that part
// as the merchant would see it. The phone is an illustration of the step
// text, so it is labelled as one picture rather than read line by line.

import { useState } from "react";

type Row = [string, string, ("hi" | "plain")?];

type Screen =
  | { kind: "list"; title: string; sub: string; rows: Row[]; note?: string; message?: string; action: string }
  | { kind: "done"; tag: string; figure: string; sub: string; rows: Row[]; slip?: boolean; action: string }
  | { kind: "stats"; title: string; sub: string; tiles: [string, string][]; rows: Row[]; action: string };

interface Step {
  part: string;
  title: string;
  line: string;
  screen: Screen;
}

const DEMOS: Array<{ key: string; label: string; steps: Step[] }> = [
  {
    key: "sale",
    label: "Selling a product",
    steps: [
      {
        part: "Mobile POS",
        title: "Make a sale",
        line: "Record a customer's purchase directly from your phone.",
        screen: { kind: "list", title: "New sale", sub: "Till · Osu", rows: [["Shea butter soap × 2", "GHS 50.00", "hi"], ["Black soap × 1", "GHS 18.00"], ["Total", "GHS 68.00"]], action: "Charge GHS 68.00" },
      },
      {
        part: "Receipts",
        title: "Send a receipt",
        line: "Give your customer a record of the sale, on WhatsApp or by SMS.",
        screen: { kind: "done", tag: "PAID", figure: "GHS 68.00", sub: "Mobile money · 10:02", rows: [["Receipt", "SB-1048"], ["Customer", "Ama, 024 ••• 118"]], slip: true, action: "Sent on WhatsApp" },
      },
      {
        part: "Inventory",
        title: "Keep your stock updated",
        line: "Your stock reflects what you have sold, and tells you what is running low.",
        screen: { kind: "list", title: "Stock", sub: "Updated just now", rows: [["Shea butter soap", "46 left", "hi"], ["Black soap", "31 left"], ["Hair food", "12 left"]], note: "Hair food is running low. Reorder?", action: "View stock" },
      },
      {
        part: "Insights",
        title: "Understand your business",
        line: "See your sales, performance and business history in one place.",
        screen: { kind: "stats", title: "Today", sub: "All sales · live", tiles: [["Sales", "38"], ["Takings", "GHS 1,240"]], rows: [["Best seller", "Shea butter soap"]], action: "See this week" },
      },
    ],
  },
  {
    key: "order",
    label: "Receiving an online order",
    steps: [
      {
        part: "Online Shop",
        title: "An order comes in",
        line: "A customer orders from your Shop link while you are busy in the shop.",
        screen: { kind: "done", tag: "NEW ORDER", figure: "A-2207", sub: "From your Shop link · 14:20", rows: [["Ankara tote bag × 2", "GHS 360"], ["Deliver to", "East Legon"]], action: "Accept order" },
      },
      {
        part: "Payments",
        title: "You get paid",
        line: "Payment and receipt are recorded against the order.",
        screen: { kind: "done", tag: "PAYMENT RECEIVED", figure: "GHS 360.00", sub: "Mobile money · A-2207", rows: [["Customer", "Esi, new"], ["Receipt", "Sent by SMS", "hi"]], action: "Pack order" },
      },
      {
        part: "Inventory",
        title: "Stock stays right",
        line: "Your Shop and your till share one stock count.",
        screen: { kind: "list", title: "Stock", sub: "Shop and till share one count", rows: [["Ankara tote bag", "4 left", "hi"], ["Kente clutch", "9 left"], ["Beaded bracelet", "22 left"]], action: "View stock" },
      },
      {
        part: "Insights",
        title: "See the whole week",
        line: "In-store and online sales, side by side.",
        screen: { kind: "list", title: "This week", sub: "In store and online together", rows: [["In store", "GHS 2,180"], ["Online Shop", "GHS 1,460", "hi"], ["Orders", "11"], ["Repeat customers", "4"]], action: "See report" },
      },
    ],
  },
  {
    key: "booking",
    label: "Receiving a booking",
    steps: [
      {
        part: "Services",
        title: "A client books you",
        line: "They pick a time from your booking page. No back and forth.",
        screen: { kind: "done", tag: "NEW BOOKING", figure: "Sat 10:00", sub: "Portrait session · Kojo's Studio", rows: [["Client", "Akosua M."], ["Length", "2 hours"]], action: "Confirm booking" },
      },
      {
        part: "Payments",
        title: "The deposit is paid",
        line: "Their deposit is recorded and a receipt goes out.",
        screen: { kind: "done", tag: "DEPOSIT PAID", figure: "GHS 100.00", sub: "Mobile money · B-088", rows: [["Balance on the day", "GHS 300"], ["Receipt", "Sent", "hi"]], action: "View booking" },
      },
      {
        part: "Reminders",
        title: "A reminder goes out",
        line: "The day before, your client gets a reminder.",
        screen: { kind: "list", title: "Reminders", sub: "Booking reminders are free", rows: [["Fri 10:00", "Reminder sent", "hi"], ["Akosua", "Booked"]], message: "Hi Akosua, see you tomorrow at 10:00 at Kojo's Studio.", action: "View day" },
      },
      {
        part: "Customers",
        title: "You know your client",
        line: "Every visit and payment, in one client record.",
        screen: { kind: "list", title: "Akosua M.", sub: "Client since March", rows: [["Visits", "4"], ["Spent", "GHS 1,350"], ["Last booking", "Portrait session", "hi"], ["Note", "Prefers mornings"]], action: "Book again" },
      },
    ],
  },
];

function Line({ row }: { row: Row }) {
  const hi = row[2] === "hi";
  return (
    <span className={`flex justify-between gap-2 rounded-[9px] px-[9px] py-2 ${hi ? "bg-[#E1F5F2] font-semibold text-site-label" : "bg-[#F6F3EC]"}`}>
      <span className="min-w-0 truncate">{row[0]}</span>
      <span className="flex-none whitespace-nowrap">{row[1]}</span>
    </span>
  );
}

function Phone({ s, label }: { s: Screen; label: string }) {
  return (
    <div role="img" aria-label={label} className="h-[510px] w-[250px] flex-none animate-fadein rounded-[40px] bg-[#0D1B1E] p-[9px] shadow-[0_30px_60px_rgba(0,0,0,0.35)]">
      {/* @contrast-surface white */}
      <div className="flex h-full flex-col gap-[9px] overflow-hidden rounded-[32px] bg-white px-[15px] py-4 text-[12px] leading-[1.4] text-[#0D1B1E]">
        <span className="h-[15px] w-[52px] flex-none self-center rounded-[9px] bg-[#0D1B1E]" />
        {s.kind === "done" ? (
          <>
            <span className="mt-2.5 flex h-11 w-11 items-center justify-center self-center rounded-full bg-[#E1F5F2] text-site-label">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
            </span>
            <span className="text-center text-[9px] font-semibold tracking-[0.12em] text-site-label">{s.tag}</span>
            <strong className="text-center font-heading text-[22px] font-medium">{s.figure}</strong>
            <span className="text-center text-[10px] text-site-muted">{s.sub}</span>
            {s.slip ? (
              <span className="flex flex-col gap-[5px] rounded-xl border border-dashed border-[#D5CDBB] p-2.5">
                {s.rows.map((r) => (
                  <span key={r[0]} className="flex justify-between"><span>{r[0]}</span><span className="font-semibold">{r[1]}</span></span>
                ))}
              </span>
            ) : (
              s.rows.map((r) => <Line key={r[0]} row={r} />)
            )}
          </>
        ) : (
          <>
            <strong className="text-[13px] font-semibold">{s.title}</strong>
            <span className="text-site-muted">{s.sub}</span>
            {s.kind === "stats" && (
              <>
                <span className="grid grid-cols-2 gap-1.5">
                  {s.tiles.map(([l, v]) => (
                    <span key={l} className="flex flex-col rounded-[10px] bg-[#F6F3EC] p-[9px]">
                      <span className="text-site-muted">{l}</span>
                      <strong className="text-[17px] font-semibold">{v}</strong>
                    </span>
                  ))}
                </span>
                <span className="h-[90px] rounded-[10px] border-t-2 border-site-teal bg-[linear-gradient(180deg,rgba(0,169,157,0.18),rgba(0,169,157,0))]" />
              </>
            )}
            {s.kind === "list" && s.message && <span className="rounded-xl bg-[#E7F8F5] p-2.5 leading-[1.45]">{s.message}</span>}
            {s.rows.map((r) => <Line key={r[0]} row={r} />)}
            {s.kind === "list" && s.note && <span className="rounded-[9px] bg-[#FDF1D8] p-[9px] font-medium text-gold-dark">{s.note}</span>}
          </>
        )}
        <span className="flex-1" />
        {/* @contrast-surface site-action */}
        <span className="flex h-[30px] flex-none items-center justify-center rounded-[9px] bg-site-action text-[11px] font-semibold text-white">{s.action}</span>
        {/* @contrast-surface site-bg */}
      </div>
    </div>
  );
}

export default function HowItWorks() {
  const [demo, setDemo] = useState(0);
  const [step, setStep] = useState(0);
  const d = DEMOS[demo];
  const current = d.steps[step];

  return (
    <>
      <div className="flex w-full justify-center">
        <div role="tablist" aria-label="Choose what to follow" className="scr mt-3 flex max-w-full gap-1 overflow-x-auto rounded-full bg-site-soft p-[5px]">
          {DEMOS.map((x, i) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={i === demo}
              onClick={() => {
                setDemo(i);
                setStep(0);
              }}
              className={`flex h-11 items-center whitespace-nowrap rounded-full px-3 text-[14.5px] font-medium transition-colors duration-300 sm:px-[18px] ${
                i === demo ? "bg-site-ink text-white" : "text-site-ink"
              }`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-[52px] grid gap-11 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] md:items-start">
        <div className="relative flex h-[520px] items-center justify-center overflow-hidden rounded-photo bg-[linear-gradient(160deg,#0F4A44,#0A2E2A)] md:sticky md:top-6 md:h-[620px]">
          <div className="origin-center scale-[0.86] md:scale-100">
            <Phone key={`${d.key}-${step}`} s={current.screen} label={`${current.part}: ${current.title}. ${current.line}`} />
          </div>
        </div>

        <div role="tabpanel" aria-label={d.label}>
          <ol className="flex flex-col">
            {d.steps.map((st, i) => {
              const reached = i <= step;
              const last = i === d.steps.length - 1;
              return (
                <li key={st.title}>
                  <button
                    type="button"
                    onClick={() => setStep(i)}
                    aria-current={i === step ? "step" : undefined}
                    className="grid w-full grid-cols-[40px_minmax(0,1fr)] gap-5 text-left"
                  >
                    <span className="flex flex-col items-center">
                      <span
                        className={`flex h-10 w-10 flex-none items-center justify-center rounded-full border-[1.5px] border-site-teal font-heading text-[17px] transition-colors duration-300 ${
                          reached ? "bg-site-action text-white" : "text-site-label"
                        }`}
                      >
                        {i + 1}
                      </span>
                      {!last && <span className="min-h-[30px] w-[1.5px] flex-1 bg-[linear-gradient(#00A99D,rgba(0,169,157,0.15))]" />}
                    </span>
                    {/* The step in view is in ink; the others step back to
                        muted rather than fading, so they stay readable. */}
                    <span className="flex flex-col gap-2 pb-[34px]">
                      <span className="pt-[9px] text-[13px] font-semibold uppercase tracking-site-label text-site-label">{st.part}</span>
                      <span className={`font-heading text-[24px] leading-[1.15] tracking-heading transition-colors duration-300 md:text-site-card ${i === step ? "text-site-ink" : "text-site-muted"}`}>{st.title}</span>
                      <span className="max-w-[420px] text-[16.5px] leading-[1.55] text-site-muted">{st.line}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="m-0 font-heading text-[20px] tracking-heading text-site-label md:ml-[60px]">Four steps. One record. Nothing typed twice.</p>
        </div>
      </div>
    </>
  );
}
