import { paIndicators, type PaEnv } from "../_pa";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

// Mesma origem do app: sem CORS aberto (diferente do relatório antigo).
export const onRequestGet = async (context: { request: Request; env: PaEnv }) => {
  const out = await paIndicators(context.request.headers.get("Authorization"), context.env);
  return json(out.body, out.status);
};
