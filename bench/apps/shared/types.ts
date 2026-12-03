export interface Item {
  id: number;
  title: string;
  category: string;
  votes: number;
}

export interface ListProps {
  title: string;
  items: Item[];
}

export interface ShowProps {
  item: Item;
  back: string;
}

// The three pages update state the same way: a new array, with new objects for the rows that changed.
export const voteAll = (items: Item[]): Item[] => items.map((item) => ({ ...item, votes: item.votes + 1 }));
export const voteOne = (items: Item[], id: number): Item[] =>
  items.map((item) => (item.id === id ? { ...item, votes: item.votes + 1 } : item));
export const reversed = (items: Item[]): Item[] => [...items].reverse();
export const totalVotes = (items: Item[]): number => items.reduce((sum, item) => sum + item.votes, 0);
