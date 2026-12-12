import { escapeLikePattern, hasActiveFilters } from '../filters';

describe('escapeLikePattern', () => {
  it('escapes SQLite LIKE wildcards and backslashes', () => {
    expect(escapeLikePattern('100%')).toBe('100\\%');
    expect(escapeLikePattern('foo_bar')).toBe('foo\\_bar');
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b');
    expect(escapeLikePattern('coffee %_\\')).toBe('coffee \\%\\_\\\\');
  });

  it('leaves normal search terms unchanged', () => {
    expect(escapeLikePattern('groceries')).toBe('groceries');
  });
});

describe('hasActiveFilters', () => {
  const base = {
    search: '',
    categoryIds: [] as string[],
    allMonths: false,
    sortBy: 'date_desc' as const,
  };

  it('returns false for default state', () => {
    expect(hasActiveFilters(base)).toBe(false);
    expect(hasActiveFilters({ ...base, search: '   ' })).toBe(false);
  });

  it('returns true when any filter or non-default sort is set', () => {
    expect(hasActiveFilters({ ...base, search: 'coffee' })).toBe(true);
    expect(hasActiveFilters({ ...base, categoryIds: ['cat_food'] })).toBe(true);
    expect(hasActiveFilters({ ...base, allMonths: true })).toBe(true);
    expect(hasActiveFilters({ ...base, sortBy: 'amount_desc' })).toBe(true);
  });
});
