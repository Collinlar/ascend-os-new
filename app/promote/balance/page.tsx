import { redirect } from "next/navigation";

// Growth has no Balance of its own (Growth spec v1.0, 8.1, GRX-03): the
// Balance, its history and top-ups are in Billing.
export default function BalanceRedirect() {
  redirect("/billing/payments");
}
