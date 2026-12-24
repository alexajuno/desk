const clients = new Map<string, string>();

export function register(agent: string, url: string) {
  if (clients.has(agent)) throw new Error(`the chats with ${agent} already have a client`);
  clients.set(agent, new URL(url).origin);
  return () => void clients.delete(agent);
}

export const kept = (agent: string | null | undefined): boolean => Boolean(agent && clients.has(agent));

export const from = (agent: string | null | undefined, origin: string | undefined): boolean =>
  Boolean(agent && origin && clients.get(agent) === origin);
