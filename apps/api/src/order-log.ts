import type { Request, Response } from "express";

export function logOrder(request: Request, response: Response, orderId: string, message: string) {
  const project = process.env.GOOGLE_CLOUD_PROJECT;
  const trace = request.get("X-Cloud-Trace-Context")?.match(/^([a-f0-9]{32})(?:[/;]|$)/i)?.[1];
  console.info(JSON.stringify({
    severity: "INFO", message, orderId, requestId: response.locals.requestId, revision: process.env.K_REVISION,
    ...(project && trace ? { "logging.googleapis.com/trace": `projects/${project}/traces/${trace}` } : {}),
  }));
}
