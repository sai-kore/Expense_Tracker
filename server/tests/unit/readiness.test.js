const { getReadiness } = require('../../app');

describe('API readiness endpoint', () => {
  test('reports ready when MongoDB is connected', () => {
    expect(getReadiness(() => true)).toEqual({
      statusCode: 200,
      body: {
        success: true,
        data: { status: 'ready', dependencies: { database: 'ready' } },
      },
    });
  });

  test('returns 503 while MongoDB is disconnected', () => {
    expect(getReadiness(() => false)).toEqual({
      statusCode: 503,
      body: {
        success: false,
        data: { status: 'not_ready', dependencies: { database: 'unavailable' } },
      },
    });
  });
});
