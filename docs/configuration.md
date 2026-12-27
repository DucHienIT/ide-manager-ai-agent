# Cấu hình

Ứng dụng chạy được ngay mà không cần cấu hình. Khi một giá trị được đặt ở nhiều nơi, thứ tự ưu tiên là: tham số dòng lệnh, biến môi trường `PORT`, `monitor.config.json`, giá trị mặc định.

## Tham số dòng lệnh

Dùng được cho cả `IDE-Manager.exe` lẫn `npm start -- ...`:

| Tham số | Tác dụng |
|---|---|
| `--port 4681` | Đổi cổng |
| `--local` | Chỉ máy này mở được bảng |
| `--lan` | Cho máy cùng mạng mở bảng, kể cả khi file cấu hình đặt `lan` là `false` |
| `--no-open` | Không tự mở trình duyệt |
| `--open` | Tự mở trình duyệt. Đã bật sẵn cho exe và `npm start` |

`npm run serve` giống `npm start` nhưng không mở trình duyệt.

## monitor.config.json

Tạo file này ở thư mục gốc của mã nguồn, hoặc cạnh file exe. Mọi khoá đều tuỳ chọn; dưới đây là giá trị mặc định. Khởi động lại ứng dụng sau khi sửa.

```json
{
  "lan": true,
  "port": 4680,
  "agents": ["claude", "codex", "gemini"],
  "claudeCommand": "claude",
  "listIntervalMs": 5000,
  "quotaIntervalSec": 180,
  "geminiQuietMinutes": 30,
  "notify": { "minBusySeconds": 20, "settleMs": 2500 }
}
```

| Khoá | Ý nghĩa |
|---|---|
| `lan` | Đặt `false` để chỉ máy này mở được bảng. |
| `port` | Cổng của bảng. |
| `agents` | Những AI cần theo dõi. AI chưa từng dùng trên máy thì tự bỏ qua, nên chỉ cần sửa khi muốn ẩn bớt. |
| `claudeCommand` | Lệnh gọi Claude Code. Dùng được đường dẫn đầy đủ. |
| `listIntervalMs` | Khoảng cách giữa hai lần hỏi lại danh sách session, tối thiểu 500. Phần lớn thay đổi trạng thái được phát hiện ngay, không phải đợi khoảng này. |
| `quotaIntervalSec` | Khoảng cách giữa hai lần kiểm tra hạn mức. Đặt `0` để chỉ kiểm tra khi bấm "Làm mới". |
| `geminiQuietMinutes` | Session Gemini im lặng bao lâu thì rời bảng. Chỉ Gemini cần mục này, vì nó không cho biết session nào đã đóng. |
| `notify.minBusySeconds` | Lượt chạy ngắn hơn mức này kết thúc mà không báo. |
| `notify.settleMs` | Session phải rảnh liên tục chừng này mới báo "xong", để không báo nhầm khi nó nhận ngay việc đang chờ trong hàng đợi. |

## Biến môi trường

| Biến | Tác dụng |
|---|---|
| `PORT` | Đổi cổng |
| `CLAUDE_CONFIG_DIR` | Thư mục dữ liệu của Claude Code, mặc định `~/.claude` |
| `CODEX_HOME` | Thư mục dữ liệu của Codex, mặc định `~/.codex` |
| `GEMINI_CLI_HOME` | Thư mục chứa `.gemini`, mặc định là thư mục người dùng |

## Dữ liệu ứng dụng tự lưu

Ứng dụng lưu lựa chọn bật tắt thông báo và khoá ghi nhớ các máy đã nhập mã vào `settings.json`, trong `data/` khi chạy từ mã nguồn, hoặc `%LOCALAPPDATA%\IDE-Manager` khi chạy exe. Xoá file này thì mọi máy phải nhập mã lại.
