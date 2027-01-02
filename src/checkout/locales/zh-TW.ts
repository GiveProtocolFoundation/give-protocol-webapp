import type { CheckoutMessages } from "./en";

export const zhTW: CheckoutMessages = {
  "checkout.title": "完成您的捐款",
  "checkout.closed": "此頁面尚未開始接受捐款。",
  "checkout.notCharged": "您未被扣款。",
  "checkout.back": "返回 Give Protocol",
  "checkout.giftTo": "您對 {{charity}} 的捐款",
  "checkout.amount": "捐款金額",
  "checkout.coverFees": "增加 {{amount}} 以協助支付處理費用",
  "checkout.total": "總計",
  "checkout.name": "全名",
  "checkout.email": "接收收據的電子郵件",
  "checkout.shareContact":
    "選填：將我的姓名和電子郵件提供給 {{charity}}，以便其向我致謝並就其工作與我聯絡，包括請求支持。",
  "checkout.shareContactNote":
    "如果不勾選，{{charity}} 可以看到這筆捐款，但看不到捐款人是誰。",
  "checkout.age": "我確認我已年滿 16 歲。",
  "checkout.consent":
    "我瞭解我的捐款記錄將我與{{charity}}連結。若此舉可能顯示宗教、政治或哲學方面的歸屬關係，我明確同意Give Protocol處理此記錄以完成及管理我的捐款。",
  "checkout.privacy": "隱私權政策",
  "checkout.oneTime": "這是一次性付款。Give Protocol 不會看到您的卡號。",
  "checkout.giftRecommended":
    "您對 Give Protocol Foundation 的捐款，推薦給 {{charity}}",
  "checkout.details.title": "捐款前須知",
  "checkout.details.recipient":
    "您的捐款對象是 Give Protocol Foundation，一家在美國享有 501(c)(3) 免稅資格的組織（EIN {{ein}}）。基金會對您的捐款擁有專屬法律控制權。",
  "checkout.details.recommendation":
    "選擇 {{charity}} 屬於推薦。我們打算遵循您的推薦，並最遲在您捐款當月結束後 30 天內發放撥款。",
  "checkout.details.fund":
    "選擇基金屬於推薦。我們打算將您的捐款分配給基金中的各慈善機構，並最遲在您捐款當月結束後 30 天內發放撥款。",
  "checkout.details.ineligible":
    "如果慈善機構失去免稅資格、認證或良好存續狀態，已關閉，未提供我們可核實的銀行資訊，出現在制裁名單上，正在接受調查，或違反與我們的協議，則可能無法獲得撥款。屆時我們會請您推薦另一家慈善機構。如果您不推薦，我們將選擇一家符合條件的機構。",
  "checkout.details.fees":
    "我們從撥款中扣除 {{percent}} 的平台費和信用卡處理費用。您的收據顯示捐款全額。",
  "checkout.details.cardCost":
    "我們估計這筆捐款的信用卡處理費用為 {{amount}}。",
  "checkout.details.tax": "您的捐款在美國可在法律允許的範圍內抵稅。",
  "checkout.terms": "我同意條款與條件。",
  "checkout.readTerms": "閱讀條款",
  "checkout.payCard": "以信用卡捐款",
  "checkout.payCardAmount": "以信用卡捐款 {{amount}}",
  "checkout.window.title": "信用卡付款",
  "checkout.window.cancel": "取消並返回",
  "checkout.tryAgain": "再試一次",
  "checkout.loading": "載入中…",
  "checkout.busy": "正在處理您的付款。請勿關閉此頁面。",
  "checkout.error.amount":
    "請輸入至少 {{minimum}} 的金額，不要使用千分位符號。",
  "checkout.error.name": "請輸入您的全名。",
  "checkout.error.email": "請輸入有效的電子郵件地址。",
  "checkout.error.consent": "請勾選所有必要選項以繼續。",
  "checkout.problem.cancelled": "付款已取消。",
  "checkout.problem.declined": "付款遭拒。請再試一次或使用其他付款方式。",
  "checkout.problem.session": "您的登入已過期。請重新登入 Give Protocol。",
  "checkout.problem.tooMany": "嘗試次數過多。請等待幾分鐘後再試。",
  "checkout.problem.start": "無法開始付款。請再試一次。",
  "checkout.done.title": "感謝您的捐款",
  "checkout.done.received": "我們已收到您為 {{charity}} 支付的 {{amount}}。",
  "checkout.done.receipt": "我們會以電子郵件寄送收據。",
  "checkout.failed.title": "您的捐款未完成",
  "checkout.pending.title": "我們正在確認您的付款",
  "checkout.pending.text":
    "請勿重複付款。您的付款可能已成功，但我們尚未收到最終結果。如果成功，我們會以電子郵件寄送收據。",
  "checkout.pending.check": "再次檢查",
  "checkout.unknown.title": "找不到此付款",
  "checkout.unknown.text":
    "此瀏覽器沒有這筆付款的紀錄。如果您在幾分鐘前捐過款，請先等待電子郵件收據，不要再次付款。如果沒有收到收據，請聯絡我們。",
  "checkout.charity.missing":
    "此連結沒有指向我們已知的慈善機構。請返回並選擇一個慈善機構。",
  "checkout.charity.failed": "無法載入慈善機構資料。請檢查您的網路連線。",
};
