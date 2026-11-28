import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "./i18n";
import { ThemeProvider } from "./lib/theme";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <div className="isolate relative flex min-h-svh flex-col">
          <App />
        </div>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>
);
