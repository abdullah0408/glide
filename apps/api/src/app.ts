import express, { type Express } from "express";
import { routes } from "./routes/index.js";
import { corsMiddleware, requireTrustedOrigin } from "./middlewares/cors.middleware.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import { notFoundMiddleware } from "./middlewares/not-found.middleware.js";
import { requestLoggerMiddleware } from "./middlewares/request-logger.middleware.js";

export const app: Express = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "same-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use(corsMiddleware);
app.options("*", (_request, response) => {
  response.sendStatus(204);
});
app.use(requireTrustedOrigin);
app.use(express.json({ limit: "256kb" }));
app.use(requestLoggerMiddleware);

app.use("/api", routes);

app.use(notFoundMiddleware);
app.use(errorMiddleware);
