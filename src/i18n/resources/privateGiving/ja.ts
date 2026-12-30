/**
 * Japanese strings of the private giving records page.
 * Spread into the main Japanese resource file.
 */
const privateGivingJa = {
  "privateGiving.dashboard.title": "個人の寄付記録",
  "privateGiving.dashboard.description":
    "Give Protocol 以外で行った寄付を、領収書から、または手入力で、暗号化した自分だけの記録として保存できます。",
  "privateGiving.dashboard.open": "個人の記録を開く",
  "privateGiving.dashboard.button": "個人の記録",
  "privateGiving.dashboard.filterGiveProtocol": "Give Protocol の貢献",
  "privateGiving.dashboard.filterGiveProtocolDonations": "Give Protocol の寄付",
  "privateGiving.dashboard.filterPrivateRecords": "個人の記録",
  "privateGiving.dashboard.lockedBanner":
    "この端末では個人の寄付記録がロックされています。ロックを解除すると、外部の寄付もこの一覧とエクスポートに含められます。",
  "privateGiving.dashboard.unlockLink": "個人の記録のロックを解除",
  "privateGiving.dashboard.selfRecorded": "自己記録",
  "privateGiving.dashboard.manageLink": "管理",

  "privateGiving.email.title": "メール転送",
  "privateGiving.email.explain":
    "寄付の領収書を専用アドレスに転送できます。受信メールはボルト鍵で暗号化され、確認・破棄後（または90日後）に削除されます。",
  "privateGiving.email.devPreviewNote":
    "メール転送には受信箱マイグレーションが有効な実アカウントでのログインが必要です。",
  "privateGiving.email.enable": "専用の転送アドレスを作成",
  "privateGiving.email.rotate": "アドレスを変更",
  "privateGiving.email.disable": "メール取り込みをオフにする",
  "privateGiving.email.disableConfirm":
    "オフにすると転送アドレスと未開封の受信メールが削除されます。確認済みの寄付記録は保持されます。",
  "privateGiving.email.disableConfirmButton": "オフにして受信箱を削除",
  "privateGiving.email.inboxHeading": "一時受信箱",
  "privateGiving.email.inboxEmpty": "未開封の領収書メールはありません。",
  "privateGiving.email.expires": "期限",
  "privateGiving.email.open": "開く",
  "privateGiving.email.dismiss": "破棄",
  "privateGiving.email.gmailTitle": "Gmail 自動転送の確認",
  "privateGiving.email.gmailCode": "確認コード:",
  "privateGiving.email.gmailLink": "確認リンクを開く",

  "privateGiving.page.title": "個人の寄付記録",
  "privateGiving.page.subtitle":
    "Give Protocol 以外で行った寄付の、あなた自身の記録です。領収書から、または手入力で追加できます。",
  "privateGiving.page.back": "ダッシュボードに戻る",
  "privateGiving.page.retry": "もう一度試す",
  "privateGiving.page.unreadable":
    "このキーで開けない記録：{{count}} 件。以前のキーで保存されたものです。バックアップがある場合は、そこから復元してください。",

  "privateGiving.notice.standing":
    "これはあなた個人の記録です。Give Protocol はこれらを確認せず、いかなる税務当局に対しても、これらについて一切の表明を行いません。",
  "privateGiving.notice.encrypted":
    "記録は保存される前にブラウザ内で暗号化されるため、Give Protocol は保存している記録を読むことができません。ここで開いた領収書やファイルはお使いの端末上で読み取られ、保存されません。",
  "privateGiving.notice.hide": "非表示",
  "privateGiving.notice.show": "プライバシーに関する通知を表示",

  "privateGiving.consent.title": "はじめる前に",
  "privateGiving.consent.intro":
    "個人の寄付記録では、Give Protocol 以外で行った寄付を管理できます。仕組みについて以下をお読みください。",
  "privateGiving.consent.pointEncrypted":
    "各記録は、あなただけが持つキーでブラウザ内で暗号化されます。Give Protocol は暗号化された記録を保存しますが、その内容を読むことはできません。",
  "privateGiving.consent.pointFiles":
    "ここで開いた領収書、PDF、メールはお使いの端末上で読み取られます。アップロードも保存もされません。",
  "privateGiving.consent.pointSensitive":
    "領収書からは、支援している団体を通じて、宗教的信条、政治的見解、健康状態など、あなたに関する機微な情報がわかる場合があります。あなたの記録にもそのような情報が含まれる可能性があります。",
  "privateGiving.consent.pointRecoveryCode":
    "復元コードが発行されます。新しい端末で記録を開く唯一の方法です。コードと端末の両方を失った場合、記録を取り戻せるのはバックアップファイルだけです。",
  "privateGiving.consent.pointNotUsed":
    "これらの記録はあなた専用です。証明、公開される合計額、あなたの評価、Give Protocol の領収書に使われることは一切ありません。",
  "privateGiving.consent.pointLookup":
    "公開されているリストで団体を検索するときは、検索する国と納税者番号または名称のみが送信され、あなたのアカウント情報は送信されません。",
  "privateGiving.consent.pointDelete":
    "記録はいつでも編集・削除できます。アカウントを削除すると、記録も削除されます。",
  "privateGiving.consent.privacyPrefix": "詳しくは次をご覧ください：",
  "privateGiving.consent.privacyLink": "プライバシーポリシー",
  "privateGiving.consent.checkbox":
    "Give Protocol が、私の個人の寄付記録を、記録からわかる可能性のある機微な情報を含め、暗号化した状態で私のアカウントに保存することに同意します。",
  "privateGiving.consent.continue": "続行",

  "privateGiving.recovery.title": "あなたの復元コード",
  "privateGiving.recovery.explain":
    "このコードは、新しい端末やサインアウト後に記録を開くためのものです。表示されるのは今回だけです。パスワードマネージャーなど、安全な場所に保管してください。",
  "privateGiving.recovery.codeLabel": "復元コード",
  "privateGiving.recovery.copy": "コピー",
  "privateGiving.recovery.copied": "コピーしました",
  "privateGiving.recovery.download": "テキストファイルとしてダウンロード",
  "privateGiving.recovery.warning":
    "Give Protocol はこのコードを保持しておらず、リセットすることもできません。パスワードでは記録を開けません。",
  "privateGiving.recovery.storedCheckbox":
    "復元コードを安全な場所に保管しました。",
  "privateGiving.recovery.next": "次へ",
  "privateGiving.recovery.confirmLabel":
    "確認のため、復元コードを入力または貼り付けてください",
  "privateGiving.recovery.confirmHelp": "ハイフンやスペースは区別されません。",
  "privateGiving.recovery.confirm": "確認して続行",
  "privateGiving.recovery.creating": "設定中…",
  "privateGiving.recovery.back": "戻る",
  "privateGiving.recovery.fileHeading":
    "Give Protocol：個人の寄付記録の復元コード",
  "privateGiving.recovery.fileWarning":
    "このコードとあなたのアカウントへのアクセス権があれば、誰でもあなたの個人の寄付記録を開けます。他人に知られないようにしてください。",

  "privateGiving.unlock.title": "記録のロックを解除",
  "privateGiving.unlock.explain":
    "この端末で記録を開くには、復元コードを入力してください。サインアウトするまで、この端末ではロックが解除されたままになります。",
  "privateGiving.unlock.codeLabel": "復元コード",
  "privateGiving.unlock.submit": "ロックを解除",
  "privateGiving.unlock.unlocking": "ロックを解除しています…",
  "privateGiving.unlock.lostCode": "復元コードを紛失しました",

  "privateGiving.reset.title": "復元コードを紛失しましたか？",
  "privateGiving.reset.explain":
    "コードがないと、アカウントに保存された記録は Give Protocol を含め誰も開けません。新しいコードでやり直し、バックアップファイルを復元することができます。",
  "privateGiving.reset.warnDeleted":
    "アカウントに保存された記録は、もう誰も開けないため削除されます。",
  "privateGiving.reset.warnSinceBackup":
    "最後のバックアップ以降に追加した記録は完全に失われます。",
  "privateGiving.reset.warnRestore":
    "この後、最新のバックアップファイルを復元して記録を取り戻してください。",
  "privateGiving.reset.checkbox":
    "保存された記録が削除され、取り戻せるのはバックアップだけであることを理解しました。",
  "privateGiving.reset.continue": "新しい復元コードを作成",
  "privateGiving.reset.newCodeTitle": "新しい復元コード",
  "privateGiving.reset.done":
    "新しい復元コードが設定されました。下の「バックアップ」セクションでバックアップファイルを復元してください。",

  "privateGiving.add.title": "寄付を追加",
  "privateGiving.add.explain":
    "領収書を開いて詳細を自動入力するか、手入力してください。保存する前に必ず内容を確認できます。",
  "privateGiving.add.readReceipt": "領収書を開く",
  "privateGiving.add.reading": "読み取り中…",
  "privateGiving.add.manual": "手入力で追加",
  "privateGiving.add.fileTypes":
    "PDF、保存したメール（.eml）、テキストまたは HTML、最大 10 MB。写真は読み取れませんが、詳細を手入力することはできます。",

  "privateGiving.form.addTitle": "寄付を追加",
  "privateGiving.form.editTitle": "寄付を編集",
  "privateGiving.form.receiptTitle": "領収書から読み取った詳細を確認",
  "privateGiving.form.checkHighlighted":
    "強調表示された項目は領収書から入力されました。内容を確認してください。それ以外は不明確だったため空欄のままです。",
  "privateGiving.form.nothingFound":
    "この領収書から詳細を見つけられませんでした。手入力してください。",
  "privateGiving.form.notReadable":
    "このファイルには読み取れるテキストがありません（スキャンした PDF など）。詳細を手入力するか、今は寄付を保存して後で入力を完了できます。",
  "privateGiving.form.imageNotRead":
    "写真は読み取られず、お使いの端末に残ります。詳細を手入力するか、今は寄付を保存して後で入力を完了できます。",
  "privateGiving.form.giveProtocolReceipt":
    "これは Give Protocol の領収書のようです。Give Protocol を通じて行った寄付は、すでに寄付履歴に含まれています。",
  "privateGiving.form.intermediary":
    "この領収書は、ドナー・アドバイズド・ファンドまたは寄付プラットフォームである {{name}} が発行したもののようです。多くの場合、領収書に記載される団体はこちらになります。あなたが推薦した団体は「メモ」に記入できます。",
  "privateGiving.form.charityName": "団体",
  "privateGiving.form.country": "国",
  "privateGiving.form.countryUnset": "国を選択",
  "privateGiving.form.taxId": "納税者番号",
  "privateGiving.form.taxIdPlaceholder": "納税者番号または登録番号",
  "privateGiving.form.taxIdPlaceholderUs": "12-3456789",
  "privateGiving.form.amount": "支払額",
  "privateGiving.form.currency": "通貨",
  "privateGiving.form.notSet": "未設定",
  "privateGiving.form.amountsFound":
    "領収書内の金額（選択すると使用されます）：",
  "privateGiving.form.deductible": "記載された控除対象額",
  "privateGiving.form.deductibleHelp":
    "領収書に記載がある場合のみ入力してください。記載がなければ空欄のままにしてください。",
  "privateGiving.form.date": "寄付日",
  "privateGiving.form.datesFound": "領収書内の日付（選択すると使用されます）：",
  "privateGiving.form.goods": "受け取った物品またはサービス",
  "privateGiving.form.goodsNo": "受け取っていない",
  "privateGiving.form.goodsYes": "一部受け取った",
  "privateGiving.form.goodsMentioned":
    "領収書に物品、サービス、またはその価額についての記載があります。確認してください。",
  "privateGiving.form.recurring": "定期",
  "privateGiving.form.oneTime": "1 回限りの寄付",
  "privateGiving.form.recurringYes": "定期的な寄付",
  "privateGiving.form.platform": "寄付した場所",
  "privateGiving.form.reference": "領収書番号または確認番号",
  "privateGiving.form.notes": "メモ",
  "privateGiving.form.possibleDuplicate":
    "団体、日付、金額が同じ記録がすでにあります。このまま保存することもできます。",
  "privateGiving.form.fileNotKept":
    "領収書ファイルは保存されません。上記の詳細のみが暗号化されて保存されます。",
  "privateGiving.form.save": "保存",
  "privateGiving.form.saving": "保存中…",
  "privateGiving.form.saveAndAddAnother":
    "保存して、この領収書から別の寄付を追加",
  "privateGiving.form.doneWithReceipt": "この領収書の入力を完了",
  "privateGiving.form.invalid.charity_tax_id":
    "有効な納税者番号または団体登録番号を入力してください。",
  "privateGiving.form.invalid.charity_tax_id_us":
    "米国の EIN は 9 桁です（例：12-3456789）。",
  "privateGiving.form.invalid.charity_country": "有効な国を選択してください。",
  "privateGiving.form.invalid.amount_minor":
    "50 や 50.00 のように金額を入力してください。",
  "privateGiving.form.invalid.deductible_amount_minor":
    "50 や 50.00 のように金額を入力してください。",
  "privateGiving.form.invalid.currency": "通貨を選択してください。",
  "privateGiving.form.invalid.donated_at": "有効な日付を入力してください。",

  "privateGiving.irs.lookup": "IRS リストで検索",
  "privateGiving.irs.looking": "検索中…",
  "privateGiving.irs.privacy":
    "国と納税者番号または名称のみが送信され、あなたのアカウント情報は送信されません。",
  "privateGiving.irs.onList": "{{date}} 時点で IRS リストに掲載",
  "privateGiving.irs.notFound": "IRS リストに見つかりません",
  "privateGiving.irs.unknownDate": "不明な日付",
  "privateGiving.irs.use": "使用",
  "privateGiving.irs.clear": "削除",

  "privateGiving.registry.lookupNamed": "{{registry}} リストで検索",
  "privateGiving.registry.selectCountryPrompt":
    "公開されているリストを確認するには、団体の国を選択してください。",
  "privateGiving.registry.unavailable":
    "{{country}} の公開慈善団体リストはまだ利用できません。納税者番号を入力して記録を保存することはできます。",
  "privateGiving.registry.onList": "{{date}} 時点で {{registry}} リストに掲載",
  "privateGiving.registry.onListUndated": "{{registry}} リストに掲載",
  "privateGiving.registry.notFound": "{{registry}} リストに見つかりません",
  "privateGiving.registry.devSampleNote":
    "サンプルのプレビューデータを表示しています。完全なデータベースを確認するには、本番用の Supabase キーを追加してください。",

  "privateGiving.list.title": "あなたの記録",
  "privateGiving.list.year": "年",
  "privateGiving.list.allYears": "すべての年",
  "privateGiving.list.undated": "日付なし",
  "privateGiving.list.search": "記録を検索",
  "privateGiving.list.searchPlaceholder":
    "団体、納税者番号、国、プラットフォーム、メモで検索",
  "privateGiving.list.totalsHeading": "表示中の記録：{{count}} 件",
  "privateGiving.list.totalLine":
    "支払額 {{amount}}、記載された控除対象額 {{deductible}}（寄付 {{count}} 件）",
  "privateGiving.list.noTotals": "合計する金額はまだありません。",
  "privateGiving.list.missingAmount": "金額または通貨のない記録：{{count}} 件",
  "privateGiving.list.totalsNote":
    "合計額は、あなた自身の入力内容をもとにお使いの端末上で計算されます。税務上の証明書ではありません。",
  "privateGiving.list.empty":
    "まだ記録がありません。上から最初の寄付を追加してください。",
  "privateGiving.list.noMatches": "一致する記録はありません。",
  "privateGiving.list.noCharity": "団体が未入力",
  "privateGiving.list.noDate": "日付なし",
  "privateGiving.list.noAmount": "金額なし",
  "privateGiving.list.recurring": "定期",
  "privateGiving.list.possibleDuplicate": "重複の可能性",
  "privateGiving.list.deductibleShort": "記載された控除対象額 {{amount}}",
  "privateGiving.list.confirmDelete": "この記録を削除",
  "privateGiving.list.editAria": "この記録を編集",
  "privateGiving.list.deleteAria": "この記録を削除",

  "privateGiving.banner.first":
    "まだバックアップされていない記録があります。アクセスできなくなった場合に復元できるよう、バックアップをダウンロードしてください。",
  "privateGiving.banner.yearly":
    "新しい課税年度が始まりました。記録の新しいバックアップをダウンロードしてください。",
  "privateGiving.banner.changed":
    "最後のバックアップ以降に追加・変更された記録：{{count}} 件。これらを含めるには、新しいバックアップをダウンロードしてください。",
  "privateGiving.banner.action": "バックアップへ移動",
  "privateGiving.banner.hide": "非表示",

  "privateGiving.backup.title": "バックアップ",
  "privateGiving.backup.never": "まだバックアップをダウンロードしていません。",
  "privateGiving.backup.lastBackup":
    "最後のバックアップ：{{date}}。それ以降に追加・変更された記録：{{count}} 件。",
  "privateGiving.backup.why":
    "復元コードと端末を失った場合、記録を取り戻す唯一の方法はバックアップファイルです。その場合、最後のバックアップ以降に追加した記録は失われます。",
  "privateGiving.backup.download": "バックアップをダウンロード",
  "privateGiving.backup.csv": "CSV をダウンロード",
  "privateGiving.backup.print": "印刷または PDF として保存",
  "privateGiving.backup.unencryptedWarning":
    "バックアップファイルは暗号化されていないため、復元コードがなくても復元できます。ファイルを入手した人は誰でも、その中のすべての記録を読むことができます。安全な場所に保管してください。",
  "privateGiving.backup.understand":
    "バックアップファイルは、それを持っている人なら誰でも読めることを理解しました。",
  "privateGiving.backup.popupBlocked":
    "ブラウザが印刷ウィンドウをブロックしました。このサイトのポップアップを許可して、もう一度お試しください。",

  "privateGiving.restore.title": "バックアップから復元",
  "privateGiving.restore.explain":
    "以前ダウンロードしたバックアップファイルを選択してください。ファイルはお使いの端末上で読み取られ、記録は保存される前に暗号化されます。",
  "privateGiving.restore.pick": "バックアップファイルを選択",
  "privateGiving.restore.summary": "このファイル内の記録：{{count}} 件。",
  "privateGiving.restore.invalid":
    "読み取れずスキップされる項目：{{count}} 件。",
  "privateGiving.restore.noDuplicates":
    "すでにある記録はスキップされるため、同じファイルを 2 回復元しても何も追加されません。",
  "privateGiving.restore.confirm": "復元",
  "privateGiving.restore.restoring": "復元中…",
  "privateGiving.restore.done":
    "{{added}} 件の記録を復元しました。既存：{{present}} 件。",

  "privateGiving.print.title": "個人の寄付記録",
  "privateGiving.print.subtitle": "印刷日：{{date}}。記録：{{count}} 件。",

  "privateGiving.device.title": "この端末とあなたのデータ",
  "privateGiving.device.lockExplain":
    "この端末で記録をロックします。この端末で再び開くには復元コードが必要です。サインアウトしてもロックされます。",
  "privateGiving.device.lock": "この端末でロック",
  "privateGiving.device.deleteExplain":
    "個人の寄付記録とキーをすべて削除します。後で必要になる可能性がある場合は、先にバックアップをダウンロードしてください。",
  "privateGiving.device.delete": "個人の記録をすべて削除",
  "privateGiving.device.deleteCheckbox":
    "{{count}} 件の記録すべてと私のキーを完全に削除します。",
  "privateGiving.device.deleteConfirm": "すべて削除",

  "privateGiving.error.crypto_unavailable":
    "このブラウザでは記録を暗号化できません。最新のブラウザをお使いください。",
  "privateGiving.error.wrong_recovery_code":
    "その復元コードでは記録を開けません。確認して、もう一度お試しください。",
  "privateGiving.error.invalid_recovery_code":
    "復元コードと一致しません。確認して、もう一度お試しください。",
  "privateGiving.error.vault_missing": "個人の記録はまだ設定されていません。",
  "privateGiving.error.vault_locked":
    "記録はロックされています。開くには復元コードを入力してください。",
  "privateGiving.error.vault_changed":
    "別の端末でキーが変更されました。ページを再読み込みし、現在の復元コードでロックを解除してください。",
  "privateGiving.error.record_unreadable": "この記録を開けませんでした。",
  "privateGiving.error.record_invalid":
    "一部の項目が無効です。強調表示されたメッセージを確認してください。",
  "privateGiving.error.backup_invalid":
    "これは Give Protocol の個人の寄付記録のバックアップファイルではありません。",
  "privateGiving.error.file_too_large": "このファイルは 10 MB を超えています。",
  "privateGiving.error.file_unreadable":
    "この種類のファイルはここでは開けません。",
  "privateGiving.error.lookup_failed":
    "現在、慈善団体リストを確認できません。しばらくしてから、もう一度お試しください。",
  "privateGiving.error.storage_failed":
    "うまくいきませんでした。もう一度お試しください。",
  "privateGiving.error.jev_unavailable":
    "現在、領収書ヘルパーを利用できません。各項目は手動で入力または編集できます。",
  "privateGiving.error.jev_rate_limited":
    "短時間に領収書ヘルパーへのリクエストが集中しました。数分待つか、手動で入力してください。",

  "privateGiving.jev.callout":
    "空欄の入力に補助が必要ですか？送信するかどうかを決める前に、個人情報を伏せた領収書テキストを確認できます。",
  "privateGiving.jev.openButton": "追加の入力補助（墨消し済み）",
  "privateGiving.jev.title": "送信前に墨消し済みテキストを確認",
  "privateGiving.jev.redactionExplain":
    "ブラウザが検出した個人情報（{{count}} 件：氏名、メールアドレス、住所、電話番号、カード番号、リンク、領収書番号）を削除しました。下の正確なテキストを確認し、送信したくない箇所があればさらに削除してください。",
  "privateGiving.jev.previewLabel": "送信される正確な墨消し済みテキスト",
  "privateGiving.jev.transferNotice":
    "上の墨消し済みテキストのみが、ログを残さない中継機能を通じて（ユーザーID、IPアドレス、アカウント情報を一切含めず）処理委託先 TypeSafe（Jev）へ送信され、下書き項目の候補提案にのみ使われます。残っている団体名から信条や所属などのセンシティブ情報が推測される可能性があり、テキストは EEA および英国外（米国、EU、アジア太平洋地域を含む）で処理される場合があります。",
  "privateGiving.jev.consentCheckbox":
    "上の墨消し済みテキストを確認し、この領収書の項目候補を提案するため TypeSafe へ送信すること（EEA および英国外での処理を含む）に明示的に同意します。",
  "privateGiving.jev.sendButton": "承認して墨消し済みテキストを送信",
  "privateGiving.jev.sending": "確認中…",
  "privateGiving.jev.appliedCount":
    "墨消し済みテキストから {{count}} 個の空欄項目を提案しました。保存する前に強調表示されたすべての項目を確認してください。",
  "privateGiving.jev.nothingNew":
    "墨消し済みテキストから追加の明確な情報は見つかりませんでした。",
} as const;

export default privateGivingJa;
