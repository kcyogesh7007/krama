import type { Paginated } from '@krama/shared';

export function pageArgs(q: { page: number; pageSize: number }) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function paginated<T>(
  items: T[],
  total: number,
  q: { page: number; pageSize: number },
): Paginated<T> {
  return { items, total, page: q.page, pageSize: q.pageSize };
}
