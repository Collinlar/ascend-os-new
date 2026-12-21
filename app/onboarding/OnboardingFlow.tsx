"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CodeOnItsWay, { codeSentFrom, type CodeSent } from "@/components/auth/CodeOnItsWay";

// Onboarding (Unified Signup and Jobs-First Onboarding spec v1.0, sections
// 4 and 5). Business details and WhatsApp number, then the WhatsApp code,
// then the first job if the way in did not already say it, then the
// business exists and we open the first piece of real work for that job.
//
// The four cards on the website carry the job in ?path=. "Start free", a
// field partner's link and anything else arrive without one, and used to be
// made a till business without being asked. Now they are asked (ONB-19).
// There is no "I'm just exploring" yet: every business is created holding
// one free product set, and which set an explorer should hold is a product
// decision still open.

type Job = "pos" | "shop" | "services" | "documents";
const JOBS: Job[] = ["pos", "shop", "services", "documents"];

const PATH_COPY: Record<Job, { headline: string; firstValue: string; cta: string }> = {
  pos: {
    headline: "Let's get you selling.",
    firstValue: "Add what you sell, set up your till and make your first sale today.",
    cta: "Set up my counter",
  },
  shop: {
    headline: "Let's build your Shop from your product photos.",
    // True since the Shop opens on the owner's say (lib/shop/opening.ts):
    // photos first, then a preview, then "Open my Shop".
    firstValue: "Snap your products, add your prices, and see your Shop before any customer does.",
    cta: "Build my Shop",
  },
  services: {
    headline: "Let's get your services bookable.",
    // A service alone is "live" but not bookable: times need working hours.
    firstValue: "Add a service and your working hours, and your booking page is ready to share today.",
    cta: "Make me bookable",
  },
  documents: {
    headline: "Let's create your first professional document.",
    firstValue: "Your first quote or invoice will be ready to share in minutes.",
    cta: "Create my first document",
  },
};

// Where each job's first useful work starts (spec section 5). Not Home: a
// new owner who chose to sell in person wants the product form, not a list
// of steps about the product form. Every one of these pages has the
// business's navigation, so Home is one tap away.
const FIRST_ACTION: Record<Job, string> = {
  pos: "/products/add?way=hand",
  // Straight to photos, as the Shop path promises. Without the photo model
  // that page sends on to the add-by-hand form.
  shop: "/products/add/photos",
  services: "/services/catalogue?new=1",
  documents: "/documents/new",
};

const JOB_CHOICES: Array<{ job: Job; title: string; detail: string }> = [
  { job: "pos", title: "Sell in person", detail: "Record sales, manage products and issue receipts." },
  { job: "shop", title: "Sell online", detail: "Create your own Shop and receive orders." },
  { job: "services", title: "Offer services", detail: "Let customers book or request your services." },
  { job: "documents", title: "Create invoices and quotations", detail: "Win business, invoice customers and get paid." },
];

export interface Resume {
  /** The name already on the person, if any. */
  fullName: string;
  /** "ending 123", so they recognise the number they verified. */
  phoneHint: string;
}

type Step = "details" | "code" | "job" | "creating";

export default function OnboardingFlow({ path, resume }: { path: string | null; resume: Resume | null }) {
  const router = useRouter();
  const knownJob: Job | null = JOBS.includes(path as Job) ? (path as Job) : null;
  const copy = knownJob ? PATH_COPY[knownJob] : null;

  const [step, setStep] = useState<Step>("details");
  // A signed-in person with no business has already proved their number.
  const [verified, setVerified] = useState(!!resume);
  const nameKnown = !!resume?.fullName;
  const [businessName, setBusinessName] = useState("");
  const [city, setCity] = useState("");
  const [fullName, setFullName] = useState(resume?.fullName ?? "");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [sent, setSent] = useState<CodeSent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState<string | null>(null);

  // Once the number is proved: straight to the business when the way in
  // named the job, otherwise ask it.
  function afterVerified() {
    if (knownJob) void createBusiness(knownJob);
    else setStep("job");
  }

  async function submitDetails(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (businessName.trim().length < 2) {
      setError("Give your business its name so customers recognise it.");
      return;
    }
    if (!nameKnown && fullName.trim().length < 2) {
      setError("Tell us your name so your team knows who did what.");
      return;
    }
    if (verified) {
      afterVerified();
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Tap send again.");
        return;
      }
      setDevCode(data.devCode ?? null);
      setSent(codeSentFrom(data));
      setStep("code");
    } catch {
      setError("We could not reach the network just now. Tap send again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function sendAgain() {
    setError(null);
    setResent(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "That did not go through. Tap send again in a minute.");
        return;
      }
      setDevCode(data.devCode ?? null);
      setSent(codeSentFrom(data));
      setCode("");
      setResent("A new code is on its way. The old one no longer works.");
    } catch {
      setError("We could not reach the network just now. Tap send again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code, fullName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "That code does not match. Check your WhatsApp and try again.");
        if (data.exhausted) setStep("details");
        return;
      }
      setVerified(true);
      afterVerified();
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  async function createBusiness(job: Job) {
    setError(null);
    setStep("creating");
    // Where a failed attempt goes back to. The number is already proved, so
    // never to the code: that code is spent and would only fail again.
    const retryStep: Step = knownJob ? "details" : "job";
    try {
      const res = await fetch("/api/business/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: businessName, city, entryProductSet: job }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "We could not set up your business just now. Tap again.");
        setStep(res.status === 401 ? "details" : retryStep);
        if (res.status === 401) setVerified(false);
        return;
      }
      router.push(FIRST_ACTION[job]);
      router.refresh();
    } catch {
      setError("We could not reach the network just now. Tap again in a moment.");
      setStep(retryStep);
    }
  }

  const primary =
    "tap w-full rounded-control bg-teal-700 px-5 py-3.5 font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50";

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-md px-5 pb-24 pt-14">
        <p className="text-sm font-medium text-teal-dark">AscendSME</p>

        {step === "details" && (
          <>
            <h1 className="mt-6 text-3xl font-semibold leading-display text-ink">
              {copy?.headline ?? "Your business starts here."}
            </h1>
            <p className="mt-3 text-ink-muted">
              {copy?.firstValue ?? "Start free. Grow at your own pace."}
            </p>
            {verified && resume?.phoneHint && (
              <p className="mt-3 text-sm text-ink-muted">
                Your WhatsApp number {resume.phoneHint} is already confirmed.
              </p>
            )}

            <form className="mt-10 space-y-5" onSubmit={submitDetails}>
              <Field
                id="businessName"
                label="Your business"
                value={businessName}
                onChange={setBusinessName}
                placeholder="What's your business called?"
                hint="No business name yet? Your own name works."
              />
              <Field
                id="city"
                label="Where you operate"
                value={city}
                onChange={setCity}
                placeholder="Which city are you based in?"
              />
              {!nameKnown && (
                <Field
                  id="fullName"
                  label="Your name"
                  value={fullName}
                  onChange={setFullName}
                  placeholder="What should we call you?"
                />
              )}
              {!verified && (
                <Field
                  id="phone"
                  label="Your WhatsApp number"
                  value={phone}
                  onChange={setPhone}
                  placeholder="024 XXX XXXX"
                  inputMode="tel"
                />
              )}

              {error && <p role="alert" className="text-sm text-gold-dark">{error}</p>}

              <button type="submit" disabled={busy} className={primary}>
                {busy
                  ? "Reaching your WhatsApp..."
                  : verified
                    ? copy?.cta ?? "Choose where to start"
                    : "Send my WhatsApp code"}
              </button>
              {!verified && (
                <p className="text-center text-sm text-ink-muted">
                  No card needed. Your records stay yours.
                </p>
              )}
            </form>

            {/* The other door, said before they fill any of this in. An
                owner who came here to get back into a business they already
                have would otherwise retype everything we already store, and
                end up with a second empty one. */}
            {!verified && (
              <p className="mt-8 text-center text-sm text-ink-muted">
                Already have a business with us?{" "}
                <Link href="/signin" className="font-semibold text-teal-dark underline">
                  Sign in instead
                </Link>
              </p>
            )}
          </>
        )}

        {step === "code" && (
          <>
            <h1 className="mt-6 text-3xl font-semibold leading-display text-ink">
              Check your WhatsApp.
            </h1>
            <CodeOnItsWay phone={phone} sent={sent} className="mt-3" />
            {devCode && (
              <p className="mt-2 bg-gold-light px-3 py-2 text-sm text-gold-ink">
                Development mode: your code is {devCode}
              </p>
            )}

            <form className="mt-10 space-y-5" onSubmit={verifyCode}>
              <Field
                id="code"
                label="Your code"
                value={code}
                onChange={setCode}
                placeholder="6 digits from WhatsApp"
                inputMode="numeric"
              />
              {error && <p role="alert" className="text-sm text-gold-dark">{error}</p>}
              {resent && !error && <p className="text-sm text-ink-muted">{resent}</p>}
              <button type="submit" disabled={busy || code.trim().length !== 6} className={primary}>
                {busy ? "Checking your code..." : copy?.cta ?? "Verify my code"}
              </button>
              <button
                type="button"
                onClick={() => setStep("details")}
                className="tap w-full text-sm font-medium text-teal-dark"
              >
                Use a different number
              </button>
              <button
                type="button"
                onClick={sendAgain}
                disabled={busy}
                className="tap w-full text-sm font-medium text-teal-dark disabled:opacity-50"
              >
                No code yet? Send it again
              </button>
            </form>
          </>
        )}

        {step === "job" && (
          <>
            <h1 className="mt-6 text-3xl font-semibold leading-display text-ink">
              What would you like to do first?
            </h1>
            <p className="mt-3 text-ink-muted">
              Start with what matters to you today. You can add the others whenever you&apos;re ready.
            </p>
            {error && <p role="alert" className="mt-4 text-sm text-gold-dark">{error}</p>}

            <ul className="mt-8 space-y-3" aria-label="Where to start">
              {JOB_CHOICES.map((c) => (
                <li key={c.job}>
                  <button
                    type="button"
                    onClick={() => void createBusiness(c.job)}
                    className="tap flex min-h-[64px] w-full flex-col items-start rounded-card border border-line bg-white px-4 py-3.5 text-left transition-colors hover:border-teal-brand hover:bg-teal-light focus-visible:border-teal-700"
                  >
                    <span className="font-semibold text-ink">{c.title}</span>
                    <span className="mt-0.5 text-sm text-ink-muted">{c.detail}</span>
                  </button>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => setStep("details")}
              className="tap mt-6 w-full text-sm font-medium text-teal-dark"
            >
              Change my business details
            </button>
          </>
        )}

        {step === "creating" && (
          <div className="mt-24 text-center" role="status">
            <h1 className="text-2xl font-semibold text-ink">
              Setting up {businessName}...
            </h1>
            <p className="mt-3 text-ink-muted">
              Creating your business record, your first location and your owner access.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  inputMode,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  inputMode?: "tel" | "numeric";
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        value={value}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="mt-2 w-full rounded-control border border-line px-4 py-3 text-base text-ink placeholder:text-slate-grey focus:border-teal focus:outline-none"
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
