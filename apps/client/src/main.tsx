import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);

function boot() {
  if (import.meta.env.DEV) {
    const fixture = new URLSearchParams(location.search).get("fixture");
    if (fixture) {
      void import("./dev/fixtures").then(({ FixtureApp }) => root.render(<FixtureApp name={fixture} />));
      return;
    }
  }
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

boot();
