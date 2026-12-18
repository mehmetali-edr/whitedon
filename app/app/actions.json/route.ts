// Solana Actions discovery: a Blink client that meets /give/<slug> calls the action API instead.
import { actionsJson, ACTIONS_HEADERS } from "@/lib/actionsHeaders";

export const GET = () =>
  actionsJson({
    rules: [
      { pathPattern: "/give/*", apiPath: "/api/actions/give/*" },
      { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
    ],
  });
export const OPTIONS = () => new Response(null, { headers: ACTIONS_HEADERS });
