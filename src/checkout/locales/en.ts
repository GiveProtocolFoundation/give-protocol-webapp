/** English text of the checkout page. Every other language has the same keys. */
export const en = {
  "checkout.title": "Complete your gift",
  "checkout.closed": "This page isn't taking gifts yet.",
  "checkout.notCharged": "You have not been charged.",
  "checkout.back": "Back to Give Protocol",
  "checkout.giftTo": "Your gift to {{charity}}",
  "checkout.amount": "Gift amount",
  "checkout.coverFees": "Add {{amount}} to help cover processing costs",
  "checkout.total": "Total",
  "checkout.name": "Full name",
  "checkout.email": "Email for your receipt",
  "checkout.shareContact":
    "Optional: share my name and email address with {{charity}}, so it can thank me and contact me about its work, including to ask for support.",
  "checkout.shareContactNote":
    "If you leave this box empty, {{charity}} sees the gift but not who made it.",
  "checkout.age": "I confirm I am 16 years of age or older.",
  "checkout.consent":
    "I understand my donation record links me to {{charity}}. Where that could indicate a religious, political, or philosophical affiliation, I explicitly consent to Give Protocol processing this record to complete and administer my donation.",
  "checkout.privacy": "Privacy Policy",
  "checkout.oneTime":
    "This is a one-time payment. Give Protocol never sees your card number.",
  "checkout.giftRecommended":
    "Your gift to Give Protocol Foundation, recommended for {{charity}}",
  "checkout.details.title": "Before you give",
  "checkout.details.recipient":
    "You are giving to Give Protocol Foundation, a US tax-exempt 501(c)(3) organization (EIN {{ein}}). The Foundation has exclusive legal control of your gift.",
  "checkout.details.recommendation":
    "Choosing {{charity}} is a recommendation. We intend to follow it, and we send the grant no later than 30 days after the end of the month in which you give.",
  "checkout.details.fund":
    "Choosing a fund is a recommendation. We intend to divide your gift among the charities in the fund, and we send the grants no later than 30 days after the end of the month in which you give.",
  "checkout.details.ineligible":
    "A charity may not receive a grant if it loses its tax-exempt status, verification, or good standing, closes, does not give us bank details we can verify, appears on a sanctions list, is under investigation, or breaches its agreement with us. We would then ask you to recommend another charity. If you don't, we choose an eligible one.",
  "checkout.details.fees":
    "We deduct a {{percent}} platform fee and the card processing cost from the grant. Your receipt shows your full gift.",
  "checkout.details.cardCost":
    "We estimate the card processing cost of this gift at {{amount}}.",
  "checkout.details.tax":
    "Your gift is tax-deductible in the United States to the extent the law allows.",
  "checkout.terms": "I agree to the Terms and Conditions.",
  "checkout.readTerms": "Read the Terms",
  "checkout.payCard": "Donate by card",
  "checkout.payCardAmount": "Donate {{amount}} by card",
  "checkout.window.title": "Card payment",
  "checkout.window.cancel": "Cancel and go back",
  "checkout.tryAgain": "Try again",
  "checkout.loading": "Loading…",
  "checkout.busy": "We're processing your payment. Please keep this page open.",
  "checkout.error.amount":
    "Enter an amount of at least {{minimum}}, without a thousands separator.",
  "checkout.error.name": "Enter your full name.",
  "checkout.error.email": "Enter a valid email address.",
  "checkout.error.consent": "Please tick every required box to continue.",
  "checkout.problem.cancelled": "The payment was cancelled.",
  "checkout.problem.declined":
    "The payment was declined. Please try again or use another payment method.",
  "checkout.problem.session":
    "Your sign-in has expired. Please sign in to Give Protocol again.",
  "checkout.problem.tooMany":
    "Too many attempts. Please wait a few minutes and try again.",
  "checkout.problem.start": "We couldn't start the payment. Please try again.",
  "checkout.done.title": "Thank you for your gift",
  "checkout.done.received":
    "We received your payment of {{amount}} for {{charity}}.",
  "checkout.done.receipt": "We'll send your receipt by email.",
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
