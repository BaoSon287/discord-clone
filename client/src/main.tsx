import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router";

import App from "./app/App";
import "./index.css";

document.documentElement.dataset.theme = localStorage.getItem("appearance") === "ash" ? "ash" : "dark";
if (import.meta.env.PROD) document.documentElement.dataset.ui = "friendly";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
