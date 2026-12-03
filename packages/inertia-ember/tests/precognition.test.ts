import { client } from 'laravel-precognition';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import useForm from '../src/use-form.ts';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...(body === null ? {} : { 'content-type': 'application/json' }), precognition: 'true', ...headers },
  });

let fetch: Mock;

beforeEach(() => {
  fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  client.withBaseURL('http://app.test');
});

afterEach(() => vi.unstubAllGlobals());

const settle = () => vi.waitFor(() => expect(fetch).toHaveBeenCalled());

describe('Precognition', () => {
  it('validates one field and keeps only its error', async () => {
    fetch.mockResolvedValue(json(422, { message: 'Invalid', errors: { title: ['Too short.'] } }));
    const form = useForm('post', '/ideas', { title: '', body: '' }).setValidationTimeout(0);

    form.title = 'ab';
    form.validate('title');
    await settle();
    await vi.waitFor(() => expect(form.errors).toEqual({ title: 'Too short.' }));

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe('http://app.test/ideas');
    expect(init.method.toLowerCase()).toBe('post');
    const headers = new Headers(init.headers);
    expect(headers.get('Precognition')).toBe('true');
    expect(headers.get('Precognition-Validate-Only')).toBe('title');
    expect(form.touched('title')).toBe(true);
    expect(form.invalid('title')).toBe(true);
    expect(form.validating).toBe(false);
  });

  it('marks the field valid on a 204', async () => {
    fetch.mockResolvedValue(json(204, null, { 'precognition-success': 'true' }));
    const form = useForm('put', '/ideas/1', { title: '' }).setValidationTimeout(0);

    form.title = 'A long enough title';
    form.validate('title');
    await settle();

    await vi.waitFor(() => expect(form.valid('title')).toBe(true));
    expect(form.hasErrors).toBe(false);
  });

  it('ignores the event when used as {{on "change" (fn form.validate "title")}}', async () => {
    fetch.mockResolvedValue(json(204, null, { 'precognition-success': 'true' }));
    const form = useForm('post', '/ideas', { title: '' }).setValidationTimeout(0);

    form.title = 'x';
    form.validate('title', new Event('change'));
    await settle();

    expect(new Headers(fetch.mock.calls[0][1].headers).get('Precognition-Validate-Only')).toBe('title');
  });
});

describe('Precognition after submit', () => {
  it('drops a validation still waiting out its debounce when the form is sent', async () => {
    vi.useFakeTimers();
    fetch.mockResolvedValue(json(204, null, { 'precognition-success': 'true' }));
    const { router } = await import('@inertiajs/core');
    const put = vi.spyOn(router, 'put').mockImplementation(() => {});
    const form = useForm('put', '/ideas/1', { title: '' }).setValidationTimeout(300);

    form.title = 'first';
    form.validate('title');
    form.title = 'second';
    form.validate('title');
    form.submit();
    await vi.advanceTimersByTimeAsync(1000);

    // The leading call went out; the trailing one, due 300 ms later, never does.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
