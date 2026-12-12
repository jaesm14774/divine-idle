import { LocalSaveStore } from "./core/save";
import { Session } from "./core/session";
import { App } from "./ui/app";

if (new URLSearchParams(location.search).has("fxlab")) {
  void import("./ui/vfx/lab").then((m) => m.runLab());
} else {
boot();
}

function boot(): void {
const clock = () => Date.now();
const session = new Session(new LocalSaveStore(), clock);
const app = new App(session, document.getElementById("app") as HTMLElement, clock);

// Simulation runs on its own timer so that a throttled or hidden render loop never freezes the battle;
// rendering runs on requestAnimationFrame.
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  app.tick(Math.min((now - last) / 1000, 0.5));
  last = now;
}, 100);
function loop(): void {
  // a presentation error must never stop the render loop, so schedule the next frame first
  requestAnimationFrame(loop);
  try { app.render(); } catch (e) { console.error(e); }
}
requestAnimationFrame(loop);
window.addEventListener("beforeunload", () => session.save());
// debugging / future online hooks
(window as unknown as { __game: Session }).__game = session;
}
