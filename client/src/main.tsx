import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// theme.css is compiled separately by the Tailwind CLI in client/build.mjs
// and linked from the generated client/dist/index.html.

const queryClient = new QueryClient();

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="app-root" data-app-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
