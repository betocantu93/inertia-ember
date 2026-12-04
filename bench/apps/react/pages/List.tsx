import { Link } from '@inertiajs/react';
import { useEffect, useState } from 'react';

import { markMounted } from '../../shared/mounted.ts';
import { type ListProps, reversed, totalVotes, voteAll, voteOne } from '../../shared/types.ts';

export default function List({ title, items: initial }: ListProps) {
  const [items, setItems] = useState(initial);

  useEffect(markMounted, []);

  return (
    <main>
      <h1>{title}</h1>
      <p className="summary">
        {items.length} items · {totalVotes(items)} votes
      </p>
      <div className="actions">
        <button id="vote-all" type="button" onClick={() => setItems(voteAll(items))}>
          Vote all
        </button>
        <button id="reverse" type="button" onClick={() => setItems(reversed(items))}>
          Reverse
        </button>
      </div>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <Link href={`/items/${item.id}`}>{item.title}</Link>
            <span className="category">{item.category}</span>
            <button className="vote" type="button" onClick={() => setItems(voteOne(items, item.id))}>
              {item.votes}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
