// Addresses from the older Ascend, which ascendsme.africa served until the
// new app took the domain over (Dec 2026). Used by next.config.mjs.
//
// None is permanent: browsers and Google keep a permanent redirect, and the
// trade, tool and article pages may be written again at the same address.
// Shop and booking links are handled apart (next.config.mjs, app/b, app/s).

const HOME = ["/about", "/blog", "/blog/:path*", "/contact", "/diagnostic", "/for", "/for/:path*", "/funding", "/help", "/pricing", "/resources", "/smes", "/why-ascendsme"];
const SOLUTIONS = ["/features", "/tool/:path*"];
const SIGN_IN = ["/auth", "/forgot-password", "/login", "/reset-password"];
const SIGN_UP = ["/register", "/signup"];
const TOOLS = ["/tools", "/tools/:path*"];
const BILLING = ["/subscription", "/subscriptions"];

// Directory names of businesses that moved, and their address here.
const DIRECTORY = {
  "bold-vision-multitech": "bold-vision-multitech",
  "bvm-digital": "bvm-digital",
  bvmdigital: "bvm-digital",
  clasmart: "clasmart",
  flexdigital: "flex-digital",
  pnufarms: "pnu-animal-farms",
  seasons: "seasons-benefits-company-ltd",
  thingenterprise: "things-enterprise",
};
const DISCOVER = ["/directory", "/directory/:path*", "/marketplace", "/providers", "/services/marketplace"];

const to = (destination) => (source) => ({ source, destination, permanent: false });

export const oldLinks = [
  ...HOME.map(to("/")),
  ...SOLUTIONS.map(to("/#solutions")),
  to("/#how")("/how-it-works"),
  to("/#faq")("/faq"),
  ...SIGN_IN.map(to("/signin")),
  ...SIGN_UP.map(to("/onboarding")),
  ...TOOLS.map(to("/dashboard")),
  ...BILLING.map(to("/billing")),
  ...Object.entries(DIRECTORY).map(([name, slug]) => to(`/s/${slug}`)(`/directory/${name}`)),
  ...DISCOVER.map(to("/discover")),
];
