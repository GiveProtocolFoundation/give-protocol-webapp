import type { CheckoutMessages } from "./en";

export const es: CheckoutMessages = {
  "checkout.title": "Completa tu donación",
  "checkout.closed": "Esta página aún no acepta donaciones.",
  "checkout.notCharged": "No se te ha cobrado nada.",
  "checkout.back": "Volver a Give Protocol",
  "checkout.giftTo": "Tu donación a {{charity}}",
  "checkout.frequency": "Frecuencia",
  "checkout.frequency.once": "Una vez",
  "checkout.frequency.monthly": "Mensual",
  "checkout.amount": "Importe de la donación",
  "checkout.currency": "Moneda",
  "checkout.coverFees":
    "Añadir {{amount}} para ayudar a cubrir los costes de procesamiento",
  "checkout.total": "Total",
  "checkout.name": "Nombre completo",
  "checkout.email": "Correo electrónico para tu recibo",
  "checkout.age": "Confirmo que tengo 16 años o más.",
  "checkout.consent":
    "Entiendo que mi registro de donación me vincula con {{charity}}. En la medida en que esto pueda indicar una afiliación religiosa, política o filosófica, consiento expresamente que Give Protocol procese este registro para completar y administrar mi donación.",
  "checkout.privacy": "Política de privacidad",
  "checkout.oneTime": "Es un pago único. Tu tarjeta no se guarda.",
  "checkout.monthly.agree":
    "Acepto que Give Protocol me cobre {{amount}} hoy y después cada mes en este mismo día hasta que lo cancele. En los meses más cortos, el cobro se hace el último día.",
  "checkout.monthly.saved":
    "PayPal guarda tu método de pago para los pagos mensuales. Give Protocol nunca ve el número de tu tarjeta.",
  "checkout.card.number": "Número de tarjeta",
  "checkout.card.expiry": "Fecha de caducidad",
  "checkout.card.cvv": "Código de seguridad",
  "checkout.card.postalCode": "Código postal de facturación (opcional)",
  "checkout.card.incomplete":
    "Revisa el número de tarjeta, la fecha de caducidad y el código de seguridad.",
  "checkout.payCard": "Donar con tarjeta",
  "checkout.payCardAmount": "Donar {{amount}} con tarjeta",
  "checkout.payCardMonthly": "Donar {{amount}} al mes con tarjeta",
  "checkout.methods.loading": "Cargando las opciones de pago…",
  "checkout.methods.failed":
    "No pudimos cargar las opciones de pago. Revisa tu conexión y si usas un bloqueador de anuncios.",
  "checkout.methods.none":
    "No hay ninguna opción de pago para esta moneda. Elige otra.",
  "checkout.methods.orCard": "O paga con tarjeta",
  "checkout.tryAgain": "Intentar de nuevo",
  "checkout.loading": "Cargando…",
  "checkout.busy": "Estamos procesando tu pago. Mantén esta página abierta.",
  "checkout.error.amount":
    "Introduce un importe de al menos {{minimum}}, sin separador de miles.",
  "checkout.error.name": "Introduce tu nombre completo.",
  "checkout.error.email": "Introduce un correo electrónico válido.",
  "checkout.error.consent": "Marca las dos casillas para continuar.",
  "checkout.error.monthly": "Acepta los pagos mensuales para continuar.",
  "checkout.problem.cancelled": "El pago se canceló.",
  "checkout.problem.declined":
    "El pago fue rechazado. Inténtalo de nuevo o usa otro método de pago.",
  "checkout.problem.authentication":
    "Tu banco no pudo confirmar el pago. Inténtalo de nuevo o usa otro método de pago.",
  "checkout.problem.expired":
    "Esta página de pago ha caducado. Empieza de nuevo.",
  "checkout.problem.session":
    "Tu sesión ha caducado. Vuelve a iniciar sesión en Give Protocol.",
  "checkout.problem.tooMany":
    "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
  "checkout.problem.start": "No pudimos iniciar el pago. Inténtalo de nuevo.",
  "checkout.done.title": "Gracias por tu donación",
  "checkout.done.received": "Recibimos tu pago de {{amount}} para {{charity}}.",
  "checkout.done.receipt": "Te enviaremos el recibo por correo electrónico.",
  "checkout.done.monthly":
    "Tu donación mensual está configurada. El próximo pago es el {{date}}.",
  "checkout.done.monthlyPending":
    "Todavía estamos configurando tu donación mensual. No tienes que hacer nada.",
  "checkout.failed.title": "Tu donación no se completó",
  "checkout.pending.title": "Estamos confirmando tu pago",
  "checkout.pending.text":
    "No vuelvas a pagar. Es posible que tu pago se haya realizado, pero aún no tenemos la respuesta definitiva. Si es así, te enviaremos el recibo por correo electrónico.",
  "checkout.pending.check": "Comprobar de nuevo",
  "checkout.unknown.title": "No encontramos este pago",
  "checkout.unknown.text":
    "Este navegador no tiene ningún registro de este pago. Si donaste hace pocos minutos, espera el recibo en tu correo antes de volver a pagar. Si no llega, contáctanos.",
  "checkout.charity.missing":
    "Este enlace no indica una organización que conozcamos. Vuelve atrás y elige una organización.",
  "checkout.charity.failed":
    "No pudimos cargar la organización. Revisa tu conexión.",
};
