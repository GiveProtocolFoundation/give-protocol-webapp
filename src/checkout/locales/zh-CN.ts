import type { CheckoutMessages } from "./en";

export const zhCN: CheckoutMessages = {
  "checkout.title": "完成您的捐赠",
  "checkout.closed": "此页面尚未开始接受捐赠。",
  "checkout.notCharged": "您未被扣款。",
  "checkout.back": "返回 Give Protocol",
  "checkout.giftTo": "您对 {{charity}} 的捐赠",
  "checkout.amount": "捐赠金额",
  "checkout.coverFees": "增加 {{amount}} 以帮助支付处理费用",
  "checkout.total": "总计",
  "checkout.name": "全名",
  "checkout.email": "接收收据的电子邮箱",
  "checkout.shareContact":
    "可选：将我的姓名和电子邮箱提供给 {{charity}}，以便其向我致谢并就其工作与我联系，包括请求支持。",
  "checkout.shareContactNote":
    "如果不勾选，{{charity}} 可以看到这笔捐款，但看不到捐款人是谁。",
  "checkout.age": "我确认我已年满 16 周岁。",
  "checkout.consent":
    "我理解我的捐赠记录将我与{{charity}}关联。如果这可能表明宗教、政治或哲学方面的归属关系，我明确同意Give Protocol处理此记录以完成和管理我的捐赠。",
  "checkout.privacy": "隐私政策",
  "checkout.oneTime": "这是一次性付款。Give Protocol 不会看到您的卡号。",
  "checkout.giftRecommended":
    "您对 Give Protocol Foundation 的捐款，推荐给 {{charity}}",
  "checkout.details.title": "捐款前须知",
  "checkout.details.recipient":
    "您的捐款对象是 Give Protocol Foundation，一家在美国享有 501(c)(3) 免税资格的组织（EIN {{ein}}）。基金会对您的捐款拥有专属法律控制权。",
  "checkout.details.recommendation":
    "选择 {{charity}} 属于推荐。我们打算遵循您的推荐，并最迟在您捐款当月结束后 30 天内发放拨款。",
  "checkout.details.fund":
    "选择基金属于推荐。我们打算将您的捐款分配给基金中的各慈善机构，并最迟在您捐款当月结束后 30 天内发放拨款。",
  "checkout.details.ineligible":
    "如果慈善机构失去免税资格、认证或良好存续状态，已关闭，未提供我们可核实的银行信息，出现在制裁名单上，正在接受调查，或违反与我们的协议，则可能无法获得拨款。届时我们会请您推荐另一家慈善机构。如果您不推荐，我们将选择一家符合条件的机构。",
  "checkout.details.fees":
    "我们从拨款中扣除 {{percent}} 的平台费和银行卡处理费用。您的收据显示捐款全额。",
  "checkout.details.cardCost":
    "我们估计这笔捐款的银行卡处理费用为 {{amount}}。",
  "checkout.details.tax": "您的捐款在美国可在法律允许的范围内抵税。",
  "checkout.terms": "我同意条款与条件。",
  "checkout.readTerms": "阅读条款",
  "checkout.payCard": "用银行卡捐赠",
  "checkout.payCardAmount": "用银行卡捐赠 {{amount}}",
  "checkout.window.title": "银行卡付款",
  "checkout.window.cancel": "取消并返回",
  "checkout.tryAgain": "重试",
  "checkout.loading": "正在加载…",
  "checkout.busy": "正在处理您的付款。请不要关闭此页面。",
  "checkout.error.amount":
    "请输入至少 {{minimum}} 的金额，不要使用千位分隔符。",
  "checkout.error.name": "请输入您的全名。",
  "checkout.error.email": "请输入有效的电子邮箱地址。",
  "checkout.error.consent": "请勾选所有必选项以继续。",
  "checkout.problem.cancelled": "付款已取消。",
  "checkout.problem.declined": "付款被拒绝。请重试或使用其他付款方式。",
  "checkout.problem.session": "您的登录已过期。请重新登录 Give Protocol。",
  "checkout.problem.tooMany": "尝试次数过多。请等待几分钟后重试。",
  "checkout.problem.start": "无法开始付款。请重试。",
  "checkout.done.title": "感谢您的捐赠",
  "checkout.done.received": "我们已收到您为 {{charity}} 支付的 {{amount}}。",
  "checkout.done.receipt": "我们会通过电子邮件发送收据。",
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
