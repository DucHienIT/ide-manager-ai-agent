# Chính sách bảo mật

## Báo lỗ hổng

Đừng mở issue công khai. Hãy [gửi báo cáo riêng qua GitHub](https://github.com/DucHienIT/ide-manager-ai-agent/security/advisories/new); chỉ người duy trì đọc được. Reports in English are welcome.

Hãy ghi rõ phiên bản, cách tái hiện và ảnh hưởng. Bản vá chỉ được làm cho phiên bản mới nhất.

## Ứng dụng bảo vệ những gì

Bảng hiển thị prompt, câu trả lời và đường dẫn trong các session của bạn, nên ai mở được bảng là đọc được những thứ đó.

- **Máy đang chạy** mở bảng qua `127.0.0.1` không cần mã. Mọi tài khoản và chương trình trên máy đó đều mở được.
- **Máy khác cùng mạng** phải nhập mã 6 số. Mã đổi mỗi lần khởi động; nhập sai nhiều lần thì bị khoá tạm, tối đa 1 giờ. Máy đã nhập đúng được nhớ 30 ngày, hoặc tới khi bạn bấm **Đổi mã và ngắt các máy đã vào**.
- **Trang web lạ** không đọc được bảng: ứng dụng từ chối yêu cầu có `Host` hoặc `Origin` không phải của nó.
- **Dữ liệu của các AI** chỉ được đọc, không bị sửa. Ứng dụng không đọc file đăng nhập của chúng, không thu thập số liệu sử dụng và không gửi dữ liệu đi nơi khác.

## Những gì nằm ngoài phạm vi

- Bảng chạy qua `http`, không mã hoá. Người nghe lén được mạng có thể đọc nội dung và cookie. Trên mạng không tin cậy, hãy chạy với `--local`.
- Đừng mở cổng của ứng dụng ra Internet. Mã 6 số được thiết kế cho mạng nội bộ.
- File exe chưa có chữ ký số. Chỉ tải ở trang [Releases](https://github.com/DucHienIT/ide-manager-ai-agent/releases) của repo này.
