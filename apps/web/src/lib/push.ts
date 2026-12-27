import { toast } from "luic";
import { observable, runInAction } from "mobx";
import { postJson, reason } from "../api/http";
import { go } from "../app/nav";

type PushState = "unsupported" | "denied" | "off" | "on";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const register = () => navigator.serviceWorker.register("/sw.js");
const current = async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;

async function post(url: string, body: unknown) {
  const res = await postJson(url, body);
  if (!res.ok) throw new Error(await reason(res));
}

const keep = (subscription: PushSubscription) => post("/api/push/subscribe", subscription.toJSON());

export async function startPush() {
  if (!supported()) return;
  navigator.serviceWorker.addEventListener("message", (event) => { if (typeof event.data?.open === "string") go(event.data.open); });
  await register();
  const subscription = await current();
  if (subscription) await keep(subscription);
  await check();
}

async function state(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" && (await current()) ? "on" : "off";
}

const on = observable.box(false);
export const notifying = () => on.get();

async function check() {
  const now = await state();
  runInAction(() => on.set(now === "on"));
  return now;
}

const REFUSED: Record<PushState, string> = {
  denied: "Blocked in the browser’s site settings",
  unsupported: "This browser cannot take push notifications",
  off: "Notifications were not allowed",
  on: "Notifications are still on for this device",
};

export async function notify(want: boolean) {
  try {
    await (want ? turnOn() : turnOff());
    const now = await check();
    toast(now === (want ? "on" : "off") ? `Notifications ${want ? "on" : "off"} for this device` : REFUSED[now]);
  } catch (error) {
    toast((error as Error).message);
  }
}

async function turnOn() {
  if (!window.Notification || (await Notification.requestPermission()) !== "granted" || !supported()) return;
  await register();
  const { pushManager } = await navigator.serviceWorker.ready;
  const { key } = (await (await fetch("/api/push/key")).json()) as { key: string };
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await keep(subscription).catch(async (error) => {
    await subscription.unsubscribe();
    throw error;
  });
}

async function turnOff() {
  const subscription = await current();
  if (!subscription) return;
  await subscription.unsubscribe();
  await post("/api/push/unsubscribe", { endpoint: subscription.endpoint });
}
