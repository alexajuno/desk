// Calls to desk's server, a form's fields or JSON.
export const post = (url: string, fields: Record<string, string> = {}) =>
  fetch(url, { method: "POST", body: new URLSearchParams(fields) });

export const postJson = (url: string, body: unknown = {}) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function reason(res: Response): Promise<string> {
  try {
    return (await res.json()).detail;
  } catch {
    return `Failed (${res.status})`;
  }
}
