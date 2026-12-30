/**
 * Spanish strings of the private giving records page.
 * Spread into the main Spanish resource file.
 */
const privateGivingEs = {
  "privateGiving.dashboard.title": "Registros privados de donaciones",
  "privateGiving.dashboard.description":
    "Guarda tu propio registro cifrado de las donaciones que hiciste fuera de Give Protocol, a partir de recibos o a mano.",
  "privateGiving.dashboard.open": "Abrir registros privados",
  "privateGiving.dashboard.button": "Registros privados",
  "privateGiving.dashboard.filterGiveProtocol":
    "Contribuciones en Give Protocol",
  "privateGiving.dashboard.filterGiveProtocolDonations":
    "Donaciones en Give Protocol",
  "privateGiving.dashboard.filterPrivateRecords": "Registros privados",
  "privateGiving.dashboard.lockedBanner":
    "Tus registros privados de donaciones están bloqueados en este dispositivo. Desbloquéalos para incluir las donaciones externas en esta tabla y en la exportación.",
  "privateGiving.dashboard.unlockLink": "Desbloquear registros privados",
  "privateGiving.dashboard.selfRecorded": "Registrado por ti",
  "privateGiving.dashboard.manageLink": "Gestionar",

  "privateGiving.email.title": "Reenvío por correo",
  "privateGiving.email.explain":
    "Reenvía los recibos fiscales a tu dirección privada. Los correos entrantes se cifran con la clave de tu bóveda y se eliminan tras confirmarlos o descartarlos (o después de 90 días).",
  "privateGiving.email.devPreviewNote":
    "El reenvío por correo requiere una cuenta activa con la migración de bandeja habilitada.",
  "privateGiving.email.enable": "Crear dirección privada de reenvío",
  "privateGiving.email.rotate": "Rotar dirección",
  "privateGiving.email.disable": "Desactivar importación por correo",
  "privateGiving.email.disableConfirm":
    "Al desactivar la importación por correo se eliminan tu dirección de reenvío y los correos sin abrir. Tus registros confirmados se conservan.",
  "privateGiving.email.disableConfirmButton": "Desactivar y eliminar bandeja",
  "privateGiving.email.inboxHeading": "Bandeja temporal",
  "privateGiving.email.inboxEmpty": "No hay recibos por correo sin abrir.",
  "privateGiving.email.expires": "caduca",
  "privateGiving.email.open": "Abrir",
  "privateGiving.email.dismiss": "Descartar",
  "privateGiving.email.gmailTitle":
    "Verificación de reenvío automático de Gmail",
  "privateGiving.email.gmailCode": "Código de confirmación:",
  "privateGiving.email.gmailLink": "Abrir enlace de confirmación",

  "privateGiving.page.title": "Registros privados de donaciones",
  "privateGiving.page.subtitle":
    "Tu propio registro de donaciones hechas fuera de Give Protocol. Añádelas desde un recibo o a mano.",
  "privateGiving.page.back": "Volver al panel",
  "privateGiving.page.retry": "Intentar de nuevo",
  "privateGiving.page.unreadable":
    "Registros que esta clave no puede abrir: {{count}}. Se guardaron con una clave anterior. Restáuralos desde una copia de seguridad si tienes una.",

  "privateGiving.notice.standing":
    "Estos son tus registros privados. Give Protocol no los comprueba ni hace ninguna declaración sobre ellos ante ninguna autoridad fiscal.",
  "privateGiving.notice.encrypted":
    "Los registros se cifran en tu navegador antes de guardarse, así que Give Protocol no puede leer los registros que almacena. Los recibos y archivos que abres aquí se leen en tu dispositivo y no se conservan.",
  "privateGiving.notice.hide": "Ocultar",
  "privateGiving.notice.show": "Mostrar aviso de privacidad",

  "privateGiving.consent.title": "Antes de empezar",
  "privateGiving.consent.intro":
    "Los registros privados de donaciones te permiten llevar la cuenta de las donaciones que hiciste fuera de Give Protocol. Lee cómo funcionan.",
  "privateGiving.consent.pointEncrypted":
    "Cada registro se cifra en tu navegador con una clave que solo tienes tú. Give Protocol almacena el registro cifrado y no puede leerlo.",
  "privateGiving.consent.pointFiles":
    "Los recibos, PDF y correos electrónicos que abres aquí se leen en tu dispositivo. No se suben ni se conservan.",
  "privateGiving.consent.pointSensitive":
    "Los recibos pueden revelar información sensible sobre ti, como tus creencias religiosas, tus opiniones políticas o tu salud, a través de las organizaciones que apoyas. Tus registros pueden contener ese tipo de información.",
  "privateGiving.consent.pointRecoveryCode":
    "Recibirás un código de recuperación. Es la única forma de abrir tus registros en un dispositivo nuevo. Si pierdes el código y tus dispositivos, solo un archivo de copia de seguridad puede recuperar tus registros.",
  "privateGiving.consent.pointNotUsed":
    "Estos registros son solo para ti. Nunca se usan para certificaciones, totales públicos, tu reputación ni recibos de Give Protocol.",
  "privateGiving.consent.pointLookup":
    "Cuando buscas una organización benéfica en una lista publicada, solo se envían el país y el número de identificación fiscal o el nombre que buscas, sin tu cuenta.",
  "privateGiving.consent.pointDelete":
    "Puedes editar o eliminar cualquier registro en cualquier momento. Si eliminas tu cuenta, también se eliminan.",
  "privateGiving.consent.privacyPrefix": "Encontrarás más detalles en nuestra",
  "privateGiving.consent.privacyLink": "Política de privacidad",
  "privateGiving.consent.checkbox":
    "Acepto que Give Protocol almacene mis registros privados de donaciones, cifrados, en mi cuenta, incluida cualquier información sensible que puedan revelar.",
  "privateGiving.consent.continue": "Continuar",

  "privateGiving.recovery.title": "Tu código de recuperación",
  "privateGiving.recovery.explain":
    "Este código abre tus registros en un dispositivo nuevo o después de cerrar sesión. Solo se muestra ahora. Guárdalo en un lugar seguro, como un gestor de contraseñas.",
  "privateGiving.recovery.codeLabel": "Código de recuperación",
  "privateGiving.recovery.copy": "Copiar",
  "privateGiving.recovery.copied": "Copiado",
  "privateGiving.recovery.download": "Descargar como archivo de texto",
  "privateGiving.recovery.warning":
    "Give Protocol no tiene este código y no puede restablecerlo por ti. Tu contraseña no abre tus registros.",
  "privateGiving.recovery.storedCheckbox":
    "He guardado mi código de recuperación en un lugar seguro.",
  "privateGiving.recovery.next": "Siguiente",
  "privateGiving.recovery.confirmLabel":
    "Escribe o pega tu código de recuperación para confirmar",
  "privateGiving.recovery.confirmHelp": "Los guiones y espacios no importan.",
  "privateGiving.recovery.confirm": "Confirmar y continuar",
  "privateGiving.recovery.creating": "Configurando…",
  "privateGiving.recovery.back": "Atrás",
  "privateGiving.recovery.fileHeading":
    "Give Protocol: código de recuperación de tus registros privados de donaciones",
  "privateGiving.recovery.fileWarning":
    "Cualquier persona con este código y acceso a tu cuenta puede abrir tus registros privados de donaciones. Mantenlo en privado.",

  "privateGiving.unlock.title": "Desbloquea tus registros",
  "privateGiving.unlock.explain":
    "Introduce tu código de recuperación para abrir tus registros en este dispositivo. Seguirán desbloqueados en este dispositivo hasta que cierres sesión.",
  "privateGiving.unlock.codeLabel": "Código de recuperación",
  "privateGiving.unlock.submit": "Desbloquear",
  "privateGiving.unlock.unlocking": "Desbloqueando…",
  "privateGiving.unlock.lostCode": "He perdido mi código de recuperación",

  "privateGiving.reset.title": "¿Has perdido tu código de recuperación?",
  "privateGiving.reset.explain":
    "Sin el código, nadie puede abrir los registros almacenados en tu cuenta, ni siquiera Give Protocol. Puedes empezar de nuevo con un código nuevo y restaurar un archivo de copia de seguridad.",
  "privateGiving.reset.warnDeleted":
    "Los registros almacenados en tu cuenta se eliminarán, porque ya nadie puede abrirlos.",
  "privateGiving.reset.warnSinceBackup":
    "Los registros que añadiste después de tu última copia de seguridad se perderán para siempre.",
  "privateGiving.reset.warnRestore":
    "Después, restaura tu archivo de copia de seguridad más reciente para recuperar tus registros.",
  "privateGiving.reset.checkbox":
    "Entiendo que mis registros almacenados se eliminarán y que solo mi copia de seguridad puede recuperarlos.",
  "privateGiving.reset.continue": "Crear un código de recuperación nuevo",
  "privateGiving.reset.newCodeTitle": "Tu nuevo código de recuperación",
  "privateGiving.reset.done":
    "Tu nuevo código de recuperación está listo. Ahora restaura tu archivo de copia de seguridad en la sección Copia de seguridad de abajo.",

  "privateGiving.add.title": "Añadir una donación",
  "privateGiving.add.explain":
    "Abre un recibo para rellenar los datos automáticamente, o escríbelos tú. Siempre los revisas antes de guardar nada.",
  "privateGiving.add.readReceipt": "Abrir un recibo",
  "privateGiving.add.reading": "Leyendo…",
  "privateGiving.add.manual": "Añadir a mano",
  "privateGiving.add.fileTypes":
    "PDF, correo guardado (.eml), texto o HTML, hasta 10 MB. Las fotos no se pueden leer, pero aun así puedes escribir los datos.",

  "privateGiving.form.addTitle": "Añadir una donación",
  "privateGiving.form.editTitle": "Editar donación",
  "privateGiving.form.receiptTitle": "Revisa los datos de tu recibo",
  "privateGiving.form.checkHighlighted":
    "Los campos resaltados se rellenaron a partir del recibo. Revísalos. Todo lo demás no estaba claro y se ha dejado en blanco.",
  "privateGiving.form.nothingFound":
    "No hemos encontrado los datos en este recibo. Escríbelos tú.",
  "privateGiving.form.notReadable":
    "Este archivo no tiene texto legible, por ejemplo un PDF escaneado. Puedes escribir los datos o guardar la donación ahora y completarla más tarde.",
  "privateGiving.form.imageNotRead":
    "Las fotos no se leen y se quedan en tu dispositivo. Puedes escribir los datos o guardar la donación ahora y completarla más tarde.",
  "privateGiving.form.giveProtocolReceipt":
    "Parece un recibo de Give Protocol. Las donaciones hechas a través de Give Protocol ya están en tu historial de donaciones.",
  "privateGiving.form.intermediary":
    "Este recibo parece venir de {{name}}, un fondo asesorado por donantes o una plataforma de donaciones. Suele ser la organización que figura en el recibo. Puedes anotar en Notas la organización benéfica que recomendaste.",
  "privateGiving.form.charityName": "Organización benéfica",
  "privateGiving.form.country": "País",
  "privateGiving.form.countryUnset": "Seleccionar país",
  "privateGiving.form.taxId": "Número de identificación fiscal",
  "privateGiving.form.taxIdPlaceholder":
    "Número de identificación fiscal o de registro",
  "privateGiving.form.taxIdPlaceholderUs": "12-3456789",
  "privateGiving.form.amount": "Importe pagado",
  "privateGiving.form.currency": "Moneda",
  "privateGiving.form.notSet": "Sin indicar",
  "privateGiving.form.amountsFound":
    "Importes del recibo (selecciona uno para usarlo):",
  "privateGiving.form.deductible": "Importe deducible indicado",
  "privateGiving.form.deductibleHelp":
    "Solo si el recibo lo indica. Si no, déjalo en blanco.",
  "privateGiving.form.date": "Fecha de la donación",
  "privateGiving.form.datesFound":
    "Fechas del recibo (selecciona una para usarla):",
  "privateGiving.form.goods": "Bienes o servicios recibidos",
  "privateGiving.form.goodsNo": "No recibí nada",
  "privateGiving.form.goodsYes": "Recibí algo",
  "privateGiving.form.goodsMentioned":
    "El recibo menciona bienes, servicios o su valor. Revísalo.",
  "privateGiving.form.recurring": "Periódica",
  "privateGiving.form.oneTime": "Donación única",
  "privateGiving.form.recurringYes": "Donación periódica",
  "privateGiving.form.platform": "Dónde donaste",
  "privateGiving.form.reference": "Número de recibo o de confirmación",
  "privateGiving.form.notes": "Notas",
  "privateGiving.form.possibleDuplicate":
    "Ya tienes un registro con la misma organización benéfica, fecha e importe. Aun así, puedes guardarlo.",
  "privateGiving.form.fileNotKept":
    "El archivo del recibo no se guarda. Solo se conservan los datos de arriba, cifrados.",
  "privateGiving.form.save": "Guardar",
  "privateGiving.form.saving": "Guardando…",
  "privateGiving.form.saveAndAddAnother":
    "Guardar y añadir otra donación de este recibo",
  "privateGiving.form.doneWithReceipt": "Terminar con este recibo",
  "privateGiving.form.invalid.charity_tax_id":
    "Introduce un número de identificación fiscal o de registro benéfico válido.",
  "privateGiving.form.invalid.charity_tax_id_us":
    "Un EIN de EE. UU. tiene nueve dígitos, por ejemplo 12-3456789.",
  "privateGiving.form.invalid.charity_country": "Selecciona un país válido.",
  "privateGiving.form.invalid.amount_minor":
    "Introduce un importe como 50 o 50.00.",
  "privateGiving.form.invalid.deductible_amount_minor":
    "Introduce un importe como 50 o 50.00.",
  "privateGiving.form.invalid.currency": "Elige una moneda.",
  "privateGiving.form.invalid.donated_at": "Introduce una fecha válida.",

  "privateGiving.irs.lookup": "Buscar en la lista del IRS",
  "privateGiving.irs.looking": "Buscando…",
  "privateGiving.irs.privacy":
    "Solo se envían el país y el número de identificación fiscal o el nombre, sin tu cuenta.",
  "privateGiving.irs.onList": "En la lista del IRS a fecha de {{date}}",
  "privateGiving.irs.notFound": "No aparece en la lista del IRS",
  "privateGiving.irs.unknownDate": "una fecha desconocida",
  "privateGiving.irs.use": "Usar",
  "privateGiving.irs.clear": "Quitar",

  "privateGiving.registry.lookupNamed": "Buscar en la lista de {{registry}}",
  "privateGiving.registry.selectCountryPrompt":
    "Selecciona el país de la organización benéfica para consultar una lista publicada.",
  "privateGiving.registry.unavailable":
    "Todavía no hay una lista publicada de organizaciones benéficas disponible para {{country}}. Aun así, puedes introducir el número de identificación fiscal y guardar el registro.",
  "privateGiving.registry.onList":
    "En la lista de {{registry}} a fecha de {{date}}",
  "privateGiving.registry.onListUndated": "En la lista de {{registry}}",
  "privateGiving.registry.notFound": "No aparece en la lista de {{registry}}",
  "privateGiving.registry.devSampleNote":
    "Mostrando datos de ejemplo. Añade una clave activa de Supabase para consultar la base de datos completa.",

  "privateGiving.list.title": "Tus registros",
  "privateGiving.list.year": "Año",
  "privateGiving.list.allYears": "Todos los años",
  "privateGiving.list.undated": "Sin fecha",
  "privateGiving.list.search": "Buscar registros",
  "privateGiving.list.searchPlaceholder":
    "Busca por organización benéfica, identificación fiscal, país, plataforma o notas",
  "privateGiving.list.totalsHeading": "Registros mostrados: {{count}}",
  "privateGiving.list.totalLine":
    "{{amount}} pagado, {{deductible}} indicado como deducible ({{count}} donaciones)",
  "privateGiving.list.noTotals": "Todavía no hay importes que sumar.",
  "privateGiving.list.missingAmount":
    "Registros sin importe o moneda: {{count}}",
  "privateGiving.list.totalsNote":
    "Los totales se calculan en tu dispositivo a partir de tus propios datos. No son una declaración fiscal.",
  "privateGiving.list.empty":
    "Todavía no hay registros. Añade tu primera donación arriba.",
  "privateGiving.list.noMatches": "Ningún registro coincide.",
  "privateGiving.list.noCharity": "Organización benéfica sin indicar",
  "privateGiving.list.noDate": "Sin fecha",
  "privateGiving.list.noAmount": "Sin importe",
  "privateGiving.list.recurring": "Periódica",
  "privateGiving.list.possibleDuplicate": "Posible duplicado",
  "privateGiving.list.deductibleShort": "{{amount}} deducible indicado",
  "privateGiving.list.confirmDelete": "Eliminar este registro",
  "privateGiving.list.editAria": "Editar este registro",
  "privateGiving.list.deleteAria": "Eliminar este registro",

  "privateGiving.banner.first":
    "Tienes registros sin copia de seguridad. Descarga una copia de seguridad para poder restaurarlos si pierdes el acceso.",
  "privateGiving.banner.yearly":
    "Ha empezado un nuevo año fiscal. Descarga una copia de seguridad nueva de tus registros.",
  "privateGiving.banner.changed":
    "Registros añadidos o modificados desde tu última copia de seguridad: {{count}}. Descarga una copia de seguridad nueva para incluirlos.",
  "privateGiving.banner.action": "Ir a la copia de seguridad",
  "privateGiving.banner.hide": "Ocultar",

  "privateGiving.backup.title": "Copia de seguridad",
  "privateGiving.backup.never":
    "Todavía no has descargado ninguna copia de seguridad.",
  "privateGiving.backup.lastBackup":
    "Última copia de seguridad: {{date}}. Registros añadidos o modificados desde entonces: {{count}}.",
  "privateGiving.backup.why":
    "Si pierdes tu código de recuperación y tus dispositivos, un archivo de copia de seguridad es la única forma de recuperar tus registros. En ese caso, se pierden los registros añadidos después de tu última copia de seguridad.",
  "privateGiving.backup.download": "Descargar copia de seguridad",
  "privateGiving.backup.csv": "Descargar CSV",
  "privateGiving.backup.print": "Imprimir o guardar como PDF",
  "privateGiving.backup.unencryptedWarning":
    "El archivo de copia de seguridad no está cifrado, así que puedes restaurarlo incluso sin tu código de recuperación. Cualquiera que consiga el archivo puede leer todos los registros que contiene. Guárdalo en un lugar seguro.",
  "privateGiving.backup.understand":
    "Entiendo que cualquiera que tenga el archivo de copia de seguridad puede leerlo.",
  "privateGiving.backup.popupBlocked":
    "Tu navegador bloqueó la ventana de impresión. Permite las ventanas emergentes para este sitio e inténtalo de nuevo.",

  "privateGiving.restore.title": "Restaurar desde una copia de seguridad",
  "privateGiving.restore.explain":
    "Elige un archivo de copia de seguridad que hayas descargado antes. Se lee en tu dispositivo y sus registros se cifran antes de guardarse.",
  "privateGiving.restore.pick": "Elegir archivo de copia de seguridad",
  "privateGiving.restore.summary": "Registros en este archivo: {{count}}.",
  "privateGiving.restore.invalid":
    "Entradas que no se pudieron leer y se omitirán: {{count}}.",
  "privateGiving.restore.noDuplicates":
    "Los registros que ya tienes se omiten, así que restaurar el mismo archivo dos veces no añade nada.",
  "privateGiving.restore.confirm": "Restaurar",
  "privateGiving.restore.restoring": "Restaurando…",
  "privateGiving.restore.done":
    "Se restauraron {{added}} registros. Ya existentes: {{present}}.",

  "privateGiving.print.title": "Registros privados de donaciones",
  "privateGiving.print.subtitle": "Impreso el {{date}}. Registros: {{count}}.",

  "privateGiving.device.title": "Este dispositivo y tus datos",
  "privateGiving.device.lockExplain":
    "Bloquea tus registros en este dispositivo. Necesitarás tu código de recuperación para volver a abrirlos aquí. Cerrar sesión también los bloquea.",
  "privateGiving.device.lock": "Bloquear en este dispositivo",
  "privateGiving.device.deleteExplain":
    "Elimina todos los registros privados de donaciones y tu clave. Descarga antes una copia de seguridad si es posible que los quieras más adelante.",
  "privateGiving.device.delete": "Eliminar todos los registros privados",
  "privateGiving.device.deleteCheckbox":
    "Eliminar para siempre los {{count}} registros y mi clave.",
  "privateGiving.device.deleteConfirm": "Eliminar todo",

  "privateGiving.error.crypto_unavailable":
    "Este navegador no puede cifrar tus registros. Usa un navegador actualizado.",
  "privateGiving.error.wrong_recovery_code":
    "Ese código de recuperación no abre tus registros. Revísalo e inténtalo de nuevo.",
  "privateGiving.error.invalid_recovery_code":
    "No coincide con el código de recuperación. Revísalo e inténtalo de nuevo.",
  "privateGiving.error.vault_missing":
    "Tus registros privados aún no están configurados.",
  "privateGiving.error.vault_locked":
    "Tus registros están bloqueados. Introduce tu código de recuperación para abrirlos.",
  "privateGiving.error.vault_changed":
    "Tu clave se cambió en otro dispositivo. Recarga la página y desbloquea con tu código de recuperación actual.",
  "privateGiving.error.record_unreadable": "No se pudo abrir este registro.",
  "privateGiving.error.record_invalid":
    "Algunos campos no son válidos. Revisa los mensajes resaltados.",
  "privateGiving.error.backup_invalid":
    "Este no es un archivo de copia de seguridad de registros privados de donaciones de Give Protocol.",
  "privateGiving.error.file_too_large": "Este archivo supera los 10 MB.",
  "privateGiving.error.file_unreadable":
    "Este tipo de archivo no se puede abrir aquí.",
  "privateGiving.error.lookup_failed":
    "No se pudo consultar la lista de organizaciones benéficas en este momento. Inténtalo de nuevo más tarde.",
  "privateGiving.error.storage_failed": "No ha funcionado. Inténtalo de nuevo.",
  "privateGiving.error.jev_unavailable":
    "El asistente de recibos no está disponible en este momento. Aún puedes introducir o editar cualquier campo a mano.",
  "privateGiving.error.jev_rate_limited":
    "Demasiadas solicitudes al asistente de recibos en poco tiempo. Espera unos minutos o introduce los datos a mano.",

  "privateGiving.jev.callout":
    "¿Necesitas ayuda para completar campos vacíos? Revisa una copia redactada de este recibo antes de decidir si enviarla.",
  "privateGiving.jev.openButton": "Ayuda adicional (texto redactado)",
  "privateGiving.jev.title": "Revisar recibo redactado antes de enviarlo",
  "privateGiving.jev.redactionExplain":
    "Tu navegador eliminó los datos personales detectados ({{count}} elemento(s): nombres, correos, direcciones, teléfonos, dígitos de tarjeta, enlaces y números de recibo). Revisa el texto exacto a continuación y borra cualquier otro dato que no quieras enviar.",
  "privateGiving.jev.previewLabel": "Texto redactado exacto que se enviará",
  "privateGiving.jev.transferNotice":
    "Solo el texto redactado anterior se envía a través de nuestro relé sin registros (sin tu ID de usuario, dirección IP ni datos de cuenta) a nuestro encargado TypeSafe (Jev) para sugerir campos en borrador. Los nombres de organizaciones restantes aún pueden reflejar creencias o afiliaciones sensibles, y el texto puede procesarse fuera del EEE y del Reino Unido (incluidos EE. UU., la UE o Asia-Pacífico).",
  "privateGiving.jev.consentCheckbox":
    "He revisado el texto redactado anterior y doy mi consentimiento explícito para enviarlo a TypeSafe (incluido su procesamiento fuera del EEE y del Reino Unido) para sugerir campos de este recibo.",
  "privateGiving.jev.sendButton": "Aprobar y enviar texto redactado",
  "privateGiving.jev.sending": "Comprobando…",
  "privateGiving.jev.appliedCount":
    "Se sugirieron {{count}} campo(s) vacío(s) a partir del texto redactado. Revisa todos los campos resaltados antes de guardar.",
  "privateGiving.jev.nothingNew":
    "No se encontraron detalles claros adicionales en el texto redactado.",
} as const;

export default privateGivingEs;
