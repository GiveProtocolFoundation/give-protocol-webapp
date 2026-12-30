/**
 * English strings of the private giving records page.
 * Spread into the main English resource file.
 */
const privateGivingEn = {
  "privateGiving.dashboard.title": "Private giving records",
  "privateGiving.dashboard.description":
    "Keep your own encrypted record of gifts you made outside Give Protocol, from receipts or by hand.",
  "privateGiving.dashboard.open": "Open private records",
  "privateGiving.dashboard.button": "Private Records",
  "privateGiving.dashboard.filterGiveProtocol": "Give Protocol Contributions",
  "privateGiving.dashboard.filterGiveProtocolDonations":
    "Give Protocol Donations",
  "privateGiving.dashboard.filterPrivateRecords": "Private Records",
  "privateGiving.dashboard.lockedBanner":
    "Your private giving records are locked on this device. Unlock them to include outside gifts in this table and export.",
  "privateGiving.dashboard.unlockLink": "Unlock private records",
  "privateGiving.dashboard.selfRecorded": "Self-recorded",
  "privateGiving.dashboard.manageLink": "Manage",

  "privateGiving.email.title": "Email forwarding",
  "privateGiving.email.explain":
    "Forward charity tax receipts to your private address. Incoming emails are encrypted to your vault key and deleted after you confirm or dismiss them (or after 90 days).",
  "privateGiving.email.devPreviewNote":
    "Email forwarding requires a signed-in live account with the receipt inbox migration enabled.",
  "privateGiving.email.enable": "Create private forwarding address",
  "privateGiving.email.rotate": "Rotate address",
  "privateGiving.email.disable": "Turn off email import",
  "privateGiving.email.disableConfirm":
    "Turning off email import deletes your forwarding address and any unopened inbox emails. Your confirmed giving records stay saved.",
  "privateGiving.email.disableConfirmButton": "Turn off and delete inbox",
  "privateGiving.email.inboxHeading": "Temporary inbox",
  "privateGiving.email.inboxEmpty": "No unopened emailed receipts waiting.",
  "privateGiving.email.expires": "expires",
  "privateGiving.email.open": "Open",
  "privateGiving.email.dismiss": "Dismiss",
  "privateGiving.email.gmailTitle": "Gmail auto-forwarding verification",
  "privateGiving.email.gmailCode": "Confirmation code:",
  "privateGiving.email.gmailLink": "Open confirmation link",

  "privateGiving.page.title": "Private giving records",
  "privateGiving.page.subtitle":
    "Your own record of gifts made outside Give Protocol. Add them from a receipt or by hand.",
  "privateGiving.page.back": "Back to dashboard",
  "privateGiving.page.retry": "Try again",
  "privateGiving.page.unreadable":
    "Records that this key cannot open: {{count}}. They were saved with an older key. Restore them from a backup if you have one.",

  "privateGiving.notice.standing":
    "These are your private records. Give Protocol doesn't check them and makes no statement about them to any tax authority.",
  "privateGiving.notice.encrypted":
    "Records are encrypted in your browser before they are saved, so Give Protocol cannot read the records it stores. Receipts and files you open here are read on your device and are not kept.",
  "privateGiving.notice.hide": "Hide",
  "privateGiving.notice.show": "Show privacy notice",

  "privateGiving.consent.title": "Before you start",
  "privateGiving.consent.intro":
    "Private giving records let you keep track of gifts you made outside Give Protocol. Please read how they work.",
  "privateGiving.consent.pointEncrypted":
    "Each record is encrypted in your browser with a key that only you hold. Give Protocol stores the encrypted record and cannot read it.",
  "privateGiving.consent.pointFiles":
    "Receipts, PDFs and emails you open here are read on your device. They are not uploaded and not kept.",
  "privateGiving.consent.pointSensitive":
    "Receipts can reveal sensitive information about you, such as your religious beliefs, political views or health, through the organizations you support. Your records may contain such information.",
  "privateGiving.consent.pointRecoveryCode":
    "You will get a recovery code. It is the only way to open your records on a new device. If you lose both the code and your devices, only a backup file can bring your records back.",
  "privateGiving.consent.pointNotUsed":
    "These records are for you alone. They are never used for attestations, public totals, your reputation or Give Protocol receipts.",
  "privateGiving.consent.pointLookup":
    "When you look a charity up on a published list, only the country and the tax ID number or name you look up are sent, without your account.",
  "privateGiving.consent.pointDelete":
    "You can edit or delete any record at any time. Deleting your account deletes them too.",
  "privateGiving.consent.privacyPrefix": "More details are in our",
  "privateGiving.consent.privacyLink": "Privacy Policy",
  "privateGiving.consent.checkbox":
    "I agree that Give Protocol stores my private giving records, encrypted, in my account, including any sensitive information they may reveal.",
  "privateGiving.consent.continue": "Continue",

  "privateGiving.recovery.title": "Your recovery code",
  "privateGiving.recovery.explain":
    "This code opens your records on a new device or after you sign out. It is shown only now. Store it somewhere safe, such as a password manager.",
  "privateGiving.recovery.codeLabel": "Recovery code",
  "privateGiving.recovery.copy": "Copy",
  "privateGiving.recovery.copied": "Copied",
  "privateGiving.recovery.download": "Download as a text file",
  "privateGiving.recovery.warning":
    "Give Protocol does not have this code and cannot reset it for you. Your password does not open your records.",
  "privateGiving.recovery.storedCheckbox":
    "I have stored my recovery code somewhere safe.",
  "privateGiving.recovery.next": "Next",
  "privateGiving.recovery.confirmLabel":
    "Type or paste your recovery code to confirm",
  "privateGiving.recovery.confirmHelp": "Dashes and spaces do not matter.",
  "privateGiving.recovery.confirm": "Confirm and continue",
  "privateGiving.recovery.creating": "Setting up…",
  "privateGiving.recovery.back": "Back",
  "privateGiving.recovery.fileHeading":
    "Give Protocol: recovery code for your private giving records",
  "privateGiving.recovery.fileWarning":
    "Anyone with this code and access to your account can open your private giving records. Keep it private.",

  "privateGiving.unlock.title": "Unlock your records",
  "privateGiving.unlock.explain":
    "Enter your recovery code to open your records on this device. They stay unlocked on this device until you sign out.",
  "privateGiving.unlock.codeLabel": "Recovery code",
  "privateGiving.unlock.submit": "Unlock",
  "privateGiving.unlock.unlocking": "Unlocking…",
  "privateGiving.unlock.lostCode": "I lost my recovery code",

  "privateGiving.reset.title": "Lost your recovery code?",
  "privateGiving.reset.explain":
    "Without the code, the records stored in your account cannot be opened by anyone, including Give Protocol. You can start again with a new code and restore a backup file.",
  "privateGiving.reset.warnDeleted":
    "The records stored in your account will be deleted, because nobody can open them any more.",
  "privateGiving.reset.warnSinceBackup":
    "Records you added after your last backup will be lost for good.",
  "privateGiving.reset.warnRestore":
    "After this, restore your latest backup file to bring your records back.",
  "privateGiving.reset.checkbox":
    "I understand that my stored records will be deleted and only my backup can bring them back.",
  "privateGiving.reset.continue": "Create a new recovery code",
  "privateGiving.reset.newCodeTitle": "Your new recovery code",
  "privateGiving.reset.done":
    "Your new recovery code is set. Now restore your backup file in the Backup section below.",

  "privateGiving.add.title": "Add a gift",
  "privateGiving.add.explain":
    "Open a receipt to fill in the details for you, or type them in. You always check them before anything is saved.",
  "privateGiving.add.readReceipt": "Open a receipt",
  "privateGiving.add.reading": "Reading…",
  "privateGiving.add.manual": "Add by hand",
  "privateGiving.add.fileTypes":
    "PDF, saved email (.eml), text or HTML, up to 10 MB. Photos cannot be read, but you can still type the details.",

  "privateGiving.form.addTitle": "Add a gift",
  "privateGiving.form.editTitle": "Edit gift",
  "privateGiving.form.receiptTitle": "Check the details from your receipt",
  "privateGiving.form.checkHighlighted":
    "Highlighted fields were filled in from the receipt. Please check them. Everything else was unclear and is left blank.",
  "privateGiving.form.nothingFound":
    "We could not find the details in this receipt. Please type them in.",
  "privateGiving.form.notReadable":
    "This file has no readable text, for example a scanned PDF. You can type the details, or save the gift now and complete it later.",
  "privateGiving.form.imageNotRead":
    "Photos are not read and stay on your device. You can type the details, or save the gift now and complete it later.",
  "privateGiving.form.giveProtocolReceipt":
    "This looks like a Give Protocol receipt. Gifts made through Give Protocol are already in your giving history.",
  "privateGiving.form.intermediary":
    "This receipt appears to come from {{name}}, a donor-advised fund or giving platform. It is often the organization named on the receipt. You can note the charity you recommended in Notes.",
  "privateGiving.form.charityName": "Charity",
  "privateGiving.form.country": "Country",
  "privateGiving.form.countryUnset": "Select country",
  "privateGiving.form.taxId": "Tax ID number",
  "privateGiving.form.taxIdPlaceholder": "Tax ID or registration number",
  "privateGiving.form.taxIdPlaceholderUs": "12-3456789",
  "privateGiving.form.amount": "Amount paid",
  "privateGiving.form.currency": "Currency",
  "privateGiving.form.notSet": "Not set",
  "privateGiving.form.amountsFound":
    "Amounts in the receipt (select one to use it):",
  "privateGiving.form.deductible": "Deductible amount stated",
  "privateGiving.form.deductibleHelp":
    "Only if the receipt states one. Leave blank otherwise.",
  "privateGiving.form.date": "Date of gift",
  "privateGiving.form.datesFound":
    "Dates in the receipt (select one to use it):",
  "privateGiving.form.goods": "Goods or services received",
  "privateGiving.form.goodsNo": "None received",
  "privateGiving.form.goodsYes": "Some received",
  "privateGiving.form.goodsMentioned":
    "The receipt mentions goods, services or their value. Please check.",
  "privateGiving.form.recurring": "Recurring",
  "privateGiving.form.oneTime": "One-time gift",
  "privateGiving.form.recurringYes": "Recurring gift",
  "privateGiving.form.platform": "Where you gave",
  "privateGiving.form.reference": "Receipt or confirmation number",
  "privateGiving.form.notes": "Notes",
  "privateGiving.form.possibleDuplicate":
    "You already have a record with the same charity, date and amount. You can still save it.",
  "privateGiving.form.fileNotKept":
    "The receipt file is not saved. Only the details above are kept, encrypted.",
  "privateGiving.form.save": "Save",
  "privateGiving.form.saving": "Saving…",
  "privateGiving.form.saveAndAddAnother":
    "Save and add another gift from this receipt",
  "privateGiving.form.doneWithReceipt": "Done with this receipt",

  "privateGiving.jev.callout":
    "Need help filling blank fields? Review a redacted copy of this receipt before deciding whether to send it.",
  "privateGiving.jev.openButton": "Get extra help (redacted)",
  "privateGiving.jev.title": "Review redacted receipt before sending",
  "privateGiving.jev.redactionExplain":
    "Your browser removed personal details it detected ({{count}} item(s): names, emails, addresses, phone numbers, card digits, links, and receipt numbers). Check the exact text below and delete anything else you do not want sent.",
  "privateGiving.jev.previewLabel": "Exact redacted text to send",
  "privateGiving.jev.transferNotice":
    "Only the redacted text above is sent through our zero-log relay (without your user ID, IP address, or account details) to our processor TypeSafe (Jev) to suggest draft fields. Remaining charity names may still reflect sensitive beliefs or affiliations, and the text may be processed outside the EEA and UK (including in the US, EU, or Asia-Pacific).",
  "privateGiving.jev.consentCheckbox":
    "I have checked the redacted text above and explicitly consent to sending it to TypeSafe (including processing outside the EEA and UK) to suggest fields for this receipt.",
  "privateGiving.jev.sendButton": "Approve and send redacted text",
  "privateGiving.jev.sending": "Checking…",
  "privateGiving.jev.appliedCount":
    "Suggested {{count}} blank field(s) from the redacted text. Please check all highlighted fields before saving.",
  "privateGiving.jev.nothingNew":
    "No additional clear details were found in the redacted text.",
  "privateGiving.form.invalid.charity_tax_id":
    "Enter a valid tax ID or charity registration number.",
  "privateGiving.form.invalid.charity_tax_id_us":
    "A US EIN has nine digits, for example 12-3456789.",
  "privateGiving.form.invalid.charity_country": "Select a valid country.",
  "privateGiving.form.invalid.amount_minor":
    "Enter an amount such as 50 or 50.00.",
  "privateGiving.form.invalid.deductible_amount_minor":
    "Enter an amount such as 50 or 50.00.",
  "privateGiving.form.invalid.currency": "Choose a currency.",
  "privateGiving.form.invalid.donated_at": "Enter a valid date.",

  "privateGiving.irs.lookup": "Look up on the IRS list",
  "privateGiving.irs.looking": "Looking up…",
  "privateGiving.irs.privacy":
    "Only the country and the tax ID number or name are sent, without your account.",
  "privateGiving.irs.onList": "On the IRS list as of {{date}}",
  "privateGiving.irs.notFound": "Not found on the IRS list",
  "privateGiving.irs.unknownDate": "an unknown date",
  "privateGiving.irs.use": "Use",
  "privateGiving.irs.clear": "Remove",

  "privateGiving.registry.lookupNamed": "Look up on the {{registry}} list",
  "privateGiving.registry.selectCountryPrompt":
    "Select the charity's country to check a published list.",
  "privateGiving.registry.unavailable":
    "No published charity list is available for {{country}} yet. You can still enter the tax ID number and save the record.",
  "privateGiving.registry.onList": "On the {{registry}} list as of {{date}}",
  "privateGiving.registry.onListUndated": "On the {{registry}} list",
  "privateGiving.registry.notFound": "Not found on the {{registry}} list",
  "privateGiving.registry.devSampleNote":
    "Showing sample preview data. Add a live Supabase key to check the full database.",

  "privateGiving.list.title": "Your records",
  "privateGiving.list.year": "Year",
  "privateGiving.list.allYears": "All years",
  "privateGiving.list.undated": "No date",
  "privateGiving.list.search": "Search records",
  "privateGiving.list.searchPlaceholder":
    "Search by charity, tax ID, country, platform or notes",
  "privateGiving.list.totalsHeading": "Records shown: {{count}}",
  "privateGiving.list.totalLine":
    "{{amount}} paid, {{deductible}} stated as deductible ({{count}} gifts)",
  "privateGiving.list.noTotals": "No amounts to add up yet.",
  "privateGiving.list.missingAmount":
    "Records without an amount or currency: {{count}}",
  "privateGiving.list.totalsNote":
    "Totals are worked out on your device from your own entries. They are not a tax statement.",
  "privateGiving.list.empty": "No records yet. Add your first gift above.",
  "privateGiving.list.noMatches": "No records match.",
  "privateGiving.list.noCharity": "Charity not entered",
  "privateGiving.list.noDate": "No date",
  "privateGiving.list.noAmount": "No amount",
  "privateGiving.list.recurring": "Recurring",
  "privateGiving.list.possibleDuplicate": "Possible duplicate",
  "privateGiving.list.deductibleShort": "{{amount}} deductible stated",
  "privateGiving.list.confirmDelete": "Delete this record",
  "privateGiving.list.editAria": "Edit this record",
  "privateGiving.list.deleteAria": "Delete this record",

  "privateGiving.banner.first":
    "You have records that are not backed up yet. Download a backup so you can restore them if you lose access.",
  "privateGiving.banner.yearly":
    "A new tax year has started. Download a fresh backup of your records.",
  "privateGiving.banner.changed":
    "Records added or changed since your last backup: {{count}}. Download a new backup to include them.",
  "privateGiving.banner.action": "Go to backup",
  "privateGiving.banner.hide": "Hide",

  "privateGiving.backup.title": "Backup",
  "privateGiving.backup.never": "You have not downloaded a backup yet.",
  "privateGiving.backup.lastBackup":
    "Last backup: {{date}}. Records added or changed since then: {{count}}.",
  "privateGiving.backup.why":
    "If you lose your recovery code and your devices, a backup file is the only way to get your records back. Records added after your last backup are lost if that happens.",
  "privateGiving.backup.download": "Download backup",
  "privateGiving.backup.csv": "Download CSV",
  "privateGiving.backup.print": "Print or save as PDF",
  "privateGiving.backup.unencryptedWarning":
    "The backup file is not encrypted, so you can restore it even without your recovery code. Anyone who gets the file can read every record in it. Keep it somewhere safe.",
  "privateGiving.backup.understand":
    "I understand that the backup file is readable by anyone who has it.",
  "privateGiving.backup.popupBlocked":
    "Your browser blocked the print window. Allow pop-ups for this site and try again.",

  "privateGiving.restore.title": "Restore from a backup",
  "privateGiving.restore.explain":
    "Choose a backup file you downloaded earlier. It is read on your device, and its records are encrypted before they are saved.",
  "privateGiving.restore.pick": "Choose backup file",
  "privateGiving.restore.summary": "Records in this file: {{count}}.",
  "privateGiving.restore.invalid":
    "Entries that could not be read and will be skipped: {{count}}.",
  "privateGiving.restore.noDuplicates":
    "Records you already have are skipped, so restoring the same file twice adds nothing.",
  "privateGiving.restore.confirm": "Restore",
  "privateGiving.restore.restoring": "Restoring…",
  "privateGiving.restore.done":
    "Restored {{added}} records. Already present: {{present}}.",

  "privateGiving.print.title": "Private giving records",
  "privateGiving.print.subtitle": "Printed {{date}}. Records: {{count}}.",

  "privateGiving.device.title": "This device and your data",
  "privateGiving.device.lockExplain":
    "Lock your records on this device. You will need your recovery code to open them again here. Signing out also locks them.",
  "privateGiving.device.lock": "Lock on this device",
  "privateGiving.device.deleteExplain":
    "Delete every private giving record and your key. Download a backup first if you may want them later.",
  "privateGiving.device.delete": "Delete all private records",
  "privateGiving.device.deleteCheckbox":
    "Delete all {{count}} records and my key for good.",
  "privateGiving.device.deleteConfirm": "Delete everything",

  "privateGiving.error.crypto_unavailable":
    "This browser cannot encrypt your records. Please use an up-to-date browser.",
  "privateGiving.error.wrong_recovery_code":
    "That recovery code does not open your records. Please check it and try again.",
  "privateGiving.error.invalid_recovery_code":
    "That does not match the recovery code. Please check it and try again.",
  "privateGiving.error.vault_missing":
    "Your private records are not set up yet.",
  "privateGiving.error.vault_locked":
    "Your records are locked. Enter your recovery code to open them.",
  "privateGiving.error.vault_changed":
    "Your key was changed on another device. Reload the page and unlock with your current recovery code.",
  "privateGiving.error.record_unreadable": "This record could not be opened.",
  "privateGiving.error.record_invalid":
    "Some fields are not valid. Please check the highlighted messages.",
  "privateGiving.error.backup_invalid":
    "This is not a Give Protocol private giving backup file.",
  "privateGiving.error.file_too_large": "This file is larger than 10 MB.",
  "privateGiving.error.file_unreadable":
    "This type of file cannot be opened here.",
  "privateGiving.error.lookup_failed":
    "The charity list could not be checked right now. Please try again later.",
  "privateGiving.error.storage_failed": "That did not work. Please try again.",
  "privateGiving.error.jev_unavailable":
    "Receipt helper is unavailable right now. You can still enter or edit any field by hand.",
  "privateGiving.error.jev_rate_limited":
    "Too many receipt helper requests in a short time. Please wait a few minutes or type the details in by hand.",
} as const;

export default privateGivingEn;
