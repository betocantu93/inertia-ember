import { http, HttpResponseError } from '@inertiajs/core';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import useHttp from '../src/use-http.ts';

let request: Mock;

const respond = (status: number, data?: unknown) => ({
  status,
  data: data === undefined ? '' : JSON.stringify(data),
  headers: {},
});

beforeEach(() => {
  request = vi.fn();
  http.setClient({ request });
});

afterEach(() => vi.useRealTimers());

describe('useHttp', () => {
  it('sends GET data in the query string and keeps the response', async () => {
    request.mockResolvedValue(respond(200, [{ id: 1 }]));
    const search = useHttp({ title: 'dark mode' });

    const result = await search.get('/api/ideas/similar');

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'get', url: '/api/ideas/similar?title=dark%20mode', data: undefined }),
    );
    expect(result).toEqual([{ id: 1 }]);
    expect(search.response).toEqual([{ id: 1 }]);
    expect(search.wasSuccessful).toBe(true);
    expect(search.processing).toBe(false);
  });

  it('posts JSON and takes the sent data as the new defaults', async () => {
    request.mockResolvedValue(respond(201, { ok: true }));
    const form = useHttp({ email: '' });
    form.email = 'ana@example.com';

    await form.post('/api/subscribers');

    const [call] = request.mock.calls[0];
    expect(call.method).toBe('post');
    expect(JSON.parse(call.data)).toEqual({ email: 'ana@example.com' });
    expect(call.headers['Content-Type']).toBe('application/json');
    expect(form.isDirty).toBe(false);
  });

  it('fills errors from a 422 and resolves to undefined', async () => {
    request.mockRejectedValue(
      new HttpResponseError('Unprocessable', respond(422, { errors: { email: ['Taken.', 'Too long.'] } })),
    );
    const form = useHttp({ email: 'a@b.c' });
    const onError = vi.fn();

    const result = await form.post('/api/subscribers', { onError });

    expect(result).toBeUndefined();
    expect(form.errors).toEqual({ email: 'Taken.' });
    expect(onError).toHaveBeenCalledWith({ email: 'Taken.' });
    expect(form.wasSuccessful).toBe(false);
  });

  it('keeps every message with withAllErrors()', async () => {
    request.mockRejectedValue(new HttpResponseError('Unprocessable', respond(422, { errors: { email: ['A', 'B'] } })));
    const form = useHttp({ email: '' }).withAllErrors();

    await form.post('/api/subscribers');

    expect(form.errors).toEqual({ email: ['A', 'B'] });
  });

  it('throws other failures and rolls back optimistic changes', async () => {
    request.mockRejectedValue(new HttpResponseError('Server error', respond(500, { message: 'boom' })));
    const form = useHttp({ votes: 1 });

    await expect(form.optimistic((data) => ({ votes: data.votes + 1 })).post('/vote')).rejects.toBeInstanceOf(
      HttpResponseError,
    );
    expect(form.votes).toBe(1);
    expect(form.processing).toBe(false);
  });

  it('stops when onBefore returns false', async () => {
    const form = useHttp({});

    await expect(form.post('/x', { onBefore: () => false })).rejects.toThrow(/cancelled by onBefore/);
    expect(request).not.toHaveBeenCalled();
  });
});
