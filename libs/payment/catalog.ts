import type { Plan } from '../../config/types';

/** Only explicitly configured own properties can become payable products. */
export function purchasablePlan(plans: Record<string, Plan>, planId: unknown, provider: unknown): Plan | null {
  if (typeof planId !== 'string' || !planId || planId.length > 200 || !Object.hasOwn(plans, planId)) return null;
  const plan = plans[planId];
  return plan && plan.id === planId && plan.provider === provider && Number.isFinite(plan.amount) && plan.amount > 0 ? plan : null;
}
