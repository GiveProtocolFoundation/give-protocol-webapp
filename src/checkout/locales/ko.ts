import type { CheckoutMessages } from "./en";

export const ko: CheckoutMessages = {
  "checkout.title": "기부 완료하기",
  "checkout.closed": "이 페이지에서는 아직 기부를 받지 않습니다.",
  "checkout.notCharged": "결제된 금액이 없습니다.",
  "checkout.back": "Give Protocol로 돌아가기",
  "checkout.giftTo": "{{charity}}에 대한 기부",
  "checkout.frequency": "기부 주기",
  "checkout.frequency.once": "한 번",
  "checkout.frequency.monthly": "매월",
  "checkout.amount": "기부 금액",
  "checkout.currency": "통화",
  "checkout.coverFees": "처리 비용에 보태기 위해 {{amount}} 추가",
  "checkout.total": "합계",
  "checkout.name": "성명",
  "checkout.email": "영수증을 받을 이메일",
  "checkout.age": "본인은 만 16세 이상임을 확인합니다.",
  "checkout.consent":
    "제 기부 기록이 저를 {{charity}}에 연결한다는 것을 이해합니다. 이것이 종교적, 정치적 또는 철학적 소속을 나타낼 수 있는 경우, 기부를 완료하고 관리하기 위해 Give Protocol이 이 기록을 처리하는 것에 명시적으로 동의합니다.",
  "checkout.privacy": "개인정보 처리방침",
  "checkout.oneTime": "일회성 결제입니다. 카드 정보는 저장되지 않습니다.",
  "checkout.monthly.agree":
    "Give Protocol이 오늘 {{amount}}을(를) 결제하고, 이후 내가 취소할 때까지 매월 같은 날에 결제하는 데 동의합니다. 해당 날짜가 없는 달에는 마지막 날에 결제됩니다.",
  "checkout.monthly.saved":
    "월 결제를 위해 PayPal이 결제 수단을 저장합니다. Give Protocol은 카드 번호를 볼 수 없습니다.",
  "checkout.card.number": "카드 번호",
  "checkout.card.expiry": "유효 기간",
  "checkout.card.cvv": "보안 코드",
  "checkout.card.postalCode": "청구지 우편번호(선택 사항)",
  "checkout.card.incomplete":
    "카드 번호, 유효 기간, 보안 코드를 확인해 주세요.",
  "checkout.payCard": "카드로 기부하기",
  "checkout.payCardAmount": "카드로 {{amount}} 기부하기",
  "checkout.payCardMonthly": "카드로 매월 {{amount}} 기부하기",
  "checkout.methods.loading": "결제 수단을 불러오는 중…",
  "checkout.methods.failed":
    "결제 수단을 불러오지 못했습니다. 연결 상태와 광고 차단기를 확인해 주세요.",
  "checkout.methods.none":
    "이 통화에 사용할 수 있는 결제 수단이 없습니다. 다른 통화를 선택해 주세요.",
  "checkout.methods.orCard": "또는 카드로 결제",
  "checkout.tryAgain": "다시 시도",
  "checkout.loading": "불러오는 중…",
  "checkout.busy": "결제를 처리하고 있습니다. 이 페이지를 닫지 마세요.",
  "checkout.error.amount":
    "천 단위 구분 기호 없이 {{minimum}} 이상의 금액을 입력해 주세요.",
  "checkout.error.name": "성명을 입력해 주세요.",
  "checkout.error.email": "올바른 이메일 주소를 입력해 주세요.",
  "checkout.error.consent": "계속하려면 두 항목에 모두 체크해 주세요.",
  "checkout.error.monthly": "계속하려면 월 결제에 동의해 주세요.",
  "checkout.problem.cancelled": "결제가 취소되었습니다.",
  "checkout.problem.declined":
    "결제가 거절되었습니다. 다시 시도하거나 다른 결제 수단을 사용해 주세요.",
  "checkout.problem.authentication":
    "은행에서 결제를 확인하지 못했습니다. 다시 시도하거나 다른 결제 수단을 사용해 주세요.",
  "checkout.problem.expired":
    "이 결제 페이지가 만료되었습니다. 처음부터 다시 시작해 주세요.",
  "checkout.problem.session":
    "로그인이 만료되었습니다. Give Protocol에 다시 로그인해 주세요.",
  "checkout.problem.tooMany":
    "시도 횟수가 너무 많습니다. 몇 분 후에 다시 시도해 주세요.",
  "checkout.problem.start": "결제를 시작하지 못했습니다. 다시 시도해 주세요.",
  "checkout.done.title": "기부해 주셔서 감사합니다",
  "checkout.done.received": "{{charity}}에 대한 {{amount}} 결제를 받았습니다.",
  "checkout.done.receipt": "영수증을 이메일로 보내 드리겠습니다.",
  "checkout.done.monthly":
    "월 기부가 설정되었습니다. 다음 결제일은 {{date}}입니다.",
  "checkout.done.monthlyPending":
    "월 기부를 아직 설정하는 중입니다. 별도로 하실 일은 없습니다.",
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
