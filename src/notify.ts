// Native Windows toast notifications, with no extra dependency: Windows PowerShell can raise a
// toast through the WinRT notification API. The toast is filed under PowerShell's own app id,
// because a custom one would need a Start-menu shortcut or a registry entry.

import { spawn } from 'node:child_process';
import { localized, type Wording } from './language.ts';
import { system32 } from './programs.ts';

export interface ToastResult {
  ok: boolean;
  error: Wording | null;
}

export const toastSupported = process.platform === 'win32';

// Title, body and link arrive through environment variables, so no text is ever spliced into the script.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
function Esc([string]$s) { [System.Security.SecurityElement]::Escape($s) }
$xml = '<toast activationType="protocol" launch="' + (Esc $env:IDEM_TOAST_URL) + '"><visual><binding template="ToastGeneric">' +
  '<text>' + (Esc $env:IDEM_TOAST_TITLE) + '</text><text>' + (Esc $env:IDEM_TOAST_BODY) + '</text>' +
  '<text placement="attribution">IDE Manager</text></binding></visual></toast>'
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml($xml)
$toast = New-Object Windows.UI.Notifications.ToastNotification $doc
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
`;

const POWERSHELL = system32('WindowsPowerShell\\v1.0\\powershell.exe');

/** Shows a toast; clicking it opens `url`. Resolves once PowerShell has handed it to Windows. */
export function showToast(title: string, body: string, url: string): Promise<ToastResult> {
  if (!toastSupported) return Promise.resolve({ ok: false, error: localized('Chỉ hỗ trợ thông báo trên Windows', 'Notifications are only supported on Windows') });
  return new Promise(resolve => {
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, IDEM_TOAST_TITLE: title, IDEM_TOAST_BODY: body, IDEM_TOAST_URL: url },
    });
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => child.kill(), 15_000);
    child.on('error', err => {
      clearTimeout(timer);
      resolve({ ok: false, error: err.message });
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve(code === 0 ? { ok: true, error: null } : { ok: false, error: stderr.trim().split(/\r?\n/)[0]?.slice(0, 300) || localized(`powershell thoát với mã ${code}`, `powershell exited with code ${code}`) });
    });
  });
}
