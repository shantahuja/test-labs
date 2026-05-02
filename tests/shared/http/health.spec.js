import {test, expect} from '../../../test-base.mjs';
import {httpsGet} from '../../../helpers/api-query.mjs';

/**
 * Sample endpoint smoke test — no browser needed.
 *
 * Hits the /version endpoint directly and asserts the shape of the
 * response. Replace with whatever health/version surface your app
 * exposes.
 */
test.describe('endpoint smoke', () => {
  test('GET /version returns 200 with parseable JSON', async ({annotation}) => {
    annotation('TICKET-2');

    const {status, body} = await httpsGet('/version');
    console.log(`[endpoints] /version status=${status}`);

    expect(status, '/version should return 200').toBe(200);

    let parsed;
    expect(() => {
      parsed = JSON.parse(body);
    }, '/version body should be valid JSON').not.toThrow();

    expect(
      parsed,
      '/version response should be an object'
    ).toBeTypeOf('object');
  });
});
