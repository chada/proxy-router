import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "./lib/theme";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <div className="isolate relative flex min-h-svh flex-col">
        <App />
      </div>
    </ThemeProvider>
  </StrictMode>
);
