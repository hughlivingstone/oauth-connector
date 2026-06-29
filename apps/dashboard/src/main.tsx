import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ToastProvider } from "./components/Toast";
import { AuthProvider } from "./context/AuthContext";
import { TenantProvider } from "./context/TenantContext";
import { ThemeProvider } from "./context/ThemeContext";
import { RouterProvider } from "./lib/router";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <RouterProvider>
        <AuthProvider>
          <TenantProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </TenantProvider>
        </AuthProvider>
      </RouterProvider>
    </ThemeProvider>
  </React.StrictMode>
);
