// Vietnamese wording for values that come from the agents in English, and the agents' own names.

import type { AgentId } from './types.ts';

export const AGENT_NAMES: Record<AgentId, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };

const WAITING_FOR: Record<string, string> = {
  'permission prompt': 'chờ bạn duyệt quyền',
  'input needed': 'chờ bạn trả lời',
  'sandbox request': 'chờ bạn duyệt yêu cầu sandbox',
  'worker request': 'chờ bạn duyệt yêu cầu của worker',
  'dialog open': 'đang mở một hộp thoại',
};

export function waitingLabel(waitingFor: string | null): string {
  if (!waitingFor) return 'chờ bạn';
  return WAITING_FOR[waitingFor] ?? `chờ: ${waitingFor}`;
}

export function durationLabel(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} giây`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} giờ ${rest} phút` : `${hours} giờ`;
}
