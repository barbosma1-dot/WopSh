import { poBudget, type PoEnv } from "../_po";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

// Mesma origem do app: sem CORS aberto.
export const onRequestGet = async (context: { request: Request; env: PoEnv }) => {
  const year = new URL(context.request.url).searchParams.get("year");
  const out = await poBudget(context.request.headers.get("Authorization"), context.env, year);
  return json(out.body, out.status);
};
