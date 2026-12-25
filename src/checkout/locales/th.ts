import type { CheckoutMessages } from "./en";

export const th: CheckoutMessages = {
  "checkout.title": "ทำการบริจาคให้เสร็จสมบูรณ์",
  "checkout.closed": "หน้านี้ยังไม่เปิดรับบริจาค",
  "checkout.notCharged": "ยังไม่มีการเรียกเก็บเงินจากคุณ",
  "checkout.back": "กลับไปที่ Give Protocol",
  "checkout.giftTo": "การบริจาคของคุณให้ {{charity}}",
  "checkout.frequency": "ความถี่",
  "checkout.frequency.once": "ครั้งเดียว",
  "checkout.frequency.monthly": "ทุกเดือน",
  "checkout.amount": "จำนวนเงินบริจาค",
  "checkout.currency": "สกุลเงิน",
  "checkout.coverFees": "เพิ่ม {{amount}} เพื่อช่วยค่าใช้จ่ายในการดำเนินการ",
  "checkout.total": "รวมทั้งหมด",
  "checkout.name": "ชื่อเต็ม",
  "checkout.email": "อีเมลสำหรับรับใบเสร็จ",
  "checkout.age": "ข้าพเจ้ายืนยันว่าข้าพเจ้ามีอายุ 16 ปีขึ้นไป",
  "checkout.consent":
    "ข้าพเจ้าเข้าใจว่าบันทึกการบริจาคของข้าพเจ้าเชื่อมโยงข้าพเจ้ากับ {{charity}} ในกรณีที่สิ่งนี้อาจบ่งชี้ถึงความเกี่ยวข้องทางศาสนา การเมือง หรือปรัชญา ข้าพเจ้ายินยอมอย่างชัดแจ้งให้ Give Protocol ประมวลผลบันทึกนี้เพื่อดำเนินการและจัดการการบริจาคของข้าพเจ้าให้เสร็จสมบูรณ์",
  "checkout.privacy": "นโยบายความเป็นส่วนตัว",
  "checkout.oneTime": "นี่เป็นการชำระเงินครั้งเดียว เราไม่บันทึกบัตรของคุณ",
  "checkout.monthly.agree":
    "ฉันยินยอมให้ Give Protocol เรียกเก็บเงิน {{amount}} วันนี้ และหลังจากนั้นทุกเดือนในวันเดียวกันนี้จนกว่าฉันจะยกเลิก เดือนที่ไม่มีวันดังกล่าวจะเรียกเก็บในวันสุดท้ายของเดือน",
  "checkout.monthly.saved":
    "PayPal จะบันทึกวิธีการชำระเงินของคุณไว้สำหรับการชำระรายเดือน Give Protocol จะไม่เห็นหมายเลขบัตรของคุณ",
  "checkout.card.number": "หมายเลขบัตร",
  "checkout.card.expiry": "วันหมดอายุ",
  "checkout.card.cvv": "รหัสความปลอดภัย",
  "checkout.card.postalCode": "รหัสไปรษณีย์สำหรับเรียกเก็บเงิน (ไม่บังคับ)",
  "checkout.card.incomplete": "ตรวจสอบหมายเลขบัตร วันหมดอายุ และรหัสความปลอดภัย",
  "checkout.payCard": "บริจาคด้วยบัตร",
  "checkout.payCardAmount": "บริจาค {{amount}} ด้วยบัตร",
  "checkout.payCardMonthly": "บริจาค {{amount}} ทุกเดือนด้วยบัตร",
  "checkout.methods.loading": "กำลังโหลดวิธีการชำระเงิน…",
  "checkout.methods.failed":
    "โหลดวิธีการชำระเงินไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อและโปรแกรมบล็อกโฆษณา",
  "checkout.methods.none": "ไม่มีวิธีการชำระเงินสำหรับสกุลเงินนี้ โปรดเลือกสกุลเงินอื่น",
  "checkout.methods.orCard": "หรือชำระด้วยบัตร",
  "checkout.tryAgain": "ลองอีกครั้ง",
  "checkout.loading": "กำลังโหลด…",
  "checkout.busy": "กำลังดำเนินการชำระเงินของคุณ โปรดเปิดหน้านี้ไว้",
  "checkout.error.amount":
    "ป้อนจำนวนเงินอย่างน้อย {{minimum}} โดยไม่ใส่เครื่องหมายคั่นหลักพัน",
  "checkout.error.name": "ป้อนชื่อเต็มของคุณ",
  "checkout.error.email": "ป้อนที่อยู่อีเมลที่ถูกต้อง",
  "checkout.error.consent": "โปรดทำเครื่องหมายทั้งสองช่องเพื่อดำเนินการต่อ",
  "checkout.error.monthly": "โปรดยินยอมการชำระเงินรายเดือนเพื่อดำเนินการต่อ",
  "checkout.problem.cancelled": "การชำระเงินถูกยกเลิก",
  "checkout.problem.declined":
    "การชำระเงินถูกปฏิเสธ โปรดลองอีกครั้งหรือใช้วิธีการชำระเงินอื่น",
  "checkout.problem.authentication":
    "ธนาคารของคุณยืนยันการชำระเงินไม่ได้ โปรดลองอีกครั้งหรือใช้วิธีการชำระเงินอื่น",
  "checkout.problem.expired": "หน้าชำระเงินนี้หมดอายุแล้ว โปรดเริ่มใหม่",
  "checkout.problem.session":
    "การเข้าสู่ระบบของคุณหมดอายุแล้ว โปรดเข้าสู่ระบบ Give Protocol อีกครั้ง",
  "checkout.problem.tooMany": "ลองหลายครั้งเกินไป โปรดรอสักครู่แล้วลองอีกครั้ง",
  "checkout.problem.start": "เริ่มการชำระเงินไม่สำเร็จ โปรดลองอีกครั้ง",
  "checkout.done.title": "ขอบคุณสำหรับการบริจาคของคุณ",
  "checkout.done.received":
    "เราได้รับการชำระเงินจำนวน {{amount}} ของคุณสำหรับ {{charity}} แล้ว",
  "checkout.done.receipt": "เราจะส่งใบเสร็จให้คุณทางอีเมล",
  "checkout.done.monthly":
    "ตั้งค่าการบริจาครายเดือนของคุณแล้ว การชำระเงินครั้งถัดไปคือวันที่ {{date}}",
  "checkout.done.monthlyPending":
    "เรากำลังตั้งค่าการบริจาครายเดือนของคุณ คุณไม่ต้องดำเนินการใด ๆ",
  "checkout.failed.title": "การบริจาคของคุณยังไม่เสร็จสมบูรณ์",
  "checkout.pending.title": "เรากำลังยืนยันการชำระเงินของคุณ",
  "checkout.pending.text":
    "โปรดอย่าชำระเงินซ้ำ การชำระเงินของคุณอาจสำเร็จแล้ว แต่เรายังไม่ได้รับผลสุดท้าย หากสำเร็จ เราจะส่งใบเสร็จให้คุณทางอีเมล",
  "checkout.pending.check": "ตรวจสอบอีกครั้ง",
  "checkout.unknown.title": "ไม่พบการชำระเงินนี้",
  "checkout.unknown.text":
    "เบราว์เซอร์นี้ไม่มีบันทึกการชำระเงินนี้ หากคุณเพิ่งบริจาคเมื่อไม่กี่นาทีที่ผ่านมา โปรดรอใบเสร็จทางอีเมลก่อนชำระเงินอีกครั้ง หากไม่ได้รับใบเสร็จ โปรดติดต่อเรา",
  "checkout.charity.missing":
    "ลิงก์นี้ไม่ได้ระบุองค์กรการกุศลที่เรารู้จัก โปรดย้อนกลับไปเลือกองค์กรการกุศล",
  "checkout.charity.failed": "โหลดข้อมูลองค์กรการกุศลไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อ",
};
