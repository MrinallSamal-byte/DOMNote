import { test as base } from '@playwright/test';
import { Fake } from './harness';

export const test = base.extend<{ fake: Fake }>({
  fake: async ({ context, page }, use) => {
    const fake = await Fake.create(context, page);
    await use(fake);
    await fake.close();
  },
});

export { expect } from '@playwright/test';
