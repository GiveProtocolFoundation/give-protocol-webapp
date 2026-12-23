/** English text of the checkout page. Every other language has the same keys. */
const en = {
  "checkout.title": "Complete your gift",
  "checkout.closed": "This page isn't taking gifts yet.",
  "checkout.notCharged": "You have not been charged.",
  "checkout.back": "Back to Give Protocol",
};

type Messages = Record<keyof typeof en, string>;

/**
 * Text of the checkout page by language. It is kept apart from the app's
 * translations because the page loads none of the app's code.
 */
export const checkoutMessages = {
  en,
  es: {
    "checkout.title": "Completa tu donación",
    "checkout.closed": "Esta página aún no acepta donaciones.",
    "checkout.notCharged": "No se te ha cobrado nada.",
    "checkout.back": "Volver a Give Protocol",
  },
  de: {
    "checkout.title": "Spende abschließen",
    "checkout.closed": "Diese Seite nimmt noch keine Spenden an.",
    "checkout.notCharged": "Es wurde nichts abgebucht.",
    "checkout.back": "Zurück zu Give Protocol",
  },
  fr: {
    "checkout.title": "Finaliser votre don",
    "checkout.closed": "Cette page n'accepte pas encore les dons.",
    "checkout.notCharged": "Vous n'avez pas été débité.",
    "checkout.back": "Retour à Give Protocol",
  },
  ja: {
    "checkout.title": "寄付を完了する",
    "checkout.closed": "このページではまだ寄付を受け付けていません。",
    "checkout.notCharged": "請求は発生していません。",
    "checkout.back": "Give Protocol に戻る",
  },
  "zh-CN": {
    "checkout.title": "完成您的捐赠",
    "checkout.closed": "此页面尚未开始接受捐赠。",
    "checkout.notCharged": "您未被扣款。",
    "checkout.back": "返回 Give Protocol",
  },
  "zh-TW": {
    "checkout.title": "完成您的捐款",
    "checkout.closed": "此頁面尚未開始接受捐款。",
    "checkout.notCharged": "您未被扣款。",
    "checkout.back": "返回 Give Protocol",
  },
  th: {
    "checkout.title": "ทำการบริจาคให้เสร็จสมบูรณ์",
    "checkout.closed": "หน้านี้ยังไม่เปิดรับบริจาค",
    "checkout.notCharged": "ยังไม่มีการเรียกเก็บเงินจากคุณ",
    "checkout.back": "กลับไปที่ Give Protocol",
  },
  vi: {
    "checkout.title": "Hoàn tất khoản quyên góp",
    "checkout.closed": "Trang này chưa nhận quyên góp.",
    "checkout.notCharged": "Bạn chưa bị trừ tiền.",
    "checkout.back": "Quay lại Give Protocol",
  },
  ko: {
    "checkout.title": "기부 완료하기",
    "checkout.closed": "이 페이지에서는 아직 기부를 받지 않습니다.",
    "checkout.notCharged": "결제된 금액이 없습니다.",
    "checkout.back": "Give Protocol로 돌아가기",
  },
  ar: {
    "checkout.title": "أكمل تبرعك",
    "checkout.closed": "لا تستقبل هذه الصفحة التبرعات بعد.",
    "checkout.notCharged": "لم يتم خصم أي مبلغ منك.",
    "checkout.back": "العودة إلى Give Protocol",
  },
  hi: {
    "checkout.title": "अपना दान पूरा करें",
    "checkout.closed": "यह पेज अभी दान स्वीकार नहीं कर रहा है।",
    "checkout.notCharged": "आपसे कोई शुल्क नहीं लिया गया है।",
    "checkout.back": "Give Protocol पर वापस जाएँ",
  },
} satisfies Record<string, Messages>;

export type CheckoutLanguage = keyof typeof checkoutMessages;
