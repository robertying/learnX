// What patches/@robertying__thu-learn-lib@*.patch changes: since 2026-12-08
// Web Learning answers the old /b/ roaming entry with 403, so login has to
// sign in at /f/, as the website does (thu-learn-lib 9.2.2).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const urls = readFileSync(
  join(dirname(require.resolve('@robertying/thu-learn-lib')), 'urls.js'),
  'utf8',
);

it('signs in at the /f/ roaming entry', () => {
  expect(urls).toContain('/f/j_spring_security_thauth_roaming_entry?ticket=');
  expect(urls).not.toContain('/b/j_spring_security_thauth_roaming_entry');
});
