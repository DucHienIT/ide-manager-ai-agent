# Đóng góp cho IDE Manager

Cảm ơn bạn đã quan tâm! Issues and pull requests in English are welcome too.

Khi tham gia, bạn đồng ý tuân theo [Quy tắc ứng xử](CODE_OF_CONDUCT.md). Lỗ hổng bảo mật thì báo riêng theo [SECURITY.md](SECURITY.md), đừng mở issue công khai.

## Báo lỗi và đề xuất

[Mở issue](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose) và điền theo mẫu. Với thay đổi lớn, hãy mở issue trao đổi trước khi viết mã.

Ảnh chụp bảng, log và file session thường chứa prompt, đường dẫn và mã nguồn của bạn. Hãy che hoặc thay bằng dữ liệu giả trước khi gửi.

## Chuẩn bị môi trường

Cần Node.js 22.18 trở lên.

```
git clone https://github.com/DucHienIT/ide-manager-ai-agent.git
cd ide-manager-ai-agent
npm ci               # công cụ phát triển: TypeScript, esbuild
npm run serve        # chạy, không mở trình duyệt
npm test             # test đơn vị
npm run typecheck    # kiểm tra kiểu
```

Node chạy thẳng file TypeScript nên không có bước build. Sửa trong `src/` thì khởi động lại; sửa trong `public/` thì chỉ cần tải lại trang. Xem [kiến trúc](docs/architecture.md) để biết phần nào nằm ở đâu và cách thêm một AI mới.

## Quy ước

- Mã và chú thích viết bằng tiếng Anh; chữ trên giao diện viết bằng tiếng Việt.
- Không thêm thư viện chạy kèm (`dependencies`). Ứng dụng phải chạy được ngay sau khi clone.
- Chỉ đọc dữ liệu của các AI, không ghi vào thư mục của chúng và không đọc file đăng nhập.
- Tên session, prompt và câu trả lời là văn bản không tin cậy: đưa lên trang bằng `textContent`, không dùng `innerHTML`.
- Sửa lỗi thì kèm một test tái hiện lỗi đó.

## Gửi pull request

1. Fork repo và tạo nhánh từ `main`.
2. Giữ mỗi pull request cho một thay đổi.
3. Chạy `npm run typecheck` và `npm test`. CI chạy lại hai lệnh này trên Windows.
4. Nếu người dùng thấy được thay đổi, ghi vào mục "Chưa phát hành" của `CHANGELOG.md`.

## Phát hành (dành cho người duy trì)

1. Đổi `version` bằng `npm version <bản mới> --no-git-tag-version`, và chuyển mục "Chưa phát hành" trong `CHANGELOG.md` thành bản mới.
2. Commit, rồi chạy `npm run build:exe` để tạo `dist/IDE-Manager.exe` từ đúng commit đó.
3. Chạy thử file exe.
4. Tạo bản phát hành trên GitHub với tag `v<bản mới>`, đính kèm file exe và giấy phép của bản Node.js đã đóng gói.

Không commit file exe vào repo.
