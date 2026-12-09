import content from './data/content.json';
import { board } from './data/board.js';

/** Ordered component/section ids; the content layer follows the same order. */
export const sectionIds = board.components.map((component) => component.id);

export function getContent(id) {
  const entry = content[id];
  if (entry) return entry;
  const component = board.components.find((item) => item.id === id);
  return {
    title: component ? component.label : id,
    subtitle: '',
    bullets: [],
    tags: [],
    links: [],
  };
}

export const sections = sectionIds.map((id) => ({
  id,
  component: board.components.find((item) => item.id === id),
  ...getContent(id),
}));
