# Hướng dẫn sử dụng

## Chạy và dừng

| | File exe | Mã nguồn |
|---|---|---|
| Chạy | Nhấp đúp `IDE-Manager.exe` | `npm start` |
| Dừng | Đóng cửa sổ console | `Ctrl+C` |
| Chỉ mở cho máy này | `IDE-Manager.exe --local` | `npm start -- --local` |

Cửa sổ console hiện địa chỉ truy cập và mã xác nhận. Chạy lần nữa khi ứng dụng đang chạy thì chỉ mở lại bảng.

## Bảng hiển thị gì

Dải màu trên cùng cho biết tình trạng chung: **vàng** là có session chờ bạn, **xanh dương** là đang chạy, **xanh lá** là tất cả đang rảnh. Biểu tượng của tab trình duyệt đổi màu theo.

| Mục | Ý nghĩa |
|---|---|
| Hạn mức | Phần trăm đã dùng của từng hạn mức gói thuê bao và giờ đặt lại, tách theo từng AI. Của Claude cập nhật mỗi 3 phút; của Codex là số ở lần Codex trả lời gần nhất. Gemini CLI không lưu hạn mức nên không có. |
| Nhãn AI | Claude, Codex hay Gemini. Nhãn và hàng nút lọc theo AI chỉ hiện khi trên bảng có từ hai AI trở lên. |
| Trạng thái | **Chờ bạn** (đang chờ duyệt quyền hoặc trả lời), **Đang chạy**, **Xong lượt** (rảnh, nhận được việc tiếp). Kèm thời gian đã ở trạng thái đó. |
| Thứ tự | Session chờ bạn nằm trên cùng, rồi tới session đang chạy, rồi các session còn lại. Session đã đóng rời bảng ngay, trừ Gemini (xem [giới hạn](#giới-hạn-đã-biết)). |
| Nội dung mỗi dòng | Yêu cầu gần nhất. Bên dưới là tool đang chạy (khi bận) hoặc dòng đầu của câu trả lời cuối (khi xong). |
| Context | Số token model phải đọc lại ở mỗi lượt gọi, so với cửa sổ của model. Từ 70% có cảnh báo, từ 90% là gần đầy. |
| Token ra / Token vào | Cộng dồn cả session, gồm subagent. Token vào phần lớn là đọc từ cache. |

Bấm vào một session để xem chi tiết: yêu cầu và câu trả lời gần nhất, subagent, token theo từng loại, PID, đường dẫn transcript. Trên điện thoại, phần chi tiết mở toàn màn hình.

## Thông báo

Thông báo Windows hiện ra khi một session chuyển sang **Chờ bạn**, hoặc khi một lượt chạy từ 20 giây trở lên kết thúc. Bấm vào thông báo để mở bảng ở đúng session đó. Bật, tắt, thử thông báo và đổi giao diện sáng/tối trong **Cài đặt**.

Thông báo hiện dưới tên "Windows PowerShell". Nếu bấm **Gửi thông báo thử** mà không thấy gì, kiểm tra chế độ Không làm phiền (Do not disturb) và quyền thông báo của Windows PowerShell trong phần cài đặt của Windows.

## Mở từ máy khác cùng mạng

Điện thoại và máy tính cùng mạng mở được bảng ở địa chỉ dạng `http://192.168.1.12:4680`. Địa chỉ đúng hiện trong cửa sổ console và ở nút **Mở từ máy khác** trên bảng.

- **Mã xác nhận.** Máy khác phải nhập mã 6 số mới xem được bảng. Mã hiện ở cùng hai chỗ đó, và chỉ hiện trên máy đang chạy; máy này mở `http://127.0.0.1:4680` thì không cần mã.
- **Nhập một lần.** Máy đã nhập đúng được nhớ 30 ngày, kể cả khi IDE Manager khởi động lại. Mã thì đổi mỗi lần khởi động, nên máy mới phải xem mã hiện tại.
- **Ngắt các máy đã vào.** Bấm **Mở từ máy khác** ▸ **Đổi mã và ngắt các máy đã vào**. Máy đang xem bảng bị đưa về trang nhập mã ngay.
- **Nhập sai.** Sai 5 lần thì tạm khoá nhập mã 1 phút, mỗi lần sai tiếp theo khoá lâu gấp đôi, tối đa 1 giờ. Khoá này chung cho mọi máy; máy đã vào không bị ảnh hưởng. Đổi mã thì hết khoá.
- **Mã không mã hoá đường truyền.** Bảng chạy qua `http`, nên người nghe lén được mạng vẫn có thể đọc nội dung. Khi dùng Wi-Fi công cộng hãy chạy với `--local`.

## Xử lý sự cố

**Windows chặn file exe ("Windows protected your PC").** File chưa có chữ ký số. Bấm **More info** ▸ **Run anyway**, hoặc chạy từ mã nguồn.

**Máy khác không vào được bảng.**
- Lần đầu chạy, Windows hỏi có cho phép truy cập mạng không: chọn **Allow access** (Cho phép). Nếu lỡ bấm Cancel, mở "Allow an app through Windows Firewall" và đánh dấu lại cho `IDE-Manager.exe` (có thể hiện dưới tên "Node.js JavaScript Runtime").
- Kiểm tra hai máy có cùng Wi-Fi không. Mạng khách (guest) thường chặn các máy thấy nhau.

**Cổng 4680 đang bị chương trình khác dùng.** Đổi cổng bằng `--port 4681`, hoặc đặt `port` trong [`monitor.config.json`](configuration.md).

**Không thấy session Claude Code nào.** Chạy `claude agents --json` trong terminal. Nếu báo không tìm thấy lệnh, thêm `claude` vào PATH hoặc đặt đường dẫn đầy đủ vào `claudeCommand` trong [cấu hình](configuration.md).

**`npm start` báo lỗi ngay khi chạy.** Kiểm tra `node --version`; cần từ 22.18 trở lên.

## Giới hạn đã biết

- Chưa giao việc cho session được; đó là bước tiếp theo trong lộ trình.
- Phần đọc file session của các AI dựa vào định dạng nội bộ, có thể hỏng khi chúng ra bản mới. Với Claude Code, chỉ số token và nội dung bị ảnh hưởng, trạng thái thì không. Với Codex và Gemini, trạng thái cũng bị ảnh hưởng.
- Phần Codex và Gemini mới được kiểm tra bằng cách phát lại file session thật, chưa kiểm tra kỹ với session đang mở. Nếu thấy sai, hãy [báo lỗi](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose).
- **Codex chờ duyệt lệnh** chỉ là phỏng đoán: Codex không ghi yêu cầu duyệt ra file. Khi một lệnh xin thêm quyền đứng yên từ 5 giây, dòng đó ghi chú là có thể đang chờ bạn duyệt, còn trạng thái vẫn là Đang chạy và không có thông báo. Câu hỏi Codex đặt cho bạn thì hiện đúng là Chờ bạn.
- **Trạng thái Gemini** là suy ra, vì Gemini CLI không cho biết session nào đang mở. "Xong lượt" báo trễ khoảng 8 giây; tool đang chạy và đang chờ duyệt quyền trông giống nhau; đóng Gemini thì session chỉ rời bảng sau 30 phút im lặng (đổi được bằng `geminiQuietMinutes`).
- Chỉ hiện session Claude và Codex còn mở khi ứng dụng đang chạy. Session đóng trước đó không hiện.
- Thông báo chỉ có trên Windows.
- Phần trăm context tính theo cửa sổ của model, không phải ngưỡng tự nén (auto-compact) của Claude Code. Model chưa có trong bảng của ứng dụng thì chỉ hiện số token.
- Câu trả lời trong phần chi tiết là văn bản thô, chưa dựng Markdown.
