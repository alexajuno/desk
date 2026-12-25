const agents = new Set<string>();

export function keep(agent: string) {
  agents.add(agent);
  return () => void agents.delete(agent);
}

export const kept = (agent: string | null | undefined): boolean => Boolean(agent && agents.has(agent));
