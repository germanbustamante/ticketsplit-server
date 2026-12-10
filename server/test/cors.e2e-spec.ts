import request from 'supertest';

import { startApp, type RunningApp } from './support/start-app.js';

const GUEST_PAGE = 'http://localhost:8081';
const ELSEWHERE = 'https://evil.example';

/** Browsers may read the server only from the guest page's origin (TSB-8). */
describe('Cross-origin access (e2e)', () => {
  let server: RunningApp;

  beforeAll(async () => {
    server = await startApp({ env: { CORS_ORIGINS: GUEST_PAGE } });
  });

  afterAll(async () => {
    await server?.close();
  });

  const http = () => request(server.app.getHttpServer());

  it('lets the guest page send a JSON body and the host token', async () => {
    const response = await http()
      .options('/sessions/abc/guests')
      .set('Origin', GUEST_PAGE)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(GUEST_PAGE);
    expect(response.headers['access-control-allow-headers']).toBe('Authorization,Content-Type');
    expect(response.headers['access-control-allow-methods']).toBe('GET,POST,DELETE');
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('lets the guest page read an answer, errors included', async () => {
    const response = await http()
      .get('/sessions/AAAAAAAAAAAAAAAAAAAAAA')
      .set('Origin', GUEST_PAGE)
      .expect(404);

    expect(response.headers['access-control-allow-origin']).toBe(GUEST_PAGE);
  });

  it('tells any other origin nothing', async () => {
    const response = await http().get('/health').set('Origin', ELSEWHERE).expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  const handshake = (origin: string) =>
    fetch(`${server.url}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: origin } });

  it('applies the same origins to Socket.IO', async () => {
    const allowed = await handshake(GUEST_PAGE);
    const refused = await handshake(ELSEWHERE);

    expect(allowed.headers.get('access-control-allow-origin')).toBe(GUEST_PAGE);
    expect(refused.headers.get('access-control-allow-origin')).toBeNull();
  });
});
