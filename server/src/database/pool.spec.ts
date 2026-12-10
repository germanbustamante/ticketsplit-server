import { Logger } from '@nestjs/common';

import { createPool } from './pool.js';

describe('createPool', () => {
  it('survives a connection lost while idle instead of crashing the process', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const pool = createPool('postgres://user:pass@localhost:1/db');

    // Without an `error` listener, EventEmitter.emit throws the error.
    expect(() =>
      pool.emit('error', new Error('terminating connection due to administrator command')),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('administrator command'));

    await pool.end();
    warn.mockRestore();
  });
});
