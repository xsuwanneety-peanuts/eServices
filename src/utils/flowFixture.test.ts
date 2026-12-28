import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CORPORATE_DEPARTMENTS } from '../data/mockData';

// The server writes department names on requests (server-php/lib/request_flow.php)
it('the server names the same departments', () => {
  const fixture = JSON.parse(readFileSync('server-php/tests/fixtures/flow.json', 'utf8'));
  expect(fixture.departments).toEqual(Object.fromEntries(CORPORATE_DEPARTMENTS.map(d => [d.id, d.nameEn])));
});
