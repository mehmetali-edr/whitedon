// Blink (Solana Actions) for one campaign: GET describes the buttons, POST builds the donate
// transaction for the account the Blink client sends. The donor's wallet signs it.
import { actionsJson, ACTIONS_HEADERS } from "@/lib/actionsHeaders";
import { findCampaign, parseAmount, parseKey, phoneTx, closedNow, PRESETS, MAX_PHONE_GIFT } from "@/lib/phonePay";
import { listOrgs } from "@/lib/orgs";
import { canTakeGifts } from "@/lib/orgTypes";
import { archived } from "@/lib/catalog";
import { isPublicId } from "@/lib/publicTotals";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ slug: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const meta = await findCampaign(slug);
  if (!meta) return actionsJson({ message: "Campaign not found." }, 404);
  const origin = new URL(req.url).origin;
  const base = `${origin}/api/actions/give/${slug}`;
  const old = !!archived(meta.id);
  const closed = await closedNow(meta.id);
  const ok = !old && !closed && canTakeGifts(await listOrgs(), meta.org);
  return actionsJson({
    type: "action",
    icon: meta.photo.startsWith("http") ? meta.photo : origin + meta.photo,
    title: `${meta.title} · WhiteDon`,
    description: `${meta.blurb} ${isPublicId(meta.id) ? "Sample campaign, fictional organization. " : ""}The gift goes into an on-chain vault and is paid to a supplier only after independent signers approve an invoice. Devnet test dollars, no real money. This is general giving (sadaqah), not zakat: for zakat use the WhiteDon zakat page.`,
    label: "Give",
    ...(ok ? {} : { disabled: true, error: { message: old ? "This campaign is in the archive and takes no new gifts." : closed ? "This campaign is closed or past its deadline and takes no new gifts." : `${meta.org} is not verified yet.` } }),
    links: {
      actions: [
        ...PRESETS.map((a) => ({ type: "transaction", label: `$${a}`, href: `${base}?amount=${a}` })),
        {
          type: "transaction",
          label: "Give",
          href: `${base}?amount={amount}`,
          parameters: [{ type: "number", name: "amount", label: "Amount in test dollars", required: true, min: 1, max: MAX_PHONE_GIFT }],
        },
      ],
    },
  });
}

export const OPTIONS = () => new Response(null, { headers: ACTIONS_HEADERS });

export async function POST(req: Request, { params }: Ctx) {
  const rl = limited(req, "blink", 20, 60);
  if (rl) return rl;
  const { slug } = await params;
  try {
    const amount = parseAmount(new URL(req.url).searchParams.get("amount"));
    const body = await req.json().catch(() => ({}));
    const r = await phoneTx(slug, parseKey(body.account), amount);
    return actionsJson({ type: "transaction", transaction: r.transaction, message: r.message });
  } catch (e) {
    return actionsJson({ message: (e as Error).message }, 400);
  }
}
