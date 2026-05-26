import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { createLogger } from "@glide/shared";
import { App } from "./app";
import { AuthProvider } from "./lib/auth-context";
import "./styles.css";

const logger = createLogger({ service: "web" });

window.addEventListener("error", (event) => {
  logger.error("uncaught browser error", {
    error: event.error,
    message: event.message
  });
});

window.addEventListener("unhandledrejection", (event) => {
  logger.error("unhandled promise rejection", {
    reason: event.reason
  });
});

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
