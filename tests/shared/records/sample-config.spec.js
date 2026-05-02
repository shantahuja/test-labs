import {test, expect} from '../../../test-base.mjs';
import {queryTable} from '../../../helpers/api-query.mjs';

/**
 * Sample config / record-gate test.
 *
 * Asserts that a backend record exists / has expected fields. Skips
 * gracefully if the record API isn't available so this scaffold can
 * run against any platform without modification.
 */
test.describe('config gate', () => {
  test('expected configuration record exists', async ({annotation}) => {
    annotation('TICKET-3');

    let rows;
    try {
      // Replace 'config_items' and the query with your platform's table/endpoint.
      rows = await queryTable('config_items', 'active=true');
    } catch (err) {
      test.skip(
        true,
        `record API not reachable on this instance: ${err.message}`
      );
      return;
    }

    expect(
      rows.length,
      'expected at least one active config record'
    ).toBeGreaterThan(0);
  });
});
