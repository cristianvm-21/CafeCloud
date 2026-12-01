import { createApp } from "./app.ts";

const port = Number(process.env.PORT || 4000);
createApp().listen(port, process.env.API_HOST || "0.0.0.0", () => {
  console.info(`CaféCloud API escuchando en el puerto ${port}`);
});
