"use client";
// The five steps of a purchase order, as a timeline.
import { ORDER_STEPS, stepOf } from "@/lib/orderTypes";
import type { OrderView } from "@/lib/useOrders";

export function OrderSteps({ o }: { o: OrderView }) {
  const at = stepOf(o.status, !!o.confirm);
  return (
    <ol className="ship-steps order-steps">
      {ORDER_STEPS.map((k, i) => (
        <li key={k} className={i < at ? "on" : ""}><i>{i < at ? "✓" : i + 1}</i>{k}</li>
      ))}
    </ol>
  );
}
