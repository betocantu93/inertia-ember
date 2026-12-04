import { mergeDataIntoQueryString as coreMergeDataIntoQueryString } from '@inertiajs/core';

// A path from the root, in characters that `new URL()` leaves as they are: no host (`//`), no backslash, no space or
// quote, nothing it would percent-encode, and no `'` in the query, which a URL with an http base encodes.
const PLAIN_PATH = /^\/(?!\/)[\w\-.~!$&()*+,;=:@%/]*(?:\?[\w\-.~!$&()*+,;=:@%/?]*)?(?:#[\w\-.~!$&'()*+,;=:@%/?]*)?$/;
// `.` and `..` segments, which `new URL()` resolves.
const DOT_SEGMENT = /\/\.\.?(?:[/?#]|$)/;
// A `%` that doesn't start an escape, and a `?` or `#` with nothing after it, which `new URL()` drops.
const CHANGED_BY_URL = /%(?![0-9a-fA-F]{2})|[?#]$|\?#/;

function hasKeys(data: object): boolean {
  for (const key in data) {
    if (Object.hasOwn(data, key)) {
      return true;
    }
  }

  return false;
}

/**
 * Inertia's `mergeDataIntoQueryString`, without parsing a URL when there's nothing to merge into a plain path. A link
 * in a list calls it once per row, on the server too, where parsing the URL cost more than rendering the row.
 */
export const mergeDataIntoQueryString: typeof coreMergeDataIntoQueryString = (
  method,
  href,
  data,
  qsArrayFormat = 'brackets',
) => {
  const hasDataForQueryString =
    method === 'get' && !(typeof FormData !== 'undefined' && data instanceof FormData) && hasKeys(data);

  if (
    !hasDataForQueryString &&
    typeof href === 'string' &&
    PLAIN_PATH.test(href) &&
    !DOT_SEGMENT.test(href) &&
    !CHANGED_BY_URL.test(href)
  ) {
    return [href, data as never];
  }

  return coreMergeDataIntoQueryString(method, href, data, qsArrayFormat);
};
