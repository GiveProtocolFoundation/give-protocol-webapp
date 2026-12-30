/**
 * Traditional Chinese (Taiwan) strings of the private giving records page.
 * Spread into the main Traditional Chinese (Taiwan) resource file.
 */
const privateGivingZhTW = {
  "privateGiving.dashboard.title": "私人捐款紀錄",
  "privateGiving.dashboard.description":
    "為您在 Give Protocol 以外的捐款保存一份加密的個人紀錄，可從收據匯入或手動輸入。",
  "privateGiving.dashboard.open": "開啟私人紀錄",
  "privateGiving.dashboard.button": "私人紀錄",
  "privateGiving.dashboard.filterGiveProtocol": "Give Protocol 貢獻",
  "privateGiving.dashboard.filterGiveProtocolDonations": "Give Protocol 捐款",
  "privateGiving.dashboard.filterPrivateRecords": "私人紀錄",
  "privateGiving.dashboard.lockedBanner":
    "您的私人捐款紀錄在此裝置上已鎖定。解鎖後即可將外部捐款納入此表格與匯出檔案中。",
  "privateGiving.dashboard.unlockLink": "解鎖私人紀錄",
  "privateGiving.dashboard.selfRecorded": "自行紀錄",
  "privateGiving.dashboard.manageLink": "管理",

  "privateGiving.email.title": "電子郵件轉寄",
  "privateGiving.email.explain":
    "將捐款收據轉寄至您的私人地址。收到的郵件會使用您的保險庫金鑰加密，並在確認或忽略後（或 90 天後）刪除。",
  "privateGiving.email.devPreviewNote":
    "電子郵件轉寄需要登入已啟用收件匣遷移的正式帳號。",
  "privateGiving.email.enable": "建立私人轉寄地址",
  "privateGiving.email.rotate": "更換地址",
  "privateGiving.email.disable": "關閉電子郵件匯入",
  "privateGiving.email.disableConfirm":
    "關閉電子郵件匯入將刪除您的轉寄地址與所有未開啟的收件匣郵件。已確認的捐款紀錄會保留。",
  "privateGiving.email.disableConfirmButton": "關閉並刪除收件匣",
  "privateGiving.email.inboxHeading": "暫存收件匣",
  "privateGiving.email.inboxEmpty": "沒有未開啟的收據郵件。",
  "privateGiving.email.expires": "到期",
  "privateGiving.email.open": "開啟",
  "privateGiving.email.dismiss": "忽略",
  "privateGiving.email.gmailTitle": "Gmail 自動轉寄驗證",
  "privateGiving.email.gmailCode": "確認碼：",
  "privateGiving.email.gmailLink": "開啟確認連結",

  "privateGiving.page.title": "私人捐款紀錄",
  "privateGiving.page.subtitle":
    "您在 Give Protocol 以外捐款的個人紀錄。可從收據新增，或手動輸入。",
  "privateGiving.page.back": "返回儀表板",
  "privateGiving.page.retry": "再試一次",
  "privateGiving.page.unreadable":
    "此金鑰無法開啟的紀錄：{{count}} 筆。這些紀錄是以較舊的金鑰儲存的。如有備份，請從備份還原。",

  "privateGiving.notice.standing":
    "這些是您的私人紀錄。Give Protocol 不會檢查這些紀錄，也不會就這些紀錄向任何稅務機關作出任何陳述。",
  "privateGiving.notice.encrypted":
    "紀錄在儲存前會先在您的瀏覽器中加密，因此 Give Protocol 無法讀取其所儲存的紀錄。您在此開啟的收據和檔案只會在您的裝置上讀取，不會被保留。",
  "privateGiving.notice.hide": "隱藏",
  "privateGiving.notice.show": "顯示隱私權聲明",

  "privateGiving.consent.title": "開始之前",
  "privateGiving.consent.intro":
    "私人捐款紀錄可讓您記錄在 Give Protocol 以外所做的捐款。請先了解其運作方式。",
  "privateGiving.consent.pointEncrypted":
    "每筆紀錄都會在您的瀏覽器中，以只有您持有的金鑰加密。Give Protocol 只儲存加密後的紀錄，無法讀取內容。",
  "privateGiving.consent.pointFiles":
    "您在此開啟的收據、PDF 和電子郵件只會在您的裝置上讀取，不會上傳，也不會被保留。",
  "privateGiving.consent.pointSensitive":
    "收據可能會透過您支持的組織，透露關於您的敏感資訊，例如宗教信仰、政治觀點或健康狀況。您的紀錄可能包含這類資訊。",
  "privateGiving.consent.pointRecoveryCode":
    "您會取得一組復原碼。這是在新裝置上開啟紀錄的唯一方法。如果您同時遺失復原碼和裝置，只有備份檔案能找回您的紀錄。",
  "privateGiving.consent.pointNotUsed":
    "這些紀錄僅供您個人使用，絕不會用於證明、公開總額、您的信譽或 Give Protocol 收據。",
  "privateGiving.consent.pointLookup":
    "當您在公開名單上查詢慈善機構時，只會傳送國家與您查詢的稅務識別編號或名稱，不會附帶您的帳戶資訊。",
  "privateGiving.consent.pointDelete":
    "您可以隨時編輯或刪除任何紀錄。刪除帳戶時，這些紀錄也會一併刪除。",
  "privateGiving.consent.privacyPrefix": "更多詳情請參閱我們的",
  "privateGiving.consent.privacyLink": "隱私權政策",
  "privateGiving.consent.checkbox":
    "我同意 Give Protocol 以加密方式將我的私人捐款紀錄儲存在我的帳戶中，包括其中可能透露的任何敏感資訊。",
  "privateGiving.consent.continue": "繼續",

  "privateGiving.recovery.title": "您的復原碼",
  "privateGiving.recovery.explain":
    "此復原碼可在新裝置上或登出後開啟您的紀錄。它只會在此時顯示一次。請將它存放在安全的地方，例如密碼管理工具。",
  "privateGiving.recovery.codeLabel": "復原碼",
  "privateGiving.recovery.copy": "複製",
  "privateGiving.recovery.copied": "已複製",
  "privateGiving.recovery.download": "下載為文字檔",
  "privateGiving.recovery.warning":
    "Give Protocol 沒有此復原碼，也無法為您重設。您的密碼無法開啟您的紀錄。",
  "privateGiving.recovery.storedCheckbox": "我已將復原碼存放在安全的地方。",
  "privateGiving.recovery.next": "下一步",
  "privateGiving.recovery.confirmLabel": "輸入或貼上您的復原碼以確認",
  "privateGiving.recovery.confirmHelp": "連字號和空格不影響。",
  "privateGiving.recovery.confirm": "確認並繼續",
  "privateGiving.recovery.creating": "設定中…",
  "privateGiving.recovery.back": "返回",
  "privateGiving.recovery.fileHeading": "Give Protocol：您私人捐款紀錄的復原碼",
  "privateGiving.recovery.fileWarning":
    "任何擁有此復原碼並能存取您帳戶的人，都能開啟您的私人捐款紀錄。請妥善保密。",

  "privateGiving.unlock.title": "解鎖您的紀錄",
  "privateGiving.unlock.explain":
    "輸入您的復原碼，即可在此裝置上開啟紀錄。紀錄會在此裝置上保持解鎖，直到您登出為止。",
  "privateGiving.unlock.codeLabel": "復原碼",
  "privateGiving.unlock.submit": "解鎖",
  "privateGiving.unlock.unlocking": "解鎖中…",
  "privateGiving.unlock.lostCode": "我遺失了復原碼",

  "privateGiving.reset.title": "遺失復原碼了嗎？",
  "privateGiving.reset.explain":
    "沒有復原碼，任何人（包括 Give Protocol）都無法開啟儲存在您帳戶中的紀錄。您可以使用新的復原碼重新開始，並還原備份檔案。",
  "privateGiving.reset.warnDeleted":
    "儲存在您帳戶中的紀錄將被刪除，因為已沒有人能開啟它們。",
  "privateGiving.reset.warnSinceBackup": "您在上次備份後新增的紀錄將永久遺失。",
  "privateGiving.reset.warnRestore":
    "完成後，請還原您最新的備份檔案以找回紀錄。",
  "privateGiving.reset.checkbox":
    "我了解我儲存的紀錄將被刪除，只有我的備份能找回它們。",
  "privateGiving.reset.continue": "建立新的復原碼",
  "privateGiving.reset.newCodeTitle": "您的新復原碼",
  "privateGiving.reset.done":
    "您的新復原碼已設定完成。現在請在下方的「備份」區塊還原您的備份檔案。",

  "privateGiving.add.title": "新增捐款",
  "privateGiving.add.explain":
    "開啟收據即可自動填入詳細資料，或手動輸入。在儲存任何內容之前，您都會先確認一次。",
  "privateGiving.add.readReceipt": "開啟收據",
  "privateGiving.add.reading": "讀取中…",
  "privateGiving.add.manual": "手動新增",
  "privateGiving.add.fileTypes":
    "PDF、已儲存的電子郵件（.eml）、文字或 HTML，最大 10 MB。無法讀取照片，但您仍可手動輸入詳細資料。",

  "privateGiving.form.addTitle": "新增捐款",
  "privateGiving.form.editTitle": "編輯捐款",
  "privateGiving.form.receiptTitle": "確認收據中的詳細資料",
  "privateGiving.form.checkHighlighted":
    "醒目標示的欄位是從收據中填入的，請加以確認。其他內容無法清楚辨識，因此保留空白。",
  "privateGiving.form.nothingFound":
    "我們無法在此收據中找到詳細資料。請手動輸入。",
  "privateGiving.form.notReadable":
    "此檔案沒有可讀取的文字，例如掃描的 PDF。您可以手動輸入詳細資料，或先儲存這筆捐款，稍後再補齊。",
  "privateGiving.form.imageNotRead":
    "照片不會被讀取，並會保留在您的裝置上。您可以手動輸入詳細資料，或先儲存這筆捐款，稍後再補齊。",
  "privateGiving.form.giveProtocolReceipt":
    "這看起來是 Give Protocol 的收據。透過 Give Protocol 所做的捐款已經在您的捐款紀錄中。",
  "privateGiving.form.intermediary":
    "此收據似乎來自 {{name}}，這是一個捐贈者建議基金或捐款平台。它通常是收據上列名的組織。您可以在「備註」中記下您推薦的慈善機構。",
  "privateGiving.form.charityName": "慈善機構",
  "privateGiving.form.country": "國家",
  "privateGiving.form.countryUnset": "選擇國家",
  "privateGiving.form.taxId": "稅務識別編號",
  "privateGiving.form.taxIdPlaceholder": "稅務識別編號或登記編號",
  "privateGiving.form.taxIdPlaceholderUs": "12-3456789",
  "privateGiving.form.amount": "支付金額",
  "privateGiving.form.currency": "貨幣",
  "privateGiving.form.notSet": "未設定",
  "privateGiving.form.amountsFound": "收據中的金額（選擇一個即可使用）：",
  "privateGiving.form.deductible": "載明的可扣除金額",
  "privateGiving.form.deductibleHelp": "僅在收據有載明時填寫，否則請留空。",
  "privateGiving.form.date": "捐款日期",
  "privateGiving.form.datesFound": "收據中的日期（選擇一個即可使用）：",
  "privateGiving.form.goods": "收到的商品或服務",
  "privateGiving.form.goodsNo": "未收到任何商品或服務",
  "privateGiving.form.goodsYes": "有收到部分商品或服務",
  "privateGiving.form.goodsMentioned":
    "收據中提到商品、服務或其價值。請加以確認。",
  "privateGiving.form.recurring": "定期",
  "privateGiving.form.oneTime": "單次捐款",
  "privateGiving.form.recurringYes": "定期捐款",
  "privateGiving.form.platform": "捐款管道",
  "privateGiving.form.reference": "收據或確認編號",
  "privateGiving.form.notes": "備註",
  "privateGiving.form.possibleDuplicate":
    "您已有一筆慈善機構、日期和金額都相同的紀錄。您仍可儲存。",
  "privateGiving.form.fileNotKept":
    "收據檔案不會被儲存。只有上方的詳細資料會以加密方式保留。",
  "privateGiving.form.save": "儲存",
  "privateGiving.form.saving": "儲存中…",
  "privateGiving.form.saveAndAddAnother": "儲存並從此收據新增另一筆捐款",
  "privateGiving.form.doneWithReceipt": "完成此收據",
  "privateGiving.form.invalid.charity_tax_id":
    "請輸入有效的稅務識別編號或慈善機構登記編號。",
  "privateGiving.form.invalid.charity_tax_id_us":
    "美國 EIN 有九位數字，例如 12-3456789。",
  "privateGiving.form.invalid.charity_country": "請選擇有效的國家。",
  "privateGiving.form.invalid.amount_minor": "請輸入金額，例如 50 或 50.00。",
  "privateGiving.form.invalid.deductible_amount_minor":
    "請輸入金額，例如 50 或 50.00。",
  "privateGiving.form.invalid.currency": "請選擇貨幣。",
  "privateGiving.form.invalid.donated_at": "請輸入有效的日期。",

  "privateGiving.irs.lookup": "在 IRS 名單上查詢",
  "privateGiving.irs.looking": "查詢中…",
  "privateGiving.irs.privacy":
    "只會傳送國家與稅務識別編號或名稱，不會附帶您的帳戶資訊。",
  "privateGiving.irs.onList": "截至 {{date}} 列於 IRS 名單上",
  "privateGiving.irs.notFound": "未在 IRS 名單上找到",
  "privateGiving.irs.unknownDate": "不明日期",
  "privateGiving.irs.use": "使用",
  "privateGiving.irs.clear": "移除",

  "privateGiving.registry.lookupNamed": "在 {{registry}} 名單上查詢",
  "privateGiving.registry.selectCountryPrompt":
    "請選擇慈善機構的國家，以查詢公開名單。",
  "privateGiving.registry.unavailable":
    "目前尚無適用於 {{country}} 的公開慈善機構名單。您仍可輸入稅務識別編號並儲存紀錄。",
  "privateGiving.registry.onList": "截至 {{date}} 列於 {{registry}} 名單上",
  "privateGiving.registry.onListUndated": "列於 {{registry}} 名單上",
  "privateGiving.registry.notFound": "未在 {{registry}} 名單上找到",
  "privateGiving.registry.devSampleNote":
    "目前顯示範例預覽資料。請新增正式的 Supabase 金鑰以查詢完整資料庫。",

  "privateGiving.list.title": "您的紀錄",
  "privateGiving.list.year": "年度",
  "privateGiving.list.allYears": "所有年度",
  "privateGiving.list.undated": "無日期",
  "privateGiving.list.search": "搜尋紀錄",
  "privateGiving.list.searchPlaceholder":
    "依慈善機構、稅務識別編號、國家、捐款管道或備註搜尋",
  "privateGiving.list.totalsHeading": "顯示的紀錄：{{count}} 筆",
  "privateGiving.list.totalLine":
    "已支付 {{amount}}，載明可扣除 {{deductible}}（{{count}} 筆捐款）",
  "privateGiving.list.noTotals": "目前還沒有可加總的金額。",
  "privateGiving.list.missingAmount": "沒有金額或貨幣的紀錄：{{count}} 筆",
  "privateGiving.list.totalsNote":
    "總額是根據您自行輸入的內容在您的裝置上計算的，並非稅務文件。",
  "privateGiving.list.empty": "目前還沒有紀錄。請在上方新增您的第一筆捐款。",
  "privateGiving.list.noMatches": "沒有符合的紀錄。",
  "privateGiving.list.noCharity": "未輸入慈善機構",
  "privateGiving.list.noDate": "無日期",
  "privateGiving.list.noAmount": "無金額",
  "privateGiving.list.recurring": "定期",
  "privateGiving.list.possibleDuplicate": "可能重複",
  "privateGiving.list.deductibleShort": "載明可扣除 {{amount}}",
  "privateGiving.list.confirmDelete": "刪除此紀錄",
  "privateGiving.list.editAria": "編輯此紀錄",
  "privateGiving.list.deleteAria": "刪除此紀錄",

  "privateGiving.banner.first":
    "您有尚未備份的紀錄。請下載備份，以便在無法存取時還原。",
  "privateGiving.banner.yearly":
    "新的稅務年度已經開始。請下載一份最新的紀錄備份。",
  "privateGiving.banner.changed":
    "自上次備份後新增或變更的紀錄：{{count}} 筆。請下載新的備份以納入這些紀錄。",
  "privateGiving.banner.action": "前往備份",
  "privateGiving.banner.hide": "隱藏",

  "privateGiving.backup.title": "備份",
  "privateGiving.backup.never": "您尚未下載過備份。",
  "privateGiving.backup.lastBackup":
    "上次備份：{{date}}。此後新增或變更的紀錄：{{count}} 筆。",
  "privateGiving.backup.why":
    "如果您遺失了復原碼和裝置，備份檔案是找回紀錄的唯一方法。屆時，上次備份後新增的紀錄將會遺失。",
  "privateGiving.backup.download": "下載備份",
  "privateGiving.backup.csv": "下載 CSV",
  "privateGiving.backup.print": "列印或另存為 PDF",
  "privateGiving.backup.unencryptedWarning":
    "備份檔案未加密，因此即使沒有復原碼也能還原。任何取得此檔案的人都能讀取其中的每筆紀錄。請將它存放在安全的地方。",
  "privateGiving.backup.understand":
    "我了解任何持有備份檔案的人都能讀取其內容。",
  "privateGiving.backup.popupBlocked":
    "您的瀏覽器封鎖了列印視窗。請允許此網站顯示彈出式視窗，然後再試一次。",

  "privateGiving.restore.title": "從備份還原",
  "privateGiving.restore.explain":
    "請選擇您先前下載的備份檔案。檔案會在您的裝置上讀取，其中的紀錄會在儲存前加密。",
  "privateGiving.restore.pick": "選擇備份檔案",
  "privateGiving.restore.summary": "此檔案中的紀錄：{{count}} 筆。",
  "privateGiving.restore.invalid": "無法讀取並將略過的項目：{{count}} 筆。",
  "privateGiving.restore.noDuplicates":
    "您已有的紀錄會被略過，因此重複還原同一個檔案不會新增任何內容。",
  "privateGiving.restore.confirm": "還原",
  "privateGiving.restore.restoring": "還原中…",
  "privateGiving.restore.done":
    "已還原 {{added}} 筆紀錄。已存在：{{present}} 筆。",

  "privateGiving.print.title": "私人捐款紀錄",
  "privateGiving.print.subtitle": "列印於 {{date}}。紀錄：{{count}} 筆。",

  "privateGiving.device.title": "此裝置與您的資料",
  "privateGiving.device.lockExplain":
    "在此裝置上鎖定您的紀錄。之後需要使用復原碼才能在此裝置上再次開啟。登出也會鎖定紀錄。",
  "privateGiving.device.lock": "在此裝置上鎖定",
  "privateGiving.device.deleteExplain":
    "刪除所有私人捐款紀錄和您的金鑰。如果您日後可能還需要這些紀錄，請先下載備份。",
  "privateGiving.device.delete": "刪除所有私人紀錄",
  "privateGiving.device.deleteCheckbox":
    "永久刪除全部 {{count}} 筆紀錄和我的金鑰。",
  "privateGiving.device.deleteConfirm": "全部刪除",

  "privateGiving.error.crypto_unavailable":
    "此瀏覽器無法加密您的紀錄。請使用最新版本的瀏覽器。",
  "privateGiving.error.wrong_recovery_code":
    "此復原碼無法開啟您的紀錄。請檢查後再試一次。",
  "privateGiving.error.invalid_recovery_code":
    "與復原碼不符。請檢查後再試一次。",
  "privateGiving.error.vault_missing": "您的私人紀錄尚未設定。",
  "privateGiving.error.vault_locked": "您的紀錄已鎖定。請輸入復原碼以開啟。",
  "privateGiving.error.vault_changed":
    "您的金鑰已在另一部裝置上變更。請重新載入頁面，並使用您目前的復原碼解鎖。",
  "privateGiving.error.record_unreadable": "無法開啟此紀錄。",
  "privateGiving.error.record_invalid": "部分欄位無效。請查看醒目標示的訊息。",
  "privateGiving.error.backup_invalid":
    "這不是 Give Protocol 的私人捐款備份檔案。",
  "privateGiving.error.file_too_large": "此檔案超過 10 MB。",
  "privateGiving.error.file_unreadable": "無法在此開啟這種類型的檔案。",
  "privateGiving.error.lookup_failed": "目前無法查詢慈善機構名單。請稍後再試。",
  "privateGiving.error.storage_failed": "操作未成功。請再試一次。",
  "privateGiving.error.jev_unavailable":
    "收據小幫手目前無法使用。您仍可手動輸入或編輯任何欄位。",
  "privateGiving.error.jev_rate_limited":
    "短時間內收據小幫手請求過多。請稍候幾分鐘或手動輸入詳細資料。",

  "privateGiving.jev.callout":
    "需要協助填寫空白欄位嗎？在決定是否傳送之前，請先檢視已遮蔽個資的收據文字。",
  "privateGiving.jev.openButton": "取得額外協助（已遮蔽個資）",
  "privateGiving.jev.title": "傳送前檢視已遮蔽個資的收據文字",
  "privateGiving.jev.redactionExplain":
    "您的瀏覽器已移除偵測到的個人資料（{{count}} 項：姓名、電子郵件、地址、電話號碼、卡號末碼、連結與收據編號）。請確認下方即將傳送的完整文字，並刪除任何其他不想傳送的內容。",
  "privateGiving.jev.previewLabel": "即將傳送的完整遮蔽文字",
  "privateGiving.jev.transferNotice":
    "只有上方的遮蔽文字會透過我們的零日誌中繼（不含您的使用者 ID、IP 位址或帳戶資訊）傳送至處理商 TypeSafe（Jev），僅用於建議草稿欄位。保留的慈善機構名稱仍可能反映敏感信仰或所屬關係，且文字可能會在歐洲經濟區與英國以外地區（包括美國、歐盟或亞太地區）處理。",
  "privateGiving.jev.consentCheckbox":
    "我已確認上方的遮蔽文字，並明確同意將其傳送至 TypeSafe（包括於歐洲經濟區與英國以外地區處理），以建議此收據的欄位。",
  "privateGiving.jev.sendButton": "核准並傳送遮蔽文字",
  "privateGiving.jev.sending": "檢查中…",
  "privateGiving.jev.appliedCount":
    "已從遮蔽文字建議 {{count}} 個空白欄位。儲存前請確認所有醒目標示的欄位。",
  "privateGiving.jev.nothingNew": "在遮蔽文字中未找到其他明確的詳細資料。",
} as const;

export default privateGivingZhTW;
