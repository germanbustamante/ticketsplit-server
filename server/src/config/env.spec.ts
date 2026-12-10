import { InvalidEnvironmentError, validateEnv } from './env.js';

const DATABASE_URL = 'postgres://user:secret@localhost:5432/ticketsplit';

describe('validateEnv', () => {
  it('applies the defaults', () => {
    expect(validateEnv({ DATABASE_URL })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL,
      SESSION_TTL_HOURS: 24,
      CORS_ORIGINS: [],
    });
  });

  it.each(['0', '49', '1.5'])('keeps a session between 1 and 48 whole hours, not %s', (hours) => {
    expect(() => validateEnv({ DATABASE_URL, SESSION_TTL_HOURS: hours })).toThrow(
      /SESSION_TTL_HOURS/,
    );
  });

  it('reads the port from its string form', () => {
    expect(validateEnv({ DATABASE_URL, PORT: '8080', NODE_ENV: 'production' })).toMatchObject({
      PORT: 8080,
      NODE_ENV: 'production',
    });
  });

  it('accepts the postgresql:// scheme too', () => {
    const url = 'postgresql://localhost/ticketsplit';
    expect(validateEnv({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it('names every invalid variable', () => {
    const error = catchError(() =>
      validateEnv({ PORT: '70000', NODE_ENV: 'staging', DATABASE_URL: 'mysql://localhost/db' }),
    );

    if (!(error instanceof InvalidEnvironmentError)) throw new Error(`unexpected ${String(error)}`);
    const issues = error.issues.join('\n');
    expect(issues).toMatch(/^PORT:/m);
    expect(issues).toMatch(/^NODE_ENV:/m);
    expect(issues).toMatch(/^DATABASE_URL: must be a postgres:\/\/ connection URL/m);
  });

  it('reads the allowed browser origins as a list', () => {
    expect(
      validateEnv({
        DATABASE_URL,
        CORS_ORIGINS: ' https://ticketsplit.app, http://localhost:8081 ,',
      }).CORS_ORIGINS,
    ).toEqual(['https://ticketsplit.app', 'http://localhost:8081']);
  });

  it.each([
    '*',
    'https://ticketsplit.app/',
    'https://ticketsplit.app/t',
    'ticketsplit.app',
    'ftp://x.y',
  ])('takes only exact origins, not %s', (origin) => {
    expect(() => validateEnv({ DATABASE_URL, CORS_ORIGINS: origin })).toThrow(/CORS_ORIGINS/);
  });

  it('requires the database URL', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it('never echoes the values, which may be secrets', () => {
    const error = catchError(() => validateEnv({ DATABASE_URL: 'not a url with s3cr3t' }));
    expect(String(error)).not.toContain('s3cr3t');
  });
});

function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected an error');
}
