// R03: the settlement partner's public address (a preview setting), so its test gifts are labelled
// "WhiteDon settlement partner (test)" wherever donors are listed, and never shown as a guest donor.
import { short } from "../chain";

export const PARTNER_ADDRESS = process.env.NEXT_PUBLIC_SETTLEMENT_PARTNER ?? "";
export const isPartner = (a: string) => !!PARTNER_ADDRESS && a === PARTNER_ADDRESS;
export const donorLabel = (a: string) => (isPartner(a) ? "WhiteDon settlement partner (test)" : short(a));
