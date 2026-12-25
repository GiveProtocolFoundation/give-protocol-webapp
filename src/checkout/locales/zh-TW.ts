import type { CheckoutMessages } from "./en";

export const zhTW: CheckoutMessages = {
  "checkout.title": "完成您的捐款",
  "checkout.closed": "此頁面尚未開始接受捐款。",
  "checkout.notCharged": "您未被扣款。",
  "checkout.back": "返回 Give Protocol",
  "checkout.giftTo": "您對 {{charity}} 的捐款",
  "checkout.frequency": "捐款頻率",
  "checkout.frequency.once": "一次性",
  "checkout.frequency.monthly": "每月",
  "checkout.amount": "捐款金額",
  "checkout.currency": "貨幣",
  "checkout.coverFees": "增加 {{amount}} 以協助支付處理費用",
  "checkout.total": "總計",
  "checkout.name": "全名",
  "checkout.email": "接收收據的電子郵件",
  "checkout.age": "我確認我已年滿 16 歲。",
  "checkout.consent":
    "我瞭解我的捐款記錄將我與{{charity}}連結。若此舉可能顯示宗教、政治或哲學方面的歸屬關係，我明確同意Give Protocol處理此記錄以完成及管理我的捐款。",
  "checkout.privacy": "隱私權政策",
  "checkout.oneTime": "這是一次性付款。您的卡片資料不會被儲存。",
  "checkout.monthly.agree":
    "我同意 Give Protocol 今天扣款 {{amount}}，之後每月在同一日扣款，直到我取消為止。如果當月沒有這一天，則在月底扣款。",
  "checkout.monthly.saved":
    "PayPal 會儲存您的付款方式以用於每月付款。Give Protocol 不會看到您的卡號。",
  "checkout.card.number": "卡號",
  "checkout.card.expiry": "有效期限",
  "checkout.card.cvv": "安全碼",
  "checkout.card.postalCode": "帳單郵遞區號（選填）",
  "checkout.card.incomplete": "請檢查卡號、有效期限和安全碼。",
  "checkout.payCard": "以信用卡捐款",
  "checkout.payCardAmount": "以信用卡捐款 {{amount}}",
  "checkout.payCardMonthly": "每月以信用卡捐款 {{amount}}",
  "checkout.methods.loading": "正在載入付款方式…",
  "checkout.methods.failed":
    "無法載入付款方式。請檢查您的網路連線和廣告封鎖程式。",
  "checkout.methods.none": "此貨幣沒有可用的付款方式。請選擇其他貨幣。",
  "checkout.methods.orCard": "或以信用卡付款",
  "checkout.tryAgain": "再試一次",
  "checkout.loading": "載入中…",
  "checkout.busy": "正在處理您的付款。請勿關閉此頁面。",
  "checkout.error.amount":
    "請輸入至少 {{minimum}} 的金額，不要使用千分位符號。",
  "checkout.error.name": "請輸入您的全名。",
  "checkout.error.email": "請輸入有效的電子郵件地址。",
  "checkout.error.consent": "請勾選兩個方塊以繼續。",
  "checkout.error.monthly": "請同意每月付款以繼續。",
  "checkout.problem.cancelled": "付款已取消。",
  "checkout.problem.declined": "付款遭拒。請再試一次或使用其他付款方式。",
  "checkout.problem.authentication":
    "您的銀行無法確認此付款。請再試一次或使用其他付款方式。",
  "checkout.problem.expired": "此結帳頁面已過期。請重新開始。",
  "checkout.problem.session": "您的登入已過期。請重新登入 Give Protocol。",
  "checkout.problem.tooMany": "嘗試次數過多。請等待幾分鐘後再試。",
  "checkout.problem.start": "無法開始付款。請再試一次。",
  "checkout.done.title": "感謝您的捐款",
  "checkout.done.received": "我們已收到您為 {{charity}} 支付的 {{amount}}。",
  "checkout.done.receipt": "我們會以電子郵件寄送收據。",
  "checkout.done.monthly": "您的每月捐款已設定完成。下次付款日期為 {{date}}。",
  "checkout.done.monthlyPending":
    "我們仍在設定您的每月捐款。您不需要進行任何操作。",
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
