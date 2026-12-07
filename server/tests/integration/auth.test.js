const { connectTestDatabase, clearTestDatabase, closeTestDatabase, request, app } = require('./helpers');

beforeAll(connectTestDatabase);
afterAll(closeTestDatabase);
beforeEach(clearTestDatabase);

test('registers, authenticates, and clears the HTTP-only session cookie', async () => {
  const agent = request.agent(app);
  const email = `auth-${Date.now()}@example.com`;
  const registered = await agent.post('/api/v1/auth/register')
    .send({ name: 'Auth Test', email, password: 'StrongPass123!' })
    .expect(201);
  expect(registered.headers['set-cookie'].join(';')).toContain('HttpOnly');
  expect(registered.headers['set-cookie'].join(';')).toContain('smartfin_token=');
  expect(registered.body.data).toMatchObject({ user: { email }, profileComplete: false });
  expect(registered.body.data).not.toHaveProperty('token');

  const duplicate = await request(app).post('/api/v1/auth/register')
    .send({ name: 'Auth Test', email, password: 'StrongPass123!' }).expect(409);
  expect(duplicate.body.error.code).toBe('EMAIL_EXISTS');
  const invalidLogin = await request(app).post('/api/v1/auth/login')
    .send({ email, password: 'WrongPass123!' }).expect(401);
  expect(invalidLogin.body.error.code).toBe('INVALID_CREDENTIALS');

  const me = await agent.get('/api/v1/auth/me').expect(200);
  expect(me.body.data.user.email).toBe(email);
  const staleSessionCookie = registered.headers['set-cookie'][0].split(';')[0];
  await agent.post('/api/v1/auth/logout').expect(200);
  await agent.get('/api/v1/auth/me').expect(401);
  await request(app).get('/api/v1/auth/me').set('Cookie', staleSessionCookie).expect(401);
});
