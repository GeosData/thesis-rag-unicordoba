import { internalGate, type GateEnv } from "./_lib/internal-gate.ts";

export const onRequest: PagesFunction<GateEnv> = (context) =>
  internalGate(context, { canonicalHost: "ideas.geosdata.com", appName: "Ideas" });
