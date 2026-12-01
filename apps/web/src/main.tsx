import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import App from "./App.tsx";
import { AuthProvider } from "./auth/auth-provider.tsx";
import { TooltipProvider } from "./components/ui/tooltip.tsx";
import { queryClient } from "./lib/query-client.ts";
import { startThemeSync } from "./lib/theme.ts";

startThemeSync();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* Tooltips open after a short delay and move from one to the next without waiting. */}
        <TooltipProvider delay={300}>
          <App />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
