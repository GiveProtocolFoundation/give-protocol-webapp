import type { CheckoutMessages } from "./en";

export const ar: CheckoutMessages = {
  "checkout.title": "أكمل تبرعك",
  "checkout.closed": "لا تستقبل هذه الصفحة التبرعات بعد.",
  "checkout.notCharged": "لم يتم خصم أي مبلغ منك.",
  "checkout.back": "العودة إلى Give Protocol",
  "checkout.giftTo": "تبرعك إلى {{charity}}",
  "checkout.amount": "مبلغ التبرع",
  "checkout.coverFees": "إضافة {{amount}} للمساعدة في تغطية تكاليف المعالجة",
  "checkout.total": "الإجمالي",
  "checkout.name": "الاسم الكامل",
  "checkout.email": "البريد الإلكتروني لاستلام الإيصال",
  "checkout.shareContact":
    "اختياري: مشاركة اسمي وبريدي الإلكتروني مع {{charity}} لتتمكن من شكري والتواصل معي بشأن عملها، بما في ذلك طلب الدعم.",
  "checkout.shareContactNote":
    "إذا تركت هذا المربع فارغًا، فسترى {{charity}} التبرع دون معرفة من قدّمه.",
  "checkout.age": "أؤكد أن عمري 16 عامًا أو أكثر.",
  "checkout.consent":
    "أفهم أن سجل تبرعي يربطني بـ {{charity}}. حيث قد يشير ذلك إلى انتماء ديني أو سياسي أو فلسفي، فإنني أوافق صراحةً على معالجة Give Protocol لهذا السجل لإتمام تبرعي وإدارته.",
  "checkout.privacy": "سياسة الخصوصية",
  "checkout.oneTime":
    "هذه دفعة لمرة واحدة. لا ترى Give Protocol رقم بطاقتك أبدًا.",
  "checkout.giftRecommended":
    "تبرعك إلى Give Protocol Foundation، مع التوصية به لصالح {{charity}}",
  "checkout.details.title": "قبل أن تتبرع",
  "checkout.details.recipient":
    "أنت تتبرع إلى Give Protocol Foundation، وهي منظمة معفاة من الضرائب في الولايات المتحدة بموجب المادة 501(c)(3) (رقم EIN {{ein}}). وللمؤسسة وحدها السيطرة القانونية على تبرعك.",
  "checkout.details.recommendation":
    "اختيار {{charity}} هو توصية. ننوي اتباعها، ونرسل المنحة في موعد أقصاه 30 يومًا بعد نهاية الشهر الذي تتبرع فيه.",
  "checkout.details.fund":
    "اختيار صندوق هو توصية. ننوي توزيع تبرعك على المنظمات المشمولة في الصندوق، ونرسل المنح في موعد أقصاه 30 يومًا بعد نهاية الشهر الذي تتبرع فيه.",
  "checkout.details.ineligible":
    "قد لا تتلقى المنظمة منحة إذا فقدت إعفاءها الضريبي أو توثيقها أو وضعها القانوني السليم، أو أغلقت، أو لم تقدم لنا بيانات مصرفية يمكننا التحقق منها، أو ظهرت في قائمة عقوبات، أو كانت قيد التحقيق، أو خالفت اتفاقها معنا. وعندئذ نطلب منك التوصية بمنظمة أخرى. وإذا لم تفعل، نختار منظمة مؤهلة.",
  "checkout.details.fees":
    "نخصم من المنحة رسوم منصة بنسبة {{percent}} وتكلفة معالجة البطاقة. ويُظهر إيصالك تبرعك كاملًا.",
  "checkout.details.cardCost":
    "نقدّر تكلفة معالجة البطاقة لهذا التبرع بمبلغ {{amount}}.",
  "checkout.details.tax":
    "تبرعك قابل للخصم الضريبي في الولايات المتحدة بالقدر الذي يسمح به القانون.",
  "checkout.terms": "أوافق على الشروط والأحكام.",
  "checkout.readTerms": "قراءة الشروط",
  "checkout.payCard": "تبرع بالبطاقة",
  "checkout.payCardAmount": "تبرع بمبلغ {{amount}} بالبطاقة",
  "checkout.window.title": "الدفع بالبطاقة",
  "checkout.window.cancel": "إلغاء والعودة",
  "checkout.tryAgain": "حاول مرة أخرى",
  "checkout.loading": "جارٍ التحميل…",
  "checkout.busy": "نعالج دفعتك الآن. يرجى إبقاء هذه الصفحة مفتوحة.",
  "checkout.error.amount": "أدخل مبلغًا لا يقل عن {{minimum}} دون فاصل للآلاف.",
  "checkout.error.name": "أدخل اسمك الكامل.",
  "checkout.error.email": "أدخل بريدًا إلكترونيًا صالحًا.",
  "checkout.error.consent": "يرجى تحديد جميع المربعات المطلوبة للمتابعة.",
  "checkout.problem.cancelled": "تم إلغاء الدفع.",
  "checkout.problem.declined":
    "تم رفض الدفع. حاول مرة أخرى أو استخدم طريقة دفع أخرى.",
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
