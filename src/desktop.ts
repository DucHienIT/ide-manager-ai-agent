// The server's side of the desktop app (desktop/), which starts it with --desktop and keeps the two
// ends of its standard streams: one line of JSON on stdout says where the dashboard is, or why there
// is none, and stdin stays open for as long as the app lives.

/** The address scheme that the app's installer registers. */
const SCHEME = 'ide-manager';

/** A link that opens the dashboard in the app, at one session if its key is given. */
export const appLink = (sessionKey?: string): string => `${SCHEME}://open${sessionKey ? `?s=${encodeURIComponent(sessionKey)}` : ''}`;

export function tellApp(message: { origin: string } | { error: string }, then?: () => void): void {
  process.stdout.write(`${JSON.stringify(message)}\n`, then);
}

/** Windows closes the pipe with the app, even when that crashed or was killed. */
export function whenAppIsGone(stop: () => void): void {
  process.stdin.on('error', () => {}).on('close', stop).resume();
}
