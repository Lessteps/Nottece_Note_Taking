import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fonts ship inside the app: nothing is fetched from the internet.
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { App } from "./App";
import { discardUnsaved, flushAll } from "./store/app";

declare global {
  interface Window {
    /** Called by the main process before the window closes or the app relaunches; resolves to the edits still unsaved. */
    __nvFlush?: () => Promise<number>;
    /** Called by the main process before it reloads the window into another vault. */
    __nvDiscard?: () => void;
  }
}
window.__nvFlush = flushAll;
window.__nvDiscard = discardUnsaved;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
