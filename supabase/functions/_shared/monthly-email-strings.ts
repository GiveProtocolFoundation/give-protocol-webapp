/**
 * Text of the emails about monthly gifts, in every language of the site.
 * @module _shared/monthly-email-strings
 */

import type { EmailLocale } from "./email-i18n.ts";

export interface MonthlyStrings {
  /** A payment failed and will be tried again */
  retrySubject: string;
  retryBody: string;
  /** The last attempt failed, or the payment method or the recipient is gone */
  pausedSubject: string;
  pausedBody: string;
  pausedResume: string;
  pausedNew: string;
  cancelledSubject: string;
  cancelledBody: string;
  /** Button to the page of the gift */
  manage: string;
  /** Added to the receipt of every monthly payment */
  receiptNext: string;
  receiptCancel: string;
}

export const MONTHLY_STRINGS: Readonly<Record<EmailLocale, MonthlyStrings>> = {
  en: {
    retrySubject: "Your monthly gift could not be charged",
    retryBody:
      "We could not charge your monthly gift of {{amount}} to {{recipient}}. We will try again on {{date}}. You do not need to do anything. Please check that your card or PayPal account can be charged.",
    pausedSubject: "Your monthly gift is paused",
    pausedBody:
      "We could not charge your monthly gift of {{amount}} to {{recipient}}, so we paused it. You will not be charged again unless you restart it.",
    pausedResume:
      "If your payment method works again, you can restart the gift. The missed month will not be charged.",
    pausedNew:
      "To continue giving, please start a new monthly gift on our website.",
    cancelledSubject: "Your monthly gift is cancelled",
    cancelledBody:
      "Your monthly gift of {{amount}} to {{recipient}} is cancelled. We will not start any new payments. Thank you for your support.",
    manage: "Manage your monthly gift",
    receiptNext: "This is a monthly gift. The next payment is on {{date}}.",
    receiptCancel: "Cancel this monthly gift",
  },
  es: {
    retrySubject: "No pudimos cobrar su donación mensual",
    retryBody:
      "No pudimos cobrar su donación mensual de {{amount}} a {{recipient}}. Lo intentaremos de nuevo el {{date}}. No tiene que hacer nada. Compruebe que se pueda cobrar en su tarjeta o cuenta de PayPal.",
    pausedSubject: "Su donación mensual está en pausa",
    pausedBody:
      "No pudimos cobrar su donación mensual de {{amount}} a {{recipient}}, así que la pusimos en pausa. No se le volverá a cobrar a menos que la reanude.",
    pausedResume:
      "Si su método de pago vuelve a funcionar, puede reanudar la donación. No se cobrará el mes perdido.",
    pausedNew:
      "Para seguir donando, inicie una nueva donación mensual en nuestro sitio web.",
    cancelledSubject: "Su donación mensual está cancelada",
    cancelledBody:
      "Su donación mensual de {{amount}} a {{recipient}} está cancelada. No iniciaremos ningún pago nuevo. Gracias por su apoyo.",
    manage: "Gestionar su donación mensual",
    receiptNext:
      "Esta es una donación mensual. El próximo pago es el {{date}}.",
    receiptCancel: "Cancelar esta donación mensual",
  },
  de: {
    retrySubject: "Ihre monatliche Spende konnte nicht abgebucht werden",
    retryBody:
      "Wir konnten Ihre monatliche Spende von {{amount}} an {{recipient}} nicht abbuchen. Wir versuchen es am {{date}} erneut. Sie müssen nichts tun. Bitte prüfen Sie, ob Ihre Karte oder Ihr PayPal-Konto belastet werden kann.",
    pausedSubject: "Ihre monatliche Spende ist pausiert",
    pausedBody:
      "Wir konnten Ihre monatliche Spende von {{amount}} an {{recipient}} nicht abbuchen und haben sie deshalb pausiert. Es wird nichts mehr abgebucht, solange Sie sie nicht fortsetzen.",
    pausedResume:
      "Wenn Ihre Zahlungsmethode wieder funktioniert, können Sie die Spende fortsetzen. Der ausgefallene Monat wird nicht abgebucht.",
    pausedNew:
      "Wenn Sie weiter spenden möchten, starten Sie bitte eine neue monatliche Spende auf unserer Website.",
    cancelledSubject: "Ihre monatliche Spende ist gekündigt",
    cancelledBody:
      "Ihre monatliche Spende von {{amount}} an {{recipient}} ist gekündigt. Wir starten keine neuen Zahlungen. Vielen Dank für Ihre Unterstützung.",
    manage: "Monatliche Spende verwalten",
    receiptNext:
      "Dies ist eine monatliche Spende. Die nächste Zahlung erfolgt am {{date}}.",
    receiptCancel: "Diese monatliche Spende kündigen",
  },
  fr: {
    retrySubject: "Votre don mensuel n'a pas pu être prélevé",
    retryBody:
      "Nous n'avons pas pu prélever votre don mensuel de {{amount}} à {{recipient}}. Nous réessaierons le {{date}}. Vous n'avez rien à faire. Vérifiez que votre carte ou votre compte PayPal peut être débité.",
    pausedSubject: "Votre don mensuel est en pause",
    pausedBody:
      "Nous n'avons pas pu prélever votre don mensuel de {{amount}} à {{recipient}}, nous l'avons donc mis en pause. Vous ne serez plus débité, sauf si vous le reprenez.",
    pausedResume:
      "Si votre moyen de paiement fonctionne à nouveau, vous pouvez reprendre le don. Le mois manqué ne sera pas prélevé.",
    pausedNew:
      "Pour continuer à donner, commencez un nouveau don mensuel sur notre site.",
    cancelledSubject: "Votre don mensuel est annulé",
    cancelledBody:
      "Votre don mensuel de {{amount}} à {{recipient}} est annulé. Nous ne lancerons aucun nouveau paiement. Merci pour votre soutien.",
    manage: "Gérer votre don mensuel",
    receiptNext:
      "Il s'agit d'un don mensuel. Le prochain paiement aura lieu le {{date}}.",
    receiptCancel: "Annuler ce don mensuel",
  },
  ja: {
    retrySubject: "毎月の寄付のお支払いができませんでした",
    retryBody:
      "{{recipient}}への毎月の寄付（{{amount}}）のお支払いができませんでした。{{date}}にもう一度お試しします。お手続きは不要です。カードまたはPayPalアカウントがご利用可能かご確認ください。",
    pausedSubject: "毎月の寄付を一時停止しました",
    pausedBody:
      "{{recipient}}への毎月の寄付（{{amount}}）のお支払いができなかったため、一時停止しました。再開されない限り、今後請求されることはありません。",
    pausedResume:
      "お支払い方法が再び利用できるようになれば、寄付を再開できます。お支払いのなかった月の分は請求されません。",
    pausedNew:
      "寄付を続けるには、ウェブサイトで新しい毎月の寄付を開始してください。",
    cancelledSubject: "毎月の寄付をキャンセルしました",
    cancelledBody:
      "{{recipient}}への毎月の寄付（{{amount}}）をキャンセルしました。新しいお支払いは行いません。ご支援ありがとうございました。",
    manage: "毎月の寄付を管理する",
    receiptNext: "これは毎月の寄付です。次回のお支払いは{{date}}です。",
    receiptCancel: "この毎月の寄付をキャンセルする",
  },
  "zh-CN": {
    retrySubject: "您的每月捐款扣款失败",
    retryBody:
      "我们未能扣取您给{{recipient}}的每月捐款{{amount}}。我们将于{{date}}再次尝试。您无需进行任何操作。请确认您的银行卡或 PayPal 账户可以扣款。",
    pausedSubject: "您的每月捐款已暂停",
    pausedBody:
      "我们未能扣取您给{{recipient}}的每月捐款{{amount}}，因此已将其暂停。除非您重新启用，否则不会再向您扣款。",
    pausedResume:
      "如果您的付款方式恢复正常，您可以重新启用捐款。错过的月份不会补扣。",
    pausedNew: "如需继续捐款，请在我们的网站上开始新的每月捐款。",
    cancelledSubject: "您的每月捐款已取消",
    cancelledBody:
      "您给{{recipient}}的每月捐款{{amount}}已取消。我们不会再发起新的扣款。感谢您的支持。",
    manage: "管理您的每月捐款",
    receiptNext: "这是一笔每月捐款。下次扣款日期为{{date}}。",
    receiptCancel: "取消此每月捐款",
  },
  "zh-TW": {
    retrySubject: "您的每月捐款扣款失敗",
    retryBody:
      "我們未能扣取您給{{recipient}}的每月捐款{{amount}}。我們將於{{date}}再次嘗試。您無需進行任何操作。請確認您的信用卡或 PayPal 帳戶可以扣款。",
    pausedSubject: "您的每月捐款已暫停",
    pausedBody:
      "我們未能扣取您給{{recipient}}的每月捐款{{amount}}，因此已將其暫停。除非您重新啟用，否則不會再向您扣款。",
    pausedResume:
      "如果您的付款方式恢復正常，您可以重新啟用捐款。錯過的月份不會補扣。",
    pausedNew: "如需繼續捐款，請在我們的網站上開始新的每月捐款。",
    cancelledSubject: "您的每月捐款已取消",
    cancelledBody:
      "您給{{recipient}}的每月捐款{{amount}}已取消。我們不會再發起新的扣款。感謝您的支持。",
    manage: "管理您的每月捐款",
    receiptNext: "這是一筆每月捐款。下次扣款日期為{{date}}。",
    receiptCancel: "取消此每月捐款",
  },
  th: {
    retrySubject: "ไม่สามารถเรียกเก็บเงินบริจาครายเดือนของคุณได้",
    retryBody:
      "เราไม่สามารถเรียกเก็บเงินบริจาครายเดือนจำนวน {{amount}} ให้แก่ {{recipient}} ได้ เราจะลองอีกครั้งในวันที่ {{date}} คุณไม่ต้องดำเนินการใด ๆ โปรดตรวจสอบว่าบัตรหรือบัญชี PayPal ของคุณเรียกเก็บเงินได้",
    pausedSubject: "การบริจาครายเดือนของคุณหยุดชั่วคราว",
    pausedBody:
      "เราไม่สามารถเรียกเก็บเงินบริจาครายเดือนจำนวน {{amount}} ให้แก่ {{recipient}} ได้ จึงหยุดไว้ชั่วคราว คุณจะไม่ถูกเรียกเก็บเงินอีกจนกว่าคุณจะเริ่มใหม่",
    pausedResume:
      "หากวิธีการชำระเงินของคุณใช้งานได้อีกครั้ง คุณสามารถเริ่มการบริจาคต่อได้ เราจะไม่เรียกเก็บเงินสำหรับเดือนที่พลาดไป",
    pausedNew:
      "หากต้องการบริจาคต่อ โปรดเริ่มการบริจาครายเดือนใหม่บนเว็บไซต์ของเรา",
    cancelledSubject: "การบริจาครายเดือนของคุณถูกยกเลิกแล้ว",
    cancelledBody:
      "การบริจาครายเดือนจำนวน {{amount}} ให้แก่ {{recipient}} ถูกยกเลิกแล้ว เราจะไม่เริ่มการเรียกเก็บเงินใหม่ ขอบคุณสำหรับการสนับสนุน",
    manage: "จัดการการบริจาครายเดือนของคุณ",
    receiptNext:
      "นี่คือการบริจาครายเดือน การชำระเงินครั้งถัดไปคือวันที่ {{date}}",
    receiptCancel: "ยกเลิกการบริจาครายเดือนนี้",
  },
  vi: {
    retrySubject: "Không thể thu khoản quyên góp hằng tháng của bạn",
    retryBody:
      "Chúng tôi không thể thu khoản quyên góp hằng tháng {{amount}} cho {{recipient}}. Chúng tôi sẽ thử lại vào {{date}}. Bạn không cần làm gì. Vui lòng kiểm tra xem thẻ hoặc tài khoản PayPal của bạn có thể thanh toán được không.",
    pausedSubject: "Khoản quyên góp hằng tháng của bạn đã tạm dừng",
    pausedBody:
      "Chúng tôi không thể thu khoản quyên góp hằng tháng {{amount}} cho {{recipient}} nên đã tạm dừng. Bạn sẽ không bị thu tiền nữa trừ khi bạn bắt đầu lại.",
    pausedResume:
      "Nếu phương thức thanh toán của bạn hoạt động trở lại, bạn có thể tiếp tục quyên góp. Tháng bị lỡ sẽ không bị thu tiền.",
    pausedNew:
      "Để tiếp tục quyên góp, vui lòng bắt đầu một khoản quyên góp hằng tháng mới trên trang web của chúng tôi.",
    cancelledSubject: "Khoản quyên góp hằng tháng của bạn đã bị hủy",
    cancelledBody:
      "Khoản quyên góp hằng tháng {{amount}} cho {{recipient}} đã được hủy. Chúng tôi sẽ không thực hiện khoản thanh toán mới nào. Cảm ơn sự ủng hộ của bạn.",
    manage: "Quản lý khoản quyên góp hằng tháng",
    receiptNext:
      "Đây là khoản quyên góp hằng tháng. Lần thanh toán tiếp theo là {{date}}.",
    receiptCancel: "Hủy khoản quyên góp hằng tháng này",
  },
  ko: {
    retrySubject: "매월 기부금을 결제하지 못했습니다",
    retryBody:
      "{{recipient}}에 대한 매월 기부금 {{amount}}을(를) 결제하지 못했습니다. {{date}}에 다시 시도합니다. 별도로 하실 일은 없습니다. 카드 또는 PayPal 계정으로 결제할 수 있는지 확인해 주세요.",
    pausedSubject: "매월 기부가 일시 중지되었습니다",
    pausedBody:
      "{{recipient}}에 대한 매월 기부금 {{amount}}을(를) 결제하지 못해 기부를 일시 중지했습니다. 다시 시작하지 않으면 더 이상 청구되지 않습니다.",
    pausedResume:
      "결제 수단을 다시 사용할 수 있으면 기부를 다시 시작할 수 있습니다. 놓친 달은 청구되지 않습니다.",
    pausedNew: "계속 기부하시려면 웹사이트에서 새 매월 기부를 시작해 주세요.",
    cancelledSubject: "매월 기부가 취소되었습니다",
    cancelledBody:
      "{{recipient}}에 대한 매월 기부금 {{amount}}이(가) 취소되었습니다. 새로운 결제는 시작하지 않습니다. 후원해 주셔서 감사합니다.",
    manage: "매월 기부 관리",
    receiptNext: "매월 기부입니다. 다음 결제일은 {{date}}입니다.",
    receiptCancel: "이 매월 기부 취소",
  },
  ar: {
    retrySubject: "تعذّر تحصيل تبرعك الشهري",
    retryBody:
      "تعذّر علينا تحصيل تبرعك الشهري بقيمة {{amount}} إلى {{recipient}}. سنحاول مرة أخرى في {{date}}. لا يلزمك فعل أي شيء. يُرجى التأكد من إمكانية الخصم من بطاقتك أو حساب PayPal.",
    pausedSubject: "تم إيقاف تبرعك الشهري مؤقتًا",
    pausedBody:
      "تعذّر علينا تحصيل تبرعك الشهري بقيمة {{amount}} إلى {{recipient}}، لذلك أوقفناه مؤقتًا. لن يُخصم منك أي مبلغ آخر إلا إذا استأنفته.",
    pausedResume:
      "إذا عادت وسيلة الدفع للعمل، يمكنك استئناف التبرع. لن يُخصم مبلغ الشهر الفائت.",
    pausedNew: "لمواصلة التبرع، يُرجى بدء تبرع شهري جديد على موقعنا.",
    cancelledSubject: "تم إلغاء تبرعك الشهري",
    cancelledBody:
      "تم إلغاء تبرعك الشهري بقيمة {{amount}} إلى {{recipient}}. لن نبدأ أي دفعات جديدة. شكرًا لدعمك.",
    manage: "إدارة تبرعك الشهري",
    receiptNext: "هذا تبرع شهري. الدفعة التالية في {{date}}.",
    receiptCancel: "إلغاء هذا التبرع الشهري",
  },
  hi: {
    retrySubject: "आपका मासिक दान नहीं लिया जा सका",
    retryBody:
      "हम {{recipient}} के लिए आपका {{amount}} का मासिक दान नहीं ले सके। हम {{date}} को फिर से प्रयास करेंगे। आपको कुछ करने की आवश्यकता नहीं है। कृपया जाँच लें कि आपके कार्ड या PayPal खाते से भुगतान हो सकता है।",
    pausedSubject: "आपका मासिक दान रोक दिया गया है",
    pausedBody:
      "हम {{recipient}} के लिए आपका {{amount}} का मासिक दान नहीं ले सके, इसलिए हमने इसे रोक दिया है। जब तक आप इसे फिर से शुरू नहीं करते, आपसे कोई और शुल्क नहीं लिया जाएगा।",
    pausedResume:
      "यदि आपकी भुगतान विधि फिर से काम करती है, तो आप दान फिर से शुरू कर सकते हैं। छूटे हुए महीने का शुल्क नहीं लिया जाएगा।",
    pausedNew:
      "दान जारी रखने के लिए, कृपया हमारी वेबसाइट पर नया मासिक दान शुरू करें।",
    cancelledSubject: "आपका मासिक दान रद्द कर दिया गया है",
    cancelledBody:
      "{{recipient}} के लिए आपका {{amount}} का मासिक दान रद्द कर दिया गया है। हम कोई नया भुगतान शुरू नहीं करेंगे। आपके सहयोग के लिए धन्यवाद।",
    manage: "अपना मासिक दान प्रबंधित करें",
    receiptNext: "यह एक मासिक दान है। अगला भुगतान {{date}} को है।",
    receiptCancel: "यह मासिक दान रद्द करें",
  },
};
