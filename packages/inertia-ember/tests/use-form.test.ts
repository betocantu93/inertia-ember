import { afterEach, describe, expect, it, vi } from 'vitest';

import useForm from '../src/use-form.ts';

afterEach(() => vi.restoreAllMocks());

describe('useForm', () => {
  it('exposes each field and knows when it changed', () => {
    const form = useForm({ title: 'Draft', tags: [] });

    expect(form.title).toBe('Draft');
    expect(form.isDirty).toBe(false);

    form.title = 'Final';

    expect(form.title).toBe('Final');
    expect(form.isDirty).toBe(true);
    expect(form.data()).toEqual({ title: 'Final', tags: [] });
  });

  it('sets nested values with dot paths without sharing the defaults', () => {
    const form = useForm({ address: { city: 'Monterrey', zip: '64000' } });

    form.set('address.city', 'Saltillo');

    expect(form.address).toEqual({ city: 'Saltillo', zip: '64000' });
    expect((form._defaults.address as { city: string }).city).toBe('Monterrey');
  });

  it('resets everything or only the fields asked for', () => {
    const form = useForm({ title: 'a', body: 'b' });
    form.set({ title: 'x', body: 'y' });

    form.reset('body');
    expect(form.data()).toEqual({ title: 'x', body: 'b' });

    form.reset();
    expect(form.data()).toEqual({ title: 'a', body: 'b' });
  });

  it('takes the current data as the new defaults', () => {
    const form = useForm({ title: 'a' });
    form.title = 'b';

    form.defaults();

    expect(form.isDirty).toBe(false);
    form.title = 'c';
    form.reset();
    expect(form.title).toBe('b');
  });

  it('sets and clears errors', () => {
    const form = useForm({ title: '', body: '' });

    form.setError({ title: 'Too short', body: 'Required' });
    expect(form.hasErrors).toBe(true);
    expect(form.invalid('title')).toBe(true);

    form.clearErrors('title');
    expect(form.errors).toEqual({ body: 'Required' });

    form.clearErrors();
    expect(form.hasErrors).toBe(false);
  });

  it('sends data through transform', () => {
    const form = useForm({ title: '  spaced  ' }).transform((data) => ({ ...data, title: data.title.trim() }));

    expect(form._transformed()).toEqual({ title: 'spaced' });
    expect(form.title).toBe('  spaced  ');
  });

  it('warns about fields that would hide form methods', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    useForm({ errors: 1, reset: 2, title: '' });

    expect(error).toHaveBeenCalledWith(expect.stringContaining('errors, reset'));
  });

  it('needs a method and URL to submit without Precognition', () => {
    expect(() => useForm({}).submit()).toThrow(/needs a method and URL/);
  });

  it('turns on Precognition from (method, url, data)', () => {
    const form = useForm('post', '/ideas', { title: '' });

    expect(form.validator()).not.toBeNull();
    expect(form._precognitionEndpoint?.()).toEqual({ method: 'post', url: '/ideas' });
  });

  it('refuses to validate without Precognition', () => {
    expect(() => useForm({ title: '' }).validate('title')).toThrow(/needs Precognition/);
  });
});

describe('createForm', () => {
  it('returns the <Form> component', async () => {
    const { createForm, Form } = await import('../src/index.ts');

    expect(createForm()).toBe(Form);
  });
});
