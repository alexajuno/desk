// One screen at a time. The chat is a 480px column beside its right half (dock.css), and the half needs
// about 780px to lay out as a window of its own would. Where the dock can't give both, the half takes the chat's place
// under the same head, as on a phone, and the lit button of its view, or Ctrl ⇧ L, brings the chat back: html.one-screen, which dock.css
// reads. The dock runs from the sidebar's rail (--side-w in desk.css) to 8px short of the window's right edge, so its
// width is told from the window's, with no measuring of the dock, which is not always on screen.
const CHAT = 480, HALF = 780, RAIL = 52, EDGE = 8;

// Whether the chat in the middle has room beside a half, now.
export function oneScreen(): boolean {
  return innerWidth - RAIL - EDGE < CHAT + HALF;
}

// Keeps html.one-screen true to the window.
export function watchOneScreen() {
  const root = document.documentElement;
  const apply = () => root.classList.toggle("one-screen", oneScreen());
  apply();
  addEventListener("resize", apply);
}
