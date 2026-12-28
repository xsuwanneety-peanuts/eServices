import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';
import { nextStepIndex, resubmitStartIndex, stepsForResubmit, stepsForReturnToStep, stepsMatchFlow } from './stepFlow';

// The cases server-php/lib/request_flow.php is tested with
const fixture = JSON.parse(readFileSync('server-php/tests/fixtures/flow.json', 'utf8'));

it('the server names the same departments', () => {
  expect(fixture.departments).toEqual(Object.fromEntries(CORPORATE_DEPARTMENTS.map(d => [d.id, d.nameEn])));
});

describe('the web and the server move a request the same way', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const run: Record<string, (...a: any[]) => unknown> = {
    next: (steps, config, from) => nextStepIndex(steps, config ?? undefined, from),
    start: (workflow, at) => resubmitStartIndex(workflow ?? undefined, at),
    resubmit: (steps, config, start, at, fresh) => stepsForResubmit(steps, config, start, at, i => fresh[i]),
    return_to: (steps, from, to, reason) => stepsForReturnToStep(steps, from, to, reason),
    matches: (steps, config) => stepsMatchFlow(steps, config ?? undefined),
  };
  fixture.cases.forEach((c: { name: string; fn: string; args: unknown[]; expected: unknown }) =>
    it(c.name, () => expect(run[c.fn](...c.args)).toEqual(c.expected))
  );
});
