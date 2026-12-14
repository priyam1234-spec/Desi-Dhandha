import { describe, expect, it } from 'vitest';
import { actionRejection, formatActionRejection } from './protocol.ts';

describe('actionRejection (server -> client reason propagation)', () => {
  it('preserves the build-limit reason with a stable code instead of a generic illegal-action message', () => {
    const rejection = actionRejection('BUILD', "You've reached the build limit for this turn (1)");
    expect(rejection.code).toBe('BUILD_LIMIT');
    expect(rejection.message).toBe("You've reached the build limit for this turn (1)");
    expect(formatActionRejection(rejection)).toBe("BUILD_LIMIT: You've reached the build limit for this turn (1)");
  });

  it('maps the mortgage/build group blocks to stable codes', () => {
    expect(actionRejection('BUILD', 'A property in this colour set is mortgaged - unmortgage it before building').code).toBe(
      'GROUP_MORTGAGED',
    );
    expect(actionRejection('MORTGAGE', 'Sell the buildings in this colour set first').code).toBe('GROUP_BUILDINGS');
  });

  it('falls back to <ACTION>_REJECTED while keeping the human message', () => {
    const rejection = actionRejection('ROLL_DICE', 'Something else went wrong');
    expect(rejection).toEqual({ code: 'ROLL_DICE_REJECTED', message: 'Something else went wrong' });
    expect(formatActionRejection(rejection)).toBe('ROLL_DICE_REJECTED: Something else went wrong');
  });
});
