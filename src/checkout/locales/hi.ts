import type { CheckoutMessages } from "./en";

export const hi: CheckoutMessages = {
  "checkout.title": "अपना दान पूरा करें",
  "checkout.closed": "यह पेज अभी दान स्वीकार नहीं कर रहा है।",
  "checkout.notCharged": "आपसे कोई शुल्क नहीं लिया गया है।",
  "checkout.back": "Give Protocol पर वापस जाएँ",
  "checkout.giftTo": "{{charity}} को आपका दान",
  "checkout.frequency": "कितनी बार",
  "checkout.frequency.once": "एक बार",
  "checkout.frequency.monthly": "हर महीने",
  "checkout.amount": "दान राशि",
  "checkout.currency": "मुद्रा",
  "checkout.coverFees": "प्रोसेसिंग लागत में मदद के लिए {{amount}} जोड़ें",
  "checkout.total": "कुल",
  "checkout.name": "पूरा नाम",
  "checkout.email": "रसीद के लिए ईमेल",
  "checkout.age": "मैं पुष्टि करता/करती हूँ कि मेरी आयु 16 वर्ष या उससे अधिक है।",
  "checkout.consent":
    "मैं समझता/समझती हूँ कि मेरा दान रिकॉर्ड मुझे {{charity}} से जोड़ता है। जहाँ यह किसी धार्मिक, राजनीतिक या दार्शनिक संबद्धता का संकेत दे सकता है, मैं अपना दान पूरा करने और उसके प्रशासन के लिए Give Protocol द्वारा इस रिकॉर्ड को संसाधित करने के लिए स्पष्ट रूप से सहमति देता/देती हूँ।",
  "checkout.privacy": "गोपनीयता नीति",
  "checkout.oneTime": "यह एक बार का भुगतान है। आपका कार्ड सहेजा नहीं जाता।",
  "checkout.monthly.agree":
    "मैं सहमत हूँ कि Give Protocol आज {{amount}} लेगा और फिर मेरे रद्द करने तक हर महीने इसी तारीख को लेगा। छोटे महीनों में भुगतान आखिरी दिन लिया जाएगा।",
  "checkout.monthly.saved":
    "मासिक भुगतान के लिए PayPal आपका भुगतान का तरीका सहेजता है। Give Protocol आपका कार्ड नंबर कभी नहीं देखता।",
  "checkout.card.number": "कार्ड नंबर",
  "checkout.card.expiry": "समाप्ति तिथि",
  "checkout.card.cvv": "सुरक्षा कोड",
  "checkout.card.postalCode": "बिलिंग पिन कोड (वैकल्पिक)",
  "checkout.card.incomplete": "कार्ड नंबर, समाप्ति तिथि और सुरक्षा कोड जाँचें।",
  "checkout.payCard": "कार्ड से दान करें",
  "checkout.payCardAmount": "कार्ड से {{amount}} दान करें",
  "checkout.payCardMonthly": "कार्ड से हर महीने {{amount}} दान करें",
  "checkout.methods.loading": "भुगतान के विकल्प लोड हो रहे हैं…",
  "checkout.methods.failed":
    "भुगतान के विकल्प लोड नहीं हो सके। अपना कनेक्शन और विज्ञापन अवरोधक जाँचें।",
  "checkout.methods.none":
    "इस मुद्रा के लिए कोई भुगतान विकल्प उपलब्ध नहीं है। कृपया दूसरी मुद्रा चुनें।",
  "checkout.methods.orCard": "या कार्ड से भुगतान करें",
  "checkout.tryAgain": "फिर से कोशिश करें",
  "checkout.loading": "लोड हो रहा है…",
  "checkout.busy": "आपका भुगतान प्रोसेस हो रहा है। कृपया यह पेज खुला रखें।",
  "checkout.error.amount":
    "कम से कम {{minimum}} की राशि बिना हज़ार विभाजक के दर्ज करें।",
  "checkout.error.name": "अपना पूरा नाम दर्ज करें।",
  "checkout.error.email": "मान्य ईमेल पता दर्ज करें।",
  "checkout.error.consent": "आगे बढ़ने के लिए कृपया दोनों बॉक्स चुनें।",
  "checkout.error.monthly":
    "आगे बढ़ने के लिए कृपया मासिक भुगतान के लिए सहमति दें।",
  "checkout.problem.cancelled": "भुगतान रद्द कर दिया गया।",
  "checkout.problem.declined":
    "भुगतान अस्वीकार हो गया। कृपया फिर से कोशिश करें या दूसरा भुगतान तरीका चुनें।",
  "checkout.problem.authentication":
    "आपका बैंक भुगतान की पुष्टि नहीं कर सका। कृपया फिर से कोशिश करें या दूसरा भुगतान तरीका चुनें।",
  "checkout.problem.expired":
    "इस चेकआउट की समय सीमा समाप्त हो गई है। कृपया फिर से शुरू करें।",
  "checkout.problem.session":
    "आपका साइन-इन समाप्त हो गया है। कृपया Give Protocol में फिर से साइन इन करें।",
  "checkout.problem.tooMany":
    "बहुत अधिक प्रयास हुए। कृपया कुछ मिनट रुककर फिर से कोशिश करें।",
  "checkout.problem.start": "भुगतान शुरू नहीं हो सका। कृपया फिर से कोशिश करें।",
  "checkout.done.title": "आपके दान के लिए धन्यवाद",
  "checkout.done.received":
    "हमें {{charity}} के लिए आपका {{amount}} का भुगतान मिल गया है।",
  "checkout.done.receipt": "हम आपकी रसीद ईमेल से भेजेंगे।",
  "checkout.done.monthly":
    "आपका मासिक दान सेट हो गया है। अगला भुगतान {{date}} को होगा।",
  "checkout.done.monthlyPending":
    "हम अभी आपका मासिक दान सेट कर रहे हैं। आपको कुछ करने की ज़रूरत नहीं है।",
  "checkout.failed.title": "आपका दान पूरा नहीं हुआ",
  "checkout.pending.title": "हम आपके भुगतान की पुष्टि कर रहे हैं",
  "checkout.pending.text":
    "कृपया दोबारा भुगतान न करें। हो सकता है आपका भुगतान हो गया हो, लेकिन हमें अभी अंतिम जवाब नहीं मिला है। अगर हो गया है, तो हम आपकी रसीद ईमेल से भेजेंगे।",
  "checkout.pending.check": "फिर से जाँचें",
  "checkout.unknown.title": "हमें यह भुगतान नहीं मिला",
  "checkout.unknown.text":
    "इस ब्राउज़र में इस भुगतान का कोई रिकॉर्ड नहीं है। अगर आपने कुछ मिनट पहले दान किया है, तो दोबारा भुगतान करने से पहले ईमेल में रसीद का इंतज़ार करें। अगर रसीद न आए, तो हमसे संपर्क करें।",
  "checkout.charity.missing":
    "इस लिंक में कोई ऐसी संस्था नहीं है जिसे हम जानते हों। कृपया वापस जाकर एक संस्था चुनें।",
  "checkout.charity.failed": "संस्था की जानकारी लोड नहीं हो सकी। अपना कनेक्शन जाँचें।",
};
