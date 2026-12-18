// Gold and silver price per gram (Pyth, then CoinGecko, then a labelled demo price).
import { metalPrices } from "@/lib/metals";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await metalPrices());
}
