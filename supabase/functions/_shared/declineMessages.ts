/**
 * Customer wording for a payment that did not go through. Pure: no imports.
 *
 * Rule: every line is a suggestion, attributed to what the payment processor
 * (Stripe) reported. Never an instruction, and never a claim about why the
 * card issuer decided as it did. Guarded by src/lib/declineMessages.test.ts.
 */

export interface DeclineDetails {
  /** Short admin-facing label, e.g. "Card declined: card_velocity_exceeded" */
  adminReason: string;
  customerHeadline: string;
  customerExplanation: string;
  /** Suggestions for the customer, worded as options. */
  customerActions: string[];
  /** Raw Stripe decline code, if known */
  declineCode: string | null;
  /** True when ZIP/postal code verification failed */
  zipMismatch: boolean;
  /** True when the card issuer is the one who can explain the outcome. */
  suggestIssuer: boolean;
}

export const DECLINE_DISCLAIMER =
  "These are suggestions based on what our payment processor, Stripe, reported. Soul Train's Eatery cannot see your account or your card issuer's reasons, and only your card issuer can confirm what happened and what your options are.";

const HELP_LINE =
  "We're glad to help however we can: (843) 970-0265 or soultrainseatery@gmail.com.";
const ISSUER_LINE =
  "You may wish to contact your card issuer, using the number on the back of your card. They can tell you why the payment was not approved.";
const RETRY_LINE = "When you're ready, you are welcome to return to your estimate and try again.";
const OTHER_CARD_LINE = "You are also welcome to use a different card.";

// Stripe asks that lost, stolen and suspected-fraud outcomes are shown to the cardholder as an ordinary decline.
const NO_REASON_CODES = [
  "do_not_honor", "generic_decline", "transaction_not_allowed",
  "lost_card", "stolen_card", "pickup_card", "fraudulent", "merchant_blacklist",
];

export function translateDeclineCode(
  declineCode: string | null,
  rawMessage?: string | null,
  zipMismatch = false,
): DeclineDetails {
  const code = (declineCode || "").toLowerCase();

  let customerHeadline = "Your payment didn't go through";
  let customerExplanation =
    "Our payment processor, Stripe, reported that your card issuer did not approve this payment and did not share a reason. This is fairly common with larger or unusual purchases. No charge was made.";
  let customerActions: string[] = [ISSUER_LINE, RETRY_LINE, OTHER_CARD_LINE];
  let suggestIssuer = true;

  if (code === "card_velocity_exceeded") {
    customerExplanation =
      "Our payment processor, Stripe, reported that your card issuer did not approve this payment. This can happen when a card reaches a spending limit. No charge was made.";
  } else if (code === "insufficient_funds") {
    customerExplanation =
      "Our payment processor, Stripe, reported that the card did not have enough available funds for this payment. No charge was made.";
    customerActions = [
      "You are welcome to try a different card.",
      "If paying a smaller amount first would help, give us a call and we'll gladly talk it through.",
    ];
    suggestIssuer = false;
  } else if (code === "incorrect_cvc" || code === "invalid_cvc") {
    customerExplanation =
      "Our payment processor, Stripe, reported that the security code entered did not match the card. No charge was made.";
    customerActions = [
      "It may help to re-enter the 3-digit code on the back of the card (4 digits on the front for American Express).",
    ];
    suggestIssuer = false;
  } else if (code === "expired_card") {
    customerExplanation =
      "Our payment processor, Stripe, reported that the card appears to have expired. No charge was made.";
    customerActions = ["You are welcome to try a card with a current expiration date."];
    suggestIssuer = false;
  } else if (code === "incorrect_number" || code === "invalid_number") {
    customerExplanation =
      "Our payment processor, Stripe, reported that the card number entered was not recognised. No charge was made.";
    customerActions = ["It may help to re-enter the card number and try again."];
    suggestIssuer = false;
  } else if (code === "") {
    customerHeadline = "Your payment was not completed";
    customerExplanation =
      "Our payment processor, Stripe, reported that the payment did not complete. No charge was made.";
    customerActions = [
      "It may help to check the card details and billing ZIP code, then try again.",
      OTHER_CARD_LINE,
    ];
    suggestIssuer = false;
  } else if (!NO_REASON_CODES.includes(code)) {
    customerExplanation =
      "Our payment processor, Stripe, reported that your card issuer did not approve this payment. No charge was made.";
  }

  if (zipMismatch) {
    customerActions.push(
      "It may also help to check that the billing ZIP code matches the one your card issuer has on file.",
    );
  }
  customerActions.push(HELP_LINE);

  const adminReason = code
    ? `Card declined: ${code}${rawMessage ? ` - ${rawMessage}` : ""}${zipMismatch ? " (ZIP check failed)" : ""}`
    : rawMessage
    ? `Payment failed: ${rawMessage}`
    : "Payment failed (no decline code returned)";

  return { adminReason, customerHeadline, customerExplanation, customerActions, declineCode: declineCode || null, zipMismatch, suggestIssuer };
}

export interface ReferenceFact { label: string; value: string }

/** Facts a card issuer usually asks for when a cardholder calls about a payment. */
export function issuerReference(amountCents?: number | null, eventName?: string | null): ReferenceFact[] {
  const facts: ReferenceFact[] = [
    { label: "Business", value: "Soul Train's Eatery LLC" },
    { label: "Type of business", value: "Catering company" },
    { label: "Location", value: "North Charleston, SC" },
    { label: "Payment", value: "Online card payment, processed by Stripe" },
  ];
  if (eventName) facts.push({ label: "For", value: `Catering for ${eventName}` });
  if (amountCents && amountCents > 0) {
    facts.push({
      label: "Amount",
      value: (amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }),
    });
  }
  return facts;
}
