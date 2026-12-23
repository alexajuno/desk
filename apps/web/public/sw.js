const ICON = "/icons/icon-192.png";
const LOST = { title: "desk did not get your answer", body: "Tap to answer it in the Inbox." };

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const { title, body, tag, url, actions = [] } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, renotify: true, icon: ICON, actions: actions.map((a) => ({ action: a.action, title: a.title })), data: { url, actions },
  }));
});

self.addEventListener("notificationclick", (event) => {
  const { tag, data } = event.notification;
  event.notification.close();
  const picked = data.actions?.find((a) => a.action === event.action);
  event.waitUntil(picked ? answer(picked, tag, data.url) : show(data.url));
});

async function answer({ url: to, body, done }, tag, url) {
  const res = await fetch(to, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const said = res?.ok ? done : LOST;
  if (said) await self.registration.showNotification(said.title, { body: said.body, tag, silent: true, icon: ICON, data: { url } });
}

async function show(url) {
  const open = (await self.clients.matchAll({ type: "window" })).find((client) => client.frameType === "top-level");
  if (!open) return self.clients.openWindow(url);
  await open.focus();
  open.postMessage({ open: url });
}
