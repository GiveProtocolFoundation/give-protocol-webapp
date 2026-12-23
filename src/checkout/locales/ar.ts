import type { CheckoutMessages } from "./en";

export const ar: CheckoutMessages = {
  "checkout.title": "أكمل تبرعك",
  "checkout.closed": "لا تستقبل هذه الصفحة التبرعات بعد.",
  "checkout.notCharged": "لم يتم خصم أي مبلغ منك.",
  "checkout.back": "العودة إلى Give Protocol",
  "checkout.giftTo": "تبرعك إلى {{charity}}",
  "checkout.amount": "مبلغ التبرع",
  "checkout.currency": "العملة",
  "checkout.coverFees": "إضافة {{amount}} للمساعدة في تغطية تكاليف المعالجة",
  "checkout.total": "الإجمالي",
  "checkout.name": "الاسم الكامل",
  "checkout.email": "البريد الإلكتروني لاستلام الإيصال",
  "checkout.age": "أؤكد أن عمري 16 عامًا أو أكثر.",
  "checkout.consent":
    "أفهم أن سجل تبرعي يربطني بـ {{charity}}. حيث قد يشير ذلك إلى انتماء ديني أو سياسي أو فلسفي، فإنني أوافق صراحةً على معالجة Give Protocol لهذا السجل لإتمام تبرعي وإدارته.",
  "checkout.privacy": "سياسة الخصوصية",
  "checkout.oneTime": "هذه دفعة لمرة واحدة. لا يتم حفظ بطاقتك.",
  "checkout.card.number": "رقم البطاقة",
  "checkout.card.expiry": "تاريخ الانتهاء",
  "checkout.card.cvv": "رمز الأمان",
  "checkout.card.postalCode": "الرمز البريدي للفوترة (اختياري)",
  "checkout.card.incomplete":
    "تحقق من رقم البطاقة وتاريخ الانتهاء ورمز الأمان.",
  "checkout.payCard": "تبرع بالبطاقة",
  "checkout.payCardAmount": "تبرع بمبلغ {{amount}} بالبطاقة",
  "checkout.methods.loading": "جارٍ تحميل طرق الدفع…",
  "checkout.methods.failed":
    "تعذر تحميل طرق الدفع. تحقق من اتصالك ومن مانع الإعلانات.",
  "checkout.methods.none":
    "لا تتوفر طريقة دفع لهذه العملة. يرجى اختيار عملة أخرى.",
  "checkout.methods.orCard": "أو ادفع بالبطاقة",
  "checkout.tryAgain": "حاول مرة أخرى",
  "checkout.loading": "جارٍ التحميل…",
  "checkout.busy": "نعالج دفعتك الآن. يرجى إبقاء هذه الصفحة مفتوحة.",
  "checkout.error.amount": "أدخل مبلغًا لا يقل عن {{minimum}} دون فاصل للآلاف.",
  "checkout.error.name": "أدخل اسمك الكامل.",
  "checkout.error.email": "أدخل بريدًا إلكترونيًا صالحًا.",
  "checkout.error.consent": "يرجى تحديد المربعين للمتابعة.",
  "checkout.problem.cancelled": "تم إلغاء الدفع.",
  "checkout.problem.declined":
    "تم رفض الدفع. حاول مرة أخرى أو استخدم طريقة دفع أخرى.",
  "checkout.problem.authentication":
    "لم يتمكن بنكك من تأكيد الدفع. حاول مرة أخرى أو استخدم طريقة دفع أخرى.",
  "checkout.problem.expired":
    "انتهت صلاحية صفحة الدفع هذه. يرجى البدء من جديد.",
  "checkout.problem.session":
    "انتهت صلاحية تسجيل دخولك. يرجى تسجيل الدخول إلى Give Protocol مرة أخرى.",
  "checkout.problem.tooMany":
    "محاولات كثيرة جدًا. انتظر بضع دقائق ثم حاول مرة أخرى.",
  "checkout.problem.start": "تعذر بدء الدفع. يرجى المحاولة مرة أخرى.",
  "checkout.done.title": "شكرًا لك على تبرعك",
  "checkout.done.received": "استلمنا دفعتك بمبلغ {{amount}} لصالح {{charity}}.",
  "checkout.done.receipt": "سنرسل إليك الإيصال عبر البريد الإلكتروني.",
  "checkout.failed.title": "لم يكتمل تبرعك",
  "checkout.pending.title": "نؤكد دفعتك الآن",
  "checkout.pending.text":
    "يرجى عدم الدفع مرة أخرى. ربما تمت دفعتك، لكن لم تصلنا النتيجة النهائية بعد. إذا تمت، فسنرسل إليك الإيصال عبر البريد الإلكتروني.",
  "checkout.pending.check": "تحقق مرة أخرى",
  "checkout.unknown.title": "لم نعثر على هذه الدفعة",
  "checkout.unknown.text":
    "لا يوجد في هذا المتصفح أي سجل لهذه الدفعة. إذا تبرعت قبل بضع دقائق، فانتظر الإيصال في بريدك الإلكتروني قبل أن تدفع مرة أخرى. إذا لم يصل الإيصال، فتواصل معنا.",
  "checkout.charity.missing":
    "لا يشير هذا الرابط إلى مؤسسة خيرية نعرفها. يرجى الرجوع واختيار مؤسسة خيرية.",
  "checkout.charity.failed":
    "تعذر تحميل بيانات المؤسسة الخيرية. تحقق من اتصالك.",
};
