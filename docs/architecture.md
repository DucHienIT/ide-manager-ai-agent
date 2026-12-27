# Kiến trúc

IDE Manager là một server HTTP nhỏ viết bằng TypeScript, chạy thẳng bằng Node.js và không có thư viện ngoài khi chạy. Mỗi AI có một *nguồn* (`AgentSource`) lo việc tìm và đọc session. `Monitor` gộp các nguồn lại, phát hiện chuyển trạng thái, rồi đẩy ảnh chụp mới nhất tới trình duyệt qua server-sent events (SSE).

```mermaid
flowchart LR
  C[Claude Code] --> CS[src/claude]
  X[Codex] --> XS[src/codex]
  G[Gemini CLI] --> GS[src/gemini]
  CS --> M[monitor.ts]
  XS --> M
  GS --> M
  M --> S[server.ts]
  M --> A[alerts.ts]
  S -->|SSE| B[Trình duyệt]
  A --> N[Thông báo Windows]
```

## Dữ liệu lấy từ đâu

| Thông tin | Nguồn | Ghi chú |
|---|---|---|
| Claude: danh sách, trạng thái | `claude agents --json --all` | Cách được tài liệu Claude Code hướng dẫn. Gọi lại mỗi 5 giây, và ngay khi thư mục `~/.claude/sessions` thay đổi, nên trạng thái đổi trên bảng sau khoảng 0,3 giây. |
| Claude: token, context, việc đang làm | `~/.claude/projects/<project>/<session>.jsonl` | Định dạng nội bộ của Claude Code, có thể đổi theo bản phát hành. Chỉ đọc phần mới ghi thêm. |
| Claude: hạn mức | `claude -p /usage --safe-mode ...` | Không tốn token của model. Chạy trong `%TEMP%\ide-manager-quota-probe`. |
| Codex: session đang mở | `~/.codex/thread-writer-locks/` | Trên Windows, Codex khoá một file ở đây suốt thời gian session còn mở. Ứng dụng chỉ thử đọc xem file có đang bị khoá không. |
| Codex: trạng thái, token, context, hạn mức, câu hỏi | `~/.codex/sessions/<năm>/<tháng>/<ngày>/rollout-*.jsonl` | Định dạng nội bộ, đã kiểm tra với bản 0.180. |
| Gemini: mọi thông tin | `~/.gemini/tmp/<project>/chats/session-*.jsonl` | Định dạng nội bộ, đã kiểm tra với bản 0.50. Trạng thái được suy ra từ nội dung file. |
| Cửa sổ context của model | `src/pricing.ts` | Đọc ngày 2026-12-26. File này cũng quy đổi token ra giá API, nhưng bảng không hiện giá. |

## Cấu trúc mã

```
src/server.ts            HTTP, luồng cập nhật trực tiếp (SSE), nối các phần lại
src/config.ts            cấu hình và các giá trị ứng dụng tự lưu
src/network.ts           địa chỉ trong mạng LAN, kiểm tra Host, nhận ra chính máy này
src/access.ts            mã xác nhận cho máy khác, khoá khi nhập sai nhiều lần
src/assets.ts            đọc file giao diện từ public/ hoặc từ trong exe
src/agent.ts             giao diện chung mà mỗi AI phải đáp ứng (AgentSource)
src/monitor.ts           theo dõi session của mọi nguồn, phát hiện chuyển trạng thái
src/alerts.ts            quyết định khi nào báo
src/notify.ts            thông báo Windows
src/pricing.ts           bảng giá và cửa sổ context theo model
src/jsonl.ts             đọc nối tiếp một file JSONL đang được ghi thêm
src/usage.ts             cộng token, bỏ bản ghi trùng
src/claude/              nguồn Claude Code: lệnh `claude`, transcript, subagent
src/codex/               nguồn Codex: tìm session đang mở, đọc rollout, hạn mức
src/gemini/              nguồn Gemini CLI: tìm và đọc file chat
public/                  giao diện (HTML, CSS, JavaScript thuần) và font
scripts/build-exe.ts     đóng gói thành một file exe (Node SEA)
test/                    test đơn vị, chạy bằng node --test
```

## Thêm một AI khác

1. Viết một lớp theo `AgentSource` trong `src/agent.ts`: liệt kê session, trạng thái, chi tiết và hạn mức nếu có. Xem `src/gemini/source.ts` làm mẫu ngắn nhất.
2. Thêm mã của AI đó vào `AGENT_IDS` trong `src/types.ts`; `npm run typecheck` sẽ chỉ ra tên hiển thị trong `src/labels.ts` và dòng tạo nguồn trong `src/server.ts` còn thiếu.
3. Thêm một dòng vào `AGENTS` ở đầu `public/app.js`.
4. Viết test với file session mẫu đã bỏ hết nội dung riêng tư. Xem `test/gemini.test.ts`.
