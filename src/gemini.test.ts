import { afterEach, describe, expect, it, vi } from 'vitest';
import { askGemini } from './gemini';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Gemini requests', () => {
  it('keeps the API key out of request URLs and sends images inline', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"reply":"I see a window","action":{"type":"none"}}' }] } }]
        })
      });
    vi.stubGlobal('fetch', fetchMock);

    await askGemini('secret-key', 'Describe this screen', 'en-US', {
      mimeType: 'image/png',
      data: 'c2NyZWVuc2hvdA=='
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, options] of fetchMock.mock.calls) {
      expect(String(url)).not.toContain('secret-key');
      expect(options.headers['x-goog-api-key']).toBe('secret-key');
    }

    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.contents[0].parts[1].inlineData).toEqual({
      mimeType: 'image/png',
      data: 'c2NyZWVuc2hvdA=='
    });
  });
});
