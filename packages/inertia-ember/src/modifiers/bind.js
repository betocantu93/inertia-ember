import { get } from 'es-toolkit/compat';

import { defineModifier } from '../-private/modifier.js';

function readElement(element, current) {
  const { type, tagName } = element;

  if (type === 'checkbox') {
    if (Array.isArray(current)) {
      const others = current.filter((item) => item !== element.value);
      return element.checked ? [...others, element.value] : others;
    }

    return element.checked;
  }

  if (type === 'file') {
    return element.multiple ? [...element.files] : (element.files[0] ?? null);
  }

  if (tagName === 'SELECT' && element.multiple) {
    return [...element.selectedOptions].map((option) => option.value);
  }

  if ((type === 'number' || type === 'range') && element.value !== '') {
    return element.valueAsNumber;
  }

  return element.value;
}

function writeElement(element, value) {
  const { type, tagName } = element;

  if (type === 'checkbox') {
    element.checked = Array.isArray(value) ? value.includes(element.value) : Boolean(value);
  } else if (type === 'radio') {
    element.checked = String(value) === element.value;
  } else if (type === 'file') {
    if (value === null || value === undefined) {
      element.value = '';
    }
  } else if (tagName === 'SELECT' && element.multiple) {
    const values = (value ?? []).map(String);
    [...element.options].forEach((option) => (option.selected = values.includes(option.value)));
  } else {
    const next = value === null || value === undefined ? '' : String(value);

    if (element.value !== next) {
      element.value = next;
    }
  }
}

/**
 * Two-way binding between an input and a form field: `<input {{bind this.form "email"}} />`. Works with
 * text inputs, textareas, selects (single and multiple), checkboxes (boolean, or an array of values),
 * radios, number inputs and file inputs. Dot paths such as `"address.city"` reach nested fields.
 */
class BindModifier {
  element = null;
  form = null;
  field = null;
  event = null;

  install(element, [form, field]) {
    this.element = element;
    this.form = form;
    this.field = field;

    const { type, tagName } = element;
    this.event =
      type === 'checkbox' || type === 'radio' || type === 'file' || tagName === 'SELECT' ? 'change' : 'input';
    element.addEventListener(this.event, this.handle);

    if (!element.name) {
      element.name = field;
    }

    writeElement(element, get(form, field));
  }

  update([form, field]) {
    this.form = form;
    this.field = field;
    writeElement(this.element, get(form, field));
  }

  teardown() {
    this.element.removeEventListener(this.event, this.handle);
  }

  handle = () => {
    const value = readElement(this.element, get(this.form, this.field));

    if (typeof this.form.set === 'function') {
      this.form.set(this.field, value);
    } else {
      this.form[this.field] = value;
    }
  };
}

export default defineModifier(BindModifier);
