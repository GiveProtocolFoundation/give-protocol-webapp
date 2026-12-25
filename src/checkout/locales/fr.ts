import type { CheckoutMessages } from "./en";

export const fr: CheckoutMessages = {
  "checkout.title": "Finaliser votre don",
  "checkout.closed": "Cette page n'accepte pas encore les dons.",
  "checkout.notCharged": "Vous n'avez pas été débité.",
  "checkout.back": "Retour à Give Protocol",
  "checkout.giftTo": "Votre don à {{charity}}",
  "checkout.frequency": "Fréquence",
  "checkout.frequency.once": "Une seule fois",
  "checkout.frequency.monthly": "Tous les mois",
  "checkout.amount": "Montant du don",
  "checkout.currency": "Devise",
  "checkout.coverFees":
    "Ajouter {{amount}} pour aider à couvrir les frais de traitement",
  "checkout.total": "Total",
  "checkout.name": "Nom complet",
  "checkout.email": "E-mail pour votre reçu",
  "checkout.age": "Je confirme avoir 16 ans ou plus.",
  "checkout.consent":
    "Je comprends que mon enregistrement de don me lie à {{charity}}. Dans la mesure où cela pourrait indiquer une affiliation religieuse, politique ou philosophique, je consens expressément à ce que Give Protocol traite cet enregistrement afin de compléter et d'administrer mon don.",
  "checkout.privacy": "Politique de confidentialité",
  "checkout.oneTime":
    "Il s'agit d'un paiement unique. Votre carte n'est pas enregistrée.",
  "checkout.monthly.agree":
    "J'accepte que Give Protocol débite {{amount}} aujourd'hui, puis chaque mois à cette date jusqu'à ce que j'annule. Les mois plus courts, le débit a lieu le dernier jour.",
  "checkout.monthly.saved":
    "PayPal enregistre votre moyen de paiement pour les paiements mensuels. Give Protocol ne voit jamais votre numéro de carte.",
  "checkout.card.number": "Numéro de carte",
  "checkout.card.expiry": "Date d'expiration",
  "checkout.card.cvv": "Code de sécurité",
  "checkout.card.postalCode": "Code postal de facturation (facultatif)",
  "checkout.card.incomplete":
    "Vérifiez le numéro de carte, la date d'expiration et le code de sécurité.",
  "checkout.payCard": "Donner par carte",
  "checkout.payCardAmount": "Donner {{amount}} par carte",
  "checkout.payCardMonthly": "Donner {{amount}} par mois par carte",
  "checkout.methods.loading": "Chargement des moyens de paiement…",
  "checkout.methods.failed":
    "Impossible de charger les moyens de paiement. Vérifiez votre connexion et votre bloqueur de publicités.",
  "checkout.methods.none":
    "Aucun moyen de paiement n'est disponible pour cette devise. Choisissez-en une autre.",
  "checkout.methods.orCard": "Ou payez par carte",
  "checkout.tryAgain": "Réessayer",
  "checkout.loading": "Chargement…",
  "checkout.busy": "Votre paiement est en cours. Gardez cette page ouverte.",
  "checkout.error.amount":
    "Saisissez un montant d'au moins {{minimum}}, sans séparateur de milliers.",
  "checkout.error.name": "Saisissez votre nom complet.",
  "checkout.error.email": "Saisissez une adresse e-mail valide.",
  "checkout.error.consent": "Cochez les deux cases pour continuer.",
  "checkout.error.monthly": "Acceptez les paiements mensuels pour continuer.",
  "checkout.problem.cancelled": "Le paiement a été annulé.",
  "checkout.problem.declined":
    "Le paiement a été refusé. Réessayez ou utilisez un autre moyen de paiement.",
  "checkout.problem.authentication":
    "Votre banque n'a pas pu confirmer le paiement. Réessayez ou utilisez un autre moyen de paiement.",
  "checkout.problem.expired":
    "Cette page de paiement a expiré. Veuillez recommencer.",
  "checkout.problem.session":
    "Votre connexion a expiré. Reconnectez-vous à Give Protocol.",
  "checkout.problem.tooMany":
    "Trop de tentatives. Patientez quelques minutes et réessayez.",
  "checkout.problem.start":
    "Impossible de démarrer le paiement. Veuillez réessayer.",
  "checkout.done.title": "Merci pour votre don",
  "checkout.done.received":
    "Nous avons reçu votre paiement de {{amount}} pour {{charity}}.",
  "checkout.done.receipt": "Nous vous enverrons votre reçu par e-mail.",
  "checkout.done.monthly":
    "Votre don mensuel est en place. Prochain paiement : {{date}}.",
  "checkout.done.monthlyPending":
    "Nous finissons de mettre en place votre don mensuel. Vous n'avez rien à faire.",
  "checkout.failed.title": "Votre don n'a pas été finalisé",
  "checkout.pending.title": "Nous confirmons votre paiement",
  "checkout.pending.text":
    "Ne payez pas une seconde fois. Votre paiement a peut-être abouti, mais nous n'avons pas encore la réponse définitive. Si c'est le cas, nous vous enverrons votre reçu par e-mail.",
  "checkout.pending.check": "Vérifier à nouveau",
  "checkout.unknown.title": "Paiement introuvable",
  "checkout.unknown.text":
    "Ce navigateur n'a aucune trace de ce paiement. Si vous avez donné il y a quelques minutes, attendez le reçu par e-mail avant de payer à nouveau. Si aucun reçu n'arrive, contactez-nous.",
  "checkout.charity.missing":
    "Ce lien ne désigne aucune organisation que nous connaissons. Revenez en arrière et choisissez une organisation.",
  "checkout.charity.failed":
    "Impossible de charger l'organisation. Vérifiez votre connexion.",
};
