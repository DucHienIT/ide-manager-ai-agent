// The UI's wording for values that come from the agents, and the agents' own names.

import { type Language, type Localized, localized } from './language.ts';
import type { AgentId } from './types.ts';

export const AGENT_NAMES: Record<AgentId, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };

const WAITING_FOR: Record<string, Localized> = {
  'permission prompt': localized('chờ bạn duyệt quyền', 'needs your permission'),
  'input needed': localized('chờ bạn trả lời', 'needs your answer'),
  'sandbox request': localized('chờ bạn duyệt yêu cầu sandbox', 'needs you to approve a sandbox request'),
  'worker request': localized('chờ bạn duyệt yêu cầu của worker', 'needs you to approve a worker request'),
  'dialog open': localized('đang mở một hộp thoại', 'has a dialog open'),
};

export function waitingLabel(waitingFor: string | null): Localized {
  if (!waitingFor) return localized('chờ bạn', 'waiting for you');
  return WAITING_FOR[waitingFor] ?? localized(`chờ: ${waitingFor}`, `waiting: ${waitingFor}`);
}

export function durationLabel(ms: number, language: Language): string {
  const [second, minute, hour] = language === 'vi' ? ['giây', 'phút', 'giờ'] : ['sec', 'min', 'h'];
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} ${second}`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} ${minute}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} ${hour} ${rest} ${minute}` : `${hours} ${hour}`;
}
