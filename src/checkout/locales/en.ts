/** English text of the checkout page. Every other language has the same keys. */
export const en = {
  "checkout.title": "Complete your gift",
  "checkout.closed": "This page isn't taking gifts yet.",
  "checkout.notCharged": "You have not been charged.",
  "checkout.back": "Back to Give Protocol",
  "checkout.giftTo": "Your gift to {{charity}}",
  "checkout.frequency": "How often",
  "checkout.frequency.once": "One time",
  "checkout.frequency.monthly": "Monthly",
  "checkout.amount": "Gift amount",
  "checkout.currency": "Currency",
  "checkout.coverFees": "Add {{amount}} to help cover processing costs",
  "checkout.total": "Total",
  "checkout.name": "Full name",
  "checkout.email": "Email for your receipt",
  "checkout.age": "I confirm I am 16 years of age or older.",
  "checkout.consent":
    "I understand my donation record links me to {{charity}}. Where that could indicate a religious, political, or philosophical affiliation, I explicitly consent to Give Protocol processing this record to complete and administer my donation.",
  "checkout.privacy": "Privacy Policy",
  "checkout.oneTime": "This is a one-time payment. Your card is not saved.",
  "checkout.monthly.agree":
    "I agree that Give Protocol charges {{amount}} today and then every month on this day until I cancel. In shorter months the charge is on the last day.",
  "checkout.monthly.saved":
    "PayPal saves your payment method for the monthly payments. Give Protocol never sees your card number.",
  "checkout.card.number": "Card number",
  "checkout.card.expiry": "Expiry date",
  "checkout.card.cvv": "Security code",
  "checkout.card.postalCode": "Billing postal code (optional)",
  "checkout.card.incomplete":
    "Check the card number, expiry date and security code.",
  "checkout.payCard": "Donate by card",
  "checkout.payCardAmount": "Donate {{amount}} by card",
  "checkout.payCardMonthly": "Donate {{amount}} monthly by card",
  "checkout.methods.loading": "Loading the payment options…",
  "checkout.methods.failed":
    "We couldn't load the payment options. Check your connection and any ad blocker.",
  "checkout.methods.none":
    "No payment option is available for this currency. Please choose another one.",
  "checkout.methods.orCard": "Or pay by card",
  "checkout.tryAgain": "Try again",
  "checkout.loading": "Loading…",
  "checkout.busy": "We're processing your payment. Please keep this page open.",
  "checkout.error.amount":
    "Enter an amount of at least {{minimum}}, without a thousands separator.",
  "checkout.error.name": "Enter your full name.",
  "checkout.error.email": "Enter a valid email address.",
  "checkout.error.consent": "Please tick both boxes to continue.",
  "checkout.error.monthly": "Please agree to the monthly payments to continue.",
  "checkout.problem.cancelled": "The payment was cancelled.",
  "checkout.problem.declined":
    "The payment was declined. Please try again or use another payment method.",
  "checkout.problem.authentication":
    "Your bank couldn't confirm the payment. Please try again or use another payment method.",
  "checkout.problem.expired": "This checkout has expired. Please start again.",
  "checkout.problem.session":
    "Your sign-in has expired. Please sign in to Give Protocol again.",
  "checkout.problem.tooMany":
    "Too many attempts. Please wait a few minutes and try again.",
  "checkout.problem.start": "We couldn't start the payment. Please try again.",
  "checkout.done.title": "Thank you for your gift",
  "checkout.done.received":
    "We received your payment of {{amount}} for {{charity}}.",
  "checkout.done.receipt": "We'll send your receipt by email.",
  "checkout.done.monthly":
    "Your monthly gift is set up. The next payment is on {{date}}.",
  "checkout.done.monthlyPending":
    "We're still setting up your monthly gift. You don't need to do anything.",
  "checkout.failed.title": "Your gift wasn't completed",
  "checkout.pending.title": "We're confirming your payment",
  "checkout.pending.text":
    "Please don't pay again. Your payment may have gone through, but we don't have the final answer yet. If it did, we'll send your receipt by email.",
  "checkout.pending.check": "Check again",
  "checkout.unknown.title": "We can't find this payment",
  "checkout.unknown.text":
    "This browser has no record of this payment. If you gave in the last few minutes, wait for the receipt in your email before you pay again. If no receipt arrives, contact us.",
  "checkout.charity.missing":
    "This link doesn't name a charity we know. Please go back and choose a charity.",
  "checkout.charity.failed":
    "We couldn't load the charity. Check your connection.",
};

export type CheckoutMessages = Record<keyof typeof en, string>;
