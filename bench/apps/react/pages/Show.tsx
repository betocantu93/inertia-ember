import { Link } from '@inertiajs/react';
import { useEffect } from 'react';

import { markMounted } from '../../shared/mounted.ts';
import type { ShowProps } from '../../shared/types.ts';

export default function Show({ item, back }: ShowProps) {
  useEffect(markMounted, []);

  return (
    <main>
      <h1 id="show-title">{item.title}</h1>
      <p>
        {item.category} · {item.votes} votes
      </p>
      <Link id="back" href={back}>
        Back
      </Link>
    </main>
  );
}
