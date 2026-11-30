import { createApp } from "./app/create-app.js";
import { registerServiceWorker } from "./pwa/register-service-worker.js";

const root = document.querySelector("#app");
const app = createApp(root);
app.start();
registerServiceWorker();
