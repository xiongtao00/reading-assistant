import { describe, expect, it } from 'vitest';
import { purchasablePlan } from '../../../libs/payment/catalog';
import { paymentConfig } from '../../../config/payment';
import type { Plan } from '../../../config/types';

const plan: Plan = { id: 'monthly', provider: 'stripe', amount: .01, currency: 'USD', duration: { type: 'recurring', months: 1 }, i18n: {} };
describe('published payment catalog', () => {
  it('does not publish any template products', () => {
    expect(Object.keys(paymentConfig.plans)).toEqual([]);
    expect(purchasablePlan(paymentConfig.plans, 'monthlyWechat', 'wechat')).toBeNull();
  });
  it('accepts only a matching product and payment channel', () => {
    expect(purchasablePlan({ monthly: plan }, 'monthly', 'stripe')).toEqual(plan);
    expect(purchasablePlan({ monthly: plan }, 'monthly', 'wechat')).toBeNull();
    expect(purchasablePlan({ monthly: plan }, 'toString', 'stripe')).toBeNull();
    expect(purchasablePlan({ monthly: plan }, {}, 'stripe')).toBeNull();
    expect(purchasablePlan({ monthly: { ...plan, id: 'other' } }, 'monthly', 'stripe')).toBeNull();
  });
  it('rejects nonpositive and nonfinite prices', () => {
    for (const amount of [0, -1, NaN, Infinity]) expect(purchasablePlan({ monthly: { ...plan, amount } }, 'monthly', 'stripe')).toBeNull();
  });
});
