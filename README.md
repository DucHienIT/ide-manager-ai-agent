[Tiếng Việt] | [[English](README.en.md)]

# IDE Manager

### Một bảng để theo dõi mọi AI agent đang chạy trên máy bạn: Claude Code, Codex và Gemini CLI

[![CI](https://github.com/DucHienIT/ide-manager-ai-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/DucHienIT/ide-manager-ai-agent/actions/workflows/ci.yml)
[![Bản phát hành](https://img.shields.io/github/v/release/DucHienIT/ide-manager-ai-agent?label=release)](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest)
[![Giấy phép MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img alt="Bảng IDE Manager: một session đang chờ duyệt quyền, hai session đang chạy, cùng hạn mức và chi tiết của session được chọn" src="docs/images/dashboard-light.png">
</picture>

<table>
<tr>
<td align="center" width="25%"><h3>3</h3>AI trên cùng một bảng<br><sub>Claude Code, Codex, Gemini CLI</sub></td>
<td align="center" width="25%"><h3>1 file</h3>tải về, nhấp đúp là chạy<br><sub>không cần cài đặt</sub></td>
<td align="center" width="25%"><h3>~0,3 giây</h3>để bảng đổi theo trạng thái<br><sub>với Claude Code</sub></td>
<td align="center" width="25%"><h3>0</h3>quảng cáo, thu thập dữ liệu<br><sub>mọi thứ nằm trên máy bạn</sub></td>
</tr>
</table>

Mở vài AI agent cùng lúc thì rất dễ quên: cái nào đã xong, cái nào đang đứng chờ bạn bấm duyệt? IDE Manager gom hết về một chỗ và báo khi đến lượt bạn.

- 🟡 **Biết ngay session nào cần bạn.** Dải màu lớn trên cùng: vàng là có session chờ bạn, xanh dương là đang chạy, xanh lá là tất cả đang rảnh.
- 🔔 **Thông báo Windows** khi một session xong việc hoặc chờ bạn. Bấm vào là mở đúng session đó.
- 📊 **Token, context và hạn mức gói thuê bao**, có cảnh báo khi context gần đầy.
- 📱 **Xem từ điện thoại** cùng mạng Wi-Fi, bảo vệ bằng mã 6 số.
- 🔒 **Chỉ đọc.** Không ghi gì vào session hay cấu hình của các AI, không đọc file đăng nhập của chúng.

## 🚀 Tải về

| | Dành cho | Cách dùng |
|---|---|---|
| 📦 **File exe** | Muốn dùng ngay trên Windows | [⬇ **Tải IDE-Manager.exe**](https://github.com/DucHienIT/ide-manager-ai-agent/releases/latest/download/IDE-Manager.exe) (khoảng 85 MB), rồi nhấp đúp |
| 💻 **Mã nguồn** | Muốn đọc hoặc sửa mã | Xem ngay bên dưới |

Trình duyệt tự mở bảng, và AI nào đã dùng trên máy thì tự hiện. Đóng cửa sổ console để dừng. Riêng Claude Code cần có lệnh `claude` trong PATH.

> [!NOTE]
> File exe chưa có chữ ký số, nên Windows có thể hiện "Windows protected your PC". Bấm **More info** ▸ **Run anyway** để chạy. Chỉ tải ở trang [Releases](https://github.com/DucHienIT/ide-manager-ai-agent/releases) của repo này.

**Chạy từ mã nguồn.** Cần [Node.js](https://nodejs.org) 22.18 trở lên. Không cần `npm install`, vì ứng dụng không dùng thư viện ngoài khi chạy.

```
git clone https://github.com/DucHienIT/ide-manager-ai-agent.git
cd ide-manager-ai-agent
npm start
```

## 🤖 Hỗ trợ từng AI tới đâu

| | Claude Code | Codex | Gemini CLI |
|---|---|---|---|
| **Đang chạy / xong lượt** | ✅ | ✅ | ✅ trễ khoảng 8 giây |
| **Báo khi chờ duyệt quyền** | ✅ | ⚠️ chỉ phỏng đoán, không thông báo | ❌ |
| **Token và context** | ✅ | ✅ | ✅ |
| **Hạn mức** | ✅ | ✅ | ❌ |
| **Đã kiểm tra với bản** | 2.1.358 | 0.180 | 0.50 |

Codex và Gemini CLI không cho biết hết trạng thái của chúng, nên có chỗ ứng dụng phải suy ra. Chi tiết ở phần [giới hạn đã biết](docs/usage.md#giới-hạn-đã-biết).

## ❓ Hỏi đáp

<details>
<summary>Dữ liệu của tôi có bị gửi đi đâu không?</summary>

Không. Ứng dụng đọc file session và gọi lệnh `claude` ngay trên máy bạn, rồi hiện lên một trang web cũng chạy trên máy bạn. Không có máy chủ, tài khoản hay thu thập số liệu.

</details>

<details>
<summary>Nó có tốn token hay hạn mức của tôi không?</summary>

Không. Ứng dụng không gửi yêu cầu nào tới model. Hạn mức của Claude lấy bằng lệnh `/usage` có sẵn của Claude Code; hạn mức của Codex đọc từ file session.

</details>

<details>
<summary>Người khác cùng Wi-Fi có xem được bảng của tôi không?</summary>

Chỉ khi họ có mã 6 số đang hiện trên máy bạn. Bảng chạy qua `http` không mã hoá, nên trên mạng công cộng hãy tắt hẳn việc mở từ máy khác bằng `--local`:

```
IDE-Manager.exe --local
npm start -- --local
```

Xem thêm [chính sách bảo mật](SECURITY.md).

</details>

<details>
<summary>Làm sao mở bảng trên điện thoại?</summary>

Bấm **Mở từ máy khác** trên bảng, mở địa chỉ hiện ra trên điện thoại rồi nhập mã. Nếu không vào được, xem [xử lý sự cố](docs/usage.md#xử-lý-sự-cố).

</details>

<details>
<summary>Có chạy được trên macOS hay Linux không?</summary>

Chưa kiểm tra. Ứng dụng được làm và thử trên Windows 11. Mã nguồn có thể chạy trên macOS và Linux, nhưng thông báo và cách nhận biết session Codex đang mở chỉ hoạt động đúng trên Windows.

</details>

<details>
<summary>Có giao việc cho AI từ bảng được không?</summary>

Chưa. Bản hiện tại chỉ theo dõi. Lộ trình:

1. ✅ Theo dõi chỉ đọc
2. Hàng đợi việc, và giao việc cho các session do ứng dụng tự mở
3. Vỏ IDE: terminal nhúng, xem diff

</details>

<details>
<summary>Tôi muốn thêm một AI khác thì làm thế nào?</summary>

Mỗi AI là một lớp riêng theo cùng một giao diện. [Tài liệu kiến trúc](docs/architecture.md#thêm-một-ai-khác) có hướng dẫn từng bước, và pull request luôn được hoan nghênh.

</details>

## 📚 Tài liệu

- [Hướng dẫn sử dụng](docs/usage.md): ý nghĩa từng mục trên bảng, mở từ máy khác, xử lý sự cố
- [Cấu hình](docs/configuration.md): đổi cổng, ẩn bớt AI, chỉnh thông báo
- [Kiến trúc](docs/architecture.md): dữ liệu lấy từ đâu, cấu trúc mã
- [Nhật ký thay đổi](CHANGELOG.md)

## 🙌 Đóng góp

Gặp lỗi hay có ý tưởng? [Mở issue](https://github.com/DucHienIT/ide-manager-ai-agent/issues/new/choose). Muốn sửa mã thì đọc [CONTRIBUTING.md](CONTRIBUTING.md) trước. Nếu thấy ứng dụng có ích, một ⭐ giúp nhiều người biết tới nó hơn.

## Giấy phép

[MIT](LICENSE). Font Be Vietnam Pro đi kèm dùng [SIL Open Font License 1.1](public/fonts/LICENSE.txt).

IDE Manager là dự án độc lập, không thuộc và không được bảo trợ bởi Anthropic, OpenAI hay Google. Claude, Codex và Gemini là nhãn hiệu của các chủ sở hữu tương ứng.
