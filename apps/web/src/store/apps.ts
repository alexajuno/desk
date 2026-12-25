import { createApps } from "luic";

export const apps = createApps({ name: "desk", href: "/", mark: "/favicon.svg" });

export const appOf = (id: string) => apps.list.get().find((app) => app.href === `/${id}/`);
