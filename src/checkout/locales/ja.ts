import type { CheckoutMessages } from "./en";

export const ja: CheckoutMessages = {
  "checkout.title": "寄付を完了する",
  "checkout.closed": "このページではまだ寄付を受け付けていません。",
  "checkout.notCharged": "請求は発生していません。",
  "checkout.back": "Give Protocol に戻る",
  "checkout.giftTo": "{{charity}}への寄付",
  "checkout.frequency": "寄付の頻度",
  "checkout.frequency.once": "1回のみ",
  "checkout.frequency.monthly": "毎月",
  "checkout.amount": "寄付金額",
  "checkout.currency": "通貨",
  "checkout.coverFees": "処理費用の一部として{{amount}}を追加する",
  "checkout.total": "合計",
  "checkout.name": "氏名",
  "checkout.email": "領収書の送付先メールアドレス",
  "checkout.age": "私は16歳以上であることを確認します。",
  "checkout.consent":
    "私の寄付記録が{{charity}}と私を結びつけることを理解しています。これが宗教的、政治的、または哲学的な所属を示す可能性がある場合、私は寄付の完了および管理のためにGive Protocolがこの記録を処理することに明示的に同意します。",
  "checkout.privacy": "プライバシーポリシー",
  "checkout.oneTime":
    "これは1回限りのお支払いです。カード情報は保存されません。",
  "checkout.monthly.agree":
    "本日{{amount}}、その後は私が解約するまで毎月同じ日に同額をGive Protocolが請求することに同意します。同じ日がない月は月末に請求されます。",
  "checkout.monthly.saved":
    "毎月のお支払いのため、PayPalがお支払い方法を保存します。Give Protocolがカード番号を見ることはありません。",
  "checkout.card.number": "カード番号",
  "checkout.card.expiry": "有効期限",
  "checkout.card.cvv": "セキュリティコード",
  "checkout.card.postalCode": "請求先の郵便番号（任意）",
  "checkout.card.incomplete":
    "カード番号、有効期限、セキュリティコードをご確認ください。",
  "checkout.payCard": "カードで寄付する",
  "checkout.payCardAmount": "カードで{{amount}}を寄付する",
  "checkout.payCardMonthly": "カードで毎月{{amount}}を寄付する",
  "checkout.methods.loading": "お支払い方法を読み込んでいます…",
  "checkout.methods.failed":
    "お支払い方法を読み込めませんでした。接続と広告ブロッカーをご確認ください。",
  "checkout.methods.none":
    "この通貨で利用できるお支払い方法がありません。別の通貨を選択してください。",
  "checkout.methods.orCard": "またはカードで支払う",
  "checkout.tryAgain": "もう一度試す",
  "checkout.loading": "読み込み中…",
  "checkout.busy":
    "お支払いを処理しています。このページを開いたままにしてください。",
  "checkout.error.amount":
    "{{minimum}}以上の金額を、桁区切りなしで入力してください。",
  "checkout.error.name": "氏名を入力してください。",
  "checkout.error.email": "有効なメールアドレスを入力してください。",
  "checkout.error.consent":
    "続行するには両方のチェックボックスを選択してください。",
  "checkout.error.monthly": "続行するには毎月のお支払いに同意してください。",
  "checkout.problem.cancelled": "お支払いはキャンセルされました。",
  "checkout.problem.declined":
    "お支払いが承認されませんでした。もう一度試すか、別のお支払い方法をご利用ください。",
  "checkout.problem.authentication":
    "カード会社がお支払いを確認できませんでした。もう一度試すか、別のお支払い方法をご利用ください。",
  "checkout.problem.expired":
    "この決済の有効期限が切れました。最初からやり直してください。",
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
  "checkout.done.monthly":
    "毎月の寄付を設定しました。次回のお支払い日は{{date}}です。",
  "checkout.done.monthlyPending":
    "毎月の寄付をまだ設定しています。お客様の操作は必要ありません。",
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
