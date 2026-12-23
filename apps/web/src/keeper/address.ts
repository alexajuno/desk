type Here = Pick<Location, "protocol" | "hostname">;

export const keeperAt = (path = "/", here: Here = location) =>
  `${here.protocol === "https:" ? `https://${here.hostname}:8444` : `http://${here.hostname}:8768`}${path}`;

export const keeperPath = (old: string) => (/^\/(keeper|life)\/money(\/|$)/.test(old) ? "/money" : "/");

export const openKeeper = () => window.open(keeperAt(), "_blank", "noopener");
