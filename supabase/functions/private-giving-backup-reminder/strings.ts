/**
 * Copy of the backup reminder email, in the 12 site languages.
 *
 * The email carries no record content: no charity, amount, date or count.
 * @module private-giving-backup-reminder/strings
 */

import type { EmailLocale } from "../_shared/email-i18n.ts";

export interface ReminderStrings {
  subject: string;
  heading: string;
  /** Used for the reminder after the first records */
  bodyFirst: string;
  /** Used for the January reminder */
  bodyYearly: string;
  why: string;
  button: string;
  footer: string;
}

export const REMINDER_STRINGS: Record<EmailLocale, ReminderStrings> = {
  en: {
    subject: "Time to back up your private giving records",
    heading: "Back up your private giving records",
    bodyFirst:
      "You have started keeping private giving records on Give Protocol. Please download a backup of them.",
    bodyYearly:
      "A new tax year has started. This is a good time to download a fresh backup of your private giving records.",
    why: "Your records are encrypted with a key only you hold. If you lose your recovery code and your devices, a backup is the only way to get them back. Records added after your last backup cannot be recovered.",
    button: "Open private giving records",
    footer:
      "This email contains none of your records. You receive it because you keep private giving records on Give Protocol.",
  },
  es: {
    subject: "Es hora de hacer una copia de seguridad de tus registros privados de donaciones",
    heading: "Haz una copia de seguridad de tus registros privados de donaciones",
    bodyFirst:
      "Has empezado a guardar registros privados de donaciones en Give Protocol. Descarga una copia de seguridad.",
    bodyYearly:
      "Ha comenzado un nuevo año fiscal. Es un buen momento para descargar una copia de seguridad actualizada de tus registros privados de donaciones.",
    why: "Tus registros están cifrados con una clave que solo tú tienes. Si pierdes tu código de recuperación y tus dispositivos, una copia de seguridad es la única forma de recuperarlos. Los registros añadidos después de tu última copia no se pueden recuperar.",
    button: "Abrir registros privados de donaciones",
    footer:
      "Este correo no contiene ninguno de tus registros. Lo recibes porque guardas registros privados de donaciones en Give Protocol.",
  },
  de: {
    subject: "Zeit für eine Sicherung Ihrer privaten Spendenaufzeichnungen",
    heading: "Sichern Sie Ihre privaten Spendenaufzeichnungen",
    bodyFirst:
      "Sie haben begonnen, private Spendenaufzeichnungen bei Give Protocol zu führen. Bitte laden Sie eine Sicherung herunter.",
    bodyYearly:
      "Ein neues Steuerjahr hat begonnen. Jetzt ist ein guter Zeitpunkt, eine aktuelle Sicherung Ihrer privaten Spendenaufzeichnungen herunterzuladen.",
    why: "Ihre Aufzeichnungen sind mit einem Schlüssel verschlüsselt, den nur Sie besitzen. Wenn Sie Ihren Wiederherstellungscode und Ihre Geräte verlieren, ist eine Sicherung der einzige Weg, sie zurückzubekommen. Aufzeichnungen, die nach Ihrer letzten Sicherung hinzugefügt wurden, können nicht wiederhergestellt werden.",
    button: "Private Spendenaufzeichnungen öffnen",
    footer:
      "Diese E-Mail enthält keine Ihrer Aufzeichnungen. Sie erhalten sie, weil Sie private Spendenaufzeichnungen bei Give Protocol führen.",
  },
  fr: {
    subject: "Il est temps de sauvegarder vos registres de dons privés",
    heading: "Sauvegardez vos registres de dons privés",
    bodyFirst:
      "Vous avez commencé à tenir des registres de dons privés sur Give Protocol. Veuillez en télécharger une sauvegarde.",
    bodyYearly:
      "Une nouvelle année fiscale a commencé. C'est le bon moment pour télécharger une nouvelle sauvegarde de vos registres de dons privés.",
    why: "Vos registres sont chiffrés avec une clé que vous seul détenez. Si vous perdez votre code de récupération et vos appareils, une sauvegarde est le seul moyen de les récupérer. Les registres ajoutés après votre dernière sauvegarde ne peuvent pas être récupérés.",
    button: "Ouvrir les registres de dons privés",
    footer:
      "Cet e-mail ne contient aucun de vos registres. Vous le recevez parce que vous tenez des registres de dons privés sur Give Protocol.",
  },
  ja: {
    subject: "非公開の寄付記録をバックアップしましょう",
    heading: "非公開の寄付記録をバックアップしてください",
    bodyFirst:
      "Give Protocol で非公開の寄付記録の保存を始めました。バックアップをダウンロードしてください。",
    bodyYearly:
      "新しい課税年度が始まりました。非公開の寄付記録の最新のバックアップをダウンロードするのに良い時期です。",
    why: "記録はあなただけが持つ鍵で暗号化されています。リカバリーコードと端末の両方を失った場合、バックアップが記録を取り戻す唯一の方法です。最後のバックアップ以降に追加した記録は復元できません。",
    button: "非公開の寄付記録を開く",
    footer:
      "このメールにはあなたの記録は含まれていません。Give Protocol で非公開の寄付記録を保存しているためにお送りしています。",
  },
  "zh-CN": {
    subject: "是时候备份您的私人捐赠记录了",
    heading: "备份您的私人捐赠记录",
    bodyFirst: "您已开始在 Give Protocol 上保存私人捐赠记录。请下载一份备份。",
    bodyYearly: "新的纳税年度已经开始。现在是下载私人捐赠记录最新备份的好时机。",
    why: "您的记录使用只有您持有的密钥加密。如果您同时丢失恢复码和设备，备份是找回记录的唯一途径。最后一次备份之后添加的记录将无法恢复。",
    button: "打开私人捐赠记录",
    footer: "此邮件不包含您的任何记录。您收到此邮件是因为您在 Give Protocol 上保存了私人捐赠记录。",
  },
  "zh-TW": {
    subject: "是時候備份您的私人捐贈紀錄了",
    heading: "備份您的私人捐贈紀錄",
    bodyFirst: "您已開始在 Give Protocol 上保存私人捐贈紀錄。請下載一份備份。",
    bodyYearly: "新的課稅年度已經開始。現在是下載私人捐贈紀錄最新備份的好時機。",
    why: "您的紀錄使用只有您持有的金鑰加密。如果您同時遺失復原碼和裝置，備份是取回紀錄的唯一途徑。最後一次備份之後新增的紀錄將無法復原。",
    button: "開啟私人捐贈紀錄",
    footer: "此郵件不包含您的任何紀錄。您收到此郵件是因為您在 Give Protocol 上保存了私人捐贈紀錄。",
  },
  th: {
    subject: "ถึงเวลาสำรองบันทึกการบริจาคส่วนตัวของคุณแล้ว",
    heading: "สำรองบันทึกการบริจาคส่วนตัวของคุณ",
    bodyFirst:
      "คุณเริ่มเก็บบันทึกการบริจาคส่วนตัวบน Give Protocol แล้ว โปรดดาวน์โหลดไฟล์สำรองข้อมูล",
    bodyYearly:
      "ปีภาษีใหม่เริ่มต้นแล้ว นี่เป็นช่วงเวลาที่ดีในการดาวน์โหลดไฟล์สำรองล่าสุดของบันทึกการบริจาคส่วนตัวของคุณ",
    why: "บันทึกของคุณถูกเข้ารหัสด้วยกุญแจที่มีเพียงคุณเท่านั้นที่ถือ หากคุณทำรหัสกู้คืนและอุปกรณ์หาย ไฟล์สำรองเป็นวิธีเดียวที่จะกู้คืนบันทึกได้ บันทึกที่เพิ่มหลังการสำรองครั้งล่าสุดจะกู้คืนไม่ได้",
    button: "เปิดบันทึกการบริจาคส่วนตัว",
    footer:
      "อีเมลนี้ไม่มีบันทึกใด ๆ ของคุณ คุณได้รับอีเมลนี้เพราะคุณเก็บบันทึกการบริจาคส่วนตัวบน Give Protocol",
  },
  vi: {
    subject: "Đã đến lúc sao lưu hồ sơ quyên góp riêng tư của bạn",
    heading: "Sao lưu hồ sơ quyên góp riêng tư của bạn",
    bodyFirst:
      "Bạn đã bắt đầu lưu hồ sơ quyên góp riêng tư trên Give Protocol. Vui lòng tải xuống một bản sao lưu.",
    bodyYearly:
      "Một năm tính thuế mới đã bắt đầu. Đây là thời điểm tốt để tải xuống bản sao lưu mới của hồ sơ quyên góp riêng tư.",
    why: "Hồ sơ của bạn được mã hóa bằng khóa chỉ bạn nắm giữ. Nếu bạn mất cả mã khôi phục và thiết bị, bản sao lưu là cách duy nhất để lấy lại hồ sơ. Các hồ sơ được thêm sau lần sao lưu gần nhất sẽ không thể khôi phục.",
    button: "Mở hồ sơ quyên góp riêng tư",
    footer:
      "Email này không chứa hồ sơ nào của bạn. Bạn nhận được email này vì bạn lưu hồ sơ quyên góp riêng tư trên Give Protocol.",
  },
  ko: {
    subject: "비공개 기부 기록을 백업할 때입니다",
    heading: "비공개 기부 기록을 백업하세요",
    bodyFirst: "Give Protocol에서 비공개 기부 기록을 저장하기 시작하셨습니다. 백업을 다운로드해 주세요.",
    bodyYearly: "새 과세 연도가 시작되었습니다. 비공개 기부 기록의 최신 백업을 다운로드하기 좋은 때입니다.",
    why: "기록은 본인만 가진 키로 암호화되어 있습니다. 복구 코드와 기기를 모두 잃어버리면 백업이 기록을 되찾는 유일한 방법입니다. 마지막 백업 이후에 추가한 기록은 복구할 수 없습니다.",
    button: "비공개 기부 기록 열기",
    footer: "이 이메일에는 회원님의 기록이 포함되어 있지 않습니다. Give Protocol에 비공개 기부 기록을 저장하고 계셔서 이 이메일을 받으셨습니다.",
  },
  ar: {
    subject: "حان وقت النسخ الاحتياطي لسجلات تبرعاتك الخاصة",
    heading: "انسخ سجلات تبرعاتك الخاصة احتياطيًا",
    bodyFirst: "لقد بدأت في حفظ سجلات تبرعات خاصة على Give Protocol. يُرجى تنزيل نسخة احتياطية منها.",
    bodyYearly: "بدأت سنة ضريبية جديدة. هذا وقت مناسب لتنزيل نسخة احتياطية حديثة من سجلات تبرعاتك الخاصة.",
    why: "سجلاتك مشفرة بمفتاح لا يملكه أحد سواك. إذا فقدت رمز الاسترداد وأجهزتك، فالنسخة الاحتياطية هي الطريقة الوحيدة لاستعادتها. لا يمكن استعادة السجلات المضافة بعد آخر نسخة احتياطية.",
    button: "فتح سجلات التبرعات الخاصة",
    footer: "لا تحتوي هذه الرسالة على أي من سجلاتك. تصلك لأنك تحفظ سجلات تبرعات خاصة على Give Protocol.",
  },
  hi: {
    subject: "अपने निजी दान रिकॉर्ड का बैकअप लेने का समय",
    heading: "अपने निजी दान रिकॉर्ड का बैकअप लें",
    bodyFirst: "आपने Give Protocol पर निजी दान रिकॉर्ड रखना शुरू किया है। कृपया उनका बैकअप डाउनलोड करें।",
    bodyYearly: "नया कर वर्ष शुरू हो गया है। अपने निजी दान रिकॉर्ड का ताज़ा बैकअप डाउनलोड करने का यह अच्छा समय है।",
    why: "आपके रिकॉर्ड एक ऐसी कुंजी से एन्क्रिप्ट हैं जो केवल आपके पास है। यदि आप अपना रिकवरी कोड और अपने डिवाइस खो देते हैं, तो बैकअप ही उन्हें वापस पाने का एकमात्र तरीका है। आपके पिछले बैकअप के बाद जोड़े गए रिकॉर्ड पुनर्प्राप्त नहीं किए जा सकते।",
    button: "निजी दान रिकॉर्ड खोलें",
    footer: "इस ईमेल में आपका कोई रिकॉर्ड नहीं है। आपको यह इसलिए मिला है क्योंकि आप Give Protocol पर निजी दान रिकॉर्ड रखते हैं।",
  },
};
