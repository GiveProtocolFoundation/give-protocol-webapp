import type { CheckoutMessages } from "./en";

export const ko: CheckoutMessages = {
  "checkout.title": "기부 완료하기",
  "checkout.closed": "이 페이지에서는 아직 기부를 받지 않습니다.",
  "checkout.notCharged": "결제된 금액이 없습니다.",
  "checkout.back": "Give Protocol로 돌아가기",
  "checkout.giftTo": "{{charity}}에 대한 기부",
  "checkout.amount": "기부 금액",
  "checkout.coverFees": "처리 비용에 보태기 위해 {{amount}} 추가",
  "checkout.total": "합계",
  "checkout.name": "성명",
  "checkout.email": "영수증을 받을 이메일",
  "checkout.shareContact":
    "선택 사항: 내 이름과 이메일 주소를 {{charity}}에 제공합니다. 단체가 감사 인사를 전하거나 후원 요청을 포함한 활동 소식으로 연락할 수 있습니다.",
  "checkout.shareContactNote":
    "선택하지 않으면 {{charity}}에는 기부 내역만 표시되고 기부자가 누구인지는 표시되지 않습니다.",
  "checkout.age": "본인은 만 16세 이상임을 확인합니다.",
  "checkout.consent":
    "제 기부 기록이 저를 {{charity}}에 연결한다는 것을 이해합니다. 이것이 종교적, 정치적 또는 철학적 소속을 나타낼 수 있는 경우, 기부를 완료하고 관리하기 위해 Give Protocol이 이 기록을 처리하는 것에 명시적으로 동의합니다.",
  "checkout.privacy": "개인정보 처리방침",
  "checkout.oneTime":
    "일회성 결제입니다. Give Protocol은 카드 번호를 볼 수 없습니다.",
  "checkout.giftRecommended":
    "Give Protocol Foundation에 대한 기부(추천 단체: {{charity}})",
  "checkout.details.title": "기부하기 전에",
  "checkout.details.recipient":
    "기부금은 미국 501(c)(3) 면세 단체인 Give Protocol Foundation(EIN {{ein}})에 전달됩니다. 기부금에 대한 법적 통제권은 재단에만 있습니다.",
  "checkout.details.recommendation":
    "{{charity}} 선택은 추천입니다. 재단은 추천을 따를 계획이며, 기부한 달이 끝난 후 30일 이내에 지원금을 보냅니다.",
  "checkout.details.fund":
    "펀드 선택은 추천입니다. 재단은 기부금을 펀드에 속한 단체들에 나누어 줄 계획이며, 기부한 달이 끝난 후 30일 이내에 지원금을 보냅니다.",
  "checkout.details.ineligible":
    "단체가 면세 자격, 인증 또는 정상적인 법적 지위를 잃거나, 문을 닫거나, 확인할 수 있는 은행 정보를 제공하지 않거나, 제재 목록에 오르거나, 조사를 받고 있거나, 재단과의 계약을 위반하면 지원금을 받지 못할 수 있습니다. 이 경우 다른 단체를 추천해 달라고 요청합니다. 추천하지 않으면 재단이 자격을 갖춘 단체를 선택합니다.",
  "checkout.details.fees":
    "지원금에서 {{percent}}의 플랫폼 수수료와 카드 처리 비용을 공제합니다. 영수증에는 기부금 전액이 표시됩니다.",
  "checkout.details.cardCost":
    "이 기부의 카드 처리 비용은 {{amount}}(으)로 추산됩니다.",
  "checkout.details.tax":
    "기부금은 미국에서 법이 허용하는 범위 내에서 세금 공제를 받을 수 있습니다.",
  "checkout.terms": "이용약관에 동의합니다.",
  "checkout.readTerms": "약관 읽기",
  "checkout.payCard": "카드로 기부하기",
  "checkout.payCardAmount": "카드로 {{amount}} 기부하기",
  "checkout.window.title": "카드 결제",
  "checkout.window.cancel": "취소하고 돌아가기",
  "checkout.tryAgain": "다시 시도",
  "checkout.loading": "불러오는 중…",
  "checkout.busy": "결제를 처리하고 있습니다. 이 페이지를 닫지 마세요.",
  "checkout.error.amount":
    "천 단위 구분 기호 없이 {{minimum}} 이상의 금액을 입력해 주세요.",
  "checkout.error.name": "성명을 입력해 주세요.",
  "checkout.error.email": "올바른 이메일 주소를 입력해 주세요.",
  "checkout.error.consent": "계속하려면 모든 필수 항목에 체크하세요.",
  "checkout.problem.cancelled": "결제가 취소되었습니다.",
  "checkout.problem.declined":
    "결제가 거절되었습니다. 다시 시도하거나 다른 결제 수단을 사용해 주세요.",
  "checkout.problem.session":
    "로그인이 만료되었습니다. Give Protocol에 다시 로그인해 주세요.",
  "checkout.problem.tooMany":
    "시도 횟수가 너무 많습니다. 몇 분 후에 다시 시도해 주세요.",
  "checkout.problem.start": "결제를 시작하지 못했습니다. 다시 시도해 주세요.",
  "checkout.done.title": "기부해 주셔서 감사합니다",
  "checkout.done.received": "{{charity}}에 대한 {{amount}} 결제를 받았습니다.",
  "checkout.done.receipt": "영수증을 이메일로 보내 드리겠습니다.",
  "checkout.failed.title": "기부가 완료되지 않았습니다",
  "checkout.pending.title": "결제를 확인하고 있습니다",
  "checkout.pending.text":
    "다시 결제하지 마세요. 결제가 완료되었을 수 있지만 아직 최종 결과를 받지 못했습니다. 완료되었다면 영수증을 이메일로 보내 드리겠습니다.",
  "checkout.pending.check": "다시 확인",
  "checkout.unknown.title": "이 결제를 찾을 수 없습니다",
  "checkout.unknown.text":
    "이 브라우저에는 이 결제 기록이 없습니다. 몇 분 전에 기부하셨다면 다시 결제하기 전에 이메일 영수증을 기다려 주세요. 영수증이 오지 않으면 문의해 주세요.",
  "checkout.charity.missing":
    "이 링크에는 등록된 단체가 없습니다. 돌아가서 단체를 선택해 주세요.",
  "checkout.charity.failed":
    "단체 정보를 불러오지 못했습니다. 연결 상태를 확인해 주세요.",
};
