import type { CheckoutMessages } from "./en";

export const zhCN: CheckoutMessages = {
  "checkout.title": "完成您的捐赠",
  "checkout.closed": "此页面尚未开始接受捐赠。",
  "checkout.notCharged": "您未被扣款。",
  "checkout.back": "返回 Give Protocol",
  "checkout.giftTo": "您对 {{charity}} 的捐赠",
  "checkout.frequency": "捐赠频率",
  "checkout.frequency.once": "一次性",
  "checkout.frequency.monthly": "每月",
  "checkout.amount": "捐赠金额",
  "checkout.currency": "货币",
  "checkout.coverFees": "增加 {{amount}} 以帮助支付处理费用",
  "checkout.total": "总计",
  "checkout.name": "全名",
  "checkout.email": "接收收据的电子邮箱",
  "checkout.age": "我确认我已年满 16 周岁。",
  "checkout.consent":
    "我理解我的捐赠记录将我与{{charity}}关联。如果这可能表明宗教、政治或哲学方面的归属关系，我明确同意Give Protocol处理此记录以完成和管理我的捐赠。",
  "checkout.privacy": "隐私政策",
  "checkout.oneTime": "这是一次性付款。您的银行卡信息不会被保存。",
  "checkout.monthly.agree":
    "我同意 Give Protocol 今天扣款 {{amount}}，之后每月在同一日扣款，直到我取消为止。如果当月没有这一天，则在月末扣款。",
  "checkout.monthly.saved":
    "PayPal 会保存您的付款方式以用于每月付款。Give Protocol 不会看到您的卡号。",
  "checkout.card.number": "卡号",
  "checkout.card.expiry": "有效期",
  "checkout.card.cvv": "安全码",
  "checkout.card.postalCode": "账单邮政编码（选填）",
  "checkout.card.incomplete": "请检查卡号、有效期和安全码。",
  "checkout.payCard": "用银行卡捐赠",
  "checkout.payCardAmount": "用银行卡捐赠 {{amount}}",
  "checkout.payCardMonthly": "每月用银行卡捐赠 {{amount}}",
  "checkout.methods.loading": "正在加载付款方式…",
  "checkout.methods.failed":
    "无法加载付款方式。请检查您的网络连接和广告拦截器。",
  "checkout.methods.none": "此货币没有可用的付款方式。请选择其他货币。",
  "checkout.methods.orCard": "或使用银行卡付款",
  "checkout.tryAgain": "重试",
  "checkout.loading": "正在加载…",
  "checkout.busy": "正在处理您的付款。请不要关闭此页面。",
  "checkout.error.amount":
    "请输入至少 {{minimum}} 的金额，不要使用千位分隔符。",
  "checkout.error.name": "请输入您的全名。",
  "checkout.error.email": "请输入有效的电子邮箱地址。",
  "checkout.error.consent": "请勾选两个方框以继续。",
  "checkout.error.monthly": "请同意每月付款以继续。",
  "checkout.problem.cancelled": "付款已取消。",
  "checkout.problem.declined": "付款被拒绝。请重试或使用其他付款方式。",
  "checkout.problem.authentication":
    "您的银行无法确认此付款。请重试或使用其他付款方式。",
  "checkout.problem.expired": "此结账页面已过期。请重新开始。",
  "checkout.problem.session": "您的登录已过期。请重新登录 Give Protocol。",
  "checkout.problem.tooMany": "尝试次数过多。请等待几分钟后重试。",
  "checkout.problem.start": "无法开始付款。请重试。",
  "checkout.done.title": "感谢您的捐赠",
  "checkout.done.received": "我们已收到您为 {{charity}} 支付的 {{amount}}。",
  "checkout.done.receipt": "我们会通过电子邮件发送收据。",
  "checkout.done.monthly": "您的每月捐赠已设置完成。下次付款日期为 {{date}}。",
  "checkout.done.monthlyPending":
    "我们仍在设置您的每月捐赠。您无需执行任何操作。",
  "checkout.failed.title": "您的捐赠未完成",
  "checkout.pending.title": "我们正在确认您的付款",
  "checkout.pending.text":
    "请不要重复付款。您的付款可能已成功，但我们尚未收到最终结果。如果成功，我们会通过电子邮件发送收据。",
  "checkout.pending.check": "再次检查",
  "checkout.unknown.title": "找不到此付款",
  "checkout.unknown.text":
    "此浏览器中没有该付款的记录。如果您在几分钟前捐赠过，请先等待电子邮件收据，不要再次付款。如果没有收到收据，请联系我们。",
  "checkout.charity.missing":
    "此链接没有指向我们已知的慈善机构。请返回并选择一个慈善机构。",
  "checkout.charity.failed": "无法加载慈善机构信息。请检查您的网络连接。",
};
