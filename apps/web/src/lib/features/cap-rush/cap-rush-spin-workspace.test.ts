import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import { formatMillions } from '#lib/format.js';
import CapRushSpinDecision from './CapRushSpinDecision.svelte';
import CapRushSpinReceipts from './CapRushSpinReceipts.svelte';
import type {
  CapRushSpinPurchaseView,
  CapRushSpinReceiptView,
  CapRushSpinTargetView,
} from './cap-rush-spin-workspace.ts';

const targets: readonly CapRushSpinTargetView[] = [
  {
    key: 'card-pg',
    slotLabel: 'PG',
    name: 'Point Guard',
    detail: '$12M · 88 OVR',
    mutated: false,
    facePlayer: null,
  },
  {
    key: 'card-c',
    slotLabel: 'C',
    name: 'Center',
    detail: '$9M · 81 OVR',
    mutated: true,
    facePlayer: null,
  },
];

const purchases: readonly CapRushSpinPurchaseView[] = [
  { purchase: 'standard', eligible: true },
  { purchase: 'surge', eligible: false },
];

describe('CapRushSpinDecision', () => {
  test('renders budget tiles, targets, and purchase cards when the decision is open', () => {
    const { body } = render(CapRushSpinDecision, {
      props: {
        targets,
        purchases,
        receiptsCount: 1,
        budgetDollars: 20_000_000,
        spendDollars: 5_000_000,
        roomDollars: 3_000_000,
        roomLabel: 'Draft payroll room',
        formatMoney: formatMillions,
        art: null,
        busy: false,
        decisionOpen: true,
        closedMessage: null,
        showSelectionCheck: true,
        onbuy: () => undefined,
      },
    });

    expect(body).toContain('Mutation budget left');
    expect(body).toContain('$20M');
    expect(body).toContain('Draft payroll room');
    expect(body).toContain('Point Guard');
    expect(body).toContain('$12M · 88 OVR');
    expect(body).toContain('Mutated');
    expect(body).toContain('Buy Mutation Spark');
    expect(body).toContain('Buy Mutation Surge');
    expect(body).toContain('available for mutations');
  });

  test('renders the closed message instead of the decision controls', () => {
    const { body } = render(CapRushSpinDecision, {
      props: {
        targets,
        purchases,
        receiptsCount: 5,
        budgetDollars: 0,
        spendDollars: 40_000_000,
        roomDollars: 0,
        roomLabel: 'Draft payroll room',
        formatMoney: formatMillions,
        art: null,
        busy: false,
        decisionOpen: false,
        closedMessage: {
          title: 'Every player already has a mutation.',
          body: 'One purchase per player. Lock the lineup to open the season.',
        },
        onbuy: () => undefined,
      },
    });

    expect(body).toContain('Every player already has a mutation.');
    expect(body).not.toContain('Buy Mutation Spark');
  });
});

function receiptView(overrides: Partial<CapRushSpinReceiptView> = {}): CapRushSpinReceiptView {
  return {
    key: 'digest-1',
    tier: 2,
    purchase: 'standard',
    priceDollars: 5_000_000,
    slot: 'PG',
    name: 'Point Guard',
    facePlayer: null,
    mutations: [{ mutationId: 'growth-spurt' }],
    mutationNames: 'Growth Spurt',
    ...overrides,
  };
}

describe('CapRushSpinReceipts', () => {
  test('renders the newest receipt as latest and folds the rest into disclosures', () => {
    const { body } = render(CapRushSpinReceipts, {
      props: {
        receipts: [
          receiptView(),
          receiptView({
            key: 'digest-2',
            slot: 'C',
            name: 'Center',
            priceDollars: 7_000_000,
            mutations: [{ mutationId: 'super-soldier' }],
            mutationNames: 'Super Soldier',
          }),
        ],
        spendDollars: 12_000_000,
        formatMoney: formatMillions,
        art: null,
      },
    });

    expect(body).toContain('Mutation results');
    expect(body).toContain('Latest purchase');
    expect(body).toContain('Center');
    expect(body).toContain('$7M');
    expect(body).toContain('Growth Spurt');
    expect(body).toContain('Point Guard');
    expect(body).toContain('2 of 5 purchases');
  });

  test('renders nothing but the heading summary shape when there are no receipts', () => {
    const { body } = render(CapRushSpinReceipts, {
      props: {
        receipts: [],
        spendDollars: 0,
        formatMoney: formatMillions,
        art: null,
      },
    });

    expect(body).toContain('Mutation results');
    expect(body).not.toContain('Latest purchase');
  });
});
