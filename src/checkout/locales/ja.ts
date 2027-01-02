import type { CheckoutMessages } from "./en";

export const ja: CheckoutMessages = {
  "checkout.title": "寄付を完了する",
  "checkout.closed": "このページではまだ寄付を受け付けていません。",
  "checkout.notCharged": "請求は発生していません。",
  "checkout.back": "Give Protocol に戻る",
  "checkout.giftTo": "{{charity}}への寄付",
  "checkout.amount": "寄付金額",
  "checkout.coverFees": "処理費用の一部として{{amount}}を追加する",
  "checkout.total": "合計",
  "checkout.name": "氏名",
  "checkout.email": "領収書の送付先メールアドレス",
  "checkout.shareContact":
    "任意：私の氏名とメールアドレスを{{charity}}に提供します。団体はお礼や活動の案内（支援のお願いを含む）のために連絡することがあります。",
  "checkout.shareContactNote":
    "チェックを入れない場合、{{charity}}には寄付の内容は表示されますが、寄付者が誰かは表示されません。",
  "checkout.age": "私は16歳以上であることを確認します。",
  "checkout.consent":
    "私の寄付記録が{{charity}}と私を結びつけることを理解しています。これが宗教的、政治的、または哲学的な所属を示す可能性がある場合、私は寄付の完了および管理のためにGive Protocolがこの記録を処理することに明示的に同意します。",
  "checkout.privacy": "プライバシーポリシー",
  "checkout.oneTime":
    "これは1回限りのお支払いです。Give Protocolがカード番号を見ることはありません。",
  "checkout.giftRecommended":
    "Give Protocol Foundation へのご寄付（推薦先：{{charity}}）",
  "checkout.details.title": "ご寄付の前に",
  "checkout.details.recipient":
    "ご寄付の受取人は、米国で501(c)(3)の免税資格を持つ Give Protocol Foundation（EIN {{ein}}）です。ご寄付に対する法的な管理権は、当財団のみが有します。",
  "checkout.details.recommendation":
    "{{charity}} の選択は推薦です。当財団は推薦に従う意向であり、ご寄付の月の末日から30日以内に助成金を送ります。",
  "checkout.details.fund":
    "ファンドの選択は推薦です。当財団はご寄付をファンド内の団体に分配する意向であり、ご寄付の月の末日から30日以内に助成金を送ります。",
  "checkout.details.ineligible":
    "団体が免税資格、認証、または適正な法的地位を失った場合、閉鎖した場合、確認できる銀行口座情報を提出しない場合、制裁リストに掲載された場合、調査を受けている場合、または当財団との契約に違反した場合、助成金を受け取れないことがあります。その場合は、別の団体の推薦をお願いします。推薦がない場合は、当財団が条件を満たす団体を選びます。",
  "checkout.details.fees":
    "助成金から {{percent}} のプラットフォーム手数料とカード決済費用を差し引きます。領収書にはご寄付の全額が記載されます。",
  "checkout.details.cardCost":
    "このご寄付のカード決済費用は {{amount}} と見積もっています。",
  "checkout.details.tax":
    "ご寄付は、法律で認められる範囲で、米国の税控除の対象となります。",
  "checkout.terms": "利用規約に同意します。",
  "checkout.readTerms": "利用規約を読む",
  "checkout.payCard": "カードで寄付する",
  "checkout.payCardAmount": "カードで{{amount}}を寄付する",
  "checkout.window.title": "カードでのお支払い",
  "checkout.window.cancel": "キャンセルして戻る",
  "checkout.tryAgain": "もう一度試す",
  "checkout.loading": "読み込み中…",
  "checkout.busy":
    "お支払いを処理しています。このページを開いたままにしてください。",
  "checkout.error.amount":
    "{{minimum}}以上の金額を、桁区切りなしで入力してください。",
  "checkout.error.name": "氏名を入力してください。",
  "checkout.error.email": "有効なメールアドレスを入力してください。",
  "checkout.error.consent":
    "続けるには、必須の項目すべてにチェックを入れてください。",
  "checkout.problem.cancelled": "お支払いはキャンセルされました。",
  "checkout.problem.declined":
    "お支払いが承認されませんでした。もう一度試すか、別のお支払い方法をご利用ください。",
  "checkout.problem.session":
    "ログインの有効期限が切れました。Give Protocolに再度ログインしてください。",
  "checkout.problem.tooMany":
    "試行回数が多すぎます。数分待ってからもう一度お試しください。",
  "checkout.problem.start":
    "お支払いを開始できませんでした。もう一度お試しください。",
  "checkout.done.title": "ご寄付ありがとうございます",
  "checkout.done.received":
    "{{charity}}への{{amount}}のお支払いを受け取りました。",
  "checkout.done.receipt": "領収書をメールでお送りします。",
  "checkout.failed.title": "寄付は完了していません",
  "checkout.pending.title": "お支払いを確認しています",
  "checkout.pending.text":
    "もう一度支払わないでください。お支払いが完了した可能性がありますが、最終的な結果はまだ届いていません。完了していれば、領収書をメールでお送りします。",
  "checkout.pending.check": "もう一度確認する",
  "checkout.unknown.title": "このお支払いが見つかりません",
  "checkout.unknown.text":
    "このブラウザーにはこのお支払いの記録がありません。数分以内に寄付された場合は、もう一度支払う前にメールで領収書をお待ちください。領収書が届かない場合は、お問い合わせください。",
  "checkout.charity.missing":
    "このリンクには該当する団体がありません。前のページに戻って団体を選択してください。",
  "checkout.charity.failed":
    "団体の情報を読み込めませんでした。接続をご確認ください。",
};
