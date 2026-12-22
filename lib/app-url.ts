import "server-only";

// The app's public address, for links sent outside a request: a document
// on WhatsApp, a report shared with a partner, the page Paystack returns to.
//
// NEXT_PUBLIC_APP_URL wins when it is set. Otherwise URL, which Netlify
// gives every function: the site's primary domain, so these links follow
// the domain without a setting to remember. Both are read by name at run
// time. Written out as process.env.NEXT_PUBLIC_APP_URL, the value is copied
// into the build, and Netlify's secret scan then fails the deploy.
export function appUrl(): string {
  for (const name of ["NEXT_PUBLIC_APP_URL", "URL"]) {
    const value = (process.env[name] ?? "").trim().replace(/\/+$/, "");
    if (/^https?:\/\/[^/\s]+$/.test(value)) return value;
  }
  return "";
}
