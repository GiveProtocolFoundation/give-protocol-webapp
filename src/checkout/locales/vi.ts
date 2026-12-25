import type { CheckoutMessages } from "./en";

export const vi: CheckoutMessages = {
  "checkout.title": "Hoàn tất khoản quyên góp",
  "checkout.closed": "Trang này chưa nhận quyên góp.",
  "checkout.notCharged": "Bạn chưa bị trừ tiền.",
  "checkout.back": "Quay lại Give Protocol",
  "checkout.giftTo": "Khoản quyên góp của bạn cho {{charity}}",
  "checkout.frequency": "Tần suất",
  "checkout.frequency.once": "Một lần",
  "checkout.frequency.monthly": "Hàng tháng",
  "checkout.amount": "Số tiền quyên góp",
  "checkout.currency": "Loại tiền tệ",
  "checkout.coverFees": "Thêm {{amount}} để giúp trang trải chi phí xử lý",
  "checkout.total": "Tổng cộng",
  "checkout.name": "Họ và tên",
  "checkout.email": "Email nhận biên nhận",
  "checkout.age": "Tôi xác nhận tôi từ 16 tuổi trở lên.",
  "checkout.consent":
    "Tôi hiểu rằng hồ sơ quyên góp của tôi liên kết tôi với {{charity}}. Trong trường hợp điều này có thể cho thấy sự liên kết tôn giáo, chính trị hoặc triết học, tôi đồng ý rõ ràng cho Give Protocol xử lý hồ sơ này để hoàn tất và quản lý khoản quyên góp của tôi.",
  "checkout.privacy": "Chính sách quyền riêng tư",
  "checkout.oneTime":
    "Đây là khoản thanh toán một lần. Thẻ của bạn không được lưu.",
  "checkout.monthly.agree":
    "Tôi đồng ý để Give Protocol thu {{amount}} hôm nay và sau đó thu vào ngày này mỗi tháng cho đến khi tôi hủy. Ở những tháng ngắn hơn, khoản tiền được thu vào ngày cuối tháng.",
  "checkout.monthly.saved":
    "PayPal lưu phương thức thanh toán của bạn cho các khoản thanh toán hàng tháng. Give Protocol không bao giờ thấy số thẻ của bạn.",
  "checkout.card.number": "Số thẻ",
  "checkout.card.expiry": "Ngày hết hạn",
  "checkout.card.cvv": "Mã bảo mật",
  "checkout.card.postalCode": "Mã bưu chính thanh toán (không bắt buộc)",
  "checkout.card.incomplete":
    "Hãy kiểm tra số thẻ, ngày hết hạn và mã bảo mật.",
  "checkout.payCard": "Quyên góp bằng thẻ",
  "checkout.payCardAmount": "Quyên góp {{amount}} bằng thẻ",
  "checkout.payCardMonthly": "Quyên góp {{amount}} hàng tháng bằng thẻ",
  "checkout.methods.loading": "Đang tải các phương thức thanh toán…",
  "checkout.methods.failed":
    "Không thể tải các phương thức thanh toán. Hãy kiểm tra kết nối và trình chặn quảng cáo của bạn.",
  "checkout.methods.none":
    "Không có phương thức thanh toán nào cho loại tiền tệ này. Vui lòng chọn loại khác.",
  "checkout.methods.orCard": "Hoặc thanh toán bằng thẻ",
  "checkout.tryAgain": "Thử lại",
  "checkout.loading": "Đang tải…",
  "checkout.busy":
    "Chúng tôi đang xử lý khoản thanh toán của bạn. Vui lòng giữ trang này mở.",
  "checkout.error.amount":
    "Nhập số tiền ít nhất {{minimum}}, không dùng dấu phân cách hàng nghìn.",
  "checkout.error.name": "Nhập họ và tên của bạn.",
  "checkout.error.email": "Nhập địa chỉ email hợp lệ.",
  "checkout.error.consent": "Vui lòng đánh dấu cả hai ô để tiếp tục.",
  "checkout.error.monthly":
    "Vui lòng đồng ý với các khoản thanh toán hàng tháng để tiếp tục.",
  "checkout.problem.cancelled": "Khoản thanh toán đã bị hủy.",
  "checkout.problem.declined":
    "Khoản thanh toán bị từ chối. Vui lòng thử lại hoặc dùng phương thức thanh toán khác.",
  "checkout.problem.authentication":
    "Ngân hàng của bạn không thể xác nhận khoản thanh toán. Vui lòng thử lại hoặc dùng phương thức thanh toán khác.",
  "checkout.problem.expired":
    "Trang thanh toán này đã hết hạn. Vui lòng bắt đầu lại.",
  "checkout.problem.session":
    "Phiên đăng nhập của bạn đã hết hạn. Vui lòng đăng nhập lại vào Give Protocol.",
  "checkout.problem.tooMany":
    "Quá nhiều lần thử. Vui lòng đợi vài phút rồi thử lại.",
  "checkout.problem.start": "Không thể bắt đầu thanh toán. Vui lòng thử lại.",
  "checkout.done.title": "Cảm ơn bạn đã quyên góp",
  "checkout.done.received":
    "Chúng tôi đã nhận được khoản thanh toán {{amount}} của bạn cho {{charity}}.",
  "checkout.done.receipt": "Chúng tôi sẽ gửi biên nhận cho bạn qua email.",
  "checkout.done.monthly":
    "Khoản quyên góp hàng tháng của bạn đã được thiết lập. Lần thanh toán tiếp theo là {{date}}.",
  "checkout.done.monthlyPending":
    "Chúng tôi vẫn đang thiết lập khoản quyên góp hàng tháng của bạn. Bạn không cần làm gì.",
  "checkout.failed.title": "Khoản quyên góp của bạn chưa hoàn tất",
  "checkout.pending.title": "Chúng tôi đang xác nhận khoản thanh toán của bạn",
  "checkout.pending.text":
    "Vui lòng không thanh toán lại. Khoản thanh toán của bạn có thể đã thành công, nhưng chúng tôi chưa có kết quả cuối cùng. Nếu thành công, chúng tôi sẽ gửi biên nhận cho bạn qua email.",
  "checkout.pending.check": "Kiểm tra lại",
  "checkout.unknown.title": "Không tìm thấy khoản thanh toán này",
  "checkout.unknown.text":
    "Trình duyệt này không có thông tin về khoản thanh toán này. Nếu bạn vừa quyên góp vài phút trước, hãy chờ biên nhận qua email trước khi thanh toán lại. Nếu không nhận được biên nhận, hãy liên hệ với chúng tôi.",
  "checkout.charity.missing":
    "Liên kết này không nêu tổ chức từ thiện nào mà chúng tôi biết. Vui lòng quay lại và chọn một tổ chức từ thiện.",
  "checkout.charity.failed":
    "Không thể tải thông tin tổ chức từ thiện. Hãy kiểm tra kết nối của bạn.",
};
